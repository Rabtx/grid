import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { cached, effortChoices } from "./catalog";
import { agentCommands } from "./commands";
import {
	type AgentCommand,
	type AgentQuestion,
	type Choice,
	clip,
	type PlanEntry,
	type ToolKind,
} from "./events";
import { diffTexts, type FileDiff } from "./diff";
import { gridToolTitle } from "./grid-titles";
import { claudeRateLimits } from "./rate-limits";
import type { AgentContext, AgentSession, Provider, ProviderInfo, TurnResult } from "./provider";
import { type JsonProcess, type Spawn, spawnJsonProcess } from "./stdio";

/**
 * Claude Code over its stream-json mode: one long-lived process per session, messages in on
 * stdin, events out on stdout, and permission prompts as `control_request`s answered on stdin.
 * Model and mode changes restart the process on the same conversation (`--resume`).
 */

// Used only if Claude Code cannot be asked for its own list.
const FALLBACK_MODELS: Choice[] = [
	{ id: "default", name: "Default", description: "Whatever Claude Code is set to" },
	{ id: "opus", name: "Opus" },
	{ id: "sonnet", name: "Sonnet" },
	{ id: "haiku", name: "Haiku" },
];

type ListedModel = {
	value?: string;
	resolvedModel?: string;
	displayName?: string;
	description?: string;
	supportsEffort?: boolean;
	supportedEffortLevels?: string[];
	disabled?: boolean;
};

/**
 * The context window Claude Code's result reports for the turn's models (`modelUsage`, keyed by
 * model): the largest, which is the main model's (subagents run on the same or smaller ones).
 */
export function modelContextWindow(modelUsage: unknown): number | null {
	if (!modelUsage || typeof modelUsage !== "object") return null;
	const windows = Object.values(modelUsage as Record<string, unknown>).flatMap((entry) => {
		const value = (entry as { contextWindow?: unknown } | null)?.contextWindow;
		return typeof value === "number" && Number.isFinite(value) && value > 0 ? [value] : [];
	});
	return windows.length ? Math.max(...windows) : null;
}

/**
 * Claude Code's own `list_models` row as a picker entry, named by exact model ("Opus 5.5 (1M
 * context)" rather than "Opus"), with the resolved model id and its effort levels.
 */
export function claudeModelChoice(row: ListedModel): Choice | null {
	if (!row.value || row.disabled || row.value.startsWith("cc-update-required")) return null;
	const [head = "", ...rest] = (row.description ?? "").split(" · ");
	const named = head.replace(/ with 1M context$/, " (1M context)") || row.displayName || row.value;
	// A 1M-context row says so, even when its description does not ("claude-fable-5-1[1m]").
	const exact = row.value.endsWith("[1m]") && !/1M/.test(named) ? `${named} (1M context)` : named;
	const name = row.value === "default" ? `Default · ${exact}` : exact;
	const resolved = row.resolvedModel?.replace(/\[1m\]$/, "");
	const levels = row.supportedEffortLevels ?? [];
	return {
		id: row.value,
		name,
		description: [resolved, ...rest].filter(Boolean).join(" · ") || undefined,
		// Claude Code's models read 200k tokens, or a million where the row says 1M.
		contextWindow: /1M/.test(exact) ? 1_000_000 : 200_000,
		...(levels.length
			? {
					efforts: effortChoices(levels),
					defaultEffort: levels.includes("high") ? "high" : levels[0],
				}
			: {}),
	};
}

/**
 * Ask a short-lived Claude Code process for its model rows; no prompt is sent, nothing is spent.
 * `env` and `cwd` set up the process it asks (see `claudeLineup`).
 */
function listedModels(
	binary: string,
	spawn: Spawn,
	options: { cwd: string; env?: Record<string, string> },
): Promise<ListedModel[]> {
	return new Promise((resolve, reject) => {
		let proc: JsonProcess | null = null;
		const timer = setTimeout(() => {
			proc?.kill();
			reject(new Error("Claude Code did not list its models in time"));
		}, 20_000);
		proc = spawn(claudeArgs(binary, {}), {
			cwd: options.cwd,
			...(options.env ? { env: options.env } : {}),
			onMessage: (raw) => {
				const message = raw as {
					type?: string;
					response?: { request_id?: string; response?: { models?: ListedModel[] } };
				};
				if (
					message.type !== "control_response" ||
					message.response?.request_id !== "grid-list-models"
				)
					return;
				clearTimeout(timer);
				proc?.kill();
				resolve(message.response.response?.models ?? []);
			},
		});
		proc.send({
			type: "control_request",
			request_id: "grid-init",
			request: { subtype: "initialize" },
		});
		proc.send({
			type: "control_request",
			request_id: "grid-list-models",
			request: { subtype: "list_models" },
		});
	});
}

/**
 * Every model this Claude Code version can run. Signed in to Anthropic, its picker shows a short
 * list (Default, Opus, Sonnet, Fable, Haiku); every version it knows (Opus 4.8, Sonnet 5, …) is
 * listed only in its cloud-provider mode. So that list is asked of a Claude Code set to that mode
 * in an empty scratch home: it reads no settings and no sign-in, sends nothing and spends nothing.
 * The ids are Anthropic's, except a few with a provider date ("claude-opus-4-1@20250805"), which
 * is dropped.
 */
async function claudeLineup(binary: string, spawn: Spawn): Promise<ListedModel[]> {
	const home = mkdtempSync(join(tmpdir(), "grid-claude-models-"));
	try {
		const rows = await listedModels(binary, spawn, {
			cwd: home,
			env: { HOME: home, CLAUDE_CODE_USE_VERTEX: "1" },
		});
		return rows.map((row) => ({ ...row, value: row.value?.replace(/@\d{8}$/, "") }));
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

/** The model a row runs, for telling apart rows that name the same model ("opus", "claude-opus-5-5"). */
function runs(row: ListedModel): string | undefined {
	return (row.resolvedModel ?? row.value)?.replace(/@\d{8}$/, "").replace(/-\d{8}$/, "");
}

/**
 * The picker list: Claude Code's own rows for this sign-in first, as it names them, then every
 * other version it can run, under "More versions". A version a row above already runs is not
 * listed twice. When the full list cannot be had, the picker rows are the list.
 */
export function claudeModels(picker: ListedModel[], lineup: ListedModel[]): Choice[] {
	const offered = picker.map(claudeModelChoice).filter((model): model is Choice => model !== null);
	const covered = new Set(
		picker
			.filter((row) => claudeModelChoice(row) !== null)
			.map((row) => `${runs(row)}${row.value?.endsWith("[1m]") ? "[1m]" : ""}`),
	);
	const ids = new Set(offered.map((model) => model.id));
	const more: Choice[] = [];
	for (const row of lineup) {
		// Only exact versions: "default" and the family aliases are the picker's own rows.
		if (!row.value?.startsWith("claude-")) continue;
		const key = `${runs(row)}${row.value.endsWith("[1m]") ? "[1m]" : ""}`;
		if (covered.has(key) || ids.has(row.value)) continue;
		const choice = claudeModelChoice({ ...row, resolvedModel: runs(row) });
		if (!choice) continue;
		covered.add(key);
		ids.add(choice.id);
		// Named by version ("Opus 4.8", "Sonnet 4.6 (1M context)"); a bare family name ("Fable")
		// gives way to the version its description starts with.
		const name = /\d/.test(row.displayName ?? "") ? (row.displayName as string) : choice.name;
		more.push({ ...choice, name, group: "More versions" });
	}
	return more.length
		? [...offered.map((model) => ({ ...model, group: "Claude Code" })), ...more]
		: offered;
}

/** Ask Claude Code for its models: its picker for this sign-in, and every version it can run. */
async function listClaudeModels(binary: string, spawn: Spawn): Promise<Choice[]> {
	const [picker, lineup] = await Promise.all([
		listedModels(binary, spawn, { cwd: homedir() }),
		claudeLineup(binary, spawn).catch((cause: unknown) => {
			console.warn(
				"[runner] Claude Code did not list every version it can run:",
				cause instanceof Error ? cause.message : cause,
			);
			return [];
		}),
	]);
	const models = claudeModels(picker, lineup);
	if (!models.length) throw new Error("Claude Code listed no models");
	return models;
}

/** The commands Claude Code reports, as it reports them: name, description and argument hint. */
type ListedCommand = { name?: string; description?: string; argumentHint?: string };

/**
 * Claude Code's command list as menu entries. The CLI answers its `initialize` control request
 * with every command it can run in this folder — its own, the ones in `~/.claude`, and the
 * project's `.claude/commands` — so nothing is read off disk and nothing is made up here.
 */
export function claudeCommandChoices(commands: unknown): AgentCommand[] {
	return agentCommands(
		(Array.isArray(commands) ? commands : []).map((command) => {
			const listed = command as ListedCommand;
			return {
				name: listed?.name,
				description: listed?.description,
				hint: listed?.argumentHint,
			};
		}),
	);
}

/** How long a command list is waited for before the agent is treated as having none. */
const TIMEOUT_MS = 30_000;

/**
 * Ask a short-lived Claude Code process, in the project's folder, which commands it offers. The
 * `initialize` control request answers with the list, so no conversation is started and nothing is
 * spent. A CLI that does not answer leaves the thread with Grid's commands only.
 */
function listClaudeCommands(
	binary: string,
	spawn: Spawn,
	cwd: string,
	/** Asked in the thread's container, for a sandboxed thread: it reads the project's settings. */
	sandbox?: AgentContext["sandbox"],
): Promise<AgentCommand[]> {
	return new Promise((resolve) => {
		let proc: JsonProcess | null = null;
		const done = (commands: AgentCommand[]) => {
			clearTimeout(timer);
			proc?.kill();
			resolve(commands);
		};
		// An agent that will not say in half a minute is one with no list to give; say so, so a
		// missing group can be told from a broken one.
		const timer = setTimeout(() => {
			console.warn(`[runner] Claude did not list its commands within ${TIMEOUT_MS}ms`);
			done([]);
		}, TIMEOUT_MS);
		proc = spawn(claudeArgs(binary, {}), {
			cwd,
			...(sandbox ? { sandbox } : {}),
			onMessage: (raw) => {
				const message = raw as {
					type?: string;
					response?: { request_id?: string; response?: { commands?: unknown } };
				};
				if (message.type !== "control_response" || message.response?.request_id !== "grid-init")
					return;
				done(claudeCommandChoices(message.response.response?.commands));
			},
		});
		proc.send({
			type: "control_request",
			request_id: "grid-init",
			request: { subtype: "initialize" },
		});
	});
}

const MODES: Choice[] = [
	{ id: "default", name: "Ask", description: "Ask before editing files or running commands" },
	{
		id: "acceptEdits",
		name: "Accept edits",
		description: "Edit files without asking; ask for commands",
	},
	{ id: "plan", name: "Plan", description: "Read and plan only; no changes" },
	{ id: "bypassPermissions", name: "Full access", description: "Never ask" },
];

export function claudeProvider(options: {
	binary: string;
	available: () => boolean;
	spawn?: Spawn;
}): Provider {
	const spawn = options.spawn ?? spawnJsonProcess;
	const info = (): ProviderInfo => ({
		id: "claude",
		name: "Claude Code",
		roomChat: true,
		available: options.available(),
		capabilities: { steer: "native", resume: true, fork: true },
		models: FALLBACK_MODELS,
		modes: MODES,
		defaultMode: "default",
	});
	const models = cached(10 * 60 * 1000, () => listClaudeModels(options.binary, spawn));
	return {
		info,
		catalog: async (fresh) => ({ models: await models(fresh), modes: MODES }),
		start: async (context) => {
			const session = await startClaudeSession(options.binary, spawn, context);
			if (context.roomChat) return session;
			// Asked for beside the session, not before it: the thread opens at once and gains its
			// list when the CLI answers. A CLI that lists none gets Grid's commands only.
			void listClaudeCommands(options.binary, spawn, context.cwd, context.sandbox)
				.then((list) => context.emit({ type: "commands", commands: list }))
				.catch((cause: unknown) => {
					console.warn(
						"[runner] Claude could not be asked for its commands:",
						cause instanceof Error ? cause.message : cause,
					);
				});
			return session;
		},
	};
}

/**
 * What a runner started from inside Claude Code inherits from it: the session that Claude Code
 * is. Passed on, every thread's agent would report that one session as its own, and threads
 * would resume (and fork) one another's conversation. Each agent is its own session instead.
 */
const INHERITED_SESSION = [
	"CLAUDE_CODE_SESSION_ID",
	"CLAUDE_CODE_REMOTE_SESSION_ID",
	"CLAUDE_CODE_CHILD_SESSION",
];

export function claudeArgs(
	binary: string,
	input: {
		model?: string;
		mode?: string;
		effort?: string;
		resume?: string;
		/** Branch `resume` into a new session (`--fork-session`) rather than continue it. */
		fork?: boolean;
		roomChat?: boolean;
		mcpServers?: AgentContext["mcpServers"];
	},
): string[] {
	const args = [
		binary,
		"--print",
		"--output-format",
		"stream-json",
		"--input-format",
		"stream-json",
		"--verbose",
		"--include-partial-messages",
		"--permission-prompt-tool",
		"stdio",
		// Messages sent mid-turn (steering) are echoed back once Claude takes them, so a turn
		// that ends before it read one is known to have more to do.
		"--replay-user-messages",
	];
	if (input.roomChat)
		args.push(
			"--tools",
			"",
			"--strict-mcp-config",
			"--disable-slash-commands",
			"--no-session-persistence",
			"--setting-sources",
			"",
		);
	if (input.model && input.model !== "default") args.push("--model", input.model);
	if (input.effort) args.push("--effort", input.effort);
	if (input.mode) args.push("--permission-mode", input.mode);
	if (input.mode === "bypassPermissions") args.push("--allow-dangerously-skip-permissions");
	if (input.resume) args.push("--resume", input.resume);
	if (input.resume && input.fork) args.push("--fork-session");
	if (input.mcpServers?.length)
		args.push(
			"--mcp-config",
			JSON.stringify({
				mcpServers: Object.fromEntries(
					input.mcpServers.map(({ name, command, args: serverArgs, env }) => [
						name,
						{ type: "stdio", command, args: serverArgs, env },
					]),
				),
			}),
		);
	return args;
}

function toolKind(name: string): ToolKind {
	if (name === "Read" || name === "NotebookRead") return "read";
	if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(name)) return "edit";
	if (name === "Bash" || name === "BashOutput" || name === "KillShell") return "execute";
	if (["Grep", "Glob", "LS"].includes(name)) return "search";
	if (name === "WebFetch" || name === "WebSearch") return "fetch";
	return "other";
}

/** A short, human line for what a tool call is about to do. */
export function toolTitle(
	name: string,
	input: Record<string, unknown>,
): { title: string; detail?: string } {
	const path = (input.file_path ?? input.path ?? input.notebook_path) as string | undefined;
	switch (name) {
		case "Bash":
			return {
				title: (input.description as string) || "Run a command",
				detail: input.command as string,
			};
		case "Read":
			return { title: `Read ${path ?? "a file"}`, detail: path };
		case "Write":
			return { title: `Write ${path ?? "a file"}`, detail: path };
		case "Edit":
		case "MultiEdit":
			return { title: `Edit ${path ?? "a file"}`, detail: path };
		case "Grep":
			return {
				title: `Search for ${input.pattern as string}`,
				detail: (input.path as string) ?? undefined,
			};
		case "Glob":
			return { title: `Find ${input.pattern as string}` };
		case "WebFetch":
			return { title: `Fetch ${input.url as string}` };
		case "WebSearch":
			return { title: `Search the web for ${input.query as string}` };
		case "Task":
		case "Agent":
			return { title: (input.description as string) || "Run a sub-agent" };
		default:
			return { title: gridToolTitle(name, input) ?? name };
	}
}

/** What an edit tool is changing, from its input: Edit and MultiEdit replace text, Write writes it. */
export function editDiffs(name: string, input: Record<string, unknown>): FileDiff[] {
	const path = (input.file_path ?? input.path) as string | undefined;
	if (!path) return [];
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	if (name === "Edit")
		return [{ ...diffTexts(path, text(input.old_string), text(input.new_string)), snippet: true }];
	if (name === "MultiEdit" && Array.isArray(input.edits))
		return (input.edits as Record<string, unknown>[]).map((edit) => ({
			...diffTexts(path, text(edit.old_string), text(edit.new_string)),
			snippet: true,
		}));
	if (name === "Write") return [diffTexts(path, null, text(input.content))];
	return [];
}

function resultText(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) {
		return content
			.map((part) => (part && typeof part === "object" && "text" in part ? String(part.text) : ""))
			.filter(Boolean)
			.join("\n");
	}
	return "";
}

/** The tools that start a subagent: `Task`, called `Agent` by newer Claude Code versions. */
const SUBAGENT_TOOLS = new Set(["Task", "Agent"]);

/** AskUserQuestion's input as questions Grid can show. */
export function claudeQuestions(input: Record<string, unknown>): AgentQuestion[] {
	const raw = Array.isArray(input.questions) ? input.questions : [];
	return raw.flatMap((entry, index): AgentQuestion[] => {
		if (!entry || typeof entry !== "object") return [];
		const item = entry as Record<string, unknown>;
		const question = typeof item.question === "string" ? item.question.trim() : "";
		if (!question) return [];
		const header =
			typeof item.header === "string" && item.header ? item.header : `Question ${index + 1}`;
		const options = (Array.isArray(item.options) ? item.options : []).flatMap((option) => {
			const fields = (option ?? {}) as Record<string, unknown>;
			const label = typeof fields.label === "string" ? fields.label.trim() : "";
			if (!label) return [];
			const description =
				typeof fields.description === "string" && fields.description.trim()
					? fields.description.trim()
					: undefined;
			return [{ label, ...(description ? { description } : {}) }];
		});
		return [{ id: `q${index}`, header, question, options, multiSelect: item.multiSelect === true }];
	});
}

/** The answers as AskUserQuestion takes them: keyed by the question's text, labels joined. */
export function claudeAnswers(
	questions: AgentQuestion[],
	answers: Record<string, string[]>,
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const question of questions) {
		const picked = answers[question.id]?.filter((value) => value.trim());
		if (picked?.length) out[question.question] = picked.join(", ");
	}
	return out;
}

/** Grid's own MCP server (`chat/grid-tools.ts`), as Claude Code names its tools. */
const GRID_TOOLS = "mcp__grid__";

/** How long a turn that ended with a steer not yet read waits for Claude to start on it. */
const STEER_GRACE_MS = 20_000;

type ControlRequest = {
	type: "control_request";
	request_id: string;
	request: {
		subtype: string;
		tool_name?: string;
		input?: Record<string, unknown>;
		tool_use_id?: string;
	};
};

async function startClaudeSession(
	binary: string,
	spawn: Spawn,
	context: AgentContext,
): Promise<AgentSession> {
	let model = context.model;
	let mode = context.mode;
	let effort = context.effort;
	let resume = context.resume;
	// A fork branches once, in the first process: Claude names the new session in its init, and
	// every later process (a model change restarts it) continues that one.
	let fork = context.fork === true && Boolean(context.resume);
	// The input the agent's latest request read: the conversation's size, for the usage report.
	let contextUsed = 0;
	let proc: JsonProcess | null = null;
	let finishTurn: ((result: TurnResult) => void) | null = null;
	// Grid asked this turn to stop: Claude Code then ends it as `error_during_execution`, which is
	// the person's stop, not a failure.
	let stopping = false;
	let controlId = 0;
	const approvals = new Map<string, ControlRequest>();
	// AskUserQuestion requests waiting for the person, with the questions as Grid showed them.
	const questions = new Map<string, { request: ControlRequest; asked: AgentQuestion[] }>();
	// Tool names by id, to map a later tool_result back to its kind.
	const tools = new Map<string, string>();
	// Steering messages sent but not yet echoed back, by the uuid they were sent with.
	const steers = new Map<string, string>();
	// A turn whose result came while a steer was unread: it ends once Claude has worked on it.
	let held: { result: TurnResult; timer: ReturnType<typeof setTimeout> } | null = null;
	let stderr: string[] = [];

	function endTurn(result: TurnResult): void {
		if (held) clearTimeout(held.timer);
		held = null;
		steers.clear();
		stopping = false;
		finishTurn?.(result);
		finishTurn = null;
	}

	/** The subagent a message belongs to, when a subagent sent it. */
	function parentOf(message: Record<string, unknown>): string | undefined {
		const parent = message.parent_tool_use_id;
		return typeof parent === "string" && parent ? parent : undefined;
	}

	function handle(message: Record<string, unknown>): void {
		const type = message.type;
		// Claude has started on a steer it had not read when its last result came: that result
		// was not the end of the turn after all, and the next one ends it instead.
		if (held && type !== "user") {
			clearTimeout(held.timer);
			held = null;
		}
		if (type === "rate_limit_event") {
			const limits = claudeRateLimits(message);
			if (limits.length) context.onRateLimits?.(limits);
			return;
		}
		if (type === "system" && message.subtype === "init") {
			if (typeof message.session_id === "string") {
				resume = message.session_id;
				fork = false;
				context.onResumeToken(message.session_id);
			}
			return;
		}
		if (type === "stream_event") {
			// A subagent's text is its own; the reply streams only the agent's.
			if (parentOf(message)) return;
			const event = message.event as {
				type?: string;
				delta?: { type?: string; text?: string; thinking?: string };
			};
			if (event?.type === "content_block_delta") {
				if (event.delta?.type === "text_delta" && event.delta.text) {
					context.emit({ type: "message", text: event.delta.text });
				} else if (event.delta?.type === "thinking_delta" && event.delta.thinking) {
					context.emit({ type: "reasoning", text: event.delta.thinking });
				}
			}
			return;
		}
		if (type === "assistant") {
			const content = (message.message as { content?: Record<string, unknown>[] })?.content ?? [];
			const parent = parentOf(message);
			// How big the conversation is: what the agent's own latest request read (a subagent's
			// requests are its own conversation).
			const read = (message.message as { usage?: Record<string, number | undefined> })?.usage;
			if (read && !parent)
				contextUsed =
					(read.input_tokens ?? 0) +
					(read.cache_read_input_tokens ?? 0) +
					(read.cache_creation_input_tokens ?? 0);
			for (const block of content) {
				if (
					parent &&
					block.type === "text" &&
					typeof block.text === "string" &&
					block.text.trim()
				) {
					context.emit({ type: "subagent", id: parent, activity: clip(block.text.trim(), 280) });
					continue;
				}
				if (block.type !== "tool_use") continue;
				const name = String(block.name);
				const input = (block.input as Record<string, unknown>) ?? {};
				tools.set(String(block.id), name);
				if (name === "AskUserQuestion") continue;
				if (SUBAGENT_TOOLS.has(name)) {
					context.emit({
						type: "subagent",
						id: String(block.id),
						title: (input.description as string) || "Subagent",
						...(typeof input.subagent_type === "string" ? { agent: input.subagent_type } : {}),
						...(typeof input.prompt === "string" ? { prompt: clip(input.prompt, 8_000) } : {}),
						status: "running",
						at: new Date().toISOString(),
					});
					continue;
				}
				if (name === "TodoWrite" && Array.isArray(input.todos)) {
					// A subagent's own todo list is not the agent's plan.
					if (parent) continue;
					context.emit({
						type: "plan",
						entries: (input.todos as { content: string; status: string }[]).map(
							(todo): PlanEntry => ({
								text: todo.content,
								status:
									todo.status === "completed" || todo.status === "in_progress"
										? todo.status
										: "pending",
							}),
						),
					});
					continue;
				}
				const { title, detail } = toolTitle(name, input);
				const diffs = editDiffs(name, input);
				context.emit({
					type: "tool",
					id: String(block.id),
					title,
					kind: toolKind(name),
					status: "running",
					input: detail,
					...(diffs.length ? { diffs } : {}),
					...(parent ? { parent } : {}),
				});
				if (parent) context.emit({ type: "subagent", id: parent, activity: title });
			}
			return;
		}
		if (type === "user") {
			const content = (message.message as { content?: Record<string, unknown>[] })?.content ?? [];
			// A steer Claude has read: the turn it went into is still the one going on. It comes back
			// with the uuid it was sent with, or failing that, as the same words.
			const uuid = typeof message.uuid === "string" ? message.uuid : null;
			if (uuid && steers.delete(uuid)) return;
			const said = content.find((block) => block.type === "text")?.text;
			const read = [...steers].find(([, text]) => text === said)?.[0];
			if (read) {
				steers.delete(read);
				return;
			}
			for (const block of content) {
				if (block.type !== "tool_result") continue;
				const id = String(block.tool_use_id);
				const name = tools.get(id);
				if (name === "TodoWrite" || name === "AskUserQuestion") continue;
				if (name && SUBAGENT_TOOLS.has(name)) {
					context.emit({
						type: "subagent",
						id,
						status: block.is_error ? "failed" : "completed",
						result: clip(resultText(block.content), 8_000),
						endedAt: new Date().toISOString(),
					});
					continue;
				}
				context.emit({
					type: "tool",
					id,
					status: block.is_error ? "failed" : "completed",
					output: clip(resultText(block.content)),
				});
			}
			return;
		}
		if (type === "control_request") {
			const request = message as unknown as ControlRequest;
			if (request.request.subtype !== "can_use_tool") {
				// Unknown control requests: answer so Claude does not wait forever.
				proc?.send({
					type: "control_response",
					response: { subtype: "success", request_id: request.request_id, response: {} },
				});
				return;
			}
			// Grid's own tools only add to the thread's transcript: nothing to ask the person about.
			if (request.request.tool_name?.startsWith(GRID_TOOLS)) {
				proc?.send({
					type: "control_response",
					response: {
						subtype: "success",
						request_id: request.request_id,
						response: { behavior: "allow", updatedInput: request.request.input ?? {} },
					},
				});
				return;
			}
			if (request.request.tool_name === "AskUserQuestion") {
				const asked = claudeQuestions(request.request.input ?? {});
				if (asked.length) {
					questions.set(request.request_id, { request, asked });
					context.emit({ type: "question", id: request.request_id, questions: asked });
					return;
				}
			}
			approvals.set(request.request_id, request);
			const { title, detail } = toolTitle(
				request.request.tool_name ?? "Tool",
				request.request.input ?? {},
			);
			context.emit({
				type: "approval",
				id: request.request_id,
				title,
				detail,
				options: [
					{ id: "allow", label: "Allow", kind: "allow" },
					{ id: "deny", label: "Deny", kind: "deny" },
				],
			});
			return;
		}
		if (type === "result") {
			const usage = message.usage as
				| {
						input_tokens?: number;
						output_tokens?: number;
						cache_read_input_tokens?: number;
						cache_creation_input_tokens?: number;
				  }
				| undefined;
			if (usage) {
				const window = modelContextWindow(message.modelUsage);
				context.emit({
					type: "usage",
					...(window ? { contextWindow: window } : {}),
					inputTokens:
						(usage.input_tokens ?? 0) +
						(usage.cache_read_input_tokens ?? 0) +
						(usage.cache_creation_input_tokens ?? 0),
					outputTokens: usage.output_tokens,
					...(contextUsed ? { contextUsed } : {}),
					costUsd: typeof message.total_cost_usd === "number" ? message.total_cost_usd : undefined,
				});
			}
			const failed =
				message.is_error === true ||
				(typeof message.subtype === "string" && message.subtype.startsWith("error"));
			const result: TurnResult =
				failed && stopping
					? { reason: "cancelled" }
					: failed
						? {
								reason: "error",
								error: String(message.result ?? message.subtype ?? "Claude Code failed"),
							}
						: { reason: "done" };
			// A steer sent too late for this answer is Claude's next thing to do, still this turn.
			if (!failed && steers.size > 0 && finishTurn) {
				if (held) clearTimeout(held.timer);
				held = { result, timer: setTimeout(() => endTurn(result), STEER_GRACE_MS) };
				return;
			}
			endTurn(result);
		}
	}

	function ensureProcess(): JsonProcess {
		if (proc) return proc;
		stderr = [];
		const started = spawn(
			claudeArgs(binary, {
				model,
				mode,
				effort,
				resume,
				fork,
				mcpServers: context.mcpServers,
				roomChat: context.roomChat,
			}),
			{
				cwd: context.cwd,
				env: context.env,
				sandbox: context.sandbox,
				unset: INHERITED_SESSION,
				onMessage: (message) => handle(message as Record<string, unknown>),
				onStderr: (line) => {
					stderr.push(line);
					if (stderr.length > 20) stderr.shift();
				},
			},
		);
		void started.exited.then((code) => {
			// Only the process still in charge may end the turn. `restart` asks one to stop and the
			// next starts another, and being asked to stop takes a moment: the old exit arrives
			// after the new turn has begun, and ending that one instead threw its real result away.
			if (proc !== started) return;
			proc = null;
			endTurn({
				reason: "error",
				error: `Claude Code exited (code ${code}). ${stderr.slice(-3).join(" ")}`.trim(),
			});
		});
		proc = started;
		return started;
	}

	function restart(): void {
		// Takes effect on the next message; the conversation continues through --resume.
		// The turn in flight did not crash, we asked for this exit: claim its result first, or the
		// `exited` handler above would report it as "Claude Code exited (code 143)".
		const stopping = finishTurn;
		finishTurn = null;
		proc?.kill();
		proc = null;
		if (held) clearTimeout(held.timer);
		held = null;
		steers.clear();
		stopping?.({ reason: "cancelled" });
	}

	context.emit({
		type: "info",
		model: model ?? "default",
		modes: MODES,
		mode: mode ?? "default",
		...(effort ? { effort } : {}),
	});

	return {
		prompt: (text, images = []) =>
			new Promise<TurnResult>((resolve) => {
				finishTurn = resolve;
				ensureProcess().send({
					type: "user",
					session_id: "",
					parent_tool_use_id: null,
					message: {
						role: "user",
						content: [
							{ type: "text", text },
							...images.map((image) => ({
								type: "image",
								source: { type: "base64", media_type: image.mimeType, data: image.data },
							})),
						],
					},
				});
			}),
		steer: async (text, images = []) => {
			if (!proc || !finishTurn) return false;
			const uuid = crypto.randomUUID();
			steers.set(uuid, text);
			proc.send({
				type: "user",
				uuid,
				session_id: "",
				parent_tool_use_id: null,
				message: {
					role: "user",
					content: [
						{ type: "text", text },
						...images.map((image) => ({
							type: "image",
							source: { type: "base64", media_type: image.mimeType, data: image.data },
						})),
					],
				},
			});
			return true;
		},
		answer: (id, answers) => {
			const pending = questions.get(id);
			if (!pending || !proc) return;
			questions.delete(id);
			const input = pending.request.request.input ?? {};
			proc.send({
				type: "control_response",
				response: {
					subtype: "success",
					request_id: id,
					response: answers
						? {
								behavior: "allow",
								updatedInput: { ...input, answers: claudeAnswers(pending.asked, answers) },
							}
						: { behavior: "deny", message: "The person dismissed the question in Grid." },
				},
			});
			context.emit({ type: "question_answered", id, answers });
		},
		cancel: () => {
			if (!proc) return;
			for (const id of approvals.keys())
				context.emit({ type: "approval_resolved", id, optionId: null });
			approvals.clear();
			for (const id of questions.keys())
				context.emit({ type: "question_answered", id, answers: null });
			questions.clear();
			if (finishTurn) stopping = true;
			proc.send({
				type: "control_request",
				request_id: `grid-${++controlId}`,
				request: { subtype: "interrupt" },
			});
		},
		approve: (id, optionId) => {
			const request = approvals.get(id);
			if (!request || !proc) return;
			approvals.delete(id);
			const allowed = optionId === "allow";
			proc.send({
				type: "control_response",
				response: {
					subtype: "success",
					request_id: id,
					response: allowed
						? { behavior: "allow", updatedInput: request.request.input ?? {} }
						: { behavior: "deny", message: "The person declined this in Grid." },
				},
			});
			context.emit({ type: "approval_resolved", id, optionId });
		},
		setModel: async (next) => {
			model = next;
			restart();
			context.emit({ type: "info", model: next });
		},
		setMode: async (next) => {
			mode = next;
			restart();
			context.emit({ type: "info", mode: next });
		},
		setEffort: async (next) => {
			effort = next;
			restart();
			context.emit({ type: "info", effort: next });
		},
		close: () => proc?.kill(),
	};
}

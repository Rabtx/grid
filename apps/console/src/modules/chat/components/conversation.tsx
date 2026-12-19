import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
	createEffect,
	createUniqueId,
	createMemo,
	createSignal,
	flush,
	For,
	onSettled,
	Show,
	untrack,
} from "solid-js";

import { onAppResume } from "@/lib/app-resume";
import { workspaceHref } from "@/lib/active-workspace";
import { useCommand } from "@/lib/keybindings";
import { localStore, saveSoon } from "@/lib/local-store";
import { now } from "@/lib/clock";
import { linkFor } from "@/lib/runner-link";
import { quietReconnects } from "@/lib/quiet-reconnects";
import { runnerStartedAt } from "@/lib/runner-health";
import { useAuth } from "@/modules/auth";
import { useWorkspaces } from "@/modules/workspaces";
import { placementsStore } from "@/modules/environments/stores/placements";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { ShellSlot, useShell } from "@/modules/shell";
import { notesStore, useWorkspace } from "@/modules/projects";
import {
	DockedWorkspace,
	layoutsStore,
	openTab,
	SplitFrame,
	SplitButton,
	tabId,
	toggleTab,
	type WorkspaceProps,
	WorkspaceToggle,
} from "@/modules/split";
import {
	AgentLogo,
	Alert,
	Badge,
	Banner,
	Button,
	ChevronDownIcon,
	ConfirmDialog,
	ComposerBannerRow,
	CrewPanel,
	ContextMeter,
	InfoIcon,
	CloseIcon,
	IconButton,
	TimelineMinimap,
	ThreadHeader,
	notify,
	type PopoverControl,
	QuestionCard,
	QueueList,
	GoalBar,
	GuestRequestCard,
	type GoalState,
	LimitWaitBar,
	Row,
	shortcutKeys,
	SubagentStrip,
} from "@/kit";

import {
	type ChatCommand,
	type ChatConnection,
	connectChat,
	type ChatSocket,
} from "../lib/chat-socket";
import { threadFacts } from "../lib/thread-facts";
import { contextUsage } from "../lib/context-split";
import {
	applyEvent,
	emptyTranscript,
	pendingApprovals,
	pendingQuestions,
	replay,
	runningSubagents,
	type Transcript,
} from "../lib/transcript";
import { chatService, chatSocketUrl } from "../services/chat.service";
import { accountsStore } from "../stores/accounts";
import { threadsStore } from "../stores/threads";
import type {
	ChatEvent,
	ChatProvider,
	ChatSession,
	Crew,
	FileDiff,
	WaitingApproval,
} from "../types/chat.types";

import { mergeModels } from "../lib/choices";
import { addBoardTask, runSlashCommand } from "../lib/run-slash-command";
import { agentCommands, availableCommands, type SlashCommand } from "../lib/slash-commands";

import { Composer } from "./composer";
import { DeskChangedFiles } from "./desk-thread";
import { CrewSettingsDialog } from "./crew-settings";
import { ThreadSetting } from "./thread-setting";
import { ThreadAttempt, useThreadAttempt } from "./thread-attempt";
import { PhoneThreadHeader } from "./phone-thread-header";
import { projectThreadsPath } from "./phone-thread-list";
import { GitControl } from "./git-control";
import { ModelPicker, ModePicker } from "./pickers";
import { ThreadDetails, ThreadDetailsButton, type ThreadDetailsData } from "./thread-details";
import { planLimits, resetsText } from "./usage-rings";
import {
	ApprovalCard,
	type ThreadPeople,
	TranscriptView,
	type UserPrompt,
} from "./transcript-view";

/** How often an open crew's members are read again. */
const CREW_POLL_MS = 5_000;

/** How long, and how many, sent messages are kept to send again after a reconnect. */
const RESEND_MS = 2 * 60_000;
const RESEND_MAX = 10;

/** A name for one send, unique enough for the runner to tell a retry from a new message. */
function requestId(): string {
	return typeof crypto.randomUUID === "function"
		? crypto.randomUUID()
		: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** A first message typed on the new-chat screen, sent as soon as the session's socket is up. */
const firstMessages = new Map<string, { text: string; attachments: string[] }>();

export function queueFirstMessage(
	sessionId: string,
	text: string,
	attachments: string[] = [],
): void {
	firstMessages.set(sessionId, { text, attachments });
}

/** One conversation: its live transcript and the composer under it. */
export function Conversation(props: {
	id: string;
	/** The URL's project before the thread session has loaded. */
	projectHint?: string | null;
	/** The machine the chat runs on (`placementsStore`); empty for this one. */
	scope: string;
	providers: ChatProvider[];
	onSession: (session: ChatSession) => void;
	/** Drawn inside another thread's workspace (a side chat): the conversation alone, no chrome. */
	embedded?: boolean;
}): JSX.Element {
	const embedded = untrack(() => props.embedded === true);
	const [inspectorOpen, setInspectorOpen] = createSignal(false);
	const inspectorId = `thread-inspector-${createUniqueId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
	let inspectorToggle: HTMLButtonElement | undefined;
	let frame: HTMLDivElement | undefined;
	const auth = useAuth();
	const workspaces = useWorkspaces();
	const shell = useShell();
	const workspace = useWorkspace();
	const [transcript, setTranscript] = createSignal<Transcript>(emptyTranscript());
	const [session, setSession] = createSignal<ChatSession | null>(null);
	const threadProject = () => session()?.project ?? props.projectHint ?? null;
	const projectName = () =>
		workspace.projects().find((project) => project.slug === threadProject())?.name ??
		threadProject();
	const evidence = useThreadAttempt({
		get token() {
			return auth.token();
		},
		get scope() {
			return props.scope;
		},
		get workspaceId() {
			return workspaces.current()?.id ?? null;
		},
		get project() {
			return embedded ? null : (session()?.project ?? null);
		},
		get sessionId() {
			return props.id;
		},
	});
	const [running, setRunning] = createSignal(false);
	// The sidebar and tabs show this thread working the moment its turn starts, not at the next poll.
	createEffect(
		() => [running(), session()?.project] as const,
		([value, project]) => {
			if (project) threadsStore.markRunning(props.id, project, value);
		},
	);
	// A turn that ends has used some of the plan: the composer's usage panel shows it at once,
	// not at the sidebar's next poll.
	let wasRunning = false;
	createEffect(running, (value) => {
		const token = auth.token();
		if (wasRunning && !value && token)
			void accountsStore
				.load(
					token,
					untrack(() => props.scope),
				)
				.catch(() => undefined);
		wasRunning = value;
	});
	const [connection, setConnection] = createSignal<ChatConnection>("connecting");
	const [error, setError] = createSignal<string | null>(null);
	const [restartNotice, setRestartNotice] = createSignal<string | null>(null);
	// Opening a thread brings its latest messages; earlier ones load a page at a time on scrolling
	// up. `earlier` is where the next page ends, null once the start of the thread is here.
	let earlier: number | null = null;
	const [hasEarlier, setHasEarlier] = createSignal(false);
	const [loadingEarlier, setLoadingEarlier] = createSignal(false);
	// Messages that arrived from earlier pages: not new ones, so they must not jump to the end.
	const [olderMessages, setOlderMessages] = createSignal(0);
	const setEarlier = (value: number | null) => {
		earlier = value;
		setHasEarlier(value !== null);
	};
	let loadEarlier = async (): Promise<void> => {};
	let lastStartedAt = untrack(runnerStartedAt);
	let socket: ChatSocket | undefined;
	let scroller: HTMLDivElement | undefined;
	let modelPicker: PopoverControl | undefined;
	let modePicker: PopoverControl | undefined;
	// Follow new output only while the reader is at the bottom; scrolling up to read stops it.
	let pinned = true;
	const [isPinned, setIsPinned] = createSignal(true);
	const setPinned = (value: boolean) => {
		pinned = value;
		setIsPinned(value);
	};

	const provider = () => props.providers.find((item) => item.id === session()?.provider);
	// Where the thread works: the thread list's copy is kept current (a worktree removed from
	// its menu), the one this screen opened with is not.
	const place = () => {
		const current = session();
		if (!current) return null;
		return threadsStore.threads(current.project).find((item) => item.id === current.id) ?? current;
	};
	// The agent's catalog (exact names, effort levels), plus anything it reported live.
	const models = () => mergeModels(provider()?.models ?? [], transcript().models);
	const modes = () => (transcript().modes.length ? transcript().modes : (provider()?.modes ?? []));
	const model = () => transcript().model ?? session()?.model ?? models()[0]?.id ?? "";
	const mode = () => transcript().mode ?? session()?.mode ?? modes()[0]?.id ?? "";
	const currentModel = () => models().find((item) => item.id === model());
	// Live levels from the agent (ACP) win; otherwise the catalog's levels for this model.
	// How full the context is: the agent's count, or the thread's text sized when it gives none.
	const context = createMemo(() =>
		contextUsage(
			transcript().blocks,
			transcript().usage?.contextUsed,
			(transcript().usage?.inputTokens ?? 0) + (transcript().usage?.outputTokens ?? 0),
		),
	);
	/** How full the context is, and the plan's limits: on the composer's shelf, or the header. */
	const contextMeter = (joined = false) => (
		<ContextMeter
			joined={joined}
			used={context().used || undefined}
			estimated={context().estimated}
			total={transcript().usage?.contextWindow ?? currentModel()?.contextWindow}
			model={modelName()}
			parts={context().parts}
			limits={planLimits(session()?.provider ?? "", props.scope, session()?.account ?? null, now())}
			agentName={provider()?.name}
			agentMark={<AgentLogo id={session()?.provider ?? ""} name={provider()?.name ?? ""} />}
			account={
				accountsStore.label(props.scope, session()?.account ?? null) ??
				provider()?.setup?.account ??
				undefined
			}
			carryOn={
				transcript().limitWait
					? `Grid carries this thread on when the limit resets, ${resetsText(transcript().limitWait ?? "", now())}.`
					: null
			}
			thread={{
				input: transcript().usage?.inputTokens,
				output: transcript().usage?.outputTokens,
				cost: transcript().usage?.costUsd,
			}}
			onCompact={compactCommand() ? compactNow : undefined}
			compactBlocked={running() ? "Compacting waits until the agent finishes this turn." : null}
		/>
	);
	const efforts = () => transcript().efforts ?? currentModel()?.efforts ?? [];
	const effort = () =>
		transcript().effort ?? session()?.effort ?? currentModel()?.defaultEffort ?? null;

	function chooseModel(next: string): void {
		const levels = models().find((item) => item.id === next)?.efforts ?? [];
		const keep = levels.some((level) => level.id === effort());
		const nextEffort =
			levels.length && !keep ? models().find((item) => item.id === next)?.defaultEffort : undefined;
		setTranscript((curr) => ({
			...curr,
			model: next,
			...(nextEffort !== undefined ? { effort: nextEffort } : {}),
		}));
		socket?.send({ t: "configure", model: next, ...(nextEffort ? { effort: nextEffort } : {}) });
	}

	// "Add as note": the message goes to the project's notes, marked with the agent and chat.
	const navigate = useNavigate();
	async function saveNote(text: string): Promise<void> {
		const token = auth.token();
		const current = session();
		if (!token || !current) {
			notify({
				title: token ? "Open a thread to add notes" : "Sign in to add notes",
				tone: "danger",
			});
			return;
		}
		const agent = provider()?.name;
		try {
			const note = await notesStore.add(token, current.project, {
				body: text,
				source: agent ? `${agent} in ${current.title}` : current.title,
				threadId: current.id,
			});
			notify({
				title: "Added to notes",
				tone: "success",
				action: { label: "Open", run: () => navigate(`/notes/${current.project}/${note.id}`) },
			});
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not add the note",
				tone: "danger",
			});
		}
	}

	// Slash commands: which apply here, what each one does, and what the agent itself offers.
	// An agent that has not said, or does not have any, adds nothing.
	const commands = () =>
		availableCommands(
			{
				running: running(),
				models: models().length > 0,
				modes: modes().length > 0,
				efforts: efforts().length > 0,
				project: Boolean(session()?.project),
				split: Boolean(session()),
			},
			agentCommands(transcript().commands, {
				id: session()?.provider ?? "",
				name: provider()?.name ?? session()?.provider ?? "",
			}),
		);

	function runCommand(command: SlashCommand, argument: string): boolean {
		const slug = session()?.project;
		return runSlashCommand(command, argument, {
			running: running(),
			// Always offered here: before the thread has loaded there is no project to open one in.
			newThread: () =>
				slug
					? navigate(`/chat/${slug}`)
					: notify({ title: "This thread is still loading", tone: "danger" }),
			openModel: modelPicker?.open,
			openMode: modePicker?.open,
			efforts: efforts(),
			setEffort:
				socket && connection() === "open"
					? (id) => socket?.send({ t: "configure", effort: id })
					: undefined,
			stop: () => socket?.send({ t: "cancel" }),
			addTask: slug
				? (title) => void addBoardTask({ token: auth.token(), project: slug, title, workspace })
				: undefined,
			addNote: slug ? (text) => void saveNote(text) : undefined,
			openSplit: () =>
				layoutsStore.update(props.id, (layout) => openTab(layout, { kind: "terminal" })),
			fork: (worktree) => void fork(undefined, worktree),
			side: (agent) => {
				const named = agent.trim() ? agentNamed(agent) : undefined;
				if (agent.trim() && !named) return false;
				void openSide(named?.id);
				return true;
			},
			handoff: (agent, newThread) => {
				const named = agentNamed(agent);
				if (!named) return false;
				void handoff(named.id, newThread);
				return true;
			},
			goal: (input) => void changeGoal(input),
			ask: (text) =>
				void send(text, [], running()).catch((cause) =>
					setError(cause instanceof Error ? cause.message : "Could not send message"),
				),
		});
	}

	/** Set, pause, resume or clear the thread's goal; `show` says what it is. */
	async function changeGoal(
		input: { objective: string } | { action: "pause" | "resume" | "clear" | "show" },
	): Promise<void> {
		const token = auth.token();
		if (!token) return;
		if ("action" in input && input.action === "show") {
			const goal = transcript().goal;
			notify({
				title: goal
					? `Goal (${goal.status}, ${goal.turns}/${goal.maxTurns} turns): ${goal.objective}`
					: "This thread has no goal. Set one with /goal and what done means",
			});
			return;
		}
		try {
			await chatService.setGoal(
				token,
				props.id,
				"objective" in input ? input : { action: input.action as "pause" | "resume" | "clear" },
				props.scope,
			);
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not change the goal",
				tone: "danger",
			});
		}
	}

	async function resolveGuestRequest(requestId: string, action: "send" | "dismiss"): Promise<void> {
		const token = auth.token();
		if (!token) return;
		try {
			await chatService.resolveGuestRequest(token, props.id, requestId, action, props.scope);
		} catch (cause) {
			notify({ title: cause instanceof Error ? cause.message : "Not done", tone: "danger" });
		}
	}

	async function cancelLimitWait(): Promise<void> {
		const token = auth.token();
		if (!token) return;
		try {
			await chatService.cancelLimitWait(token, props.id, props.scope);
		} catch (cause) {
			notify({ title: cause instanceof Error ? cause.message : "Not cancelled", tone: "danger" });
		}
	}

	function handleRegenerate(prompt: UserPrompt): void {
		if (running()) return;
		void send(prompt.text, [], false, prompt.attachments).catch((cause) =>
			setError(cause instanceof Error ? cause.message : "Could not send message"),
		);
	}

	function scrollToEnd(): void {
		requestAnimationFrame(() => {
			if (scroller && pinned) scroller.scrollTop = scroller.scrollHeight;
		});
	}

	onSettled(() => {
		const link = quietReconnects<ChatConnection>(setConnection);
		let attachedBefore = false;
		let disposed = false;
		let live: ChatSocket | null = null;
		let stopResume = () => {};
		// The events this transcript is built from, kept on the device with where this device got
		// to: the chat shows at once next time, and the runner sends only what is new.
		let log: ChatEvent[] = [];
		const cacheKey = `chat:${props.id}`;
		const saver = saveSoon(cacheKey, () => ({
			events: log,
			cursor: live?.cursor() ?? null,
			earlier,
		}));

		loadEarlier = async () => {
			const token = auth.token();
			const before = earlier;
			if (!token || before === null || untrack(loadingEarlier)) return;
			setLoadingEarlier(true);
			try {
				const page = await chatService.earlierEvents(
					token,
					props.id,
					before,
					untrack(() => props.scope),
				);
				if (disposed || earlier !== before) return;
				// Kept in place: what the reader was looking at stays put as the page goes in above.
				const fromBottom = scroller ? scroller.scrollHeight - scroller.scrollTop : 0;
				log = [...page.events, ...log];
				setOlderMessages(
					(count) => count + page.events.filter((event) => event.type === "user").length,
				);
				setTranscript((current) => ({
					...replay(log),
					commands: current.commands,
					queue: current.queue,
				}));
				setEarlier(page.earlier);
				saver.schedule();
				// Drawn now rather than next frame, so the page never shows jumped for a frame.
				flush();
				if (scroller) scroller.scrollTop = scroller.scrollHeight - fromBottom;
			} catch (cause) {
				setError(cause instanceof Error ? cause.message : "Could not load earlier messages");
			} finally {
				setLoadingEarlier(false);
			}
		};

		const connect = (cursor: { epoch: string; next: number } | null) => {
			const chat = connectChat({
				cursor,
				url: chatSocketUrl(untrack(() => props.scope)),
				// One connection per machine, shared with every other open chat and terminal on it.
				createSocket: (url) =>
					linkFor(
						untrack(() => props.scope),
						auth.token,
					).socket("chat", url) as unknown as WebSocket,
				id: props.id,
				token: auth.token,
				renew: auth.renew,
				onReady: (ready) => {
					setSession(ready.session);
					props.onSession(ready.session);
					// Caught up: add what was missed to the transcript as it is, so nothing redraws.
					if (ready.missed) {
						const missed = ready.missed;
						log = [...log, ...missed];
						setTranscript((current) => missed.reduce(applyEvent, current));
					} else {
						log = [...ready.history];
						setEarlier(ready.earlier);
						setOlderMessages(0);
						// The list arrived with this attach, before `ready`; the rebuild is the
						// conversation, so it must not take the list with it.
						setTranscript((current) => ({
							...replay(ready.history),
							commands: current.commands,
							queue: current.queue,
						}));
					}
					saver.schedule();
					const currentStartedAt = runnerStartedAt();
					// A restart seen between two attaches of this conversation means the turn that
					// was running is not the one that is. This is scoped to the view on purpose: the
					// runner's own answer is the truth about what is running now, and it is right
					// whether or not the runner restarted. Trusting anything else here reported a
					// live turn as dead, which stopped the clock and let a second prompt be sent into
					// a turn already in progress.
					const restarted =
						lastStartedAt !== null &&
						currentStartedAt !== null &&
						currentStartedAt !== lastStartedAt;
					lastStartedAt = currentStartedAt;

					if (running() && !ready.running) {
						setRestartNotice(
							restarted
								? "The runner restarted; send again to continue"
								: "That turn has finished; send again to continue",
						);
						setRunning(false);
					} else {
						setRunning(ready.running);
					}
					// Messages sent just before the link dropped may not have arrived: they go again,
					// and the runner takes each request id once, so none is sent twice.
					if (attachedBefore) resendRecent();
					// Opening a chat lands on its latest message; coming back to it keeps your place.
					if (!attachedBefore) setPinned(true);
					attachedBefore = true;
					scrollToEnd();
					const first = firstMessages.get(props.id);
					if (first && !ready.missed && ready.history.length === 0) {
						firstMessages.delete(props.id);
						sendPrompt({ t: "prompt", ...first });
					}
				},
				onEvent: (event) => {
					// The agent's command list is not conversation: it comes again on every attach,
					// so it is not worth keeping with the log.
					// Nor is the queue: the runner sends what waits on every attach and change.
					if (event.type === "commands" || event.type === "queue") {
						setTranscript((current) => applyEvent(current, event));
						return;
					}
					log.push(event);
					saver.schedule();
					setTranscript((current) => applyEvent(current, event));
					// The runner titles a chat from its first message; show that title at once.
					const current = session();
					if (event.type === "user" && current?.title === "New chat") {
						const title = event.text || event.attachments?.[0]?.name || "Chat";
						const titled = { ...current, title: title.replace(/\s+/g, " ").slice(0, 60) };
						setSession(titled);
						props.onSession(titled);
					}
					if (event.type === "turn_start") {
						setRestartNotice(null);
						setRunning(true);
					}
					if (event.type === "turn_end") setRunning(false);
					// The thread is another agent's now: its picker, its models, its name.
					if (event.type === "handoff") {
						const moved = session();
						if (moved) {
							const next = { ...moved, provider: event.to.provider, model: event.to.model ?? null };
							setSession(next);
							props.onSession(next);
						}
					}
					// The agent opened a page: show the thread's browser beside it, where it can be watched.
					if (event.type === "browser" && !embedded)
						layoutsStore.update(props.id, (layout) =>
							layout.panes.some((pane) => pane.tabs.some((tab) => tab.kind === "browser"))
								? layout
								: openTab(layout, { kind: "browser" }),
						);
					// A crew's report means its members moved: read them again.
					if (event.type === "user" && event.text.startsWith("[Crew report]")) void loadCrew();
					scrollToEnd();
				},
				onRunning: setRunning,
				onConnection: link.set,
				visible: () => document.visibilityState === "visible",
				onError: setError,
			});
			live = chat;
			socket = chat;
			stopResume = onAppResume(chat.reconnectNow);
		};

		// What this device kept first, then the live link from where it got to.
		void localStore
			.get<{
				events: ChatEvent[];
				cursor: { epoch: string; next: number } | null;
				earlier?: number | null;
			}>(cacheKey)
			.then((kept) => {
				if (disposed) return;
				if (kept?.events?.length) {
					log = kept.events;
					// Kept before threads opened in pages, the log is the whole thread.
					setEarlier(kept.earlier ?? null);
					setTranscript(replay(log));
					setPinned(true);
					scrollToEnd();
				}
				// Opening the app: connect once the session is confirmed (signed out, not at all).
				void auth.waitForToken().then((token) => {
					if (token && !disposed) connect(kept?.cursor ?? null);
				});
			});

		// Out of sight, a finished turn or a waiting approval becomes a notification instead; and
		// the transcript is saved now, in case the phone closes the app while it is hidden.
		const reportVisibility = () => {
			const visible = document.visibilityState === "visible";
			live?.setVisible(visible);
			if (!visible) saver.flush();
		};
		document.addEventListener("visibilitychange", reportVisibility);
		return () => {
			disposed = true;
			saver.flush();
			stopResume();
			document.removeEventListener("visibilitychange", reportVisibility);
			link.cancel();
			live?.close();
		};
	});

	// A new user message always brings the view back to the bottom.
	createEffect(
		() => transcript().blocks.filter((block) => block.kind === "user").length - olderMessages(),
		() => {
			setPinned(true);
			scrollToEnd();
		},
	);

	/**
	 * Messages sent lately, each with a request id. They are sent again whenever the socket
	 * attaches anew, since one sent as the link dropped may never have arrived; the runner takes
	 * a request id once, so one that did arrive is not sent twice.
	 */
	let recentSends: { at: number; command: Extract<ChatCommand, { t: "prompt" }> }[] = [];

	function sendPrompt(command: Omit<Extract<ChatCommand, { t: "prompt" }>, "requestId">): boolean {
		const named = { ...command, requestId: requestId() };
		if (!socket?.send(named)) return false;
		recentSends = [
			...recentSends.filter((sent) => Date.now() - sent.at < RESEND_MS),
			{ at: Date.now(), command: named },
		].slice(-RESEND_MAX);
		return true;
	}

	function resendRecent(): void {
		recentSends = recentSends.filter((sent) => Date.now() - sent.at < RESEND_MS);
		for (const sent of recentSends) socket?.send(sent.command);
	}

	/** Whether the thread is connected, waiting up to `ms` while it is still connecting. */
	async function connected(ms = 5_000): Promise<boolean> {
		const until = Date.now() + ms;
		for (;;) {
			const state = untrack(connection);
			if (state === "open" && auth.token()) return true;
			if (state === "gone" || state === "signed-out" || Date.now() >= until) return false;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	}

	/**
	 * Sends a message with new files and, for Regenerate, files the thread already holds. While
	 * the agent works it waits in the queue, or with `steer` goes into the turn going on.
	 */
	async function send(
		text: string,
		files: File[] = [],
		steer = false,
		existing: string[] = [],
	): Promise<boolean> {
		// A message sent the moment the thread opens waits for its connection rather than being
		// refused: the link to the runner is usually a few milliseconds away.
		if (!(await connected())) {
			setError("Not connected to the runner right now — your message is still in the box.");
			return false;
		}
		const token = auth.token();
		if (!token) return false;
		const attachments = await chatService.upload(token, props.id, files, props.scope);
		setError(null);
		setRestartNotice(null);
		const ids = [...existing, ...attachments.map((item) => item.id)];
		if (
			!sendPrompt({
				t: "prompt",
				text,
				attachments: ids,
				...(steer ? { delivery: "steer" as const } : {}),
			})
		) {
			setError("Not connected to the runner right now — your message is still in the box.");
			return false;
		}
		return true;
	}

	const facts = createMemo(() => threadFacts(transcript().blocks));
	// What the agent is waiting on, docked over the composer where the answer is given.
	const waitingOn = createMemo(() => pendingApprovals(transcript()));
	const asking = createMemo(() => pendingQuestions(transcript()));
	const subagents = createMemo(() => runningSubagents(transcript()));

	/** Bring a subagent's card into view, from its chip above the composer. */
	function openSubagent(id: string): void {
		const card = scroller?.querySelector<HTMLElement>(`[data-subagent="${CSS.escape(id)}"]`);
		if (!card) return;
		setPinned(false);
		card.scrollIntoView({ behavior: "smooth", block: "center" });
		if (card instanceof HTMLDetailsElement) card.open = true;
	}

	// Undo asks first: it puts files back, which may throw away edits made since.
	const [undoTurn, setUndoTurn] = createSignal<number | null>(null);
	const [undoing, setUndoing] = createSignal(false);
	async function undo(turn: number): Promise<void> {
		const token = auth.token();
		if (!token) return;
		setUndoing(true);
		try {
			await chatService.restoreCheckpoint(token, props.id, turn, props.scope);
			setUndoTurn(null);
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not undo that turn",
				tone: "danger",
			});
		} finally {
			setUndoing(false);
		}
	}

	// The agents this thread can be handed to: installed and not turned off.
	const agents = () =>
		props.providers.filter((item) => item.available && item.settings?.enabled !== false);
	/** An agent named the way a person types it: its id or its name, any case. */
	const agentNamed = (text: string) => {
		const wanted = text.trim().toLowerCase();
		return agents().find(
			(item) => item.id.toLowerCase() === wanted || item.name.toLowerCase() === wanted,
		);
	};

	/** Bring this fork's work back into the thread it was forked from. */
	async function mergeBack(): Promise<void> {
		const token = auth.token();
		if (!token) return;
		try {
			const { into, turns } = await chatService.mergeBack(token, props.id, props.scope);
			notify({
				title: `${turns === 1 ? "1 turn" : `${turns} turns`} brought back into ${into.title}`,
				tone: "success",
			});
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not bring the fork's work back",
				tone: "danger",
			});
		}
	}

	/** Hand this thread to another agent: here, or in a new thread that then opens. */
	async function handoff(providerId: string, newThread = false): Promise<void> {
		const token = auth.token();
		const current = session();
		if (!token || !current) return;
		if (running()) {
			notify({
				title: "Wait for this turn to finish, or stop it, before handing off",
				tone: "danger",
			});
			return;
		}
		const name = props.providers.find((item) => item.id === providerId)?.name ?? providerId;
		try {
			const moved = await chatService.handoff(
				token,
				props.id,
				{ provider: providerId, newThread },
				props.scope,
			);
			if (newThread) {
				threadsStore.upsert(moved);
				navigate(`/chat/${encodeURIComponent(moved.project)}/${encodeURIComponent(moved.id)}`);
				return;
			}
			setSession(moved);
			props.onSession(moved);
			notify({ title: `${name} carries on this thread`, tone: "success" });
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not hand off",
				tone: "danger",
			});
		}
	}

	useCommand("browser.toggle", () => {
		if (embedded) return false;
		layoutsStore.update(props.id, (layout) => toggleTab(layout, { kind: "browser" }));
	});
	useCommand("chat.side", () => {
		if (embedded) return false;
		void openSide();
	});

	/** Open a side chat beside this thread, in the workspace, optionally with another agent. */
	async function openSide(providerId?: string): Promise<void> {
		const token = auth.token();
		if (!token || !session()) return;
		try {
			const side = await chatService.side(
				token,
				props.id,
				providerId ? { provider: providerId } : {},
				props.scope,
			);
			layoutsStore.update(props.id, (layout) =>
				openTab(layout, { kind: "chat", id: side.id, title: side.title }),
			);
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not open a side chat",
				tone: "danger",
			});
		}
	}

	// A crew's coordinator: its members, and their approvals, kept fresh while it is open.
	const [crew, setCrew] = createSignal<Crew | null>(null);
	const [memberApprovals, setMemberApprovals] = createSignal<WaitingApproval[]>([]);
	const [crewSettings, setCrewSettings] = createSignal(false);
	async function loadCrew(): Promise<void> {
		const token = auth.token();
		if (!token || embedded) return;
		try {
			const found = await chatService.crew(token, props.id, props.scope);
			setCrew(found);
			if (!found) return;
			const members = new Set(found.workers.map((item) => item.sessionId).filter(Boolean));
			const waiting = await chatService.waiting(token, props.scope);
			setMemberApprovals(waiting.filter((item) => members.has(item.sessionId)));
		} catch (cause) {
			console.warn("[chat] could not read the crew:", cause);
		}
	}
	onSettled(() => {
		void loadCrew();
		const timer = setInterval(() => {
			if (crew() && document.visibilityState === "visible") void loadCrew();
		}, CREW_POLL_MS);
		return () => clearInterval(timer);
	});
	async function crewAction(run: (token: string, crew: Crew) => Promise<unknown>): Promise<void> {
		const token = auth.token();
		const current = crew();
		if (!token || !current) return;
		try {
			await run(token, current);
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "The crew could not do that",
				tone: "danger",
			});
		}
		await loadCrew();
	}

	/** A new thread from this one, up to message `at` (the whole thread when unset), then open it. */
	async function fork(at?: string, worktree = false): Promise<void> {
		const token = auth.token();
		const current = session();
		if (!token || !current) return;
		try {
			const forked = await chatService.fork(
				token,
				props.id,
				{ ...(at ? { at } : {}), worktree },
				props.scope,
			);
			threadsStore.upsert(forked);
			navigate(`/chat/${encodeURIComponent(forked.project)}/${encodeURIComponent(forked.id)}`);
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "Could not fork this thread",
				tone: "danger",
			});
		}
	}
	const subtitle = () =>
		[
			facts().files.length
				? `${facts().files.length} file${facts().files.length === 1 ? "" : "s"} changed`
				: null,
			facts().waiting ? "Needs approval" : running() ? "Working" : null,
		]
			.filter(Boolean)
			.join(" · ");
	const modelName = () => currentModel()?.name ?? (model() || undefined);
	// The agent's own compact command, when it has one (Claude Code's /compact): the composer's
	// usage panel offers it, sent as a visible turn as idle compaction sends it.
	const compactCommand = () =>
		commands().find((command) => command.kind === "agent" && command.id.endsWith(":compact"));
	function compactNow(): void {
		const command = compactCommand();
		if (!command) return;
		void send(`/${command.name}`).catch((cause) =>
			setError(cause instanceof Error ? cause.message : "Could not compact"),
		);
	}
	const machine = () => {
		const name = placementsStore.labelOf(placementsStore.environmentOf(session()?.project));
		// Its agent runs in a container there, seeing only the thread's folder.
		return session()?.sandbox ? `${name}, in a sandbox` : name;
	};
	const status = () =>
		facts().waiting ? (
			<Badge tone="warning" dot>
				Needs approval
			</Badge>
		) : running() ? (
			<Badge tone="accent" dot>
				Working
			</Badge>
		) : facts().failed ? (
			<Badge tone="danger" dot>
				Failed
			</Badge>
		) : undefined;
	const people = (): ThreadPeople | undefined => {
		const current = session();
		if (!current) return undefined;
		return {
			agentId: current.provider,
			agentName: provider()?.name ?? current.provider,
			model: modelName(),
			profile: embedded ? undefined : current.role?.name,
			projectLabel: embedded ? undefined : (projectName() ?? undefined),
			you: auth.user()?.username ?? "You",
		};
	};

	/** The agent's edits to one file, in the order it made them, for a file tab in the workspace. */
	const diffsFor = (path: string): FileDiff[] =>
		transcript().blocks.flatMap((block) =>
			block.kind === "tool" ? (block.diffs ?? []).filter((diff) => diff.path === path) : [],
		);
	const [requestedFileView, setRequestedFileView] =
		createSignal<WorkspaceProps["requestedFileView"]>(undefined);
	/** What the thread's workspace needs; null until the thread is known. */
	const workspaceProps = (): WorkspaceProps | null => {
		const current = place();
		if (!current) return null;
		return {
			place: {
				thread: props.id,
				cwd: current.cwd,
				environment: placementsStore.environmentOf(current.project) ?? undefined,
			},
			project: current.project,
			folder: workspace.folders()[current.project],
			files: facts().files,
			get requestedFileView() {
				return requestedFileView();
			},
			diffsFor,
			renderChat: (id) => (
				<Conversation
					id={id}
					scope={props.scope}
					providers={props.providers}
					onSession={() => undefined}
					embedded
				/>
			),
			onSideChat: () => void openSide(),
		};
	};
	function openChangedFile(path: string, view: "file" | "changes" = "file"): void {
		if (!workspaceProps()) return;
		setRequestedFileView({ path, view });
		const file = { kind: "file", path } as const;
		layoutsStore.update(props.id, (layout) => openTab(layout, file));
		requestAnimationFrame(() => {
			// When both a preview and a file pane are open, focus the exact file rather
			// than whichever active tab happens to come first in the document.
			frame
				?.querySelector<HTMLElement>(
					`.tool-pane [data-workspace-tab="${CSS.escape(tabId(file))}"][aria-selected="true"]`,
				)
				?.focus();
		});
	}
	const split = () => layoutsStore.of(props.id).mode !== "focus";

	/** What the thread's details card says; null until the thread is known. */
	const details = (): ThreadDetailsData | null => {
		const current = session();
		if (!current) return null;
		const forked = transcript().blocks.find((block) => block.kind === "forked");
		return {
			agent: {
				id: current.provider,
				name: people()?.agentName ?? current.provider,
				model: modelName() || undefined,
			},
			role: current.role ? { name: current.role.name, icon: current.role.icon ?? "code" } : null,
			started: current.delegatedBy
				? `Started by another thread's agent ${relativeTime(current.createdAt)}`
				: `Started ${relativeTime(current.createdAt)}`,
			machine: machine(),
			folder: place()?.cwd,
			branch: place()?.worktree?.branch,
			workedMs: facts().workedMs,
			files: facts().files,
			added: facts().added,
			removed: facts().removed,
			usage: transcript().usage ?? undefined,
			forkedFrom:
				forked?.kind === "forked"
					? {
							title: forked.from.title,
							href: `/chat/${encodeURIComponent(current.project)}/${encodeURIComponent(forked.from.id)}`,
						}
					: null,
		};
	};

	const started = () => {
		const iso = session()?.createdAt;
		if (!iso) return null;
		const then = new Date(iso);
		if (Number.isNaN(then.valueOf())) return null;
		const sameDay = then.toDateString() === new Date().toDateString();
		const time = then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
		const day = sameDay
			? "Today"
			: then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
		return { iso, label: day + " " + time };
	};
	const threadColumn = (): JSX.Element => (
		<div
			data-thread-document
			data-grid2-project-thread={embedded ? undefined : ""}
			class="flex min-h-0 min-w-0 flex-1 flex-col"
		>
			<Show when={!embedded && subtitle()}>
				<ShellSlot name="subtitle">{subtitle()}</ShellSlot>
			</Show>
			<Show
				when={
					connection() === "reconnecting" ||
					connection() === "gone" ||
					connection() === "signed-out"
				}
			>
				<Banner tone="quiet">
					{connection() === "reconnecting"
						? "Connection lost — reconnecting…"
						: connection() === "gone"
							? "This chat no longer exists."
							: "Your session ended. Sign in again."}
				</Banner>
			</Show>
			<div class="relative flex min-h-0 flex-1 flex-col">
				<div
					ref={(el) => {
						scroller = el;
					}}
					onScroll={(event) => {
						const el = event.currentTarget;
						setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
						if (el.scrollTop < 400 && hasEarlier()) void loadEarlier();
					}}
					class="grid2-conversation-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-gutter lg:py-6"
				>
					<div class="thread-reading-column mx-auto flex w-full max-w-160 flex-col gap-6">
						<Show when={!embedded && !shell.desktop() && threadProject()}>
							{(project) => (
								<nav class="grid2-phone-thread-path" aria-label="Thread context">
									<a class="focus-ring" href={workspaceHref(projectThreadsPath(project()))}>
										{projectName()}
									</a>
									<Show when={evidence.attempt()} keyed>
										{(item) => (
											<>
												<span aria-hidden="true">/</span>
												<a
													class="focus-ring"
													href={workspaceHref(
														"/board/" + encodeURIComponent(project()) + "/tasks/" + item.taskNumber,
													)}
												>
													{item.taskKey}
												</a>
											</>
										)}
									</Show>
								</nav>
							)}
						</Show>
						<Show when={embedded ? null : session()}>
							{(current) => (
								<div class="thread-document-heading hidden md:block">
									<div class="desk-document-top">
										<p class="thread-context-caption hidden lg:block">
											{workspace.projects().find((p) => p.slug === current().project)?.name ??
												current().project}
											<span aria-hidden="true"> / </span>Thread
										</p>
										<Show when={shell.desktop() && facts().files.length > 0 && place()}>
											<DeskChangedFiles
												files={facts().files}
												onOpen={(path) => openChangedFile(path, "changes")}
											/>
										</Show>
									</div>
									<ThreadHeader title={current().title} status={status()} />
									<Show when={shell.desktop() && started()}>
										{(value) => (
											<time class="grid2-thread-started" datetime={value().iso}>
												{value().label}
											</time>
										)}
									</Show>
								</div>
							)}
						</Show>
						<Show when={hasEarlier()}>
							<div class="flex justify-center">
								<Button
									variant="ghost"
									size="sm"
									disabled={loadingEarlier()}
									onClick={() => void loadEarlier()}
								>
									{loadingEarlier() ? "Loading earlier messages…" : "Show earlier messages"}
								</Button>
							</div>
						</Show>
						<TranscriptView
							people={people()}
							loadAttachment={(id, signal) =>
								chatService.attachment(auth.token() ?? "", props.id, id, props.scope, signal)
							}
							blocks={transcript().blocks}
							running={running()}
							onRegenerate={handleRegenerate}
							onNote={(text) => void saveNote(text)}
							onApprove={(id, optionId) => socket?.send({ t: "approve", id, optionId })}
							onUndo={(turn) => setUndoTurn(turn)}
							onFork={(at, worktree) => void fork(at, worktree)}
							onChoose={(message) =>
								void send(message, [], running()).catch((cause) =>
									setError(cause instanceof Error ? cause.message : "Could not send message"),
								)
							}
							agentName={(id) => props.providers.find((item) => item.id === id)?.name ?? id}
							onMergeBack={() => void mergeBack()}
							onOpenThread={(id) => navigate(`/thread/${id}`)}
							forkedHref={(id) => {
								const project = session()?.project;
								return project
									? `/chat/${encodeURIComponent(project)}/${encodeURIComponent(id)}`
									: undefined;
							}}
						/>
						<Show when={!embedded && session()?.project} keyed>
							{(project) => <ThreadAttempt project={project} evidence={evidence} />}
						</Show>
					</div>
				</div>
				<TimelineMinimap scroller={() => scroller} />
				{/* T3 Code's "Scroll to end": a pill centred over the end of the thread. */}
				<Show when={!isPinned()}>
					<div class="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
						<Button
							variant="secondary"
							size="sm"
							icon={<ChevronDownIcon size="sm" />}
							onClick={() => {
								setPinned(true);
								scroller?.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
							}}
							class="pointer-events-auto"
							aria-label="Scroll to latest messages"
						>
							Scroll to end
						</Button>
					</div>
				</Show>
			</div>
			<div class="thread-writing-frame shrink-0 px-3 pt-1 pb-safe sm:px-gutter md:pb-4">
				<div class="mx-auto w-full max-w-160">
					<Show when={error()}>
						{(message) => (
							<div class="mb-2">
								<Alert tone="danger" title={message()} />
							</div>
						)}
					</Show>
					<Show when={restartNotice()}>
						{(notice) => (
							<div class="mb-2">
								<Alert tone="accent" title={notice()} />
							</div>
						)}
					</Show>
					<Show when={!embedded && !shell.desktop() ? workspaceProps() : null}>
						{(workspaceOf) => <DockedWorkspace {...workspaceOf()} />}
					</Show>
					<Show when={crew()}>
						{(current) => (
							<div class="chat-crew-panel mb-2">
								<CrewPanel
									name={current().name}
									parallel={current().parallel}
									paused={current().paused}
									members={current().workers.map((member) => ({
										id: member.id,
										key: member.key,
										title: member.title,
										state: member.state,
										running: member.running,
										waiting: member.waiting,
										href: member.sessionId
											? `/chat/${encodeURIComponent(current().project)}/${encodeURIComponent(member.sessionId)}`
											: undefined,
									}))}
									approvals={
										memberApprovals().length ? (
											<For each={memberApprovals()}>
												{(item) => (
													<ApprovalCard
														approval={{
															kind: "approval",
															key: item.approval.id,
															id: item.approval.id,
															title: `${item.thread}: ${item.approval.title}`,
															detail: item.approval.detail ?? undefined,
															options: item.approval.options,
														}}
														onApprove={(approvalId, optionId) =>
															void crewAction((token) =>
																chatService.answerApproval(
																	token,
																	item.sessionId,
																	approvalId,
																	optionId,
																	props.scope,
																),
															)
														}
													/>
												)}
											</For>
										) : undefined
									}
									onRetry={(worker) =>
										void crewAction((token, current) =>
											chatService.crewWorker(token, current.id, worker, "retry", props.scope),
										)
									}
									onStop={(worker) =>
										void crewAction((token, current) =>
											chatService.crewWorker(token, current.id, worker, "stop", props.scope),
										)
									}
									onPause={(paused) =>
										void crewAction((token, current) =>
											chatService.updateCrew(token, current.id, { paused }, props.scope),
										)
									}
									onSettings={() => setCrewSettings(true)}
								/>
							</div>
						)}
					</Show>
					<Composer
						phone={!shell.desktop()}
						desktopReply={shell.desktop() && !embedded}
						phoneReply={!shell.desktop() && !embedded}
						draftKey={`thread:${props.id}`}
						project={session()?.project}
						placeholder={
							running()
								? shell.desktop()
									? `Queue a follow-up · ${shortcutKeys("Mod Enter").join(" ")} steers`
									: "Queue a follow-up…"
								: shell.desktop() && !embedded
									? "Reply…"
									: !embedded
										? "Ask Grid"
										: "Send a follow-up…"
						}
						running={running()}
						steerRestarts={provider()?.capabilities?.steer !== "native"}
						commands={commands()}
						onCommand={runCommand}
						disabled={connection() === "gone" || connection() === "signed-out"}
						onSend={send}
						onStop={() => socket?.send({ t: "cancel" })}
						banners={
							<>
								<For each={waitingOn()}>
									{(approval) => (
										<ComposerBannerRow drawer label="The agent asks to go ahead">
											<ApprovalCard
												embedded
												approval={approval}
												onApprove={(id, optionId) => socket?.send({ t: "approve", id, optionId })}
											/>
										</ComposerBannerRow>
									)}
								</For>
								<For each={asking()}>
									{(question) => (
										<ComposerBannerRow drawer label="The agent asks">
											<QuestionCard
												embedded
												questions={question.questions}
												onAnswer={(answers) =>
													socket?.send({ t: "answer", id: question.id, answers })
												}
											/>
										</ComposerBannerRow>
									)}
								</For>
								<For each={transcript().guestRequests}>
									{(request) => (
										<ComposerBannerRow drawer label="A guest asks">
											<GuestRequestCard
												embedded
												name={request.name}
												text={request.text}
												onSend={() => void resolveGuestRequest(request.id, "send")}
												onDismiss={() => void resolveGuestRequest(request.id, "dismiss")}
											/>
										</ComposerBannerRow>
									)}
								</For>
								<Show when={transcript().limitWait}>
									{(resetsAt) => (
										<LimitWaitBar resetsAt={resetsAt()} onCancel={() => void cancelLimitWait()} />
									)}
								</Show>
								<Show
									when={(() => {
										const goal = transcript().goal;
										return goal && goal.status !== "cleared"
											? { ...goal, status: goal.status }
											: null;
									})()}
								>
									{(goal) => (
										<GoalBar
											goal={goal() as GoalState}
											onPause={() => void changeGoal({ action: "pause" })}
											onResume={() => void changeGoal({ action: "resume" })}
											onClear={() => void changeGoal({ action: "clear" })}
										/>
									)}
								</Show>
								<Show when={subagents().length > 0}>
									<SubagentStrip
										agents={subagents().map((agent) => ({
											id: agent.id,
											title: agent.title,
											activity: agent.activity,
										}))}
										onOpen={openSubagent}
									/>
								</Show>
								<Show when={transcript().queue.items.length > 0}>
									<QueueList
										items={transcript().queue.items.map((item) => ({
											id: item.id,
											text: item.text,
											files: item.attachments?.length ?? 0,
										}))}
										paused={transcript().queue.paused}
										running={running()}
										steerRestarts={provider()?.capabilities?.steer !== "native"}
										onRemove={(id) => socket?.send({ t: "queue", action: "remove", id })}
										onSendNow={(id) => socket?.send({ t: "queue", action: "steer", id })}
										onResume={() => socket?.send({ t: "queue", action: "resume" })}
										onClear={() => socket?.send({ t: "queue", action: "clear" })}
									/>
								</Show>
							</>
						}
						dock={
							<>
								<Row wrap gap={1.5} class="w-full min-w-0">
									<Show when={!embedded && !shell.desktop()}>
										<ThreadSetting label="Workspace">
											<WorkspaceToggle thread={props.id} />
										</ThreadSetting>
									</Show>
									<Show when={place()}>
										{(current) => (
											<ThreadSetting label="Branch">
												<GitControl
													folder={current().cwd}
													scope={placementsStore.scopeOf(current().project)}
													inWorktree={Boolean(current().worktree)}
												/>
											</ThreadSetting>
										)}
									</Show>
									<Show when={modes().length > 0}>
										<ThreadSetting label="Permissions">
											<ModePicker
												modes={modes()}
												mode={mode()}
												onMode={(next) => socket?.send({ t: "configure", mode: next })}
												control={(control) => {
													modePicker = control;
												}}
											/>
										</ThreadSetting>
									</Show>
									{/* On phones the context sits in the header's pill instead. */}
									<Show when={shell.desktop() || embedded}>
										<span class="ml-auto">{contextMeter()}</span>
									</Show>
								</Row>
							</>
						}
						controls={
							<Show when={models().length > 0}>
								<ModelPicker
									agent={session()?.provider}
									agentName={provider()?.name}
									agents={agents()}
									onAgent={(id) => void handoff(id)}
									models={models()}
									model={model()}
									onModel={chooseModel}
									efforts={efforts()}
									effort={effort()}
									onEffort={(next) => socket?.send({ t: "configure", effort: next })}
									control={(control) => {
										modelPicker = control;
									}}
								/>
							</Show>
						}
					/>
				</div>
			</div>
		</div>
	);
	const column = threadColumn();

	// A side chat inside another thread's workspace: the conversation, and Undo's question.
	if (embedded)
		return (
			<div class="flex min-h-0 flex-1">
				<ConfirmDialog
					open={undoTurn() !== null}
					onClose={() => setUndoTurn(null)}
					onConfirm={() => {
						const turn = undoTurn();
						if (turn !== null) void undo(turn);
					}}
					title="Undo this turn?"
					description="The files this turn changed, and any changed after it, go back to how this turn found them."
					confirm="Undo changes"
					danger
					pending={undoing()}
					stayOpen
				/>
				{column}
			</div>
		);

	return (
		<div
			class="flex min-h-0 min-w-0 flex-1"
			ref={(el) => {
				frame = el;
			}}
		>
			<ConfirmDialog
				open={undoTurn() !== null}
				onClose={() => setUndoTurn(null)}
				onConfirm={() => {
					const turn = undoTurn();
					if (turn !== null) void undo(turn);
				}}
				title="Undo this turn?"
				description="The files this turn changed, and any changed after it, go back to how this turn found them. Your git history and branch stay as they are; what is there now is kept under a hidden git ref."
				confirm="Undo changes"
				danger
				pending={undoing()}
				stayOpen
			/>
			<Show when={crew()}>
				{(current) => (
					<CrewSettingsDialog
						open={crewSettings()}
						crew={current()}
						onClose={() => setCrewSettings(false)}
						onSave={(patch) =>
							crewAction((token, saved) =>
								chatService.updateCrew(token, saved.id, patch, props.scope),
							).then(() => {
								setCrewSettings(false);
							})
						}
					/>
				)}
			</Show>
			<Show when={!shell.desktop() && !embedded}>
				<PhoneThreadHeader
					project={threadProject()}
					session={
						place() ??
						threadsStore.threads(threadProject() ?? "").find((thread) => thread.id === props.id) ??
						null
					}
					tools={(afterClose) => (
						<div class="grid2-phone-conversation-tools">
							<Show when={details()}>
								{(data) => (
									<ThreadDetailsButton
										data={data()}
										onOpenFile={
											workspaceProps()
												? (path) => afterClose(() => openChangedFile(path))
												: undefined
										}
									/>
								)}
							</Show>
							{contextMeter()}
							<a
								class="grid2-phone-thread-new focus-ring"
								href={workspaceHref(
									threadProject()
										? "/chat/" + encodeURIComponent(threadProject() ?? "") + "/new"
										: "/chat",
								)}
							>
								<span>New thread</span>
							</a>
						</div>
					)}
				/>
			</Show>
			<Show when={shell.desktop() && !embedded}>
				<ShellSlot name="actions">
					<Show when={details()}>
						{(data) => (
							<>
								<ThreadDetailsButton
									data={data()}
									onOpenFile={workspaceProps() ? openChangedFile : undefined}
									class={split() ? undefined : "xl:hidden"}
								/>
								<Show when={!split()}>
									<div class="hidden xl:block">
										<Button
											size="sm"
											variant="ghost"
											class="thread-header-action"
											icon={<InfoIcon size="sm" />}
											ref={(el) => {
												inspectorToggle = el;
											}}
											aria-label="Thread details"
											aria-controls={inspectorOpen() ? inspectorId : undefined}
											aria-expanded={inspectorOpen() ? "true" : "false"}
											onClick={() => setInspectorOpen((open) => !open)}
										>
											Details
										</Button>
									</div>
								</Show>
							</>
						)}
					</Show>
					<Show when={workspaceProps()}>
						{/* One button for the split; a side chat is one of the things it offers to open. */}
						<SplitButton thread={props.id} />
					</Show>
				</ShellSlot>
			</Show>
			{/* Render the editor in one stable frame before the machine responds. Moving it
			    from a Show fallback into a fresh frame interrupts the live field's focus
			    and selection, even if its draft text has been restored from storage. */}
			<SplitFrame thread={props.id} workspace={workspaceProps()} wide={shell.desktop()}>
				{column}
			</SplitFrame>
			{/* Open the inspector where there is room; an open tool takes the same space.
			    The thread and its editor stay mounted when inspecting or returning to it. */}
			<Show when={shell.desktop() && !split() && inspectorOpen() && details()}>
				{(data) => (
					<aside
						id={inspectorId}
						aria-label="Thread inspector"
						class="thread-inspector hidden shrink-0 xl:flex"
					>
						<header>
							<h2>Thread details</h2>
							<IconButton
								label="Close thread details"
								size="sm"
								variant="bare"
								onClick={() => {
									setInspectorOpen(false);
									inspectorToggle?.focus();
								}}
							>
								<CloseIcon />
							</IconButton>
						</header>
						<ThreadDetails
							data={data()}
							bare
							onOpenFile={workspaceProps() ? openChangedFile : undefined}
						/>
					</aside>
				)}
			</Show>
		</div>
	);
}

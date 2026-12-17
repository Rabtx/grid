import { dirname, join } from "node:path";

import { RICH_REPLIES_NOTE } from "@grid/visuals";

import { AcpAgentStore } from "./agents/acp-agents";
import { policyOf } from "./agents/policy";
import { addAcpAgent, agentBinary, providerRegistry } from "./agents/registry";
import { agentVersion } from "./agents/versions";
import { KeepAwake, type MachinePrefs, MachinePrefsStore } from "./machine/prefs";
import { GridUpdater } from "./machine/update";
import { Automations } from "./automations/service";
import { AutomationStore } from "./automations/store";
import { WebhookSecrets } from "./automations/webhooks";
import { AuditLog } from "./audit/audit-log";
import { memoryBrief, ProjectMemory } from "./memory/project-memory";
import { memoryTools } from "./memory/tools";
import { PullReviews } from "./github/reviews";
import { runnerFiles, Sandboxes } from "./sandbox/sandbox";
import { RateLog } from "./rate-log";
import { budgetName, Budgets, covers } from "./spend/budgets";
import { SpendLedger, type SpendTags } from "./spend/ledger";
import { withAgentBins } from "./agents/setup";
import {
	createTokenVerifier,
	signedOut,
	type Verify,
	type WorkspaceSettings,
	type Who,
} from "./auth";
import { may } from "./permissions";
import { ChatHub } from "./chat/hub";
import { type ChatSessionRow, ChatStore } from "./chat/store";
import { readConfig } from "./config";
import { RunnerOwner } from "./owner";
import { DiagnosticJournal } from "./diagnostics/journal";
import { installProcessDiagnostics } from "./diagnostics/runtime";
import { isEnvironmentToken, PairingStore } from "./environments/pairing";
import { syncExportRequest } from "./environments/sync-export";
import { checkEnvironmentUrl, EnvironmentStore } from "./environments/registry";
import { type EnvironmentDeps, pairEnvironment } from "./environments/routes";
import { CodespacesLink } from "./github/codespaces";
import { createGh } from "./github/gh";
import { Connectors } from "./connectors/service";
import { ConnectionStore } from "./connectors/store";
import { Vault } from "./connectors/vault";
import { Pulse } from "./pulse/service";
import { PulseStore } from "./pulse/store";
import { type ApiFindings, Search } from "./search/service";
import { ShipGitHub } from "./ship/github";
import { Ship } from "./ship/service";
import { ShipStore } from "./ship/store";
import { Operate } from "./operate/service";
import { OperateStore } from "./operate/store";
import { OperateTelemetry } from "./operate/telemetry";
import { TelemetryStore } from "./operate/telemetry-store";
import { PullRequests } from "./github/pulls";
import { approvalItemId, inboxItem } from "./inbox/attention";
import { type RestoreDeps, restoreMachine, storedMachines } from "./restore";
import { EnvironmentSync } from "./sync/environment-sync";
import { machineRunnerKey } from "./sync/runner-key";
import { MachineAgent } from "./machines/agent";
import { MachineFleet } from "./machines/fleet";
import { authorization } from "./api-auth";
import { boardTools, type BoardApi } from "./chat/board-tools";
import { Browsers } from "./browser/browsers";
import { Accounts } from "./chat/accounts";
import { browserTools } from "./chat/browser-tools";
import { Crews, CrewStore } from "./chat/crews";
import { ThreadTools } from "./chat/thread-tools";
import { Guests } from "./chat/guests";
import { AgentKeyStore, OutsideAgents } from "./chat/outside-agents";
import { AutonomyStore } from "./chat/autonomy-store";
import { Goals } from "./chat/goals";
import { IdleCompaction } from "./chat/idle-compaction";
import { LimitResumes } from "./chat/limit-resume";
import { PullWatches } from "./chat/pull-watch";
import { ThreadSync } from "./sync/thread-sync";
import { GithubInbox } from "./inbox/github";
import { InboxStore } from "./inbox/store";
import { RoleStore } from "./roles/store";
import { creditNote, gitEnvironment, signingKey } from "./prefs/git";
import { PrefsStore } from "./prefs/store";
import {
	approvalActions,
	attentionMessage,
	lastReply,
	notifyKind,
	PushNotifier,
} from "./push/notifier";
import { spawnPty } from "./pty";
import { startServer } from "./server";
import { TerminalStore } from "./terminals";
import { SkillStore } from "./skills/store";
import { teammateBrief } from "./teammates/brief";
import { ChatWork, readBoardTask } from "./teammates/chat-work";
import { Planning } from "./teammates/planning";
import { PlanningStore } from "./teammates/planning-store";
import { roadmapBoard } from "./teammates/roadmap";
import { TeamRoom } from "./teammates/room";
import { RoomStore } from "./teammates/room-store";
import { rememberTool } from "./teammates/routes";
import { TeammateStore } from "./teammates/store";
import { TeammateWork } from "./teammates/work";
import { cleanRevision, verificationPolicy, verifyRevision } from "./teammates/verification";

// Agents installed from Grid land in these folders: found at once, and on terminals' PATH too.
process.env.PATH = withAgentBins(process.env.PATH);

const config = readConfig();
const diagnostics = new DiagnosticJournal(config.chatDb);
installProcessDiagnostics(diagnostics);
const store = new TerminalStore(config, spawnPty);
const providers = providerRegistry();
// ACP agents added from Settings → Agents & permissions, driven alongside the built-in ones.
const acpAgents = new AcpAgentStore(config.chatDb);
for (const agent of acpAgents.list()) addAcpAgent(providers, agent);
const chatStore = new ChatStore(config.chatDb);
const chat = new ChatHub(chatStore, providers, config.projectsDir);
// Threads follow into Grid's database, so they outlive this machine (`bun run restore` brings them
// back on another). Without GRID_RUNNER_KEY, the key this machine's API also reads
// (`sync/runner-key.ts`). A paired environment answers no API of its own, so it does not sync.
const runnerKey = config.runnerKey ?? (config.pairing ? null : machineRunnerKey());
// This runner as one of the team's machines: it joins with a one-time code the first time, then
// keeps saying it is alive so the hosted runner can carry console calls here. A machine syncs
// only its joined workspace; a runner with the Grid key syncs every workspace it serves.
const machineAgent = new MachineAgent(config.chatDb, config);
await machineAgent.connect();
const machineToken = machineAgent.token();
const machine = machineAgent.machine();
const machineWorkspace = machineAgent.workspaceId();
const syncApi =
	machineToken && machine
		? {
				url: config.apiUrl,
				machine: machineToken,
				...(machineWorkspace ? { workspaceId: machineWorkspace } : {}),
			}
		: runnerKey
			? { url: config.apiUrl, key: runnerKey }
			: null;
const threadSync = syncApi
	? new ThreadSync(config.chatDb, syncApi, fetch, machine ?? undefined)
	: null;
threadSync?.start();
// The board tools act as the thread's person, with whichever credential this runner has.
const boardApi: BoardApi | null = machineToken
	? { url: config.apiUrl, machine: machineToken }
	: runnerKey
		? { url: config.apiUrl, key: runnerKey }
		: null;
const skills = new SkillStore(join(dirname(config.chatDb), "skills"));
chat.setSkills((workspace, project) => skills.instructions(workspace, project));
chat.setDescribe(async (id, installed, fresh) => ({
	version: installed ? await agentVersion(agentBinary(id), fresh) : null,
	custom: acpAgents.list().some((agent) => agent.id === id),
}));
// This machine's runner settings: how many agents work at once, and staying awake while they do.
const machinePrefs = new MachinePrefsStore(config.chatDb);
const keepAwake = new KeepAwake();
const applyMachine = (saved: MachinePrefs) => {
	chat.setTurnLimit(saved.concurrency);
	keepAwake.enabled = saved.keepAwake;
	keepAwake.update(chat.busyCount());
};
applyMachine(machinePrefs.get());
chat.onBusy((running) => keepAwake.update(running));
// Everything waiting on the people in a workspace, kept in the same database as their chats.
const inbox = new InboxStore(config.chatDb);
const roles = new RoleStore(config.chatDb);
// Teammates at work on board cards, and what they have learned.
const teammateStore = new TeammateStore(config.chatDb);
const teammateChecks = verificationPolicy(process.env.GRID_TEAMMATE_REQUIRED_CHECKS);
const teammateWork = new TeammateWork({
	verification: {
		record: (run, result, detail) => {
			try {
				audit.record({
					workspaceId: run.workspaceId,
					actor: { kind: "grid", id: null, name: "Grid verification" },
					action: `teammate.verification_${result}`,
					project: run.project,
					sessionId: run.sessionId,
					target: run.taskKey,
					detail,
				});
			} catch {
				console.warn("[team] Could not record teammate verification event");
			}
		},
		enabled: (run) => teammateChecks.has(`${run.workspaceId}/${run.project}`),
		check: async (run) => {
			const checks = teammateChecks.get(`${run.workspaceId}/${run.project}`);
			const folder = chat.projectFolders(run.workspaceId)[run.project];
			const session = run.sessionId ? chat.thread(run.workspaceId, run.sessionId) : null;
			if (!checks || !folder || !session?.worktree || session.worktree.branch !== run.branch)
				return { status: "blocked", reason: "Verification needs the project's original worktree." };
			try {
				return await verifyRevision(run, checks, {
					revision: () => cleanRevision(session.cwd),
					pulls: () => pulls.list(run.ownerId, folder, "open"),
					view: (number) => pulls.view(run.ownerId, folder, number),
				});
			} catch {
				return {
					status: "blocked",
					reason: "GitHub verification is unavailable for this project's runner.",
				};
			}
		},
	},
	cardDone: (run, ...args) => {
		// Tracked cards update in place instead of posting another room message per handoff.
		if (!teammateStore.cards.tracks(run.workspaceId, run.project, run.taskNumber, run.createdAt))
			teamRoom.cardDone(run, ...args);
	},
	chat,
	roles,
	store: teammateStore,
	inbox,
	// A card moves on the board as the person who gave it, through the API (needs the runner key
	// or an enrolled machine's secret).
	board: boardApi
		? async (ownerId, workspace, project, number, status) => {
				await fetch(
					`${config.apiUrl}/api/v1/runner/tasks/${encodeURIComponent(workspace)}/${encodeURIComponent(project)}/${number}`,
					{
						method: "PATCH",
						headers: { authorization: authorization(boardApi), "content-type": "application/json" },
						body: JSON.stringify({ user: ownerId, task: { status } }),
					},
				);
			}
		: undefined,
});

// A teammate's thread starts with its whole brief: what it does, its skills and its lessons.
chat.setRoleBrief(async (workspace, started) => {
	const role = roles.get(workspace, started.id);
	if (!role) return null;
	return teammateBrief(role, {
		skills: await skills.indexOf(workspace, role.skills),
		lessons: teammateStore.lessons(workspace, role.id),
	});
});
// Rate limits that must hold across restarts (webhooks, guests, outside agents' starts).
const rates = new RateLog(config.chatDb);
// What keys, guests, webhooks and automations did (Settings → Audit log), and what agents cost.
const audit = new AuditLog(config.chatDb);
const ledger = new SpendLedger(config.chatDb);
const automations = new Automations(new AutomationStore(config.chatDb), chat, inbox, {
	roleOf: (workspace, id) => roles.get(workspace, id),
	hooks: new WebhookSecrets(config.chatDb),
	audit,
	rates,
	// The pull request a run opened: the open one from the branch its worktree is on. Asked only
	// once a run ends, long after `pulls` below exists.
	pullOf: async (ownerId, project, workspace, branch) => {
		const folder = chat.projectFolders(workspace)[project];
		if (!folder) return null;
		const open = await pulls.list(ownerId, folder, "open");
		return open.find((pull) => pull.branch === branch)?.number ?? null;
	},
});
// A turn that ends, or an approval that waits, while no device is looking becomes a notification
// and a row on the Inbox: one decision about what deserves attention, two things done with it.
const push = new PushNotifier(config.chatDb);
// What each person set for themselves: who their agents' commits are by, and when to reach them.
const prefs = new PrefsStore(config.chatDb);
push.setPrefs((ownerId) => prefs.get(ownerId).notify);
chat.setPersonal((ownerId) => {
	const git = prefs.get(ownerId).git;
	return { env: gitEnvironment(git, signingKey()), note: creditNote(git) };
});
// Updates held through quiet hours go out once they end.
setInterval(() => void push.flushHeld().catch(() => undefined), 60_000);
chat.onTurnFailed((session) => {
	try {
		diagnostics.record({
			kind: "error",
			source: "agent",
			workspace: session.workspaceId,
			message: "Agent turn ended with an error",
			details: { sessionId: session.id },
		});
	} catch {
		console.error("[runner] could not write an agent diagnostic event");
	}
});
chat.onAttention((session, event, watched) => {
	// Answered, from the thread, the inbox or a notification: nothing is waiting any more.
	if (event.type === "approval_resolved" || event.type === "question_answered") {
		inbox.settle(approvalItemId(session.id, event.id));
		return;
	}
	// A snoozed thread's finished turns wait for it to wake (a request or failure wakes it first).
	if (event.type === "turn_end" && chat.isSnoozed(session)) return;
	// Someone looking at the thread sees the request there; a push is for whoever is away.
	const message = watched ? null : attentionMessage(session, event);
	if (message) {
		const notify = prefs.get(session.ownerId).notify;
		const kind = notifyKind(event, lastReply(chat.events(session.workspaceId, session.id)));
		// A locked phone can answer an approval from the notification, with a one-time token.
		if (event.type === "approval" && notify.lockScreen) {
			message.act = push.createAct({
				ownerId: session.ownerId,
				workspace: session.workspaceId,
				sessionId: session.id,
				approvalId: event.id,
			});
			message.actions = approvalActions(event.options);
		}
		void push.notify(session.ownerId, message, kind).catch(() => undefined);
	}
	const item = inboxItem(session, event);
	if (item) inbox.keep(item);
});

// Another Grid may drive this one as an environment, with a token only it holds; everyone else
// signs in through this Grid's own API as usual.
const pairing = config.pairing ? new PairingStore(config.chatDb) : undefined;
const environments: EnvironmentDeps = {
	store: new EnvironmentStore(config.chatDb),
	checkUrl: (raw) => checkEnvironmentUrl(raw, config.environmentHosts),
};
// Threads on paired environments, kept in Grid's database through this runner: they hold no key of
// their own to Grid's API.
const environmentSync = runnerKey
	? new EnvironmentSync(config.chatDb, () => environments.store.all(), {
			url: config.apiUrl,
			key: runnerKey,
		})
	: null;
environmentSync?.start();
// Restoring another machine's threads here, from Settings → Machines.
const restoreDeps: RestoreDeps | null =
	threadSync && runnerKey
		? {
				store: chatStore,
				sync: threadSync,
				api: { url: config.apiUrl, key: runnerKey },
				projectsDir: config.projectsDir,
			}
		: null;
// What people kept here before workspaces moves into their default workspace when they use it.
// What each workspace sets for everyone, as last heard from the API: the run-log retention below.
const workspaceSettings = new Map<string, WorkspaceSettings>();
// What agents may do on their own in each workspace, as its settings say.
chat.setPolicy((workspace) => {
	const settings = workspaceSettings.get(workspace);
	return { policy: policyOf(settings), defaultBranch: settings?.defaultBranch ?? "main" };
});
setInterval(() => {
	for (const [workspace, settings] of workspaceSettings) {
		const days = settings.logRetentionDays ?? 0;
		const cleared = days > 0 ? chat.prune(workspace, days) : 0;
		if (cleared) console.log(`[runner] cleared ${cleared} threads older than ${days} days`);
	}
}, 3_600_000);
// Whose machine this is: the runner serves its owner's workspaces and no one else's. A team
// machine is shared with every member of the workspace it joined.
// A shared machine only opens once it has joined a workspace. Until then it stays a
// single-owner runner, so a code that has not enrolled yet cannot serve every workspace.
const owner = new RunnerOwner(
	config.chatDb,
	config.owner,
	() => chat.workspaces(),
	config.shared && Boolean(machineWorkspace),
	machineWorkspace,
);
const signIn = createTokenVerifier(
	config.apiUrl,
	fetch,
	(who) => {
		chat.adopt(who);
		environments.store.adopt(who.userId, who.workspace);
	},
	(workspace, settings) => workspaceSettings.set(workspace, settings),
	(person, workspace) => owner.admits(person, workspace),
);
// A paired Grid acts under the key it paired with (its home workspace), whichever it names.
// Each person's latest role per workspace, for answers that arrive without a sign-in (a button on
// a locked phone's notification).
const lastSeen = new Map<string, Who>();
const verify: Verify = async (token, workspace) => {
	if (!pairing || !isEnvironmentToken(token)) {
		const verified = await signIn(token, workspace);
		if ("who" in verified)
			lastSeen.set(`${verified.who.userId}:${verified.who.workspace}`, verified.who);
		return verified;
	}
	const key = pairing.verify(token);
	return key ? { who: { userId: key, workspace: key } } : signedOut;
};
// Codespaces connect over the tailnet like any environment; GitHub only starts them and hands
// Grid their pairing code.
const gh = createGh();
const github = new CodespacesLink(config.chatDb, gh, {
	environments: (ownerId) => environments.store.list(ownerId),
	pair: (ownerId, input) => pairEnvironment(environments, ownerId, input),
});

const pulls = new PullRequests(gh, (userId) => github.assertOwner(userId));

// Settings → Connectors: services and MCP servers agents may use, behind Grid's proxy. Secrets
// sit in the vault beside the database, under a key only this user can read.
const connections = new ConnectionStore(config.chatDb);
const connectors = new Connectors({
	store: connections,
	vault: new Vault(config.chatDb, join(dirname(config.chatDb), "vault.key")),
	githubToken: async () => {
		const result = await gh.run(["auth", "token"], { timeoutMs: 10_000 });
		return result.code === 0 && result.stdout.trim() ? result.stdout.trim() : null;
	},
	folders: (workspace) => chat.projectFolders(workspace),
	ask: (thread, question) => chat.ask(thread, question),
	runnerUrl: () => `http://127.0.0.1:${server.port}`,
});
chat.setMcp((workspace, agent, thread) => {
	// A teammate with its own connectors gets only those; others get every one their agent may use.
	const started = chatStore.get(thread)?.role;
	const only = started ? roles.get(workspace, started.id)?.connectors : null;
	return connectors.serversFor(workspace, agent, thread, only ?? null);
});
// Grid's own tools for each thread's agent (show_visual), calling back on this machine.
chat.setGridTools(() => `http://127.0.0.1:${server.port}`);
// Crews: coordinator chats that hand tasks to member threads, and watch them for stalls.
const crews = new Crews(new CrewStore(config.chatDb), chat);
// Grid's thread tools: any thread's agent starts, messages, waits on and reads other threads,
// acting as its person with the access they last signed in with.
const personOf = (ownerId: string, workspace: string): Who =>
	lastSeen.get(`${ownerId}:${workspace}`) ?? { userId: ownerId, workspace };
const threadTools = new ThreadTools(chat, {
	rates,
	whoFor: (session) => personOf(session.ownerId, session.workspaceId),
});
const roomStore = new RoomStore(config.chatDb);
const teamRoom = new TeamRoom(roomStore, chat, roles, threadTools, {
	lessons: (role) =>
		teammateStore
			.lessons(role.workspaceId, role.id)
			.filter((l) => l.state === "kept")
			.map((l) => l.text),
	cost: (tags, usd, source) => {
		const billed = source
			? {
					...tags,
					automationId: automations.store.automationOfSession(source),
					keyId: agentKeys.keyOfThread(source),
				}
			: tags;
		budgets.spent(billed, ledger.report(billed, usd));
	},
	forget: (id) => ledger.forget(id),
});
const chatWork = new ChatWork({
	room: roomStore,
	store: teammateStore,
	task: readBoardTask(boardApi),
	linked: (workspace, slug) => Boolean(chat.projectFolders(workspace)[slug]),
	name: (workspace, id) => roles.get(workspace, id)?.name,
	verify: (run) => teammateWork.reviewProof(run),
	checks: teammateChecks,
	inbox,
	audit,
});
const planning = new Planning({
	store: new PlanningStore(config.chatDb),
	room: roomStore,
	roles,
	board: roadmapBoard(boardApi, roles),
	refusal: (who, project) =>
		chat.refusal({ id: "", workspaceId: who.workspace, ownerId: who.userId, project }),
	work: teammateWork,
	linked: (workspace, slug) => Boolean(chat.projectFolders(workspace)[slug]),
});
chat.registerTool(planning.tool(chat, threadTools));
teammateWork.recover();
// Agents outside Grid use the same tools over MCP, with a key their person made.
const agentKeys = new AgentKeyStore(config.chatDb);
const outside = new OutsideAgents(
	chat,
	agentKeys,
	threadTools,
	(key) => personOf(key.ownerId, key.workspaceId),
	{ ledger, audit },
);
// People without an account following a thread through a link its person made.
const guests = new Guests(config.chatDb, chat, chatStore, undefined, audit);

// What agents cost as they work, and the workspace's limits on it (Settings → Spending): each
// rise in a thread's reported cost is kept against its person, project, automation and key; a
// limit used up stops the turns it covers and refuses new ones.
const tagsOf = (
	session: Pick<ChatSessionRow, "id" | "workspaceId" | "ownerId" | "project">,
): SpendTags => ({
	workspaceId: session.workspaceId,
	ownerId: session.ownerId,
	project: session.project,
	sessionId: session.id,
	automationId: session.id ? automations.store.automationOfSession(session.id) : null,
	keyId: session.id ? agentKeys.keyOfThread(session.id) : null,
});
const budgets = new Budgets(config.chatDb, {
	ledger,
	inbox,
	notify: (userId, title, body) =>
		void push
			.notify(userId, { title, body, url: "/settings/spending", tag: "budget" }, "runs")
			.catch(() => undefined),
	stop: (budget) => {
		let stopped = 0;
		for (const running of chat.running(budget.workspaceId)) {
			const session = chat.sessionRow(running.id);
			if (!session || !covers(budget, tagsOf(session))) continue;
			chat.cancel(session.workspaceId, session.id);
			audit.record({
				workspaceId: session.workspaceId,
				actor: { kind: "grid", id: budget.id, name: "Spending limit" },
				action: "thread.stop",
				project: session.project,
				sessionId: session.id,
				target: session.title,
				detail: "Stopped: a spending limit it counts against is used up",
			});
			stopped++;
		}
		return stopped;
	},
	names: (budget) =>
		budget.scope === "automation" && budget.target
			? (automations.store.listForRun(budget.target)?.name ?? null)
			: null,
	audit: (budget, action, detail) =>
		audit.record({
			workspaceId: budget.workspaceId,
			actor: { kind: "grid", id: budget.id, name: "Spending limit" },
			action,
			project: budget.scope === "project" ? budget.target : null,
			sessionId: null,
			target: budgetName(budget),
			detail,
		}),
});
chat.setGate((session) => budgets.refusal(tagsOf(session)));
chat.onEvent((session, event) => {
	if (event.type !== "usage" || typeof event.costUsd !== "number") return;
	const tags = tagsOf(session);
	budgets.spent(tags, ledger.report(tags, event.costUsd));
});
// Threads whose agent runs in a throwaway container, in the image this machine is set to.
const sandboxes = new Sandboxes({
	image: () => machinePrefs.get().sandboxImage ?? null,
	runner: runnerFiles(),
});
chat.setSandboxes(sandboxes);
// Each project's memory: what agents and people keep for later threads, and what a new thread
// starts with (the entries its first message is about).
const memory = new ProjectMemory(config.chatDb);
chat.setMemoryBrief((session, message) =>
	memoryBrief(memory.relevant(session.workspaceId, session.project, message)),
);
// Every agent, whatever it is and whatever tools it has, learns it can answer with visuals.
chat.setRichReplies(RICH_REPLIES_NOTE);
for (const tool of memoryTools(memory, {
	agentName: (session) => chat.providerName(session.provider),
	saved: (session, entry) =>
		audit.record({
			workspaceId: session.workspaceId,
			actor: { kind: "agent", id: session.id, name: entry.by.name },
			action: "memory.save",
			project: session.project,
			sessionId: session.id,
			target: session.title,
			detail: entry.text,
		}),
}))
	chat.registerTool(tool);
const accounts = new Accounts(config.chatDb, join(dirname(config.chatDb), "accounts"));
chat.setAccounts(accounts);
// What keeps threads going on their own: carrying on after a usage limit resets, pull requests
// agents watch, goals, and compacting idle Claude Code threads where a project asks for it.
const autonomyStore = new AutonomyStore(config.chatDb);
const limits = new LimitResumes(chat, autonomyStore, { accounts });
const goals = new Goals(chat, autonomyStore);
const pullWatches = new PullWatches(chat, autonomyStore, gh);
const compaction = new IdleCompaction(chat, {
	enabled: (session) =>
		chat.projectSettings(session.workspaceId, session.project).idleCompact === true,
});
compaction.resume();
if (process.env.GRID_LIMIT_RESUME !== "0") limits.watch();
pullWatches.watch();
// A review agent on the pull requests of each project that has one turned on.
const reviews = new PullReviews(chat, gh, config.chatDb, { audit: (draft) => audit.record(draft) });
reviews.watch();
// Each thread's browser page: Chromium starts on the first one and stops when none are left.
const browsers = new Browsers(join(dirname(config.chatDb), "browser"));
for (const tool of browserTools(browsers, (session, page) =>
	chat.showBrowser(session.id, page.url, page.title),
))
	chat.registerTool(tool);
chat.onRemoved((thread) => void browsers.close(thread));
crews.watch();
// The board, for agents: through the API, as the thread's person (needs the runner key or a
// machine's secret).
for (const tool of boardTools(boardApi)) chat.registerTool(tool);
chat.registerTool(rememberTool({ store: teammateStore, roles, inbox }));
const pulseStore = new PulseStore(config.chatDb);
const pulse = new Pulse({ chat, gh, connections, store: pulseStore });
// Ship: deploys as GitHub records them, promoted the way each project already deploys. Sites
// people look at are checked every few minutes, and a promotion can be watched for 15.
const shipStore = new ShipStore(config.chatDb);
const ship = new Ship({
	chat,
	github: new ShipGitHub(gh),
	store: shipStore,
	pulse: pulseStore,
	notify: (userId, message) => void push.notify(userId, message, "runs"),
});
setInterval(() => {
	void ship
		.tick()
		.catch((cause: unknown) =>
			console.warn("[runner] ship checks failed:", cause instanceof Error ? cause.message : cause),
		);
}, 60_000).unref();
// Operate remains active without an open browser, using only persisted public service targets.
const operate = new Operate({
	store: new OperateStore(config.chatDb),
	ship: shipStore,
	inbox,
	folders: (workspace) => chat.projectFolders(workspace),
});
const operateTelemetry = new OperateTelemetry({
	store: new TelemetryStore(config.chatDb),
	chat: chatStore,
	folders: (workspace) => chat.projectFolders(workspace),
});
const checkOperate = () =>
	void operate.tick().catch(() => console.warn("[runner] operate checks failed"));
checkOperate();
setInterval(checkOperate, 60_000).unref();
// Search and Ask Grid: tasks and notes come from the API, asked as the person searching.
const search = new Search({
	chat,
	gh,
	apiSearch: async (auth, query, project) => {
		const empty: ApiFindings = { tasks: [], notes: [] };
		if (!auth.token || !auth.workspace) return empty;
		const params = new URLSearchParams({ q: query, ...(project ? { project } : {}) });
		const response = await fetch(
			`${config.apiUrl}/api/v1/workspaces/${encodeURIComponent(auth.workspace)}/search?${params}`,
			{ headers: { authorization: `Bearer ${auth.token}` } },
		);
		if (!response.ok) return empty;
		const body = (await response.json().catch(() => null)) as { data?: ApiFindings } | null;
		return body?.data ?? empty;
	},
});
const githubInbox = new GithubInbox(inbox, {
	pulls,
	// The same claim the pull request routes make, asked without throwing so one person's GitHub
	// sign-in is not read as a failure on the page.
	isOwner: (userId) => {
		try {
			github.assertOwner(userId);
			return true;
		} catch {
			return false;
		}
	},
	foldersOf: (workspaceId) => chat.projectFolders(workspaceId),
	onEvents: (workspace, ownerId, project, type, itemId, openedAt) => {
		automations.event(workspace, ownerId, project, type, itemId, openedAt);
		if (type === "review_requested")
			void push
				.notifyOnce(
					ownerId,
					`review:${workspace}:${project}:${itemId}`,
					{
						title: "Review requested",
						body: `Pull request #${itemId} in ${project} is waiting for your review`,
						url: `/pulls/${encodeURIComponent(project)}/${itemId}`,
						tag: `review-${project}-${itemId}`,
					},
					"reviews",
				)
				.catch(() => undefined);
	},
	onError: (workspace, ownerId, project, message) =>
		automations.eventError(workspace, ownerId, project, message),
	needsOpen: (workspace, ownerId, project) =>
		automations.store.hasPullOpened(workspace, ownerId, project),
});
automations.setEventSync(async (workspace, ownerId) => {
	if (githubInbox.available(ownerId) && githubInbox.stale(workspace))
		await githubInbox.sync(ownerId, workspace, config.projectsDir);
});

const server = startServer(config, store, verify, chat, {
	push,
	connectors,
	skills,
	pulse,
	search,
	ship,
	operate,
	operateTelemetry,
	// The hosted runner carries console calls to enrolled team machines at their addresses.
	...(runnerKey
		? { machines: { fleet: new MachineFleet({ url: config.apiUrl, key: runnerKey }) } }
		: {}),
	// Someone not seen since the runner started keeps the access their notification was sent with.
	mayApprove: (act) => {
		const who = lastSeen.get(`${act.ownerId}:${act.workspace}`);
		return !who || may(who, "approveCommands");
	},
	prefs,
	diagnostics,
	pairing,
	syncExport: pairing
		? (request: Request, url: URL) => syncExportRequest(request, url, pairing, chatStore)
		: undefined,
	environments,
	github,
	pulls,
	inbox: { store: inbox, github: githubInbox, projectsDir: config.projectsDir },
	automations,
	roles: {
		store: roles,
		knownProvider: (id) => chat.knowsProvider(id),
		onRemoved: (workspace, id) => teammateStore.forget(workspace, id),
	},
	teammates: {
		planning,
		room: teamRoom,
		chatWork,
		work: teammateWork,
		store: teammateStore,
		roles,
	},
	crews,
	autonomy: { goals, limits },
	outside,
	guests,
	spend: { ledger, budgets },
	audit,
	memory,
	reviews,
	sandboxes,
	accounts,
	browsers,
	machine: {
		prefs: machinePrefs,
		acpAgents,
		projectsDir: config.projectsDir,
		startedAt: Date.now(),
		counts: () => ({ agents: chat.busyCount(), terminals: store.count() }),
		apply: applyMachine,
		addAgent: (agent) => addAcpAgent(providers, agent),
		removeAgent: (id) => providers.delete(id),
		knownAgent: (id) => providers.has(id),
		updater: new GridUpdater(),
		stored: restoreDeps
			? {
					// A paired environment still answering keeps its own threads; it is not "gone".
					list: () =>
						storedMachines(restoreDeps, (id) =>
							environments.store.all().some((environment) => `env-${environment.id}` === id),
						),
					restore: async (id) => {
						const machine = (await storedMachines(restoreDeps)).find((row) => row.id === id);
						if (!machine) throw new Error("No such machine has threads to restore");
						return restoreMachine(restoreDeps, machine);
					},
				}
			: undefined,
	},
});

console.log(
	`[runner] terminals on http://${server.hostname}:${server.port} (shell ${config.shell})`,
);
// Turns the runner cut off when it last stopped are carried on (GRID_CONTINUE_TURNS=0: closed
// and left for the person), now that agents can reach Grid's tools on this server.
const recovered = chat.recover({ carryOn: process.env.GRID_CONTINUE_TURNS !== "0" });
if (recovered.carried.length || recovered.held.length)
	console.log(
		`[runner] after the restart: carried on ${recovered.carried.length} cut-off turns, left ${recovered.held.length} for their person`,
	);
// Automation runs follow their threads: those carried on keep running, the rest have failed.
teamRoom.recover(recovered.carried);
automations.recover(recovered.carried);
crews.recover();
if (pairing && pairing.peers().length === 0) {
	console.log(
		`[runner] pairing is on. Pair from your home Grid with code ${pairing.newCode()} (valid 10 minutes; bun --cwd=apps/runner run pair makes another).`,
	);
}

// Shells are children of the runner: end them with it rather than leaving orphans behind.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		store.closeAll();
		chat.shutdown();
		browsers.shutdown();
		automations.stop();
		threadSync?.close();
		environmentSync?.close();
		void server.stop(true);
		// Agents are stdio children, not shells, so nothing signals them when this process ends.
		// `closeAll` only schedules their `close()` as a microtask, and `exit` below discards the
		// queue, which is what left them running: give those microtasks the one tick they need.
		setTimeout(() => process.exit(0), 0);
	});
}

import { createRouter, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { lazy, Loading, onSettled, Show } from "solid-js";

import { EmptyState, TextLink } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { AuthProvider } from "@/modules/auth";
import type { ProjectSection } from "@/modules/projects";
import { TERMINALS_NOT_ALLOWED, useTerminalAccess } from "@/modules/workspaces";

import { workspaceHref } from "./lib/active-workspace";
import { workspaceHistory } from "./lib/workspace-history";

import { AppShell } from "./routes/app-shell";
import { RequireAuth } from "./routes/require-auth";

// Every screen loads when it is opened: the first load carries the shell and the screen in front
// of the person, not every page of the console. Each from its own file: a module's index is also
// imported by the shell, and importing that lazily would load all of it up front.
const LoginForm = lazy(() => import("@/modules/auth/components/login-form"), {
	export: "LoginForm",
});
const SetupForm = lazy(() => import("@/modules/auth/components/setup-form"), {
	export: "SetupForm",
});
const MagicLink = lazy(() => import("@/modules/auth/components/magic-link"), {
	export: "MagicLink",
});
const InviteScreen = lazy(() => import("@/modules/workspaces/components/invite-screen"), {
	export: "InviteScreen",
});
const HomeScreen = lazy(() => import("@/modules/home/components/home-screen"), {
	export: "HomeScreen",
});
const TodayScreen = lazy(() => import("@/modules/home/components/home-screen"), {
	export: "TodayScreen",
});
const FigmaProjectsScreen = lazy(
	() => import("@/modules/projects/components/figma-projects-screen"),
	{ export: "FigmaProjectsScreen" },
);
const MoreScreen = lazy(() => import("@/modules/shell/components/more-screen"), {
	export: "MoreScreen",
});
const ProjectOverviewScreen = lazy(
	() => import("@/modules/projects/components/project-overview-screen"),
	{
		export: "ProjectOverviewScreen",
	},
);
const PulseScreen = lazy(() => import("@/modules/home/components/pulse-screen"), {
	export: "PulseScreen",
});
const InboxScreen = lazy(() => import("@/modules/inbox/components/inbox-screen"), {
	export: "InboxScreen",
});
const TeamScreen = lazy(() => import("@/modules/team/components/team-screen"), {
	export: "TeamScreen",
});
const AutomationsScreen = lazy(
	() => import("@/modules/automations/components/automations-screen"),
	{
		export: "AutomationsScreen",
	},
);
const BlueprintScreen = lazy(() => import("@/modules/blueprints/blueprint-screen"), {
	export: "BlueprintScreen",
});
const BoardScreen = lazy(() => import("@/modules/projects/components/board-screen"), {
	export: "BoardScreen",
});
const TaskPanel = lazy(() => import("@/modules/projects/components/task-panel"), {
	export: "TaskPanel",
});
const ProjectRedirect = lazy(() => import("@/modules/projects/components/project-redirect"), {
	export: "ProjectRedirect",
});
const MachinesScreen = lazy(() => import("@/modules/environments/components/machines-screen"), {
	export: "MachinesScreen",
});
const MachinesOverview = lazy(() => import("@/modules/environments/components/operations-screen"), {
	export: "MachinesOverview",
});
const AgentsOverview = lazy(() => import("@/modules/environments/components/operations-screen"), {
	export: "AgentsOverview",
});
const ConnectorScreen = lazy(() => import("@/modules/connectors/components/connector-screen"), {
	export: "ConnectorScreen",
});
const ConnectorsScreen = lazy(() => import("@/modules/connectors/components/connectors-screen"), {
	export: "ConnectorsScreen",
});
const OAuthCallback = lazy(() => import("@/modules/connectors/components/oauth-callback"), {
	export: "OAuthCallback",
});
const SkillsScreen = lazy(() => import("@/modules/skills/components/skills-screen"), {
	export: "SkillsScreen",
});
const SpendingScreen = lazy(() => import("@/modules/settings/components/spending-screen"), {
	export: "SpendingScreen",
});
const AuditScreen = lazy(() => import("@/modules/settings/components/audit-screen"), {
	export: "AuditScreen",
});
const AgentKeysScreen = lazy(() => import("@/modules/settings/components/agent-keys-screen"), {
	export: "AgentKeysScreen",
});
const AgentsScreen = lazy(() => import("@/modules/settings/components/agents-screen"), {
	export: "AgentsScreen",
});
const AppearanceScreen = lazy(() => import("@/modules/settings/components/appearance-screen"), {
	export: "AppearanceScreen",
});
const KeybindingsScreen = lazy(() => import("@/modules/settings/components/keybindings-screen"), {
	export: "KeybindingsScreen",
});
const DiagnosticsScreen = lazy(() => import("@/modules/settings/components/diagnostics-screen"), {
	export: "DiagnosticsScreen",
});
const GeneralScreen = lazy(() => import("@/modules/settings/components/general-screen"), {
	export: "GeneralScreen",
});
const MembersScreen = lazy(() => import("@/modules/settings/components/members-screen"), {
	export: "MembersScreen",
});
const NotificationsScreen = lazy(
	() => import("@/modules/settings/components/notifications-screen"),
	{
		export: "NotificationsScreen",
	},
);
const ProfileScreen = lazy(() => import("@/modules/settings/components/profile-screen"), {
	export: "ProfileScreen",
});
const RolesScreen = lazy(() => import("@/modules/settings/components/roles-screen"), {
	export: "RolesScreen",
});
const SettingsRoute = lazy(() => import("@/modules/settings/components/settings-route"), {
	export: "SettingsRoute",
});
const WorktreesScreen = lazy(() => import("@/modules/settings/components/worktrees-screen"), {
	export: "WorktreesScreen",
});

// The console has no landing page of its own — that still lives in the marketing site — so "/"
// opens the current project's chats and "/board" its board.
const Router = createRouter({
	// Every signed-in page lives under its workspace (`/acme/board/web`); the routes see `/board/web`.
	history: workspaceHistory(),
	routes: [
		{ path: "/", component: ProjectRoute },
		{ path: "/login", component: LoginRoute },
		{ path: "/setup", component: SetupRoute },
		// An emailed sign-in link: signs in once, then opens the workspace.
		{ path: "/magic-link", component: MagicLinkRoute },
		// An invite link: join its workspace, signed in or with a new account.
		{ path: "/invite/:token", component: InviteRoute },
		{ path: "/guest/:token", component: GuestRoute },
		// The first screen of the day: what needs you, the work in flight, and what runs next.
		{ path: "/home", component: () => <Authed screen={HomeScreen} title="Today" /> },
		{ path: "/home/today", component: () => <Authed screen={TodayScreen} title="Today" /> },
		{
			path: "/home/projects",
			component: () => <Authed screen={FigmaProjectsScreen} title="Projects" />,
		},
		{ path: "/home/more", component: () => <Authed screen={MoreScreen} title="More" /> },
		{ path: "/home/pulse", component: () => <Authed screen={PulseScreen} title="Pulse" /> },
		{
			path: "/home/projects/:slug",
			component: () => <Authed screen={ProjectOverviewScreen} title="Project overview" />,
		},
		// What is waiting on the people in this workspace, across every project.
		{ path: "/inbox", component: InboxRoute },
		// Automations; the open one by its id.
		{
			path: "/automations/:id?",
			component: () => <Authed screen={AutomationsScreen} title="Automations" />,
		},
		{ path: "/team/:id?", component: () => <Authed screen={TeamScreen} title="Team" /> },
		{
			path: "/home/blueprints/:slug/graph",
			component: () => <Authed screen={BlueprintScreen} title="Blueprints" />,
		},
		{
			path: "/home/blueprints/:slug/pulse",
			component: () => <Authed screen={BlueprintScreen} title="Project pulse" />,
		},
		{ path: "/board", component: RedirectRoute },
		{ path: "/files", component: sectionRedirect("files") },
		{ path: "/notes", component: sectionRedirect("notes") },
		{ path: "/memory", component: sectionRedirect("memory") },
		{ path: "/pulls", component: sectionRedirect("pulls") },
		{ path: "/ship", component: sectionRedirect("ship") },
		{ path: "/operate", component: sectionRedirect("operate") },
		{ path: "/board/:slug", component: BoardRoute },
		{ path: "/files/:slug", component: FilesRoute },
		// A project's notes; the open one (or `new`) after it.
		{ path: "/notes/:slug/:note?", component: NotesRoute },
		// What a project's threads and people kept for later work.
		{ path: "/memory/:slug", component: MemoryRoute },
		// A project's pull requests on GitHub; the open one by its number, its review after it.
		{ path: "/pulls/:slug/:number?/:view?", component: PullsRoute },
		// Ship: a project's environments, previews and pipelines; the open one after it.
		{ path: "/ship/:slug/:section?/:name?", component: ShipRoute },
		{ path: "/operate/:slug", component: OperateRoute },
		// The same board with one task open in the panel over it.
		{ path: "/board/:slug/tasks/:number", component: BoardRoute },
		// Chats with agents, inside their project; `new` is the new-chat composer, any other id a
		// chat. `/chat` opens the current project.
		{ path: "/chat", component: ChatRoute },
		{ path: "/chat/:project", component: ChatRoute },
		{ path: "/chat/:project/:id", component: ChatRoute },
		{ path: "/thread/:id", component: ThreadLinkRoute },
		// Terminals on this machine; the id keeps a tab linkable and survives a reload.
		{ path: "/terminal", component: TerminalRoute },
		{ path: "/terminal/:id", component: TerminalRoute },
		{
			path: "/machines/:id?",
			component: () => <Authed screen={MachinesOverview} title="Machines" />,
		},
		{
			path: "/agents/:provider?",
			component: () => <Authed screen={AgentsOverview} title="Agents" />,
		},
		// Settings is a section of its own, with its own sidebar: `/settings` opens it, then a page.
		{ path: "/settings", component: () => <Authed screen={SettingsRoute} title="Settings" /> },
		{
			path: "/settings/appearance",
			component: () => <Authed screen={AppearanceScreen} title="Appearance" />,
		},
		{
			path: "/settings/keybindings",
			component: () => <Authed screen={KeybindingsScreen} title="Keybindings" />,
		},
		{
			path: "/settings/notifications",
			component: () => <Authed screen={NotificationsScreen} title="Notifications" />,
		},
		{
			path: "/settings/agents",
			component: () => <Authed screen={AgentsScreen} title="Agent settings" />,
		},
		{
			path: "/settings/agent-keys",
			component: () => <Authed screen={AgentKeysScreen} title="Agent keys" />,
		},
		{
			path: "/settings/spending",
			component: () => <Authed screen={SpendingScreen} title="Spending" />,
		},
		{ path: "/settings/audit", component: () => <Authed screen={AuditScreen} title="Audit log" /> },
		{ path: "/settings/skills", component: () => <Authed screen={SkillsScreen} title="Skills" /> },
		{ path: "/settings/roles", component: () => <Authed screen={RolesScreen} title="Roles" /> },
		{
			path: "/settings/machines",
			component: () => <Authed screen={MachinesScreen} title="Machines" />,
		},
		// Environments became Machines: old links land there.
		{ path: "/settings/environments", component: () => <Moved to="/settings/machines" /> },
		{
			path: "/settings/connectors",
			component: () => <Authed screen={ConnectorsScreen} title="Connectors" />,
		},
		{
			path: "/settings/connectors/:id",
			component: () => <Authed screen={ConnectorScreen} title="Connector" />,
		},
		{ path: "/oauth/callback", component: OAuthCallbackRoute },
		{
			path: "/settings/general",
			component: () => <Authed screen={GeneralScreen} title="General" />,
		},
		{
			path: "/settings/members",
			component: () => <Authed screen={MembersScreen} title="Members" />,
		},
		{
			path: "/settings/worktrees",
			component: () => <Authed screen={WorktreesScreen} title="Worktrees" />,
		},
		{
			path: "/settings/diagnostics",
			component: () => <Authed screen={DiagnosticsScreen} title="Diagnostics" />,
		},
		{
			path: "/settings/profile",
			component: () => <Authed screen={ProfileScreen} title="Profile" />,
		},
		// Account became Profile: old links land there.
		{ path: "/settings/account", component: () => <Moved to="/settings/profile" /> },
		// The design system, every piece in every state; loads on its own when opened.
		{ path: "/design", component: DesignRoute },
		{ path: "*", component: NotFoundRoute },
	],
});

export function App(): JSX.Element {
	return (
		<AuthProvider>
			<Router>{(route) => <AppShell>{route.children}</AppShell>}</Router>
		</AuthProvider>
	);
}

function LoginRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Sign in" detail />}>
			<LoginForm />
		</Loading>
	);
}

function MagicLinkRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Sign in" detail />}>
			<MagicLink />
		</Loading>
	);
}

function SetupRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Set up Grid" detail />}>
			<SetupForm />
		</Loading>
	);
}

const DesignGallery = lazy(() => import("./routes/design-gallery"), { export: "DesignGallery" });

function DesignRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Design library" detail />}>
			<DesignGallery />
		</Loading>
	);
}

function InviteRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Workspace invitation" detail />}>
			<InviteScreen />
		</Loading>
	);
}

const GuestScreen = lazy(() => import("@/modules/chat/components/guest-screen"), {
	export: "GuestScreen",
});

/** A thread shared with a guest: no sign-in, and none of the signed-in app around it. */
function GuestRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Shared thread" detail />}>
			<GuestScreen />
		</Loading>
	);
}

function InboxRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Inbox" />}>
				<InboxScreen />
			</Loading>
		</RequireAuth>
	);
}

function ProjectRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={null}>
				<ProjectRedirect to="chat" />
			</Loading>
		</RequireAuth>
	);
}

/** A page that moved: its old address goes to the new one. */
function Moved(props: { to: string }): JSX.Element {
	const navigate = useNavigate();
	onSettled(() => navigate(props.to, { replace: true }));
	return null;
}

/** A project page named without its project (`/ship`, an old link): the current project's. */
function sectionRedirect(to: ProjectSection): () => JSX.Element {
	return () => (
		<RequireAuth>
			<Loading fallback={null}>
				<ProjectRedirect to={to} />
			</Loading>
		</RequireAuth>
	);
}
function RedirectRoute(): JSX.Element {
	return sectionRedirect("board")();
}

function BoardRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Board" />}>
				<div class="board-workbench-split flex min-h-0 min-w-0 flex-1">
					<BoardScreen />
					<TaskPanel />
				</div>
			</Loading>
		</RequireAuth>
	);
}

function FilesRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Files" />}>
				<FilesScreen />
			</Loading>
		</RequireAuth>
	);
}

const FilesScreen = lazy(() => import("@/modules/projects/components/files-screen"), {
	export: "FilesScreen",
});

function NotesRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Notes" detail />}>
				<NotesScreen />
			</Loading>
		</RequireAuth>
	);
}

const NotesScreen = lazy(() => import("@/modules/projects/components/notes-screen"), {
	export: "NotesScreen",
});

function MemoryRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Memory" />}>
				<MemoryScreen />
			</Loading>
		</RequireAuth>
	);
}

const MemoryScreen = lazy(() => import("@/modules/projects/components/memory-screen"), {
	export: "MemoryScreen",
});

function PullsRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Pull requests" />}>
				<PullsScreen />
			</Loading>
		</RequireAuth>
	);
}

// Pull requests bring the Markdown renderer and diff view, so they load when opened.
const PullsScreen = lazy(() => import("@/modules/github/components/pulls-screen"), {
	export: "PullsScreen",
});

function ShipRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Ship" />}>
				<ShipScreen />
			</Loading>
		</RequireAuth>
	);
}

function OperateRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Operate" />}>
				<OperateScreen />
			</Loading>
		</RequireAuth>
	);
}
const OperateScreen = lazy(() => import("@/modules/operate/components/operate-screen"), {
	export: "OperateScreen",
});

// Ship brings diffs and logs, so it loads when opened.
const ShipScreen = lazy(() => import("@/modules/ship/components/ship-screen"), {
	export: "ShipScreen",
});

// Chat brings a Markdown renderer; like the terminal, it loads when someone opens it.
const ChatScreen = lazy(() => import("@/modules/chat"), { export: "ChatScreen" });

function ChatRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Threads" detail />}>
				<ChatScreen />
			</Loading>
		</RequireAuth>
	);
}

const ThreadLink = lazy(() => import("@/modules/chat/components/thread-link"), {
	export: "ThreadLink",
});

function ThreadLinkRoute(): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title="Thread" detail />}>
				<ThreadLink />
			</Loading>
		</RequireAuth>
	);
}

// The terminal brings xterm.js (a few hundred KB), so it loads only when someone opens it.
const TerminalScreen = lazy(() => import("@/modules/terminal"), { export: "TerminalScreen" });

function TerminalRoute(): JSX.Element {
	return (
		<RequireAuth>
			<TerminalGate>
				<Loading fallback={<Opening title="Terminal" detail />}>
					<TerminalScreen />
				</Loading>
			</TerminalGate>
		</RequireAuth>
	);
}

/** Terminals for roles that may open one; for the others, why not (and no xterm.js download). */
function TerminalGate(props: { children: JSX.Element }): JSX.Element {
	const terminals = useTerminalAccess();
	return (
		<Show
			when={terminals()}
			fallback={
				<EmptyState title="No terminal for your role" description={TERMINALS_NOT_ALLOWED} />
			}
		>
			{props.children}
		</Show>
	);
}

/** A signed-in screen that needs nothing from its route. */
function Authed(props: { screen: () => JSX.Element; title: string }): JSX.Element {
	return (
		<RequireAuth>
			<Loading fallback={<Opening title={props.title} />}>{props.screen()}</Loading>
		</RequireAuth>
	);
}

function OAuthCallbackRoute(): JSX.Element {
	return (
		<Loading fallback={<Opening title="Connect account" detail />}>
			<OAuthCallback />
		</Loading>
	);
}

function NotFoundRoute(): JSX.Element {
	return (
		<div class="screen-arrival">
			<ScreenState
				kind="empty"
				title="That page does not exist"
				description="The link may have changed. Your board is still available."
				action={
					<TextLink tone="accent" href={workspaceHref("/board")}>
						Go to your board
					</TextLink>
				}
			/>
		</div>
	);
}

/** An actual cold route: keep the shell actionable, name the destination, and reserve only the
 * content that is still arriving. No spinner dance, fake data, progress claim or minimum wait. */
function Opening(props: { title: string; detail?: boolean }): JSX.Element {
	return (
		<section class="screen-arrival" aria-label={props.title}>
			<h2>{props.title}</h2>
			<ScreenState
				kind="loading"
				title={`Loading ${props.title.toLowerCase()}…`}
				variant={props.detail ? "detail" : "rows"}
			/>
		</section>
	);
}

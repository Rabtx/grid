import { useIsRouting, useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";

import { AppFrame, AuthFrame, FloatingNotice, TopLoadingBar } from "@/kit";
import { runnerUp } from "@/lib/runner-health";
import { useAuth } from "@/modules/auth";
import { inboxStore, waitedOn } from "@/modules/inbox";
import {
	AddProjectSheet,
	ChooseFolderSheet,
	NewTaskDialog,
	ProjectActionDialogs,
	ProjectLookSheet,
	ProjectListNotice,
	WorkspaceProvider,
} from "@/modules/projects";
import {
	CommandPalette,
	DesktopWorkbench,
	NavDrawer,
	PhoneDock,
	hasPhoneDock,
	OfflineBanner,
	Grid2PrimaryRail,
	ShellProvider,
	ShortcutsHelp,
	TitleBar,
	TopBar,
	UpdateBanner,
	useShell,
} from "@/modules/shell";
import { AttentionNotifications } from "@/modules/notifications";
import { SettingsSidebar, settingsReturn } from "@/modules/settings";
import { FeatureTour } from "@/modules/tour";
import { VoiceControls } from "@/modules/voice";
import { CreateWorkspaceSheet, WorkspacesProvider } from "@/modules/workspaces";
import { showAppBadge } from "@/pwa/app-badge";

// Pages outside any workspace keep the signed-out frame even for someone signed in.
const OUTSIDE = /^\/(login|setup|invite|magic-link)(\/|$)/;

// Pages that draw their whole screen themselves (a connector's sign-in coming back, in its popup;
// a thread shared with a guest).
const STANDALONE = /^\/(design|oauth|guest)(\/|$)/;

// Screens that fill the frame edge to edge and scroll inside themselves.
const FULL_BLEED =
	/^\/(home|chat|terminal|files|notes|pulls|ship|board|inbox|automations|settings|machines|agents|memory|operate|team)(\/|$)/;
const SETTINGS = /^\/settings(\/|$)/;
const LOCAL_PHONE_HEADER = /^\/(?:inbox(?:\/|$)|board(?:\/|$)|home\/more$)/;

/**
 * Frame shared by every route. Signed out it is the brand over a card; signed in it is one
 * layout that grows up: a top bar and drawer on phones, a persistent sidebar from `lg:`.
 */
export function AppShell(props: { children: JSX.Element }): JSX.Element {
	const auth = useAuth();
	const location = useLocation();

	return (
		<Show when={!STANDALONE.test(location.pathname)} fallback={props.children}>
			{/* Restoring (opening for someone signed in last time) is signed in: their screens need
			    the workspace from the first render, or they have nothing to read. */}
			<Show
				when={(auth.token() || auth.restoring()) && !OUTSIDE.test(location.pathname)}
				fallback={<AuthFrame>{props.children}</AuthFrame>}
			>
				<WorkspacesProvider>
					<WorkspaceProvider>
						<ShellProvider>
							<SignedIn>{props.children}</SignedIn>
						</ShellProvider>
					</WorkspaceProvider>
				</WorkspacesProvider>
			</Show>
			<OfflineBanner />
			<UpdateBanner />
		</Show>
	);
}

/**
 * The signed-in app. Desktop: the sidebar beside the screen under its title bar. Phone: the
 * screen under a top bar, the sidebar in a drawer.
 */
function SignedIn(props: { children: JSX.Element }): JSX.Element {
	const navigate = useNavigate();
	const shell = useShell();
	const auth = useAuth();
	const location = useLocation();
	const inSettings = () => SETTINGS.test(location.pathname);

	// "Back to app" in settings returns to the last screen outside them.
	createEffect(
		() => location.pathname + location.search,
		(path) => {
			settingsReturn.remember(path);
		},
	);

	// What is waiting, for the rail's Inbox dot, the thread list's dots and the app badge, which the Inbox
	// and its own actions keep true. Read once per sign-in: push already tells someone about a new
	// item, and a stale count is not worth a poll.
	createEffect(
		() => auth.token(),
		(token) => {
			// The list too, not only the count: the thread list marks threads with something waiting.
			if (token) void inboxStore.load(token);
		},
	);

	// The installed app's icon carries the Inbox's unread count, as a native app's would.
	createEffect(
		() => inboxStore.unread(),
		(unread) => showAppBadge(unread),
	);

	// Opening the thread or the pull request an item waits on deals with it, however the person
	// got there: from the Inbox, from a push notification, or from a link somebody sent. The
	// router's own paths carry no workspace (`lib/workspace-history.ts`), which is what the inbox
	// stores its urls as.
	createEffect(
		() => [location.pathname, auth.token()] as const,
		([path, token]) => {
			const page = waitedOn(path);
			if (token && page) void inboxStore.readPage(token, page);
		},
	);

	return (
		<AppFrame
			workbench={shell.desktop()}
			rail={shell.desktop() ? <Grid2PrimaryRail /> : undefined}
			sidebar={
				shell.desktop() && !shell.collapsed() ? (
					<DesktopWorkbench
						settings={inSettings() ? () => <SettingsSidebar bare /> : undefined}
						back={inSettings() ? () => navigate(settingsReturn.path()) : undefined}
					/>
				) : undefined
			}
			header={
				<>
					<Show
						when={shell.desktop()}
						fallback={
							<Show when={!LOCAL_PHONE_HEADER.test(location.pathname)}>
								<TopBar />
							</Show>
						}
					>
						<TitleBar />
					</Show>
					<ProjectListNotice />
				</>
			}
			footer={
				<Show when={!shell.desktop() && hasPhoneDock(location.pathname)}>
					<PhoneDock />
				</Show>
			}
			bleed={FULL_BLEED.test(location.pathname)}
			overlays={
				<>
					<NavDrawer content={inSettings() ? () => <SettingsSidebar /> : undefined} />
					<CommandPalette />
					<AttentionNotifications />
					<NewTaskDialog />
					<AddProjectSheet />
					<ChooseFolderSheet />
					<ProjectActionDialogs />
					<ProjectLookSheet />
					<CreateWorkspaceSheet />
					<VoiceControls />
					<ShortcutsHelp />
					<FeatureTour />
					<RouteProgress />
					<Show when={!runnerUp()}>
						<FloatingNotice position="top">Runner offline — reconnecting…</FloatingNotice>
					</Show>
				</>
			}
		>
			{props.children}
		</AppFrame>
	);
}

// A switch that settles quicker than this never shows the bar, so fast screens do not flicker.
const PROGRESS_DELAY_MS = 150;

/** A thin accent bar across the very top of the screen while a screen is still loading. */
function RouteProgress(): JSX.Element {
	const routing = useIsRouting();
	const [shown, setShown] = createSignal(false);
	createEffect(
		() => routing(),
		(busy) => {
			if (!busy) {
				setShown(false);
				return;
			}
			const timer = setTimeout(() => setShown(true), PROGRESS_DELAY_MS);
			return () => clearTimeout(timer);
		},
	);
	return <TopLoadingBar active={shown()} />;
}

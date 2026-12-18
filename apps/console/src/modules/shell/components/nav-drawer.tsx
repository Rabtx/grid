import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Loading, Show, untrack } from "solid-js";

import {
	BackIcon,
	button,
	Button,
	ChevronRightIcon,
	CloseIcon,
	Count,
	Dialog,
	EditIcon,
	IconButton,
	InboxIcon,
	SearchIcon,
	SettingsIcon,
	Skeleton,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { now } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import { snoozed } from "@/modules/chat/lib/snooze";
import { threadsStore } from "@/modules/chat/stores/threads";
import { placementsStore } from "@/modules/environments";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useTerminalAccess, useWorkspaces } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";

import { AccountMenu } from "./account-menu";
import { PHONE_LINKS, phoneSection } from "./phone-dock";
import { phoneTools } from "./phone-tools";
import { sectionTitle, Sidebar } from "./sidebar";

/** The active project's latest conversations. Never ask the local runner for a remote project's threads. */
function RecentThreads(props: { onOpen: () => void }): JSX.Element {
	const workspace = useWorkspace();
	const auth = useAuth();
	const location = useLocation();
	const slug = () => workspace.currentSlug() ?? "";
	const threads = () =>
		threadsStore
			.threads(slug())
			.filter((thread) => !snoozed(thread, now()))
			.slice(0, 6);
	const load = async () => {
		const token = auth.token();
		const project = slug();
		if (!project || !token) return;
		await placementsStore.load(token);
		if (untrack(auth.token) === token && untrack(slug) === project)
			await threadsStore.load(token, project);
	};
	createEffect(
		() => [slug(), auth.token()] as const,
		() => {
			void load();
		},
	);

	return (
		<Show
			when={slug()}
			fallback={<p class="text-fg-muted text-ui">Open a project to start a thread.</p>}
		>
			<Show when={threadsStore.error(slug())}>
				<div class="flex items-center justify-between gap-2 text-ui-sm text-fg-muted">
					<span>Couldn’t refresh threads.</span>
					<Button size="sm" onClick={() => void load()}>
						Retry
					</Button>
				</div>
			</Show>
			<For
				each={threads()}
				fallback={
					<Show when={!threadsStore.error(slug())}>
						<Show when={threadsStore.loaded(slug())} fallback={<Skeleton class="h-10" />}>
							<p class="text-fg-muted text-ui">No recent threads yet.</p>
						</Show>
					</Show>
				}
			>
				{(thread) => (
					<a
						aria-current={location.pathname === `/chat/${slug()}/${thread.id}` ? "page" : undefined}
						class="phone-recent-link phone-pill focus-ring -mx-2 flex min-h-12 items-center px-2 text-ui-lg hover:bg-fill-strong active:bg-selection"
						href={workspaceHref(`/chat/${slug()}/${thread.id}`)}
						onClick={props.onOpen}
					>
						<span class="truncate">{thread.title}</span>
					</a>
				)}
			</For>
		</Show>
	);
}

/** Global links first; a screen's full panel and the project tree are still a tap away. */
export function NavDrawer(props: { content?: () => JSX.Element }): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	const selected = () =>
		location.pathname === "/inbox" ? "/inbox" : phoneSection(location.pathname);
	const terminals = useTerminalAccess();
	const pinned = () =>
		phoneTools(terminals()).filter(
			(tool) => shell.phonePins.items().includes(tool.match) && tool.match !== "/inbox",
		);
	const workspaces = useWorkspaces();
	const [page, setPage] = createSignal<"navigation" | "projects" | "panel">("navigation");
	const close = () => {
		shell.setDrawerOpen(false);
		setPage("navigation");
	};
	createEffect(() => [location.pathname, location.search, shell.desktop()] as const, close);

	return (
		<Dialog open={shell.drawerOpen()} onClose={close} title="Navigation" kind="sidebar" bare>
			<Show when={shell.drawerOpen() && !shell.desktop()}>
				<div class="phone-wayfinder flex h-full min-h-0 flex-col">
					<header class="phone-drawer-head flex h-16 shrink-0 items-center justify-between px-4">
						<Show
							when={page() === "navigation"}
							fallback={
								<Button
									icon={<BackIcon />}
									variant="ghost"
									size="xl"
									onClick={() => setPage("navigation")}
								>
									Navigation
								</Button>
							}
						>
							<div class="phone-drawer-identity flex min-w-0 items-center gap-3">
								<AccountMenu avatar showShortcuts />
								<Show when={workspaces.current()?.name}>
									{(name) => (
										<div class="min-w-0">
											<p class="text-caption text-fg-muted">Workspace</p>
											<p class="truncate font-medium" title={name()}>
												{name()}
											</p>
										</div>
									)}
								</Show>
							</div>
						</Show>
						<button type="button" class="phone-tool" aria-label="Close navigation" onClick={close}>
							<CloseIcon size="lg" />
						</button>
					</header>
					<Show
						when={page() === "navigation"}
						fallback={
							<div class="min-h-0 flex-1">
								<Show
									when={page() === "panel" && props.content}
									fallback={<Sidebar projectsOnly={page() === "projects"} />}
								>
									{(content) => <>{content()()}</>}
								</Show>
							</div>
						}
					>
						<div class="phone-drawer-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-4">
							<nav aria-label="Destinations" class="phone-links flex flex-col">
								<For
									each={[
										...PHONE_LINKS,
										{ label: "Inbox", path: "/inbox", icon: () => <InboxIcon class="size-6" /> },
									]}
								>
									{(item) => (
										<a
											href={workspaceHref(item.path)}
											onClick={close}
											aria-current={
												location.pathname === item.path
													? "page"
													: selected() === item.path
														? "location"
														: undefined
											}
											class="phone-drawer-link phone-pill focus-ring -mx-2 flex min-h-13 items-center gap-4 px-2"
										>
											{item.icon()}
											{item.label}
											<Show when={item.path === "/inbox" && inboxStore.unread()}>
												<Count>
													{inboxStore.unread()}
													<span class="sr-only"> unread</span>
												</Count>
											</Show>
										</a>
									)}
								</For>
							</nav>
							<Show when={pinned().length > 0}>
								<nav aria-label="Pinned tools" class="mt-4">
									<h2 class="pb-1 text-ui font-medium text-fg-muted">Pinned</h2>
									<div class="flex flex-wrap gap-2">
										<For each={pinned()}>
											{(tool) => (
												<a
													href={workspaceHref(tool.href(workspace.currentSlug()))}
													onClick={close}
													aria-current={
														location.pathname === tool.match ||
														location.pathname.startsWith(`${tool.match}/`)
															? "location"
															: undefined
													}
													class="phone-plate phone-pill focus-ring flex min-h-11 max-w-full items-center gap-2 px-3 text-ui font-medium hover:bg-fill-strong"
												>
													{tool.icon()} <span class="min-w-0 truncate">{tool.label}</span>
												</a>
											)}
										</For>
									</div>
								</nav>
							</Show>
							<Show when={props.content || shell.panel()}>
								<button
									type="button"
									class="phone-pill focus-ring -mx-2 flex min-h-11 items-center gap-2 px-2 text-fg-muted text-ui-lg hover:bg-fill-strong"
									onClick={() => setPage("panel")}
								>
									{sectionTitle(location.pathname)} menu <ChevronRightIcon />
								</button>
							</Show>
							<div class="phone-history-heading mt-5 mb-1 flex min-w-0 items-center justify-between gap-2">
								<div class="min-w-0">
									<h2 class="text-ui font-medium">Recent threads</h2>
									<Show when={workspace.currentProject()?.name}>
										{(name) => (
											<p class="truncate text-caption text-fg-muted" title={name()}>
												{name()}
											</p>
										)}
									</Show>
								</div>
								<Button variant="ghost" size="xl" onClick={() => setPage("projects")}>
									Projects <ChevronRightIcon />
								</Button>
							</div>
							<Loading fallback={<Skeleton class="h-10" />}>
								<RecentThreads onOpen={close} />
							</Loading>
						</div>
						<footer class="phone-drawer-foot flex shrink-0 items-center justify-between gap-2 p-4">
							<a
								href={workspaceHref(
									workspace.currentSlug() ? `/chat/${workspace.currentSlug()}` : "/chat",
								)}
								class={button({
									variant: "accent",
									size: "xl",
									class: "phone-drawer-new phone-pill min-h-12 gap-2.5 text-ui-lg",
								})}
								aria-label="New thread"
								onClick={close}
							>
								<EditIcon size="lg" /> New
							</a>
							<div class="phone-drawer-utilities phone-plate phone-pill flex items-center p-0.5">
								<IconButton
									variant="bare"
									label="Search"
									size="lg"
									onClick={() => {
										close();
										shell.setPaletteOpen(true);
									}}
								>
									<SearchIcon />
								</IconButton>
								<a
									href={workspaceHref("/settings")}
									onClick={close}
									aria-label="Settings"
									class="phone-pill focus-ring grid size-11 place-items-center hover:bg-fill-strong"
								>
									<SettingsIcon size="lg" />
								</a>
							</div>
						</footer>
					</Show>
				</div>
			</Show>
		</Dialog>
	);
}

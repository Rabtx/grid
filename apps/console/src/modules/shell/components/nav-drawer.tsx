import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";

import { BackIcon, Dialog, HomeIcon, SearchIcon, SettingsIcon } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useProjectCreation, useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";
import { phoneProjectToolPath, phoneThreadsPath } from "../lib/figma-phone-routes";
import { AccountMenu } from "./account-menu";
import { FigmaPhoneGlyph } from "./figma-phone-glyph";
import { hasPhoneDock } from "./phone-dock";
import { usePhoneRecentProject } from "./phone-recent-project";
import { phoneTools } from "./phone-tools";
import { sectionTitle, Sidebar } from "./sidebar";
import "./phone-shell.css";

export function NavDrawer(props: { content?: () => JSX.Element }): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	const navigate = useNavigate();
	const canEdit = useProjectCreation();
	const terminals = useTerminalAccess();
	const [panel, setPanel] = createSignal<"workspace" | "projects" | "local">("workspace");
	const recent = usePhoneRecentProject(() => shell.drawerOpen() && !shell.desktop());
	const close = () => {
		shell.setDrawerOpen(false);
		setPanel("workspace");
	};
	createEffect(() => [location.pathname, location.search, shell.desktop()] as const, close);

	const slug = workspace.currentSlug;
	const create = () => {
		close();
		const project = slug();
		if (!project || !canEdit()) return;
		if (!workspace.activeSlug()) navigate(phoneProjectToolPath("board", project));
		workspace.openNewTask();
	};
	const destinations = [
		{ label: "Inbox", section: "/inbox", href: () => "/inbox", glyph: "nav-inbox" },
		{
			label: "Threads",
			section: "/chat",
			href: () => phoneThreadsPath(slug()),
			glyph: "nav-threads",
		},
		{
			label: "Issues",
			section: "/board",
			href: () => phoneProjectToolPath("board", slug()),
			glyph: "nav-issues",
		},
		{ label: "Pulse", section: "/home/pulse", href: () => "/home/pulse", glyph: "nav-pulse" },
		{
			label: "Projects",
			section: "/home/projects",
			href: () => "/home/projects",
			glyph: "nav-projects",
		},
		{
			label: "Documents",
			section: "/notes",
			href: () => phoneProjectToolPath("notes", slug()),
			glyph: "nav-documents",
		},
		{ label: "Team", section: "/team", href: () => "/team", glyph: "nav-team" },
		{ label: "More", section: "/home/more", href: () => "/home/more", glyph: "nav-more" },
	];
	const pinned = () =>
		phoneTools(terminals()).filter(
			(tool) =>
				shell.phonePins.items().includes(tool.match) &&
				!destinations.some((item) => item.section === tool.match),
		);
	const route = () => location.pathname + location.search + location.hash;

	return (
		<Dialog
			open={shell.drawerOpen() && !shell.desktop()}
			onClose={close}
			title="Navigation"
			kind="sidebar"
			bare
		>
			<div class="grid-figma-nav-shell">
				<Show when={shell.drawerOpen() && !shell.desktop()}>
					<div class="grid-figma-panel">
						<header class="grid-figma-panel-head">
							<Show
								when={panel() === "workspace"}
								fallback={
									<button
										type="button"
										aria-label="Back to workspace navigation"
										class="grid-figma-panel-back focus-ring"
										onClick={() => setPanel("workspace")}
									>
										<BackIcon /> Navigation
									</button>
								}
							>
								<AccountMenu navigation showShortcuts />
							</Show>
							<button
								type="button"
								class="grid-figma-icon-button focus-ring"
								aria-label="Close navigation"
								onClick={close}
							>
								<FigmaPhoneGlyph name="nav-close" />
							</button>
						</header>
						<Show
							when={panel() === "workspace"}
							fallback={
								<div class="grid-figma-panel-details phone-wayfinder">
									<Show
										when={panel() === "local" && props.content}
										fallback={<Sidebar projectsOnly={panel() === "projects"} />}
									>
										{(content) => content()()}
									</Show>
								</div>
							}
						>
							<div class="grid-figma-panel-scroll">
								<nav aria-label="Destinations">
									<For each={destinations}>
										{(item) => (
											<a
												class="grid-figma-nav-row focus-ring"
												href={workspaceHref(item.href())}
												aria-current={
													location.pathname === item.section ||
													location.pathname.startsWith(`${item.section}/`)
														? "page"
														: undefined
												}
												onClick={() => {
													if (item.section === "/home/more")
														shell.setMoreReturn({ path: route(), drawer: true });
													close();
												}}
											>
												<FigmaPhoneGlyph name={item.glyph} />
												<span>{item.label}</span>
												<Show when={item.section === "/inbox" && inboxStore.unread()}>
													<span class="grid-figma-unread">
														{Math.min(inboxStore.unread(), 99)}
														<span class="sr-only"> unread</span>
													</span>
												</Show>
											</a>
										)}
									</For>
								</nav>
								<div class="grid-figma-nav-recent">
									<h2>Recent thread</h2>
									<Loading fallback={<p class="grid-figma-nav-note">Loading recent work…</p>}>
										<Show
											when={recent.thread()}
											fallback={
												<Show
													when={recent.error()}
													fallback={
														<p class="grid-figma-nav-note">
															{recent.loaded() || !slug()
																? "No recent thread"
																: "Loading recent work…"}
														</p>
													}
												>
													<button
														type="button"
														class="grid-figma-nav-row focus-ring"
														onClick={() => void recent.retry()}
													>
														Retry recent thread
													</button>
												</Show>
											}
										>
											{(thread) => (
												<a
													class="grid-figma-nav-row focus-ring"
													href={workspaceHref(
														`/chat/${encodeURIComponent(slug() ?? "")}/${encodeURIComponent(thread().id)}`,
													)}
													onClick={close}
												>
													<FigmaPhoneGlyph name="nav-threads" />
													<span>{thread().title}</span>
												</a>
											)}
										</Show>
									</Loading>
								</div>
								<Show when={pinned().length}>
									<nav aria-label="Pinned tools" class="grid-figma-nav-extra">
										<For each={pinned()}>
											{(tool) => (
												<a
													class="grid-figma-nav-row focus-ring"
													href={workspaceHref(tool.href(slug()))}
													onClick={close}
												>
													{tool.icon()}
													<span>{tool.label}</span>
												</a>
											)}
										</For>
									</nav>
								</Show>
								<nav aria-label="Workspace utilities" class="grid-figma-nav-extra">
									<a
										href={workspaceHref("/home")}
										class="grid-figma-nav-row focus-ring"
										onClick={close}
									>
										<HomeIcon />
										<span>Home</span>
									</a>
									<Show when={props.content || shell.panel()}>
										<button
											type="button"
											class="grid-figma-nav-row focus-ring"
											onClick={() => setPanel("local")}
										>
											{sectionTitle(location.pathname)} menu
										</button>
									</Show>
									<button
										type="button"
										class="grid-figma-nav-row focus-ring"
										onClick={() => setPanel("projects")}
									>
										<FigmaPhoneGlyph name="nav-projects" />
										<span>Manage projects and threads</span>
									</button>
									<button
										type="button"
										class="grid-figma-nav-row focus-ring"
										onClick={() => {
											close();
											shell.setPaletteOpen(true);
										}}
									>
										<SearchIcon />
										<span>Search workspace</span>
									</button>
									<a
										href={workspaceHref("/settings")}
										class="grid-figma-nav-row focus-ring"
										onClick={close}
									>
										<SettingsIcon />
										<span>Settings</span>
									</a>
								</nav>
							</div>
						</Show>
					</div>
					<Show when={hasPhoneDock(location.pathname) && canEdit() && slug()}>
						<button
							type="button"
							class="grid-figma-dock-button grid-figma-panel-create focus-ring"
							aria-label="Create issue"
							onClick={create}
						>
							<FigmaPhoneGlyph name="nav-create" />
						</button>
					</Show>
				</Show>
			</div>
		</Dialog>
	);
}

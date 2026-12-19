import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import { BackIcon, CheckIcon, IconButton, Menu, PlusIcon } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { UsageRings } from "@/modules/chat/components/usage-rings";
import { threadsStore } from "@/modules/chat/stores/threads";
import { MachineBadge } from "@/modules/environments";
import { useAuth } from "@/modules/auth";
import { desktopBoardHref } from "@/modules/projects/lib/board-return";
import { PROJECT_HOME_MATCH, projectHomePath } from "@/modules/projects/lib/project-home";
import { useWorkspace } from "@/modules/projects";
import { tourStore } from "@/modules/tour";
import { useProjectCreation, useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";
import { AccountMenu } from "./account-menu";
import { Grid2Glyph, type Grid2GlyphName } from "./grid2-glyph";
import { phoneTools } from "./phone-tools";
import { ProjectTree } from "./project-tree";
import { PROJECT_PAGE } from "./project-switcher";
import { sectionTitle } from "./sidebar";
import "./desktop-workbench.css";
import "./grid2-desktop.css";

type Command = {
	label: string;
	icon: Grid2GlyphName;
	href: string;
	active?: boolean;
};

function DeskLink(props: Command): JSX.Element {
	return (
		<a
			class="grid2-command focus-ring"
			href={props.href}
			aria-current={props.active ? "page" : undefined}
		>
			<Grid2Glyph name={props.icon} />
			<span>{props.label}</span>
		</a>
	);
}

/** Figma contextual rail; the rail's commands still go through Grid's established routes. */
export function DesktopWorkbench(props: {
	settings?: () => JSX.Element;
	back?: () => void;
}): JSX.Element {
	const shell = useShell();
	const auth = useAuth();
	const workspace = useWorkspace();
	const canAdd = useProjectCreation();
	const terminals = useTerminalAccess();
	const location = useLocation();
	const navigate = useNavigate();
	const section = () => sectionTitle(location.pathname);
	const current = (prefix: string) =>
		location.pathname === prefix || location.pathname.startsWith(`${prefix}/`);
	const currentSlug = () => workspace.currentSlug();
	// 04 is an existing thread; 09 is the existing composer only while its own profile is open.
	const activeThreadRoute = () => /^\/chat\/[^/]+\/(?!new$)[^/]+$/.test(location.pathname);
	const composerRoute = () => /^\/chat\/[^/]+(?:\/new)?$/.test(location.pathname);
	const issuesScope = () =>
		current("/board") ? location.pathname.split("/").slice(0, 3).join("/") : null;
	const [issueViewsIn, setIssueViewsIn] = createSignal<string | null>(null);
	const [threadWorkspaceIn, setThreadWorkspaceIn] = createSignal<string | null>(null);
	const issueViewsOpen = () => Boolean(issuesScope() && issuesScope() === issueViewsIn());
	const threadWorkspaceOpen = () =>
		activeThreadRoute() && threadWorkspaceIn() === location.pathname;
	const threadsFirst = () => activeThreadRoute() && !threadWorkspaceOpen();
	const recentForProfile = () => {
		const slug = currentSlug();
		return slug
			? threadsStore
					.threads(slug)
					.filter((thread) => thread.project === slug)
					.slice(0, 8)
			: [];
	};
	const withProject = (route: string, slug = currentSlug()) =>
		slug ? `${route}/${encodeURIComponent(slug)}` : route;
	const blueprintPath = (slug: string, mode: "graph" | "pulse") =>
		`/home/blueprints/${encodeURIComponent(slug)}/${mode}`;
	const projectPulseHref = () => {
		const slug = currentSlug();
		return workspaceHref(slug ? blueprintPath(slug, "pulse") : "/home/pulse");
	};
	const inBlueprint = (view: "graph" | "pulse") =>
		current("/home/blueprints") && location.pathname.endsWith(`/${view}`);
	const issueHref = () => desktopBoardHref(workspaceHref(withProject("/board")), auth.user()?.id);
	const homeHref = () => {
		const slug = currentSlug();
		return workspaceHref(slug ? projectHomePath(slug) : "/home");
	};
	const extras = () =>
		phoneTools(terminals()).filter(
			(view) => !["/home", "/board", "/notes", "/chat"].includes(view.match),
		);
	const pinned = createMemo(() => {
		const choices = phoneTools(terminals());
		return shell.phonePins.items().flatMap((pin) => {
			const matching = choices.find((choice) => choice.match === pin);
			return matching ? [matching] : [];
		});
	});
	const [workspaceOpen, setWorkspaceOpen] = createSignal(true);
	const [projectToolsOpen, setProjectToolsOpen] = createSignal(true);
	const [projectsIn, setProjectsIn] = createSignal<string | null>(null);
	const contextual = () =>
		Boolean(props.settings || shell.panel()) &&
		(!issuesScope() || issueViewsOpen()) &&
		!threadWorkspaceOpen() &&
		!threadRail();
	const showingContext = () => contextual() && projectsIn() !== section();
	const showingProjects = () => projectsIn() === section();
	const threadRail = () => threadsFirst() && !showingProjects();
	const revealPanel = () =>
		requestAnimationFrame(() =>
			document.getElementById("grid2-local-panel")?.scrollIntoView({ block: "nearest" }),
		);
	const toggleIssueViews = () => {
		if (issueViewsOpen() && showingContext()) setIssueViewsIn(null);
		else {
			setIssueViewsIn(issuesScope());
			setProjectsIn(null);
			revealPanel();
		}
	};
	const toggleProjects = () => {
		const opening = !showingProjects();
		setProjectsIn(opening ? section() : null);
		if (opening) {
			setThreadWorkspaceIn(null);
			revealPanel();
		}
	};
	const openThread = () => navigate(withProject("/chat"));
	const switchProject = (slug: string) => {
		const tool = PROJECT_PAGE.exec(location.pathname)?.[1];
		if (inBlueprint("graph")) navigate(blueprintPath(slug, "graph"));
		else if (inBlueprint("pulse")) navigate(blueprintPath(slug, "pulse"));
		else if (tool) navigate(withProject(`/${tool}`, slug));
		else if (current("/chat")) navigate(workspace.projectHref(slug));
		else navigate(projectHomePath(slug));
	};
	const groups = () => [
		{
			items: [
				...(issuesScope()
					? [
							{
								id: "issues",
								label:
									issueViewsOpen() && showingContext() ? "Hide issue views" : "Show issue views",
							},
						]
					: []),
				...(activeThreadRoute()
					? [
							{
								id: "thread-workspace",
								label: threadWorkspaceOpen() ? "Show thread context" : "Browse workspace tools",
							},
						]
					: []),
				{
					id: "projects",
					label: showingProjects() ? "Hide project threads" : "Browse project threads",
				},
				{ id: "panel", label: "Hide panel" },
				{ id: "shortcuts", label: "Settings" },
			],
		},
	];
	return (
		<div class="grid2-side">
			<header class="grid2-side-heading">
				<span>{current("/chat") ? "Threads" : props.settings ? "Settings" : "Home"}</span>
				<Menu
					label="Sidebar options"
					triggerClass="grid2-icon focus-ring"
					trigger={<Grid2Glyph name="more" />}
					width="md:w-52"
					groups={groups()}
					onSelect={(id) => {
						if (id === "panel") shell.toggleCollapsed();
						else if (id === "issues") toggleIssueViews();
						else if (id === "projects") toggleProjects();
						else if (id === "thread-workspace") {
							setProjectsIn(null);
							setThreadWorkspaceIn(threadWorkspaceOpen() ? null : location.pathname);
						} else navigate("/settings");
					}}
				/>
				<button
					type="button"
					class="grid2-icon grid2-compose focus-ring"
					aria-label="New thread"
					title="New thread"
					onClick={openThread}
				>
					<Grid2Glyph name="compose" />
				</button>
			</header>
			<Show when={threadRail()}>
				<nav class="grid2-thread-side" aria-label="Workspace" data-grid2-thread-side>
					<Errored
						fallback={() => (
							<ScreenState
								kind="error"
								variant="compact"
								title="Could not load the thread context"
								action={
									<button type="button" class="desk-recover focus-ring" onClick={toggleProjects}>
										Show projects
									</button>
								}
							/>
						)}
					>
						<Loading
							fallback={<ScreenState kind="loading" variant="compact" title="Loading threads…" />}
						>
							<Show when={shell.panel()} keyed fallback={<ProjectTree />}>
								{(panel) => panel()}
							</Show>
						</Loading>
					</Errored>
				</nav>
			</Show>
			<div
				class="grid2-side-scroll"
				hidden={threadRail()}
				data-grid2-projects-only={threadsFirst() ? "" : undefined}
				data-grid2-profile-base={composerRoute() ? "" : undefined}
			>
				<nav aria-label="Destinations" class="grid2-destinations">
					<DeskLink label="Issues" icon="issues" href={issueHref()} active={current("/board")} />
					<DeskLink
						label="Documents"
						icon="document"
						href={workspaceHref(withProject("/notes"))}
						active={current("/notes")}
					/>
					<button
						type="button"
						class="grid2-group focus-ring"
						aria-expanded={workspaceOpen() ? "true" : "false"}
						aria-controls="grid2-workspace-links"
						onClick={() => setWorkspaceOpen(!workspaceOpen())}
					>
						Workspace <Grid2Glyph name="disclosure" />
					</button>
					<div id="grid2-workspace-links" hidden={!workspaceOpen()}>
						<DeskLink
							label="Home"
							icon="desk-home"
							href={workspaceHref("/home")}
							active={location.pathname === "/home"}
						/>
						<DeskLink
							label="Projects"
							icon="projects"
							href={workspaceHref("/home/projects")}
							active={location.pathname === "/home/projects"}
						/>
						<DeskLink
							label="Pulse"
							icon="layers"
							href={projectPulseHref()}
							active={inBlueprint("pulse") || (!currentSlug() && current("/home/pulse"))}
						/>
						<DeskLink
							label="Threads"
							icon="threads"
							href={workspaceHref(withProject("/chat"))}
							active={current("/chat")}
						/>
						<Menu
							label="More"
							triggerClass={`grid2-command focus-ring ${current("/home/more") || (currentSlug() && current("/home/pulse")) || extras().some((view) => current(view.match)) ? "grid2-command-active" : ""}`}
							trigger={
								<>
									<Grid2Glyph name="more" />
									<span>More</span>
								</>
							}
							width="md:w-56"
							groups={[
								{
									items: [
										{
											id: "all",
											label: "All tools",
											trailing: current("/home/more") ? <CheckIcon /> : undefined,
										},
										{
											id: "workspace-pulse",
											label: "Workspace Pulse",
											icon: <Grid2Glyph name="layers" />,
											trailing: current("/home/pulse") ? <CheckIcon /> : undefined,
										},
									],
								},
								{
									label: "Project and workspace tools",
									items: extras().map((view) => ({
										id: view.match,
										label: view.label,
										icon: view.icon(),
									})),
								},
							]}
							onSelect={(id) => {
								if (id === "all") navigate("/home/more");
								else if (id === "workspace-pulse") navigate("/home/pulse");
								else {
									const destination = extras().find((view) => view.match === id);
									if (destination) navigate(destination.href(currentSlug()));
								}
							}}
						/>
					</div>
				</nav>
				<nav aria-label="Project tools" class="grid2-destinations">
					<button
						type="button"
						class="grid2-group focus-ring"
						aria-expanded={projectToolsOpen() ? "true" : "false"}
						aria-controls="grid2-project-links"
						onClick={() => setProjectToolsOpen(!projectToolsOpen())}
					>
						Project tools <Grid2Glyph name="disclosure" />
					</button>
					<div id="grid2-project-links" hidden={!projectToolsOpen()}>
						<Loading fallback={<span class="grid2-command">Loading projects…</span>}>
							<Show
								when={workspace.currentProject()}
								fallback={
									<Show when={!workspace.projectProblem() && canAdd()}>
										<button
											type="button"
											class="grid2-command focus-ring"
											onClick={() => workspace.setAddProjectOpen(true)}
										>
											<PlusIcon size="sm" /> <span>Open a folder as a project</span>
										</button>
									</Show>
								}
							>
								{(project) => (
									<>
										<Menu
											label="Switch project"
											triggerClass="grid2-command grid2-project-selector focus-ring"
											trigger={
												<>
													<Grid2Glyph name="team" />
													<span>{project().name}</span>
													<Grid2Glyph name="disclosure" />
												</>
											}
											width="md:w-56"
											groups={[
												{
													label: "Projects",
													items: workspace.projects().map((item) => ({
														id: item.slug,
														label: item.name,
														trailing: item.slug === project().slug ? <CheckIcon /> : undefined,
													})),
												},
											]}
											onSelect={switchProject}
										/>
										<div class="grid2-project-tools">
											<DeskLink
												label="Home"
												icon="project-home"
												href={homeHref()}
												active={PROJECT_HOME_MATCH.test(location.pathname)}
											/>
											<DeskLink label="Issues" icon="issue-stack" href={issueHref()} />
											<button
												type="button"
												class="grid2-command focus-ring"
												aria-expanded={showingProjects() ? "true" : "false"}
												aria-controls="grid2-local-panel"
												onClick={toggleProjects}
											>
												<Grid2Glyph name="project-level" />
												<span>Projects</span>
											</button>
											<DeskLink
												label="Blueprints"
												icon="blueprints"
												href={workspaceHref(blueprintPath(project().slug, "graph"))}
												active={inBlueprint("graph")}
											/>
										</div>
									</>
								)}
							</Show>
						</Loading>
					</div>
				</nav>
				<Show when={pinned().length}>
					<nav aria-label="Pinned tools" class="grid2-destinations">
						<h2 class="grid2-group">Pinned tools</h2>
						<For each={pinned()}>
							{(view) => (
								<a
									class="grid2-command focus-ring"
									href={
										view.match === "/board" ? issueHref() : workspaceHref(view.href(currentSlug()))
									}
									aria-current={current(view.match) ? "page" : undefined}
								>
									{view.icon()}
									<span>{view.label}</span>
								</a>
							)}
						</For>
					</nav>
				</Show>
				<Show when={contextual() || showingProjects()}>
					<nav id="grid2-local-panel" class="desk-context" aria-label="Workspace">
						<div class="desk-group-head">
							<fieldset class="desk-context-choice">
								<legend class="sr-only">Navigation list</legend>
								<Show when={contextual()}>
									<button
										type="button"
										class="focus-ring"
										aria-pressed={showingContext() ? "true" : "false"}
										onClick={() => setProjectsIn(null)}
									>
										{section()}
									</button>
								</Show>
								<button
									type="button"
									class="focus-ring"
									aria-pressed={showingContext() ? "false" : "true"}
									onClick={() => setProjectsIn(section())}
								>
									Projects
								</button>
							</fieldset>
							<Show when={showingContext() && props.back}>
								<IconButton
									variant="bare"
									size="sm"
									label="Back to app"
									onClick={() => props.back?.()}
								>
									<BackIcon />
								</IconButton>
							</Show>
							<Show
								when={showingContext() && shell.panelActions()}
								keyed
								fallback={
									<Show when={!showingContext() && canAdd() && workspace.projects().length > 0}>
										<IconButton
											variant="bare"
											size="sm"
											label="Open a folder as a project"
											onClick={() => workspace.setAddProjectOpen(true)}
										>
											<PlusIcon />
										</IconButton>
									</Show>
								}
							>
								{(actions) => <div class="desk-panel-actions">{actions()}</div>}
							</Show>
						</div>
						<div class="desk-local-list">
							<Show
								when={showingContext()}
								fallback={
									<Loading
										fallback={
											<ScreenState kind="loading" variant="compact" title="Loading projects…" />
										}
									>
										<ProjectTree />
									</Loading>
								}
							>
								<Errored
									fallback={() => (
										<ScreenState
											kind="error"
											variant="compact"
											title={`Could not load the ${section()} list`}
											action={
												<button
													type="button"
													class="desk-recover focus-ring"
													onClick={() => setProjectsIn(section())}
												>
													Show projects
												</button>
											}
										/>
									)}
								>
									<Loading
										fallback={
											<ScreenState
												kind="loading"
												variant="compact"
												title={`Loading ${section()}…`}
											/>
										}
									>
										<Show when={props.settings || shell.panel()} keyed>
											{(panel) => panel()}
										</Show>
									</Loading>
								</Errored>
							</Show>
						</div>
					</nav>
				</Show>
			</div>
			<Show when={composerRoute()}>
				<div class="grid2-profile-context-rail" data-grid2-profile-side>
					<div class="grid2-profile-thread-list">
						<Show when={recentForProfile().length} fallback={<p>Project threads</p>}>
							<nav aria-label="Project threads">
								<For each={recentForProfile()}>
									{(thread) => (
										<DeskLink
											label={thread.title}
											icon="threads"
											href={workspaceHref(
												`/chat/${encodeURIComponent(thread.project)}/${encodeURIComponent(thread.id)}`,
											)}
										/>
									)}
								</For>
							</nav>
						</Show>
					</div>
					<section class="grid2-project-context-links" aria-label="Project context">
						<h2>Project context</h2>
						<Loading fallback={null}>
							<Show when={workspace.currentProject()}>
								{(project) => (
									<>
										<DeskLink label={project().name} icon="project-home" href={homeHref()} />
										<DeskLink
											label="Project blueprints"
											icon="blueprints"
											href={workspaceHref(blueprintPath(project().slug, "graph"))}
										/>
									</>
								)}
							</Show>
						</Loading>
					</section>
				</div>
			</Show>
			<Show when={(threadRail() || !contextual()) && !showingProjects()}>
				<button type="button" class="grid2-release focus-ring" onClick={() => tourStore.show()}>
					<svg
						aria-hidden="true"
						class="grid2-release-art"
						viewBox="0 0 176 62"
						fill="none"
						stroke="currentColor"
						stroke-width=".85"
					>
						<circle cx="30" cy="31" r="29" />
						<circle cx="89" cy="31" r="29" />
						<path d="M61 24l35 35M63 19l39 38M66 15l40 40M70 11l39 40M74 7l39 40M78 4l38 38M84 3l33 33M61 31l28 28M61 38l20 20" />
						<ellipse cx="133" cy="31" rx="14" ry="29" />
						<ellipse cx="161" cy="31" rx="14" ry="29" />
					</svg>
					<span>What’s new in Grid</span>
					<small>Plan work and build together</small>
				</button>
			</Show>
			<footer class="grid2-side-footer">
				<UsageRings />
				<AccountMenu compact showShortcuts />
				<Show when={terminals()}>
					<MachineBadge />
				</Show>
			</footer>
		</div>
	);
}

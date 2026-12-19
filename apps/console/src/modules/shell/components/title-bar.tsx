import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Errored, Loading, Show } from "solid-js";

import { EditIcon, IconButton, JOINED_BUTTON, notify, Row, SidebarIcon, Text } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useWorkspace } from "@/modules/projects";
import { PROJECT_HOME_MATCH } from "@/modules/projects/lib/project-home";

import { useShell } from "../context/shell-context";

import { Grid2Glyph } from "./grid2-glyph";
import { FigmaPhoneGlyph } from "./figma-phone-glyph";
import { PROJECT_PAGE, ProjectSwitcher } from "./project-switcher";
import { ProjectTitleActions } from "./project-title-actions";
import { sectionTitle } from "./sidebar";

/**
 * Where you are, as the Figma top bar's breadcrumb: the section in the muted ink, then — on a
 * project's page (board, files, pull requests, notes) — the project, which switches to another
 * project's same page.
 */
export function Breadcrumb(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	// A step after the section: the project of a project's page, or the screen's own (a view).
	const projectPage = () => PROJECT_PAGE.test(location.pathname) || shell.crumb() !== null;

	return (
		<Row gap={1.5} class="min-w-0">
			<Text
				as="span"
				tone={projectPage() ? "default" : "strong"}
				weight={projectPage() ? "regular" : "medium"}
				truncate
				class="shrink-0"
			>
				{sectionTitle(location.pathname)}
			</Text>
			<Show when={shell.crumb()}>
				{(crumb) => (
					<>
						<Text as="span" tone="subtle" aria-hidden="true">
							/
						</Text>
						<strong aria-current="page" class="min-w-0 truncate font-medium text-body text-fg">
							{crumb()()}
						</strong>
					</>
				)}
			</Show>
			<Show when={!shell.crumb() && PROJECT_PAGE.test(location.pathname)}>
				<Text as="span" tone="subtle" aria-hidden="true">
					/
				</Text>
				<Loading fallback={<span />}>
					<Row gap={2} class="min-w-0">
						<span class="min-w-0">
							<ProjectSwitcher />
						</span>
						{/* The count is optional. A slow or failed Board request must not hide the
							project switcher or prevent the Board from offering its own retry. */}
						<Errored fallback={() => null}>
							<Loading fallback={null}>
								<Show when={workspace.activeSlug()}>
									<Text
										as="span"
										size="caption"
										tone="subtle"
										tabular
										class="hidden shrink-0 whitespace-nowrap sm:inline"
									>
										{workspace.tasks().length} task{workspace.tasks().length === 1 ? "" : "s"}
									</Text>
								</Show>
							</Loading>
						</Errored>
					</Row>
				</Loading>
			</Show>
		</Row>
	);
}

/**
 * A new thread, in this project if one is open: the phone header's action, in thumb reach and the
 * same on every screen. On its own a round button; `joined`, the last segment of a screen's pill
 * (a thread puts its context and details beside it). A screen's other actions sit in its pane.
 */
export function NewThreadButton(props: { joined?: boolean }): JSX.Element {
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const open = () => {
		const slug = workspace.currentSlug();
		navigate(slug ? `/chat/${slug}` : "/chat");
	};
	return (
		<Show
			when={props.joined}
			fallback={
				<IconButton label="New thread" variant="secondary" shape="round" size="lg" onClick={open}>
					<EditIcon />
				</IconButton>
			}
		>
			<button type="button" aria-label="New thread" class={JOINED_BUTTON} onClick={open}>
				<EditIcon />
			</button>
		</Show>
	);
}

async function copyProjectViewLink(): Promise<void> {
	try {
		await navigator.clipboard.writeText(window.location.href);
		notify({ title: "Link copied" });
	} catch {
		notify({
			title: "Could not copy link",
			description: "Copy the URL from your browser instead.",
		});
	}
}

/** One location stays visible while a document's view tabs, its actions and the project rail change. */
export function TitleBar(): JSX.Element {
	const shell = useShell(),
		workspace = useWorkspace(),
		location = useLocation();
	const projectRecord = () => PROJECT_HOME_MATCH.test(location.pathname);
	const blueprint = () =>
		/^\/home\/blueprints\/([^/]+)(?:\/(graph|pulse))?$/.exec(location.pathname);
	const section = () =>
			blueprint()
				? blueprint()?.[2] === "pulse"
					? "Pulse"
					: "Blueprints"
				: projectRecord()
					? "Projects"
					: location.pathname.startsWith("/notes")
						? "Documents"
						: location.pathname.startsWith("/board")
							? "Issues"
							: sectionTitle(location.pathname),
		projectPage = () => PROJECT_PAGE.test(location.pathname),
		threadPage = () => /^\/chat\/[^/]+/.test(location.pathname),
		hasProject = () => projectPage() || threadPage() || blueprint()?.[2] === "pulse";
	// Files supplies its own project/folder path until a document tab is open.
	const showProject = () =>
		hasProject() && !(location.pathname.startsWith("/files/") && shell.crumb());
	const projectName = () => {
		const encoded =
			blueprint()?.[1] ?? (projectRecord() ? location.pathname.split("/").at(-1) : null);
		if (!encoded) return workspace.currentProject()?.name;
		try {
			const slug = decodeURIComponent(encoded);
			return workspace.projects().find((project) => project.slug === slug)?.name;
		} catch {
			return undefined;
		}
	};
	return (
		<header data-desk-header class="desk-header">
			<h1 class="desk-fallback-title sr-only">
				{section()}
				{hasProject() && projectName() ? `: ${projectName()}` : ""}
			</h1>
			<div class="desk-location-row">
				<Show when={!projectRecord() || shell.collapsed()}>
					<IconButton
						label={shell.collapsed() ? "Show panel" : "Hide panel"}
						variant="bare"
						size="sm"
						aria-expanded={shell.collapsed() ? "false" : "true"}
						onClick={shell.toggleCollapsed}
					>
						<SidebarIcon />
					</IconButton>
				</Show>
				<nav class="desk-path" aria-label="Breadcrumb">
					<Show when={projectRecord()}>
						<a
							href={workspaceHref("/home")}
							aria-label="Workspace Home"
							title="Workspace Home"
							class="focus-ring"
						>
							<Grid2Glyph name="team" />
						</a>
						<span aria-hidden="true" class="desk-path-slash">
							›
						</span>
						<Grid2Glyph name="project-title" />
						<Loading fallback={<span class="desk-path-leaf">Project</span>}>
							<span aria-current="page" class="desk-path-leaf">
								{projectName() ?? "Project"}
							</span>
						</Loading>
					</Show>
					<Show when={!projectRecord()}>
						<Show when={showProject()}>
							<Loading fallback={<span class="desk-path-project">Project</span>}>
								<Show
									when={projectPage()}
									fallback={<span class="desk-path-project">{projectName() ?? "Project"}</span>}
								>
									<ProjectSwitcher />
								</Show>
							</Loading>
							<Show when={location.pathname.startsWith("/board/") && workspace.activeSlug()} keyed>
								{(slug) => <ProjectTitleActions slug={slug} />}
							</Show>
							<span class="desk-path-slash" aria-hidden="true">
								/
							</span>
						</Show>
						<span class="desk-path-section" aria-current={shell.crumb() ? undefined : "page"}>
							{section()}
						</span>
						<Show when={shell.sectionActions()} keyed>
							{(actions) => actions()}
						</Show>
						<Show when={shell.crumb()} keyed>
							{(crumb) => (
								<>
									<span class="desk-path-slash" aria-hidden="true">
										/
									</span>
									<span class="desk-path-leaf" aria-current="page">
										{crumb()}
									</span>
								</>
							)}
						</Show>
						<Show when={location.pathname.startsWith("/board/") && !shell.crumb() && !shell.tabs()}>
							<Errored fallback={() => null}>
								<Loading fallback={null}>
									<Show when={workspace.activeSlug()}>
										<span class="desk-path-count">
											{workspace.tasks().length} task{workspace.tasks().length === 1 ? "" : "s"}
										</span>
									</Show>
								</Loading>
							</Errored>
						</Show>
					</Show>
				</nav>
				<Show when={projectRecord() || location.pathname.startsWith("/board/")}>
					<div class="grid2-overview-copy">
						<button
							type="button"
							class="grid2-icon focus-ring"
							aria-label="Copy project view link"
							title="Copy project view link"
							onClick={() => void copyProjectViewLink()}
						>
							<Grid2Glyph name="share-link" />
						</button>
					</div>
				</Show>
				<Show when={!shell.tabs() && shell.actions()} keyed>
					{(actions) => <div class="desk-location-actions">{actions()}</div>}
				</Show>
			</div>
			<Show when={shell.tabs()} keyed>
				{(tabs) => (
					<div class="desk-view-row">
						<div class="desk-view-tabs">{tabs()}</div>
						<Show when={shell.actions()} keyed>
							{(actions) => <div class="desk-location-actions">{actions()}</div>}
						</Show>
					</div>
				)}
			</Show>
		</header>
	);
}
/**
 * The phone header (the Figma mobile header): a round button for the drawer, where you are in
 * the middle, and a round button for a new thread — 44px each, 16px from the edges.
 */
export function TopBar(): JSX.Element {
	const shell = useShell();
	const location = useLocation();
	const navigate = useNavigate();
	const home = () => location.pathname === "/home";
	const projects = () => location.pathname === "/home/projects";

	return (
		<header class="phone-top z-30 shrink-0 pt-safe">
			<Row
				gap={2}
				class={`phone-top-row grid-figma-top-row ${projects() || location.pathname.startsWith("/home/blueprints/") ? "grid-figma-top-start" : ""}`}
			>
				<Show
					when={shell.leading()}
					fallback={
						<button
							type="button"
							aria-label="Open navigation"
							aria-expanded={shell.drawerOpen() ? "true" : "false"}
							class="grid-figma-icon-button focus-ring"
							aria-haspopup="dialog"
							onClick={() => shell.setDrawerOpen(true)}
						>
							<FigmaPhoneGlyph name="nav-menu" />
						</button>
					}
				>
					{(leading) => <>{leading()()}</>}
				</Show>
				<div class="grid-figma-top-title flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]">
					<Show when={!shell.heading()} fallback={<>{shell.heading()?.()}</>}>
						<Show
							when={shell.tabs()}
							fallback={
								<Show
									when={PROJECT_PAGE.test(location.pathname)}
									fallback={
										<div class="flex w-full min-w-0 flex-col items-center">
											<Text
												as="h1"
												tone="strong"
												weight="medium"
												size="body-lg"
												class="max-w-full"
												truncate
											>
												{sectionTitle(location.pathname)}
											</Text>
											<Show when={shell.subtitle()}>
												{(subtitle) => (
													<Text size="caption" tone="subtle" class="max-w-full" truncate>
														{subtitle()()}
													</Text>
												)}
											</Show>
										</div>
									}
								>
									<Loading fallback={<span />}>
										<h1 class="min-w-0 max-w-full">
											<ProjectSwitcher />
										</h1>
									</Loading>
								</Show>
							}
						>
							{(tabs) => (
								<div class="flex w-full min-w-0 flex-col items-center">
									{tabs()()}
									<Show when={shell.subtitle()}>
										{(subtitle) => (
											<Text size="caption" tone="subtle" class="max-w-full" truncate>
												{subtitle()()}
											</Text>
										)}
									</Show>
								</div>
							)}
						</Show>
					</Show>
				</div>
				<Show
					when={shell.trailing()}
					fallback={
						<Show when={home()} fallback={<NewThreadButton />}>
							<button
								type="button"
								aria-label="More tools"
								class="grid-figma-icon-button focus-ring"
								onClick={() => {
									shell.setMoreReturn({ path: "/home", drawer: false });
									navigate("/home/more");
								}}
							>
								<FigmaPhoneGlyph name="home-more" />
							</button>
						</Show>
					}
				>
					{(trailing) => <>{trailing()()}</>}
				</Show>
			</Row>
		</header>
	);
}

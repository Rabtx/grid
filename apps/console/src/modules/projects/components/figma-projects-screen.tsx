import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Errored, For, Loading, onSettled, Show } from "solid-js";

import { Menu } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { ShellSlot, useShell } from "@/modules/shell";
import { FigmaPhoneGlyph } from "@/modules/shell/components/figma-phone-glyph";
import { useProjectCreation } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { projectHomePath } from "../lib/project-home";
import { projectsService } from "../services/projects.service";
import type { Project } from "../types/project.types";
import { ProjectIcon } from "./project-icon";

import "./figma-desktop-projects.css";

export function FigmaProjectsScreen(): JSX.Element {
	const workspace = useWorkspace();
	const shell = useShell();
	const canCreate = useProjectCreation();
	const [searching, setSearching] = createSignal(false);
	const [planning, setPlanning] = createSignal(true);
	const [query, setQuery] = createSignal("");
	let field: HTMLInputElement | undefined;
	let filterButton: HTMLButtonElement | undefined;
	const closeSearch = () => {
		setSearching(false);
		setQuery("");
		filterButton?.focus();
	};
	const toggleSearch = () => {
		if (searching()) closeSearch();
		else setSearching(true);
	};
	const projects = createMemo(() => {
		const q = query().trim().toLowerCase();
		return workspace
			.projects()
			.filter(
				(project) => !q || `${project.name} ${project.summary ?? ""}`.toLowerCase().includes(q),
			);
	});

	return (
		<div class="grid-figma-projects" data-desktop-projects={shell.desktop() ? "" : undefined}>
			<Show when={!shell.desktop()}>
				<ShellSlot name="heading">
					<h1 class="grid-figma-route-title">Projects</h1>
				</ShellSlot>
				<ShellSlot name="trailing">
					<div class="grid-figma-action-pill">
						<button
							type="button"
							class="grid-figma-icon-button focus-ring"
							ref={(node) => {
								filterButton = node;
							}}
							aria-label="Search projects"
							aria-expanded={searching() ? "true" : "false"}
							onClick={toggleSearch}
						>
							<FigmaPhoneGlyph name="projects-search" />
						</button>
						<Menu
							label="Project directory actions"
							triggerClass="grid-figma-icon-button focus-ring"
							trigger={<FigmaPhoneGlyph name="projects-more" />}
							groups={[
								{
									items: [
										...(canCreate() ? [{ id: "add", label: "Add project" }] : []),
										{ id: "refresh", label: "Refresh projects" },
									],
								},
							]}
							onSelect={(id) =>
								id === "add" ? workspace.setAddProjectOpen(true) : workspace.refreshProjects()
							}
						/>
					</div>
				</ShellSlot>
			</Show>
			<Show when={shell.desktop()}>
				<ShellSlot name="actions">
					<Show when={canCreate()}>
						<button
							type="button"
							class="desktop-project-new focus-ring"
							onClick={() => workspace.setAddProjectOpen(true)}
						>
							<ProjectGlyph name="new" /> New project
						</button>
					</Show>
				</ShellSlot>
				<div class="desktop-project-toolbar">
					<div class="desktop-project-view">
						<button
							type="button"
							class="desktop-project-selected focus-ring"
							aria-current="page"
							onClick={() => {
								setQuery("");
								setSearching(false);
							}}
						>
							All projects
						</button>
						<ProjectGlyph name="layers" />
					</div>
					<div class="desktop-project-actions">
						<button
							type="button"
							ref={(node) => {
								filterButton = node;
							}}
							aria-label="Filter projects"
							class="grid2-icon focus-ring"
							aria-expanded={searching() ? "true" : "false"}
							onClick={toggleSearch}
						>
							<ProjectGlyph name="filter" />
						</button>
						<Menu
							label="Project display options"
							triggerClass="grid2-icon focus-ring"
							trigger={<ProjectGlyph name="display" />}
							groups={[
								{
									items: [
										{
											id: "planning",
											label: planning()
												? "Hide untracked planning columns"
												: "Show untracked planning columns",
										},
									],
								},
							]}
							onSelect={() => setPlanning(!planning())}
						/>
						<button
							type="button"
							class="grid2-icon focus-ring"
							aria-label="Toggle Projects sidebar"
							aria-expanded={shell.collapsed() ? "false" : "true"}
							onClick={shell.toggleCollapsed}
						>
							<ProjectGlyph name="panel" />
						</button>
					</div>
				</div>
			</Show>
			<Show when={searching()}>
				<label class="grid-figma-more-search desktop-project-search">
					<FigmaPhoneGlyph name="projects-search" />
					<input
						ref={(node) => {
							field = node;
							queueMicrotask(() => {
								if (node.isConnected) node.focus();
							});
						}}
						type="search"
						aria-label="Filter projects"
						placeholder="Search projects"
						value={query()}
						onInput={(event) => setQuery(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key === "Escape") closeSearch();
						}}
					/>
				</label>
			</Show>
			<Loading fallback={<ScreenState kind="loading" title="Loading projects…" />}>
				<Show
					when={!workspace.projectProblem()}
					fallback={
						<ScreenState
							kind="error"
							title="Could not load projects"
							description={workspace.projectProblem() ?? undefined}
							action={
								<button
									type="button"
									class="grid-figma-inline-button focus-ring"
									onClick={workspace.refreshProjects}
								>
									Retry
								</button>
							}
						/>
					}
				>
					<Show
						when={projects().length}
						fallback={
							<ScreenState
								kind="empty"
								title={query().trim() ? "No matching projects" : "No projects yet"}
								action={
									query().trim() ? (
										<button
											type="button"
											class="grid-figma-inline-button focus-ring"
											onClick={() => {
												setQuery("");
												field?.focus();
											}}
										>
											Clear search
										</button>
									) : canCreate() ? (
										<button
											type="button"
											class="grid-figma-inline-button focus-ring"
											onClick={() => workspace.setAddProjectOpen(true)}
										>
											Add project
										</button>
									) : undefined
								}
							/>
						}
					>
						<Show
							when={shell.desktop()}
							fallback={
								<>
									<h2 class="grid-figma-project-group">In progress</h2>
									<ul class="grid-figma-project-list">
										<For each={projects()}>{(project) => <ProjectRow project={project} />}</For>
									</ul>
								</>
							}
						>
							<DesktopProjectTable projects={projects()} showPlanning={planning()} />
						</Show>
					</Show>
				</Show>
			</Loading>
		</div>
	);
}

function ProjectRow(props: { project: Project }): JSX.Element {
	const { count, setRow } = useIssueCount(() => props.project.slug);
	return (
		<li ref={setRow}>
			<a
				class="grid-figma-project-row focus-ring"
				href={workspaceHref(projectHomePath(props.project.slug))}
			>
				<Show
					when={props.project.icon || props.project.color}
					fallback={<FigmaPhoneGlyph name="project-list" />}
				>
					<ProjectIcon project={props.project} class="grid-figma-project-custom-icon" />
				</Show>
				<div>
					<strong>{props.project.name}</strong>
					<Show when={props.project.summary?.split(/\n\s*\n/)[0]}>
						{(summary) => <p>{summary()}</p>}
					</Show>
					<div class="grid-figma-project-properties">
						<span class="grid-figma-project-chip">
							<FigmaPhoneGlyph name="project-active" signal /> Active
						</span>
						<Errored fallback={() => null}>
							<Loading fallback={null}>
								<Show when={count() !== undefined}>
									<span class="grid-figma-project-chip">
										<FigmaPhoneGlyph name="project-issue-count" /> {count()}{" "}
										{count() === 1 ? "issue" : "issues"}
									</span>
								</Show>
							</Loading>
						</Errored>
					</div>
				</div>
			</a>
		</li>
	);
}

// Desktop Projects, Figma 90:4695. The native table is fed by the same directory as the phone.
const desktopGlyphs = import.meta.glob<string>("../assets/figma-desktop-projects/*.svg", {
	eager: true,
	query: "?url",
	import: "default",
});

function ProjectGlyph(props: { name: string; signal?: boolean }): JSX.Element {
	return (
		<span
			class="desktop-project-glyph"
			data-signal={props.signal ? "" : undefined}
			aria-hidden="true"
		>
			<img src={desktopGlyphs[`../assets/figma-desktop-projects/${props.name}.svg`]} alt="" />
		</span>
	);
}

function DesktopProjectTable(props: { projects: Project[]; showPlanning: boolean }): JSX.Element {
	return (
		<div class="desktop-project-table-scroll">
			<table
				class="desktop-project-table"
				aria-label="All projects"
				data-planning={props.showPlanning ? "" : undefined}
			>
				<colgroup>
					<col class="desktop-project-name-column" />
					<Show when={props.showPlanning}>
						<col class="desktop-project-health-column" />
						<col class="desktop-project-priority-column" />
						<col class="desktop-project-lead-column" />
						<col class="desktop-project-target-column" />
					</Show>
					<col class="desktop-project-count-column" />
					<col class="desktop-project-status-column" />
				</colgroup>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<Show when={props.showPlanning}>
							<th scope="col">Health</th>
							<th scope="col">Priority</th>
							<th scope="col">Lead</th>
							<th scope="col">Target date</th>
						</Show>
						<th scope="col">Issues</th>
						<th scope="col">Status</th>
					</tr>
				</thead>
				<tbody>
					<For each={props.projects}>
						{(project) => <DesktopProjectRow project={project} showPlanning={props.showPlanning} />}
					</For>
				</tbody>
			</table>
		</div>
	);
}

function DesktopProjectRow(props: { project: Project; showPlanning: boolean }): JSX.Element {
	const facts = useIssueCount(() => props.project.slug);
	return (
		<tr ref={facts.setRow}>
			<th scope="row" aria-label={props.project.name}>
				<a
					class="desktop-project-name focus-ring"
					href={workspaceHref(projectHomePath(props.project.slug))}
				>
					<Show
						when={props.project.icon || props.project.color}
						fallback={<ProjectGlyph name="project" />}
					>
						<ProjectIcon project={props.project} class="desktop-project-custom-icon" />
					</Show>
					<span>{props.project.name}</span>
				</a>
			</th>
			<Show when={props.showPlanning}>
				<For each={["Health", "Priority", "Lead", "Target date"]}>
					{(label) => (
						<td>
							<span
								class="desktop-project-missing"
								title={`${label} is not tracked for this project`}
							>
								—
							</span>
						</td>
					)}
				</For>
			</Show>
			<td class="desktop-project-count" aria-label="Issue count">
				<Errored
					fallback={() => (
						<span class="desktop-project-missing" title="Could not read issue count">
							—
						</span>
					)}
				>
					<Loading
						fallback={
							<span class="desktop-project-missing" aria-label="Loading issue count">
								…
							</span>
						}
					>
						<Show
							when={facts.count() !== undefined}
							fallback={<span class="desktop-project-missing">—</span>}
						>
							<a
								class="focus-ring"
								href={workspaceHref(`/board/${encodeURIComponent(props.project.slug)}`)}
								aria-label={`${facts.count()} ${facts.count() === 1 ? "issue" : "issues"} in ${props.project.name}`}
							>
								{facts.count()}
							</a>
						</Show>
					</Loading>
				</Errored>
			</td>
			<td>
				<span class="desktop-project-status">
					<ProjectGlyph name="status" signal />
					{props.project.status === "active" ? "Active" : "Archived"}
				</span>
			</td>
		</tr>
	);
}

/** Counts are an auxiliary field, not a fake zero or a reason to hide a still-usable row.
    Limit the existing per-project endpoint to visible rows in large directories. */
function useIssueCount(slug: () => string) {
	const auth = useAuth();
	const [seen, setSeen] = createSignal(false);
	let row: HTMLElement | undefined;
	onSettled(() => {
		if (!row || typeof IntersectionObserver === "undefined") {
			setSeen(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				setSeen(true);
				observer.disconnect();
			},
			{ rootMargin: "80px 0px" },
		);
		observer.observe(row);
		return () => observer.disconnect();
	});
	const count = createMemo(async () => {
		const token = auth.token();
		return token && seen() ? (await projectsService.listTasks(token, slug())).length : undefined;
	});
	return {
		count,
		setRow(element: HTMLElement) {
			row = element;
		},
	};
}

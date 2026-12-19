import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Loading, Show } from "solid-js";

import { Button, TextLink } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { Grid2Glyph, ShellSlot, useShell } from "@/modules/shell";

import { useWorkspace } from "../context/workspace-context";
import { projectHomePath } from "../lib/project-home";
import type { Project } from "../types/project.types";
import { ProjectIcon } from "./project-icon";
import "./project-overview-screen.css";

function toolHref(tool: string, slug: string): string {
	return workspaceHref(`/${tool}/${encodeURIComponent(slug)}`);
}

function createdAtLabel(iso: string): string | null {
	const date = new Date(iso);
	return Number.isNaN(date.getTime())
		? null
		: new Intl.DateTimeFormat(undefined, {
				month: "short",
				day: "numeric",
				year: "numeric",
			}).format(date);
}

/** Figma 82:2354. Reads the real project; it doesn't simulate a milestone or offer to publish. */
export function ProjectOverviewScreen(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const params = useParams<{ slug: string }>();
	const project = createMemo(() => workspace.projects().find((item) => item.slug === params.slug));
	return (
		<Loading fallback={<ScreenState kind="loading" title="Loading project…" />}>
			<Show
				when={!workspace.projectProblem()}
				fallback={
					<ScreenState
						kind="error"
						title="Could not load project"
						description={workspace.projectProblem() ?? undefined}
						action={<Button onClick={workspace.refreshProjects}>Retry</Button>}
					/>
				}
			>
				<Show
					when={project()}
					keyed
					fallback={
						<ScreenState
							kind="empty"
							title="Project not found"
							description="It may no longer be available in this workspace."
							action={<TextLink href={workspaceHref("/home")}>Back to Home</TextLink>}
						/>
					}
				>
					{(item) => (
						<Show
							when={shell.desktop()}
							fallback={
								<div class="px-gutter pt-4">
									<ScreenState
										kind="empty"
										title="Project overview desktop view"
										description="Your existing Board is available in this workspace."
										action={
											<TextLink href={toolHref("board", item.slug)}>
												Open the project Board
											</TextLink>
										}
									/>
								</div>
							}
						>
							<ProjectTabs project={item} />
							<Overview project={item} />
						</Show>
					)}
				</Show>
			</Show>
		</Loading>
	);
}

function ProjectTabs(props: { project: Project }): JSX.Element {
	const slug = () => props.project.slug;
	return (
		<>
			<ShellSlot name="actions">
				<div class="grid2-project-actions">
					<a
						class="grid2-chip grid2-chip-icon focus-ring"
						href={toolHref("notes", slug())}
						aria-label="Project documents"
						title="Project documents"
					>
						<Grid2Glyph name="notes" />
					</a>
					<a
						class="grid2-chip focus-ring"
						href={toolHref("chat", slug())}
						aria-label="Open the agent composer"
					>
						<Grid2Glyph name="agent" /> Agent
					</a>
				</div>
			</ShellSlot>
			<ShellSlot name="tabs">
				<nav class="grid2-project-tabs" aria-label="Project views">
					<a
						class="grid2-chip focus-ring"
						href={workspaceHref(projectHomePath(slug()))}
						aria-current="page"
					>
						Overview
					</a>
					<span
						class="grid2-chip grid2-disabled"
						aria-disabled="true"
						title="Use Project activity on the Board"
					>
						Activity
					</span>
					<a class="grid2-chip focus-ring" href={toolHref("board", slug())}>
						Issues
					</a>
				</nav>
			</ShellSlot>
		</>
	);
}

function Overview(props: { project: Project }): JSX.Element {
	const paragraphs = createMemo(
		() =>
			props.project.summary
				?.trim()
				.split(/\n\s*\n/)
				.filter(Boolean) ?? [],
	);
	const date = () => createdAtLabel(props.project.createdAt);
	return (
		<div class="grid2-project-scroll">
			<article class="grid2-project-overview">
				<header class="grid2-project-intro">
					<div class="grid2-project-identity">
						<Show
							when={props.project.icon || props.project.color}
							fallback={<Grid2Glyph name="project-mark" />}
						>
							<ProjectIcon project={props.project} />
						</Show>
					</div>
					<h1>{props.project.name}</h1>
					<Show when={paragraphs()[0]}>{(summary) => <p>{summary()}</p>}</Show>
				</header>
				<ul class="grid2-project-properties" aria-label="Project properties">
					<li class="grid2-property">
						<span class="grid2-project-status">
							<span aria-hidden="true" />
							{props.project.status === "active" ? "Active" : "Archived"}
						</span>
					</li>
					<li class="grid2-property grid2-disabled" title="Project priority is not tracked">
						<Grid2Glyph name="priority" /> Priority
					</li>
					<li class="grid2-property grid2-disabled" title="Project lead is not tracked">
						<Grid2Glyph name="lead" /> Lead
					</li>
					<li
						class="grid2-property grid2-disabled"
						title="Project-specific membership is not tracked"
					>
						<Grid2Glyph name="members" /> Members
					</li>
					<li class="grid2-property">
						<Show when={date()}>
							{(at) => (
								<>
									<Grid2Glyph name="created" />
									<time datetime={props.project.createdAt}>Created {at()}</time>
								</>
							)}
						</Show>
						<span class="grid2-disabled">·</span>
						<Grid2Glyph name="target" />
						<span class="grid2-disabled" title="Project target date is not tracked">
							Target date
						</span>
					</li>
				</ul>
				<a
					href={toolHref("board", props.project.slug)}
					class="grid2-project-update-link focus-ring"
				>
					<Grid2Glyph name="write-update" /> Open Board to view project activity
				</a>
				<section class="grid2-project-description">
					<h2>Description</h2>
					<Show
						when={paragraphs().length > 1}
						fallback={
							<p>{paragraphs().length ? "No additional description." : "No description yet."}</p>
						}
					>
						<For each={paragraphs().slice(1)}>{(text) => <p>{text}</p>}</For>
					</Show>
				</section>
				<section class="grid2-project-description">
					<h2>Milestones</h2>
					<p>Milestones are not tracked for this project.</p>
				</section>
			</article>
		</div>
	);
}

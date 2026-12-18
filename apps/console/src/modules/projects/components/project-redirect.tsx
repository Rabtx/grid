import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, Loading, Show } from "solid-js";

import { Button, FolderIcon, PlusIcon } from "@/kit";

import { ScreenState } from "@/kit/screen-state";
import { useProjectCreation, useWorkspaces } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";

/**
 * `/` and `/board` have no project of their own: open the current one (last used, else first) —
 * its chats from `/`, its board from `/board`.
 */
/** The project pages a link can name without a project: opened in the current one. */
export type ProjectSection =
	| "chat"
	| "board"
	| "files"
	| "notes"
	| "memory"
	| "pulls"
	| "ship"
	| "operate";

const sectionName: Record<ProjectSection, string> = {
	chat: "Threads",
	board: "Board",
	files: "Files",
	notes: "Notes",
	memory: "Memory",
	pulls: "Pull requests",
	ship: "Ship",
	operate: "Operate",
};

export function ProjectRedirect(props: { to: ProjectSection }): JSX.Element {
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const workspaces = useWorkspaces();
	const canAdd = useProjectCreation();

	createEffect(
		() => workspace.currentSlug(),
		(slug) => {
			if (!slug) return;
			navigate(props.to === "chat" ? workspace.projectHref(slug) : `/${props.to}/${slug}`, {
				replace: true,
			});
		},
	);

	return (
		<Loading
			fallback={
				<div class="screen-arrival">
					<ScreenState kind="loading" title="Loading projects…" />
				</div>
			}
		>
			<Show when={workspace.projects().length === 0 && !workspace.projectProblem()}>
				<section
					class="workbench-project-start mx-auto flex w-full max-w-2xl flex-1 flex-col items-start justify-center gap-4 px-gutter py-10"
					aria-labelledby="project-start-title"
				>
					<p class="flex flex-wrap items-center gap-2 text-caption text-fg-muted">
						<FolderIcon size="sm" />
						<span>{workspaces.current()?.name ?? "Workspace"}</span>
						<span aria-hidden="true">/</span>
						{sectionName[props.to]}
					</p>
					<div>
						<h1 id="project-start-title" class="text-headline font-medium text-fg">
							No projects yet
						</h1>
						<p class="mt-2 max-w-prose text-body-lg text-fg-muted">
							{canAdd()
								? "Open a folder on a connected machine to bring its threads, files and board into this workspace."
								: "Ask a workspace member to add a project. Its work will appear here when it’s ready."}
						</p>
					</div>
					<Show when={canAdd()}>
						<Button
							variant="primary"
							icon={<PlusIcon size="sm" />}
							onClick={() => workspace.setAddProjectOpen(true)}
						>
							Add project
						</Button>
					</Show>
				</section>
			</Show>
		</Loading>
	);
}

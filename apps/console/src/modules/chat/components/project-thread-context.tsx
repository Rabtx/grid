import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { CheckIcon, Menu } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { ProjectIcon, useWorkspace } from "@/modules/projects";

import { threadsStore } from "../stores/threads";
import type { ChatSession } from "../types/chat.types";
import { ThreadGlyph } from "./thread-glyph";
import "./grid2-threads.css";

/** Existing project and thread context. Do not infer a requirement or delivery status from chat text. */
export function ProjectThreadContext(props: {
	session: ChatSession;
	href: string;
	onProject: (slug: string) => void;
}): JSX.Element {
	const workspace = useWorkspace();
	const projectName = () =>
		workspace.projects().find((item) => item.slug === props.session.project)?.name ??
		props.session.project;
	const status = () =>
		threadsStore.isWaiting(props.session.id)
			? "Waiting on you"
			: threadsStore.isRunning(props.session.id)
				? "Working"
				: null;
	return (
		<div class="grid2-project-thread-context">
			<Menu
				label="Thread project"
				triggerClass="grid2-project-context-switch focus-ring"
				width="md:w-64"
				placement="bottom-start"
				trigger={
					<>
						<ThreadGlyph name="project" />
						<span>{projectName()}</span>
						<ThreadGlyph name="disclosure" />
					</>
				}
				groups={[
					{
						label: "Projects",
						items: workspace.projects().map((project) => ({
							id: project.slug,
							label: project.name,
							icon: <ProjectIcon project={project} />,
							trailing:
								project.slug === props.session.project ? <CheckIcon size="sm" /> : undefined,
						})),
					},
				]}
				onSelect={props.onProject}
			/>
			<a
				class="grid2-project-current-thread focus-ring"
				href={workspaceHref(props.href)}
				aria-current="page"
			>
				<strong>{props.session.title}</strong>
				<Show when={status() || props.session.role?.name}>{(label) => <span>{label()}</span>}</Show>
			</a>
			<section class="grid2-project-context-links" aria-label="Thread context">
				<h2>Context</h2>
				<a
					class="focus-ring"
					href={workspaceHref("/files/" + encodeURIComponent(props.session.project))}
				>
					<ThreadGlyph name="context" />
					Project files
				</a>
				<Show when={props.session.role}>
					{(role) => (
						<p>
							<ThreadGlyph name="context" />
							{role().name}
						</p>
					)}
				</Show>
			</section>
		</div>
	);
}

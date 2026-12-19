import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button, Menu, notify, PlusIcon } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { useProjectCreation } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { groupByOwner } from "../lib/board";
import { nextPosition } from "../lib/move-task";
import { stateOf } from "../lib/workflow";
import { projectsService } from "../services/projects.service";
import type { Task, WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";
import { OwnerMark } from "./task-card";

const stamp = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

type QueueGroup = {
	id: string;
	label: string;
	rows: Task[];
	state?: WorkflowState;
};

/** Frames 88:3582 and 111:8717: one durable Issue queue, with two sizes of row. */
export function IssueQueue(props: {
	states: WorkflowState[];
	tasks: Task[];
	showEmpty: boolean;
	group: "status" | "owner";
	hidden: ("id" | "assignee" | "project")[];
}): JSX.Element {
	const workspace = useWorkspace();
	const canEdit = useProjectCreation();
	const auth = useAuth();
	const location = useLocation();
	const [folded, setFolded] = createSignal<ReadonlySet<string>>(new Set());
	const groups = createMemo<QueueGroup[]>(() =>
		props.group === "owner"
			? groupByOwner(props.tasks).map((lane) => ({
					id: lane.id,
					label: lane.title,
					rows: lane.tasks,
				}))
			: props.states
					.map((state) => ({
						id: state.key,
						label: state.name,
						state,
						rows: props.tasks.filter((issue) => issue.status === state.key),
					}))
					.filter((group) => props.showEmpty || group.rows.length > 0),
	);
	function toggle(id: string) {
		setFolded((previous) => {
			const next = new Set(previous);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}
	const taskHref = (issue: Task) =>
		workspaceHref(
			"/board/" +
				encodeURIComponent(workspace.activeSlug() ?? "") +
				"/tasks/" +
				issue.number +
				location.search,
		);
	async function move(issue: Task, status: string) {
		const token = auth.token(),
			slug = workspace.activeSlug();
		if (!token || !slug || !canEdit() || status === issue.status) return;
		try {
			await projectsService.updateTask(token, slug, issue.number, {
				status,
				position: nextPosition(workspace.tasks(), status),
			});
			workspace.refreshTasks();
		} catch (cause) {
			notify({
				title: "Couldn't move " + issue.key,
				description: cause instanceof Error ? cause.message : "The status did not change.",
				tone: "danger",
			});
		}
	}
	return (
		<div class="g2-issue-queue" data-g2-issue-list>
			<For
				each={groups()}
				fallback={
					<ScreenState
						kind="empty"
						title="No issues yet"
						description="Create an issue to start tracking work in this project."
						action={
							canEdit() ? (
								<Button size="sm" icon={<PlusIcon />} onClick={() => workspace.openNewTask()}>
									Create issue
								</Button>
							) : undefined
						}
					/>
				}
			>
				{(group) => (
					<section class="g2-issue-group" aria-label={group.label}>
						<header>
							<button
								class="focus-ring g2-issue-group-toggle"
								type="button"
								aria-expanded={folded().has(group.id) ? "false" : "true"}
								onClick={() => toggle(group.id)}
							>
								<IssueGlyph name="disclose" />
								<Show when={group.state}>
									{(state) => <IssueStateMark status={state().key} category={state().category} />}
								</Show>
								<span>{group.label}</span>
								<span class="g2-issue-count">{group.rows.length}</span>
							</button>
							<Show when={canEdit() && group.state}>
								{(state) => (
									<button
										type="button"
										class="focus-ring g2-issue-add"
										aria-label={"Add a task to " + state().name}
										onClick={() => workspace.openNewTask({ status: state().key })}
									>
										<IssueGlyph name="plus" />
									</button>
								)}
							</Show>
						</header>
						<Show when={!folded().has(group.id)}>
							<ul>
								<For each={group.rows}>
									{(issue) => {
										const state = () => stateOf(props.states, issue.status);
										return (
											<li>
												<span class="g2-issue-priority-space" aria-hidden="true" />
												<Show when={!props.hidden.includes("id")}>
													<a
														class="g2-issue-key focus-ring"
														href={taskHref(issue)}
														aria-label={"Open " + issue.key}
														tabindex="-1"
													>
														{issue.key}
													</a>
												</Show>
												<Show
													when={canEdit()}
													fallback={
														<span class="g2-issue-state" title={state().name}>
															<IssueStateMark
																status={state().key}
																category={state().category}
																responsive
															/>
														</span>
													}
												>
													<Menu
														label={"Status of " + issue.key + ": " + state().name}
														trigger={
															<IssueStateMark
																status={state().key}
																category={state().category}
																responsive
															/>
														}
														triggerClass="g2-issue-state focus-ring"
														placement="bottom-start"
														groups={[
															{
																label: "Move to",
																items: workspace
																	.workflow()
																	.filter((to) => !to.hidden && to.key !== state().key)
																	.map((to) => ({
																		id: to.key,
																		label: to.name,
																		icon: <IssueStateMark status={to.key} category={to.category} />,
																	})),
															},
														]}
														onSelect={(id) => void move(issue, id)}
													/>
												</Show>
												<a
													class="g2-issue-title focus-ring"
													href={taskHref(issue)}
													aria-label={issue.key + " " + issue.title}
													aria-current={
														workspace.activeTaskNumber() === issue.number ? "page" : undefined
													}
												>
													<span>{issue.title}</span>
												</a>
												<Show when={!props.hidden.includes("project")}>
													<span class="g2-issue-project-label">
														{workspace.activeProject()?.name}
													</span>
												</Show>
												<Show when={!props.hidden.includes("assignee")}>
													<span class="g2-issue-owner" title={issue.owner?.name ?? "Unassigned"}>
														<Show
															when={issue.owner}
															fallback={
																<IssueGlyph name="unassigned" phoneName="phone-unassigned" />
															}
														>
															<OwnerMark task={issue} />
														</Show>
													</span>
												</Show>
												<time datetime={issue.updatedAt} title={"Updated: " + issue.updatedAt}>
													{Number.isNaN(Date.parse(issue.updatedAt))
														? ""
														: stamp.format(new Date(issue.updatedAt))}
												</time>
											</li>
										);
									}}
								</For>
							</ul>
						</Show>
					</section>
				)}
			</For>
		</div>
	);
}

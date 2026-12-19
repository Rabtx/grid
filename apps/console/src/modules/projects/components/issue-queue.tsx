import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";

import { Menu, notify } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { useProjectCreation } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { nextPosition } from "../lib/move-task";
import { projectsService } from "../services/projects.service";
import type { Task, WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";
import { OwnerMark } from "./task-card";

const stamp = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** 88:3582, Issues. The project supplies the groups, keys and order; none is a proof of delivery. */
export function IssueQueue(props: {
	states: WorkflowState[];
	tasks: Task[];
	filtered: boolean;
}): JSX.Element {
	const workspace = useWorkspace();
	const canEdit = useProjectCreation();
	const auth = useAuth();
	const location = useLocation();
	const [folded, setFolded] = createSignal<ReadonlySet<string>>(new Set());
	function toggle(id: string) {
		setFolded((previous) => {
			const next = new Set(previous);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}
	const matches = (state: string) => props.tasks.filter((issue) => issue.status === state);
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
				title: `Couldn't move ${issue.key}`,
				description: cause instanceof Error ? cause.message : "The status did not change.",
				tone: "danger",
			});
		}
	}
	return (
		<div class="g2-issue-queue" data-g2-issue-list>
			<For each={props.states}>
				{(state) => (
					<Show when={!props.filtered || matches(state.key).length > 0}>
						<section class="g2-issue-group" aria-label={state.name}>
							<header>
								<button
									class="focus-ring g2-issue-group-toggle"
									type="button"
									aria-expanded={folded().has(state.key) ? "false" : "true"}
									onClick={() => toggle(state.key)}
								>
									<IssueGlyph name="disclose" />
									<IssueStateMark status={state.key} category={state.category} />
									<span>{state.name}</span>
									<span class="g2-issue-count">{matches(state.key).length}</span>
								</button>
								<Show when={canEdit()}>
									<button
										type="button"
										class="focus-ring g2-issue-add"
										aria-label={`Add a task to ${state.name}`}
										onClick={() => workspace.openNewTask({ status: state.key })}
									>
										<IssueGlyph name="plus" />
									</button>
								</Show>
							</header>
							<Show when={!folded().has(state.key)}>
								<ul>
									<For each={matches(state.key)}>
										{(issue) => (
											<li>
												<span class="g2-issue-priority-space" aria-hidden="true" />
												<a
													class="g2-issue-key focus-ring"
													href={workspaceHref(
														`/board/${workspace.activeSlug()}/tasks/${issue.number}${location.search}`,
													)}
													aria-label={`Open ${issue.key}`}
													tabindex="-1"
												>
													{issue.key}
												</a>
												<Show
													when={canEdit()}
													fallback={
														<span title={state.name}>
															<IssueStateMark status={state.key} category={state.category} />
														</span>
													}
												>
													<Menu
														label={`Status of ${issue.key}: ${state.name}`}
														trigger={
															<IssueStateMark status={state.key} category={state.category} />
														}
														triggerClass="g2-issue-state focus-ring"
														placement="bottom-start"
														groups={[
															{
																label: "Move to",
																items: workspace
																	.workflow()
																	.filter((to) => !to.hidden && to.key !== state.key)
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
													href={workspaceHref(
														`/board/${workspace.activeSlug()}/tasks/${issue.number}${location.search}`,
													)}
													aria-label={`${issue.key} ${issue.title}`}
													aria-current={
														workspace.activeTaskNumber() === issue.number ? "page" : undefined
													}
												>
													{issue.title}
												</a>
												<span class="g2-issue-owner" title={issue.owner?.name ?? "Unassigned"}>
													<Show when={issue.owner} fallback={<IssueGlyph name="unassigned" />}>
														<OwnerMark task={issue} />
													</Show>
												</span>
												<time datetime={issue.updatedAt} title={`Updated: ${issue.updatedAt}`}>
													{Number.isNaN(Date.parse(issue.updatedAt))
														? ""
														: stamp.format(new Date(issue.updatedAt))}
												</time>
											</li>
										)}
									</For>
								</ul>
							</Show>
						</section>
					</Show>
				)}
			</For>
		</div>
	);
}

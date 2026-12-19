import { checkObservation, checkPolicy } from "@/lib/project-attempt-facts";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";

import { useAuth } from "@/modules/auth";
import { MoreIcon, notify } from "@/kit";
import { draftsStore, taskDraft } from "@/modules/chat/stores/drafts";
import { useProjectCreation } from "@/modules/workspaces";
import { useNavigate } from "@solidjs/router";
import { workspaceHref } from "@/lib/active-workspace";

import { projectsService } from "../services/projects.service";

import { stateOf } from "../lib/workflow";
import type { Task, WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";
import { IssuePropertiesSheet, IssueRequirementRows, useIssueEvidence } from "./issue-evidence";
import "./issue-workbench.css";

const time = (value: string) => {
	const date = new Date(value);
	return Number.isNaN(date.valueOf())
		? ""
		: date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};
/** 82:3571. Use project-scoped rows and recorded approvals. A last update or Done state is not verification, acceptance or shipment. */
export function IssueReader(props: {
	project: string;
	projectName: string;
	number: number;
	workflow: WorkflowState[];
	title: string;
	onFollow?: (href: string) => void;
	phoneDetail?: boolean;
}): JSX.Element {
	const auth = useAuth();
	const canEdit = useProjectCreation();
	const navigate = useNavigate();
	type RecordState =
		| { tag: "loading" }
		| { tag: "error" }
		| { tag: "missing" }
		| { tag: "ready"; issue: Task };
	const [record, setRecord] = createSignal<RecordState>({ tag: "loading" });
	const [revision, retry] = createSignal(0);
	const [properties, setProperties] = createSignal(false);
	const context = () =>
		workspaceHref(`/board/${encodeURIComponent(props.project)}/tasks/${props.number}`);
	createEffect(
		() => [auth.token(), context(), props.project, props.number, revision()] as const,
		([token, , slug, number]) => {
			let current = true;
			setRecord({ tag: "loading" });
			if (!token || !slug) {
				setRecord({ tag: "error" });
				return;
			}
			void projectsService
				.listTasks(token, slug)
				.then((rows) => {
					if (!current) return;
					const issue = rows.find((row) => row.number === number);
					setRecord(issue ? { tag: "ready", issue } : { tag: "missing" });
				})
				.catch(() => {
					if (current) setRecord({ tag: "error" });
				});
			return () => {
				current = false;
			};
		},
	);
	const issue = () => {
		const s = record();
		return s.tag === "ready" ? s.issue : null;
	};
	const evidence = useIssueEvidence({
		get project() {
			return props.project;
		},
		get issue() {
			return issue();
		},
	});
	const name = (id: string) => stateOf(props.workflow, id);
	async function copy(value: string, label: string) {
		try {
			await navigator.clipboard.writeText(value);
			notify({ title: label });
		} catch {
			notify({ title: "Could not copy", tone: "danger" });
		}
	}
	function stageDraft() {
		const current = issue();
		if (!current || !canEdit()) return;
		draftsStore.set(props.project, taskDraft(current));
		const path = `/chat/${encodeURIComponent(props.project)}`;
		if (props.onFollow) props.onFollow(workspaceHref(path));
		else navigate(path);
	}

	return (
		<section
			class="g2-issue-reader"
			aria-label="Issue preview"
			data-phone-issue-reader={props.phoneDetail ? "" : undefined}
		>
			<Show
				when={issue()}
				fallback={
					<div class="g2-issue-body">
						<h2>{props.title}</h2>
						<output>
							{record().tag === "loading"
								? "Loading issue…"
								: record().tag === "missing"
									? "This issue is no longer available in this project."
									: "Could not load this issue."}
						</output>
						<Show when={record().tag === "error"}>
							<button
								type="button"
								class="g2-issue-pill focus-ring"
								onClick={() => retry((v) => v + 1)}
							>
								Retry issue
							</button>
						</Show>
					</div>
				}
			>
				{(item) => (
					<>
						<nav class="g2-issue-reader-tools" aria-label="Issue actions">
							<button
								class="g2-issue-pill glyph-only focus-ring"
								type="button"
								aria-label="Copy issue link"
								title="Copy issue link"
								onClick={() =>
									void copy(new URL(context(), window.location.origin).href, "Issue link copied")
								}
							>
								<IssueGlyph name="link" />
							</button>
							<button
								class="g2-issue-pill glyph-only focus-ring"
								type="button"
								aria-label="Copy issue key"
								title="Copy issue key"
								onClick={() => void copy(item().key, "Issue key copied")}
							>
								<IssueGlyph name="copy" />
							</button>
							<Show when={item().branch}>
								{(branch) => (
									<button
										class="g2-issue-pill glyph-only focus-ring"
										type="button"
										aria-label="Copy branch name"
										title={branch()}
										onClick={() => void copy(branch(), "Branch copied")}
									>
										<IssueGlyph name="detail-branch" />
									</button>
								)}
							</Show>
							<Show when={canEdit()}>
								<button
									type="button"
									class="g2-issue-pill focus-ring"
									aria-label="Prepare agent draft for this issue"
									onClick={stageDraft}
								>
									<IssueGlyph name="detail-agent" />
									Agent
								</button>
							</Show>
						</nav>
						<div class="g2-issue-body">
							<Show when={props.phoneDetail}>
								<span class="g2-issue-project-crumb">
									<IssueGlyph name="phone-project" />
									{props.projectName}
								</span>
							</Show>
							<h2>{item().title}</h2>
							<Show when={item().description}>
								<p class="g2-issue-description">{item().description}</p>
							</Show>
							<Show when={props.phoneDetail}>
								<section class="g2-edit-issue-properties">
									<button
										type="button"
										class="g2-properties-trigger focus-ring"
										aria-label="See all issue properties"
										aria-haspopup="dialog"
										onClick={() => setProperties(true)}
									>
										<span>Properties</span>
										<IssueGlyph name="phone-properties" fallback={<MoreIcon />} />
									</button>
									<div class="g2-properties-chips">
										<span>
											<IssueStateMark
												status={item().status}
												category={name(item().status).category}
												responsive
											/>
											{name(item().status).name}
										</span>
										<span>
											<IssueGlyph name="phone-detail-unassigned" />
											{item().owner?.name ?? "Unassigned"}
										</span>
									</div>
								</section>
								<IssuePropertiesSheet
									open={properties()}
									onClose={() => setProperties(false)}
									task={item()}
									state={name(item().status)}
									project={props.project}
									projectName={props.projectName}
									evidence={evidence}
								/>
							</Show>
							<section class="g2-issue-activity" aria-label="Issue activity">
								<h3>Activity</h3>
								<p>
									<time datetime={item().createdAt}>{time(item().createdAt)}</time> · Issue created
								</p>
								<Show when={item().updatedAt !== item().createdAt}>
									<p>
										<time datetime={item().updatedAt}>{time(item().updatedAt)}</time> · Last updated
									</p>
								</Show>
							</section>
							<Show when={evidence.latest()}>
								{(run) => (
									<section class="g2-issue-activity g2-issue-attempt" aria-label="Recorded attempt">
										<h3>Recorded attempt</h3>
										<p>
											{time(run().createdAt)} · {run().runState.replaceAll("_", " ")}. Legacy record
											matched by project and issue number.
										</p>
										<dl>
											<dt>Owner</dt>
											<dd>{run().teammateId}</dd>
											<dt>Evidence</dt>
											<dd>
												{run().checkpoint
													? `Recorded PR #${run().checkpoint!.pull} head ${run().checkpoint!.head.slice(0, 12)}`
													: "No checkpoint recorded"}
											</dd>
											<dt>Checks</dt>
											<dd>{checkObservation(run())}</dd>
											<dt>Policy</dt>
											<dd>{checkPolicy(evidence.required())}</dd>
											<dt>Decision</dt>
											<dd>
												{run().submittedForReview
													? "Submitted for review; no acceptance recorded"
													: "No acceptance recorded"}
											</dd>
											<dt>Delivery</dt>
											<dd>Delivery not recorded on this attempt</dd>
										</dl>
									</section>
								)}
							</Show>
							<Show when={evidence.attempts() === "error"}>
								<output class="g2-attempt-unavailable">
									Attempt history unavailable.{" "}
									<button type="button" class="focus-ring" onClick={evidence.retryAttempts}>
										Retry
									</button>
								</output>
							</Show>
						</div>
						<aside aria-label="Issue properties">
							<h3>Properties</h3>
							<p>
								<IssueStateMark status={item().status} category={name(item().status).category} />
								{name(item().status).name}
							</p>
							<p>
								<IssueGlyph name="issue-unassigned" />
								{item().owner?.name ?? "Unassigned"}
							</p>
							<Show when={item().branch}>
								<p>
									<IssueGlyph name="detail-branch" />
									{item().branch}
								</p>
							</Show>
							<h3>Requirement</h3>
							<IssueRequirementRows
								project={props.project}
								evidence={evidence}
								follow={props.onFollow}
							/>
							<h3>Project</h3>
							<p>
								<IssueGlyph name="issue-project" />
								{props.projectName}
							</p>
						</aside>
					</>
				)}
			</Show>
		</section>
	);
}

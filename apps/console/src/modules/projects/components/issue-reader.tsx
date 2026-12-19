import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";

import { fetchProjectAttemptFacts, type LegacyRun } from "@/lib/project-attempt-facts";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useAuth } from "@/modules/auth";
import { notify } from "@/kit";
import { draftsStore, taskDraft } from "@/modules/chat/stores/drafts";
import { useProjectCreation, useWorkspaces } from "@/modules/workspaces";
import { useNavigate } from "@solidjs/router";
import { workspaceHref } from "@/lib/active-workspace";

import { projectsService } from "../services/projects.service";
import {
	documentRequirementHref,
	listRequirementRevisions,
	requirementLabel,
	type RequirementVersionSummary,
} from "../services/requirement-revisions";
import { stateOf } from "../lib/workflow";
import type { Task, WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";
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
}): JSX.Element {
	const auth = useAuth();
	const canEdit = useProjectCreation();
	const memberships = useWorkspaces();
	const navigate = useNavigate();
	type RecordState =
		| { tag: "loading" }
		| { tag: "error" }
		| { tag: "missing" }
		| { tag: "ready"; issue: Task };
	const [record, setRecord] = createSignal<RecordState>({ tag: "loading" });
	const [refs, setRefs] = createSignal<RequirementVersionSummary[] | "error" | "loading">(
		"loading",
	);
	const [revision, retry] = createSignal(0),
		[refRevision, retryRefs] = createSignal(0);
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
	createEffect(
		() => [auth.token(), context(), props.project, refRevision()] as const,
		([token, , slug]) => {
			let current = true;
			setRefs("loading");
			if (!token || !slug) {
				setRefs("error");
				return;
			}
			void listRequirementRevisions(token, slug)
				.then((items) => {
					if (current) setRefs(items);
				})
				.catch(() => {
					if (current) setRefs("error");
				});
			return () => {
				current = false;
			};
		},
	);
	const [attempts, setAttempts] = createSignal<LegacyRun[] | "loading" | "unavailable">("loading");
	const [attemptRevision, retryAttempts] = createSignal(0);
	createEffect(
		() =>
			[
				auth.token(),
				context(),
				props.project,
				props.number,
				scopeFor(placementsStore.environmentOf(props.project)),
				attemptRevision(),
			] as const,
		([token, , slug, number, scope]) => {
			let current = true;
			setAttempts("loading");
			if (!token || !slug) {
				setAttempts("unavailable");
				return;
			}
			void fetchProjectAttemptFacts(token, scope, slug, undefined, number)
				.then((result) => {
					if (current)
						setAttempts(
							result.attempts.filter(
								(attempt) => attempt.project === slug && attempt.taskNumber === number,
							),
						);
				})
				.catch(() => {
					if (current) setAttempts("unavailable");
				});
			return () => {
				current = false;
			};
		},
	);
	const latestAttempt = () => {
		const items = attempts(),
			it = issue(),
			ws = memberships.current()?.id;
		if (!Array.isArray(items) || !it || !ws) return null;
		return (
			items.find(
				(run) =>
					run.workspaceId === ws &&
					run.taskKey === it.key &&
					Date.parse(run.createdAt) >= Date.parse(it.createdAt),
			) ?? null
		);
	};
	const issue = () => {
		const s = record();
		return s.tag === "ready" ? s.issue : null;
	};
	const linked = () => {
		const records = refs(),
			it = issue();
		return !Array.isArray(records) || !it
			? []
			: records.filter((r) =>
					r.linkedIssues.some((link) => link.number === it.number && link.key === it.key),
				);
	};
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

	const link = (href: string, label: string) => (
		<a
			href={href}
			class="focus-ring"
			onClick={(event) => {
				if (!props.onFollow || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
					return;
				event.preventDefault();
				props.onFollow(href);
			}}
		>
			{label}
		</a>
	);
	return (
		<section class="g2-issue-reader" aria-label="Issue preview">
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
							<h2>{item().title}</h2>
							<Show when={item().description}>
								<p class="g2-issue-description">{item().description}</p>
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
							<Show when={latestAttempt()}>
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
											<dd>Not recorded</dd>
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
							<Show when={attempts() === "unavailable"}>
								<output class="g2-attempt-unavailable">
									Attempt history unavailable.{" "}
									<button
										type="button"
										class="focus-ring"
										onClick={() => retryAttempts((n) => n + 1)}
									>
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
							<Show when={refs() !== "loading"} fallback={<output>Loading requirements…</output>}>
								<Show
									when={refs() !== "error"}
									fallback={
										<p>
											Could not load requirements.{" "}
											<button
												class="focus-ring"
												type="button"
												onClick={() => retryRefs((n) => n + 1)}
											>
												Retry
											</button>
										</p>
									}
								>
									<Show when={linked().length} fallback={<p>No linked requirement</p>}>
										<For each={linked()}>
											{(ref) => (
												<div class="g2-issue-reference">
													<IssueGlyph name="requirement" />
													<span>
														{ref.sourceKind === "document"
															? link(
																	documentRequirementHref(props.project, ref),
																	`${ref.title} · v${ref.revision}`,
																)
															: `${ref.title} · v${ref.revision}`}
														<small>{requirementLabel(ref)}</small>
													</span>
												</div>
											)}
										</For>
									</Show>
								</Show>
							</Show>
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

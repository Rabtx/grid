import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";

import { BackIcon, CloseIcon, Dialog } from "@/kit";
import {
	checkObservation,
	checkPolicy,
	fetchProjectAttemptFacts,
	type LegacyRun,
} from "@/lib/project-attempt-facts";
import { useAuth } from "@/modules/auth";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspaces } from "@/modules/workspaces";

import {
	documentRequirementHref,
	listRequirementRevisions,
	requirementLabel,
	type RequirementVersionSummary,
} from "../services/requirement-revisions";
import type { Task, WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";

type EvidenceIssue = Pick<Task, "number" | "key" | "createdAt">;

/** Evidence attaches only to this project, workspace, issue identity and particular run. */
export function useIssueEvidence(props: { project: string; issue: EvidenceIssue | null }) {
	const auth = useAuth();
	const memberships = useWorkspaces();
	const [refs, setRefs] = createSignal<RequirementVersionSummary[] | "error" | "loading">(
		"loading",
	);
	const [required, setRequired] = createSignal<readonly string[] | null>(null);
	const [attempts, setAttempts] = createSignal<LegacyRun[] | "error" | "loading">("loading");
	const [refRevision, setRefRevision] = createSignal(0);
	const [attemptRevision, setAttemptRevision] = createSignal(0);
	createEffect(
		() => [auth.token(), memberships.current()?.id, props.project, refRevision()] as const,
		([token, workspace, slug]) => {
			let active = true;
			setRefs("loading");
			if (!token || !workspace || !slug) {
				setRefs("error");
				return;
			}
			void listRequirementRevisions(token, slug).then(
				(records) => {
					if (active) setRefs(records);
				},
				() => {
					if (active) setRefs("error");
				},
			);
			return () => {
				active = false;
			};
		},
	);
	createEffect(
		() =>
			[
				auth.token(),
				memberships.current()?.id,
				props.project,
				props.issue?.number,
				scopeFor(placementsStore.environmentOf(props.project)),
				attemptRevision(),
			] as const,
		([token, workspace, slug, number, scope]) => {
			let active = true;
			setRequired(null);
			setAttempts("loading");
			if (!token || !workspace || !slug) {
				setAttempts("error");
				return;
			}
			if (number === undefined) return;
			void fetchProjectAttemptFacts(token, scope, slug, undefined, number).then(
				(result) => {
					if (!active) return;
					setRequired(result.currentRequiredChecks);
					setAttempts(
						Array.isArray(result.attempts)
							? result.attempts.filter(
									(attempt) =>
										attempt.workspaceId === workspace &&
										attempt.project === slug &&
										attempt.taskNumber === number,
								)
							: "error",
					);
				},
				() => {
					if (active) setAttempts("error");
				},
			);
			return () => {
				active = false;
			};
		},
	);
	const linked = createMemo(() => {
		const source = refs();
		const issue = props.issue;
		return !Array.isArray(source) || !issue
			? []
			: source.filter(
					(ref) =>
						ref.workspaceId === memberships.current()?.id &&
						ref.linkedIssues.some((link) => link.number === issue.number && link.key === issue.key),
				);
	});
	const latest = createMemo(() => {
		const items = attempts();
		const issue = props.issue;
		return !Array.isArray(items) || !issue
			? null
			: (items
					.filter(
						(run) =>
							run.workspaceId === memberships.current()?.id &&
							run.project === props.project &&
							run.taskKey === issue.key &&
							Date.parse(run.createdAt) >= Date.parse(issue.createdAt),
					)
					.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null);
	});
	return {
		refs,
		required,
		attempts,
		linked,
		latest,
		retryRefs: () => setRefRevision((n) => n + 1),
		retryAttempts: () => setAttemptRevision((n) => n + 1),
	};
}
type Evidence = ReturnType<typeof useIssueEvidence>;

export function IssueRequirementRows(props: {
	project: string;
	evidence: Evidence;
	follow?: (href: string) => void;
}): JSX.Element {
	return (
		<Show
			when={props.evidence.refs() !== "loading"}
			fallback={<output>Loading requirements…</output>}
		>
			<Show
				when={props.evidence.refs() !== "error"}
				fallback={
					<p>
						Could not load requirements.{" "}
						<button type="button" class="focus-ring" onClick={props.evidence.retryRefs}>
							Retry
						</button>
					</p>
				}
			>
				<For each={props.evidence.linked()} fallback={<p>No linked requirement</p>}>
					{(ref) => {
						const label = () => ref.title + " · v" + ref.revision;
						const href = () => documentRequirementHref(props.project, ref);
						return (
							<div class="g2-issue-reference">
								<IssueGlyph name="requirement" />
								<span>
									<Show when={ref.sourceKind === "document"} fallback={label()}>
										<a
											class="focus-ring"
											href={href()}
											onClick={(event) => {
												if (
													!props.follow ||
													event.metaKey ||
													event.ctrlKey ||
													event.shiftKey ||
													event.altKey
												)
													return;
												event.preventDefault();
												props.follow(href());
											}}
										>
											{label()}
										</a>
									</Show>
									<small>{requirementLabel(ref)}</small>
								</span>
							</div>
						);
					}}
				</For>
			</Show>
		</Show>
	);
}

export function PhoneIssueHeader(props: { issueKey: string; onClose: () => void }): JSX.Element {
	return (
		<header class="g2-phone-issue-top">
			<button
				type="button"
				class="g2-issue-icon focus-ring"
				aria-label="Close task"
				title="Back to Issues"
				onClick={props.onClose}
			>
				<IssueGlyph name="phone-back" fallback={<BackIcon />} />
			</button>
			<span>{props.issueKey}</span>
		</header>
	);
}

export function IssuePropertiesSheet(props: {
	open: boolean;
	onClose: () => void;
	task: Task;
	state: WorkflowState;
	project: string;
	projectName: string;
	evidence: Evidence;
	statusControl?: JSX.Element;
	assigneeControl?: JSX.Element;
	extra?: JSX.Element;
}): JSX.Element {
	return (
		<Dialog open={props.open} onClose={props.onClose} title="Issue properties" width="23.5rem" bare>
			<div data-g2-issue-properties>
				<header>
					<div>
						<h2>Issue properties</h2>
						<p>{props.task.key}</p>
					</div>
					<button
						type="button"
						class="g2-issue-icon focus-ring"
						aria-label="Close properties"
						onClick={props.onClose}
					>
						<IssueGlyph name="phone-properties-close" fallback={<CloseIcon />} />
					</button>
				</header>
				<dl>
					<dt>Status</dt>
					<dd>
						<Show
							when={props.statusControl}
							fallback={
								<span>
									<IssueStateMark
										status={props.state.key}
										category={props.state.category}
										responsive
									/>
									{props.state.name}
								</span>
							}
						>
							{props.statusControl}
						</Show>
					</dd>
					<dt>Assignee</dt>
					<dd>
						<Show
							when={props.assigneeControl}
							fallback={
								<span>
									<IssueGlyph name="phone-sheet-unassigned" />
									{props.task.owner?.name ?? "Unassigned"}
								</span>
							}
						>
							{props.assigneeControl}
						</Show>
					</dd>
					<dt>Project</dt>
					<dd>
						<span>
							<IssueGlyph name="phone-project" />
							{props.projectName}
						</span>
					</dd>
				</dl>
				<div class="g2-properties-requirement">
					<h3>Linked document</h3>
					<IssueRequirementRows project={props.project} evidence={props.evidence} />
				</div>
				{props.extra}
			</div>
		</Dialog>
	);
}

const issueDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
function displayDate(value: string): string {
	const date = new Date(value);
	return Number.isNaN(date.valueOf()) ? "" : issueDate.format(date);
}

/** Never equate a checkpoint, a status or submission for review with human acceptance. */
export function IssueLatestAttempt(props: { evidence: Evidence }): JSX.Element {
	return (
		<section class="g2-issue-latest" aria-label="Latest attempt">
			<h3>Latest attempt</h3>
			<Show
				when={props.evidence.latest()}
				fallback={
					<Show
						when={props.evidence.attempts() !== "loading"}
						fallback={<output>Loading attempt…</output>}
					>
						<Show
							when={props.evidence.attempts() !== "error"}
							fallback={
								<p>
									Attempt history unavailable.{" "}
									<button type="button" class="focus-ring" onClick={props.evidence.retryAttempts}>
										Retry
									</button>
								</p>
							}
						>
							<p>No recorded attempt</p>
							<small>{checkPolicy(props.evidence.required())}</small>
						</Show>
					</Show>
				}
			>
				{(attempt) => (
					<>
						<strong>
							Attempt{" "}
							{/^(?:attempt-)([0-9]+)$/i.exec(attempt().attemptId)?.[1] ??
								attempt().attemptId.slice(0, 8)}
						</strong>
						<p>
							{displayDate(attempt().createdAt)} · {attempt().runState.replaceAll("_", " ")}
						</p>
						<Show when={attempt().checkpoint}>
							{(checkpoint) => (
								<p>
									Candidate PR #{checkpoint().pull} · {checkpoint().head.slice(0, 12)}
								</p>
							)}
						</Show>
						<p>{checkObservation(attempt())}</p>
						<small>{checkPolicy(props.evidence.required())}</small>
						<p>
							{attempt().submittedForReview
								? "Submitted for review. No acceptance recorded."
								: "No acceptance recorded."}
						</p>
						<small>Integration and release not recorded</small>
					</>
				)}
			</Show>
		</section>
	);
}

export function IssueTimeline(props: { task: Pick<Task, "createdAt" | "updatedAt"> }): JSX.Element {
	return (
		<section class="g2-issue-timeline" aria-label="Issue activity">
			<h3>Activity</h3>
			<p>
				<time datetime={props.task.createdAt}>{displayDate(props.task.createdAt)}</time> · Issue
				created
			</p>
			<Show when={props.task.createdAt !== props.task.updatedAt}>
				<p>
					<time datetime={props.task.updatedAt}>{displayDate(props.task.updatedAt)}</time> · Last
					updated
				</p>
			</Show>
		</section>
	);
}

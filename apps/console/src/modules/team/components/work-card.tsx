import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";

import { Alert, Badge, Button, ButtonLink, Dialog, Field, Textarea } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";

import { RUN_STATE } from "../lib/run-state";
import { teamService } from "../services/team.service";
import type { ReviewEvidence, ReviewTarget, TrackedWork, WorkVerdict } from "../types/team.types";

function nextStep(card: TrackedWork) {
	if (card.verdict)
		return card.verdict.decision === "accept"
			? "Accepted for this commit only. Merge and release are separate."
			: "Open the same task to revise it. No agent has restarted.";
	const run = card.run;
	if (!run) return "Open the task to assign work or start a teammate.";
	switch (run.state) {
		case "queued":
			return "Waiting for a free teammate slot.";
		case "planning":
			return "The teammate is preparing a plan.";
		case "plan_ready":
			return "Read the plan and approve it on the task to start.";
		case "needs_you":
			return run.error ?? "Open the task to resolve the blocker.";
		case "stopped":
			return "Open the task to retry when ready.";
		case "working":
			return run.verifying ? "Verifying or repairing the change." : "Work is in progress.";
		case "review":
			return card.revision
				? "Waiting for human QA."
				: "No verified revision. Acceptance is unavailable.";
	}
}

type Props = {
	work: TrackedWork;
	source: string;
	scope: string;
	reviewer: (id: string) => string;
	onSave: (work: TrackedWork) => void;
};

/** The same work card in the room on desktop and touch. CI is not a person's verdict. */
export function WorkCard(props: Props): JSX.Element {
	const [target, setTarget] = createSignal<ReviewTarget | null>(null);
	const run = () => props.work.run;
	const status = () =>
		props.work.verdict
			? props.work.verdict.decision === "accept"
				? "Accepted revision"
				: "Changes requested"
			: run()
				? RUN_STATE[run()!.state].label
				: "Tracked";
	const path = () => workspaceHref(`/board/${props.work.project}/tasks/${props.work.number}`);
	function open() {
		const { run, revision, message } = props.work;
		if (run && revision) setTarget({ runId: run.id, message, ...revision });
	}
	return (
		<section
			aria-label="Tracked work"
			class="surface-card mt-2 flex min-w-0 flex-col gap-2 wrap-anywhere p-3 text-body text-fg-muted"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="text-caption">
					{props.work.project} · {props.work.key}
				</span>
				<Badge
					tone={
						props.work.verdict?.decision === "send_back"
							? "warning"
							: props.work.verdict
								? "success"
								: "neutral"
					}
				>
					{status()}
				</Badge>
			</div>
			<p class="font-medium text-fg">{props.work.title}</p>
			<p>Owner · {props.work.owner ?? "Unassigned"}</p>
			<p>{nextStep(props.work)}</p>
			<Show when={props.work.revision}>
				{(revision) => (
					<div class="flex flex-wrap items-center gap-x-2 border-t border-line pt-1">
						<a
							class="focus-ring inline-flex min-h-11 items-center text-accent hover:underline"
							href={workspaceHref(`/pulls/${props.work.project}/${revision().pullNumber}`)}
						>
							PR #{revision().pullNumber}
						</a>
						<span>
							CI passed on <code title={revision().head}>{revision().head.slice(0, 12)}</code>
						</span>
					</div>
				)}
			</Show>
			<Show when={props.work.verdict}>
				{(verdict) => (
					<>
						<p class="text-caption">
							Human QA · {props.reviewer(verdict().userId)} ·{" "}
							{new Date(verdict().at).toLocaleString()}
						</p>
						<p class="whitespace-pre-wrap text-fg">{verdict().note}</p>
					</>
				)}
			</Show>
			<div class="flex flex-wrap gap-2">
				<Show when={props.work.canReview}>
					<Button variant="primary" onClick={open}>
						Review work
					</Button>
				</Show>
				<ButtonLink variant="secondary" href={path()}>
					Open task
				</ButtonLink>
				<Show when={props.work.run?.sessionId}>
					{(id) => (
						<ButtonLink variant="ghost" href={workspaceHref(`/chat/${props.work.project}/${id()}`)}>
							Open thread
						</ButtonLink>
					)}
				</Show>
			</div>
			<Show when={target()} keyed>
				{(snapshot) => (
					<ReviewWork
						target={snapshot}
						scope={props.scope}
						source={props.source}
						onClose={() => setTarget(null)}
						onSave={(work) => {
							setTarget(null);
							props.onSave(work);
						}}
					/>
				)}
			</Show>
		</section>
	);
}

/** Never substitute a newer run/commit while the reviewer is writing. The runner checks again on save. */
function ReviewWork(props: {
	target: ReviewTarget;
	scope: string;
	source: string;
	onClose: () => void;
	onSave: (work: TrackedWork) => void;
}): JSX.Element {
	const auth = useAuth();
	const [evidence, setEvidence] = createSignal<ReviewEvidence | null>(null);
	const [note, setNote] = createSignal("");
	const [error, setError] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const ready = () => !!evidence() && !!note().trim() && !busy();
	async function check(decision?: WorkVerdict["decision"]) {
		const token = auth.token();
		if (!token || busy() || (decision && !ready())) return;
		setBusy(true);
		setError("");
		try {
			if (!decision) setEvidence(await teamService.inspect(token, props.scope, props.target));
			else
				props.onSave(
					await teamService.review(token, props.scope, props.target, decision, note().trim()),
				);
		} catch (cause) {
			setEvidence(null);
			setError(cause instanceof Error ? cause.message : "Could not verify this revision.");
		} finally {
			setBusy(false);
		}
	}
	onSettled(() => {
		void check();
	});
	return (
		<Dialog
			open
			title="Review work"
			onClose={props.onClose}
			description="Your note is visible to the team. Neither action starts an agent, merges or deploys."
			footer={
				<>
					<Button variant="secondary" disabled={!ready()} onClick={() => void check("send_back")}>
						Send back
					</Button>
					<Button variant="primary" disabled={!ready()} onClick={() => void check("accept")}>
						Accept revision
					</Button>
				</>
			}
		>
			<div class="flex flex-col gap-3 wrap-anywhere text-body text-fg-muted">
				<blockquote class="max-h-24 overflow-y-auto border-l-2 border-line pl-2">
					{props.source}
				</blockquote>
				<p>
					PR #{props.target.pullNumber} · <code>{props.target.head}</code>
				</p>
				<Show when={busy()}>
					<output>Checking the board, commit and required checks…</output>
				</Show>
				<Show when={error()}>
					<Alert title={error()} tone="danger">
						<Button size="sm" onClick={() => void check()}>
							Check again
						</Button>
					</Alert>
				</Show>
				<Show when={evidence()}>
					{(proof) => (
						<>
							<p class="text-fg">Required checks passed: {proof().checks.join(", ")}</p>
							<Show when={proof().description}>
								<p class="max-h-36 overflow-y-auto whitespace-pre-wrap">{proof().description}</p>
							</Show>
						</>
					)}
				</Show>
				<Field label="Human QA: What did you test or what needs to change?">
					{(id) => (
						<Textarea
							id={id}
							maxlength={1000}
							value={note()}
							onInput={(event) => setNote(event.currentTarget.value)}
						/>
					)}
				</Field>
			</div>
		</Dialog>
	);
}

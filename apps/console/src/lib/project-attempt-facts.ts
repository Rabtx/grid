import { runnerCall } from "@/lib/runner-client";

export type LegacyRun = {
	kind: "legacy";
	attemptId: string;
	workspaceId: string;
	project: string;
	taskNumber: number;
	taskKey: string;
	taskTitle: string;
	teammateId: string;
	fromRun: string | null;
	createdAt: string;
	endedAt: string | null;
	runState: string;
	submittedForReview: boolean;
	checks: "not-recorded";
	lastCheck?: {
		status: "passed" | "failed" | "blocked";
		head: string | null;
		pull: number | null;
		observedAt: string;
	} | null;
	decision: "not-recorded";
	checkpoint: { head: string; pull: number } | null;
};
export type ProjectHistory = {
	project: string;
	hasMore: boolean;
	currentRequiredChecks: readonly string[] | null;
	attempts: LegacyRun[];
};
export function fetchProjectAttemptFacts(
	token: string,
	scope: string,
	project: string,
	selected?: string,
	task?: number,
	session?: string,
) {
	const query = new URLSearchParams({ project });
	if (session !== undefined) query.set("session", session);
	if (task !== undefined) query.set("task", String(task));
	if (selected) query.set("attempt", selected);
	return runnerCall<ProjectHistory>(scope + "/teammates/attempt-facts?" + query, token);
}

/** Today's policy is independent of what ran on a historical revision. */
export function checkPolicy(required: readonly string[] | null | undefined): string {
	if (!Array.isArray(required)) return "Current check policy unavailable";
	return required.length
		? "Required now · " + required.join(", ")
		: "No required checks configured now";
}
export function checkObservation(run: Pick<LegacyRun, "lastCheck" | "checkpoint">): string {
	const check = run.lastCheck;
	if (check?.status === "blocked") return "Checks blocked · evidence incomplete";
	if (
		check &&
		(check.status === "failed" || check.status === "passed") &&
		check.head &&
		/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(check.head) &&
		Number.isSafeInteger(check.pull) &&
		(check.pull ?? 0) > 0
	)
		return "Checks " + check.status + " · PR #" + check.pull + " · " + check.head.slice(0, 12);
	return run.checkpoint
		? "Historical checkpoint only · individual results unavailable"
		: "No check results recorded";
}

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

import type { TeammateRun } from "./store";

/** A legacy review means submission for review; it proves neither verification nor acceptance. */
export function projectAttemptFacts(
	run: Pick<
		TeammateRun,
		"id" | "workspaceId" | "project" | "taskNumber" | "state" | "fromRun" | "createdAt" | "endedAt"
	>,
) {
	return {
		kind: "legacy" as const,
		attemptId: run.id,
		workspaceId: run.workspaceId,
		project: run.project,
		taskNumber: run.taskNumber,
		fromRun: run.fromRun,
		createdAt: run.createdAt,
		endedAt: run.endedAt,
		runState: run.state,
		submittedForReview: run.state === "review",
		checks: "not-recorded" as const,
		decision: "not-recorded" as const,
	};
}

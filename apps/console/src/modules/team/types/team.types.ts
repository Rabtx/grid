/** Where a card a teammate took stands (see the runner's `teammates/store.ts`). */
export type RunState =
	| "queued"
	| "planning"
	| "plan_ready"
	| "working"
	| "review"
	| "needs_you"
	| "stopped";

/** One card a teammate took on. */
export type TeammateRun = {
	id: string;
	teammateId: string;
	project: string;
	taskNumber: number;
	taskKey: string;
	taskTitle: string;
	ownerId: string;
	sessionId: string | null;
	state: RunState;
	verdict?: WorkVerdict;
	branch: string | null;
	fromRun: string | null;
	error: string | null;
	createdAt: string;
	updatedAt: string;
	endedAt: string | null;
};

/** A teammate's scorecard. */
export type TeammateStats = {
	teammateId: string;
	active: number;
	queued: number;
	finished: number;
	stuck: number;
	stopped: number;
	successRate: number | null;
	medianMinutes: number | null;
	costUsd: number;
	lessons: number;
};

/** Something a teammate learned, or proposes to. */
export type TeammateLesson = {
	id: string;
	teammateId: string;
	text: string;
	state: "proposed" | "kept";
	sessionId: string | null;
	createdAt: string;
};

/** A card to give a teammate. */
export type CardInput = { number: number; key: string; title: string; description: string };

export type ChatProfile = { id: string; name: string; icon: string };
export type ChatAuthor = { userId: string } | { agent: ChatProfile } | { system: true };
export type TeamMessage = {
	id: number;
	author: ChatAuthor;
	text: string;
	createdAt: string;
	idea?: string;
	replyTo?: { id: number; author: ChatAuthor; text: string };
	target?: ChatProfile;
	thread?: { project: string; id: string };
};
export type Participation = { mode: "automatic" | "direct" | "quiet"; typing: string | null };
export type TeamPost = {
	startThread?: boolean;
	requestId: string;
	text: string;
	replyTo?: number;
	target?: string;
	project?: string;
};

export type WorkRevision = { head: string; pullNumber: number };
export type WorkVerdict = WorkRevision & {
	decision: "accept" | "send_back";
	checks: string[];
	note: string;
	userId: string;
	at: string;
};
export type TrackedWork = {
	message: number;
	project: string;
	number: number;
	key: string;
	title: string;
	createdAt: string;
	owner: string | null;
	run: (Pick<TeammateRun, "id" | "state" | "error" | "sessionId"> & { verifying: boolean }) | null;
	revision: WorkRevision | null;
	verdict: WorkVerdict | null;
	canReview: boolean;
};
export type ReviewTarget = WorkRevision & { message: number; runId: string };
export type ReviewEvidence = WorkRevision & { checks: string[]; description: string | null };

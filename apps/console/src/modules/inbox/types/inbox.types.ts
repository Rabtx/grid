/** Which kind of wait an inbox item is, which decides how the row reads and its icon. */
export type InboxKind =
	| "approval"
	| "turn_done"
	| "turn_error"
	| "pull_review"
	| "pull_checks"
	| "incident_open"
	| "incident_resolved"
	/** A spending limit nearly or fully used (Settings → Spending). */
	| "budget"
	/** A teammate's card: a plan to approve or done; or a lesson it wants to keep. */
	| "teammate";

/** One thing waiting on a person, across every project. */
export type InboxItem = {
	/** Stable per event, so the same thing arriving twice is one row. */
	id: string;
	kind: InboxKind;
	project: string;
	/** The thread's or pull request's own name, so a row is recognisable on its own. */
	title: string;
	/** The line under it: what is waiting, or what went wrong. */
	body: string;
	/** Where the row goes: a chat, or a project's pull requests. */
	url: string;
	createdAt: string;
	readAt: string | null;
	/** A live request or plan, still waiting even when this viewer has read it. */
	pending?: boolean;
	/** Runner that last confirmed this item, attached locally for partial outages. */
	scope?: string;
};

/** What the page reads in one go. */
export type InboxView = {
	items: InboxItem[];
	unread: number;
	/** Whether GitHub answered: false is a hint to connect it, not a failure. */
	github: boolean;
};

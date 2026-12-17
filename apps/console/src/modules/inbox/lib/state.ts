import type { InboxItem } from "../types/inbox.types";

/** Reading a request acknowledges the notification. Only answering it ends the wait. */
export function needsAttention(item: InboxItem): boolean {
	return item.pending === true || item.readAt === null;
}

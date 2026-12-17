import type { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { openPrivateDatabase } from "../private-database";

/**
 * What kind of thing is waiting, which decides how a row reads and which icon it gets. The three
 * agent kinds are the ones push notifications already speak for; the two GitHub kinds arrive from
 * a refresh instead (see `github.ts`); `budget` is a spending limit nearly or fully used.
 */
const INBOX_KINDS = [
	"approval",
	"turn_done",
	"turn_error",
	"pull_review",
	"pull_checks",
	"incident_open",
	"incident_resolved",
	"budget",
	"teammate",
] as const;

export type InboxKind = (typeof INBOX_KINDS)[number];

/** One thing waiting for a person, as the Inbox lists it. */
export type InboxItem = {
	/** Stable per event, so the same thing arriving twice is one row. */
	id: string;
	workspaceId: string;
	kind: InboxKind;
	project: string;
	/** The thread or pull request's own name, so a row is recognisable on its own. */
	title: string;
	/** The line of context under it: what is waiting, or what went wrong. */
	body: string;
	/** Where tapping the row goes: a chat, or a project's pull requests. */
	url: string;
	createdAt: string;
	readAt: string | null;
	/** Still waiting on a decision, independently of this viewer having read it. */
	pending?: boolean;
};

/**
 * An item to keep. `id` decides whether it is new; `readAt` is never taken from here. `ownerId`
 * narrows it to one person: a GitHub item is what that person's own GitHub sign-in answered, so
 * nobody else in the workspace sees it. Left out, the item is the workspace's, like its threads.
 */
export type InboxDraft = Omit<InboxItem, "readAt" | "pending"> & { ownerId?: string | null };

/** The most rows one list answers with. The unread count is still counted in full. */
const LIST_LIMIT = 200;

/** The rows a person may see in a workspace: the workspace's own, and those that are theirs. */
const VISIBLE = "workspace_id = ? AND (owner_id IS NULL OR owner_id = ?)";

// The decision owner (thread or teammate run) settles read_at for everyone. Until then,
// opening the item records only a per-person receipt, never an answer.
const DECISION = "(kind = 'approval' OR (kind = 'teammate' AND id GLOB 'teammate:*:plan'))";
const PENDING = `(read_at IS NULL AND ${DECISION})`;
const SEEN =
	"(SELECT seen_at FROM inbox_decision_seen WHERE item_id = inbox_items.id AND viewer = ?)";

type Row = {
	id: string;
	workspace_id: string;
	kind: string;
	project: string;
	title: string;
	body: string;
	url: string;
	created_at: string;
	read_at: string | null;
	seen_at: string | null;
	pending: number;
};

function toItem(row: Row): InboxItem {
	return {
		id: row.id,
		workspaceId: row.workspace_id,
		kind: row.kind as InboxKind,
		project: row.project,
		title: row.title,
		body: row.body,
		url: row.url,
		createdAt: row.created_at,
		readAt: row.seen_at ?? row.read_at,
		...(row.pending ? { pending: true } : {}),
	};
}

/**
 * Everything waiting on the people in a workspace, in the runner's chat database beside the
 * conversations themselves. Rows are keyed by the event that made them, so an agent that ends two
 * turns while someone is away leaves two rows, and a hook that fires twice leaves one.
 */
export class InboxStore {
	private readonly db: Database;

	constructor(path: string) {
		if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
		this.db = openPrivateDatabase(path);
		this.db.exec("PRAGMA journal_mode = WAL");
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS inbox_items (
				id TEXT PRIMARY KEY,
				workspace_id TEXT NOT NULL,
				kind TEXT NOT NULL,
				project TEXT NOT NULL,
				title TEXT NOT NULL,
				body TEXT NOT NULL,
				url TEXT NOT NULL,
				created_at TEXT NOT NULL,
				read_at TEXT,
				owner_id TEXT
			);
			CREATE INDEX IF NOT EXISTS inbox_by_workspace ON inbox_items (workspace_id, created_at);
			CREATE TABLE IF NOT EXISTS inbox_decision_seen (
				item_id TEXT NOT NULL REFERENCES inbox_items(id) ON DELETE CASCADE,
				viewer TEXT NOT NULL,
				seen_at TEXT NOT NULL,
				PRIMARY KEY (item_id, viewer)
			);
			CREATE TABLE IF NOT EXISTS inbox_removed (
				id TEXT PRIMARY KEY,
				removed_at TEXT NOT NULL
			);
		`);
		const columns = this.db.query<{ name: string }, []>("PRAGMA table_info(inbox_items)").all();
		if (!columns.some((column) => column.name === "owner_id")) {
			this.db.exec("ALTER TABLE inbox_items ADD COLUMN owner_id TEXT");
		}
	}

	/**
	 * Keeps an item, or leaves the one already there under the same id. A row that has been read
	 * stays read: the person dealt with it, and the same event asking again would be noise.
	 */
	keep(draft: InboxDraft): void {
		// Deleted by a person: the same event arriving again (a GitHub refresh) stays deleted.
		if (this.db.query("SELECT 1 FROM inbox_removed WHERE id = ?").get(draft.id)) return;
		this.db
			.query(
				`INSERT INTO inbox_items (id, workspace_id, kind, project, title, body, url, created_at, owner_id)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT (id) DO UPDATE SET title = excluded.title, body = excluded.body`,
			)
			.run(
				draft.id,
				draft.workspaceId,
				draft.kind,
				draft.project,
				draft.title,
				draft.body,
				draft.url,
				draft.createdAt,
				draft.ownerId ?? null,
			);
	}

	/**
	 * Reconcile from one complete local snapshot, not the read timestamp. This also restores
	 * live items hidden or deleted by an older console and retires interrupted/ended threads.
	 */
	syncDecisions(workspace: string, live: readonly InboxDraft[]): void {
		const previous = new Set(
			this.db
				.query<{ id: string }, [string]>(
					`SELECT id FROM inbox_items WHERE workspace_id = ? AND ${PENDING}`,
				)
				.all(workspace)
				.map((row) => row.id),
		);
		this.db.transaction(() => {
			for (const draft of live) {
				if (draft.workspaceId !== workspace || previous.delete(draft.id)) continue;
				this.db.query("DELETE FROM inbox_removed WHERE id = ?").run(draft.id);
				this.keep(draft);
				this.db
					.query("UPDATE inbox_items SET read_at = NULL WHERE id = ? AND workspace_id = ?")
					.run(draft.id, workspace);
			}
			for (const id of previous) this.settle(id);
		})();
	}

	/**
	 * Pending decisions before ordinary activity, newest first, with this viewer’s read state.
	 * Two items from the same moment (a review and a failing check on one pull request) fall back to the id, so the
	 * list does not reorder itself between two reads of the same page. A row is dropped once it is
	 * old and read: the list is what is waiting, not a history. At most `LIST_LIMIT` rows, so a
	 * workspace that never reads its inbox does not answer with all of it.
	 */
	list(
		workspaceId: string,
		viewer: string,
		keepReadFor: number = READ_RETENTION_MS,
	): {
		items: InboxItem[];
		unread: number;
	} {
		this.prune(workspaceId, keepReadFor);
		const rows = this.db
			.query<Row, [string, string, string, number]>(
				`SELECT *, ${PENDING} AS pending, ${SEEN} AS seen_at FROM inbox_items
				 WHERE ${VISIBLE} ORDER BY pending DESC, created_at DESC, id DESC LIMIT ?`,
			)
			.all(viewer, workspaceId, viewer, LIST_LIMIT);
		return { items: rows.map(toItem), unread: this.unread(workspaceId, viewer) };
	}

	/** How many are waiting unread for this person, for the sidebar's count. */
	unread(workspaceId: string, viewer: string): number {
		return (
			this.db
				.query<{ n: number }, [string, string, string]>(
					`SELECT COUNT(*) AS n FROM inbox_items WHERE ${VISIBLE} AND read_at IS NULL AND ${SEEN} IS NULL`,
				)
				.get(workspaceId, viewer, viewer)?.n ?? 0
		);
	}

	/**
	 * Marks one item read, or every one this person can see when `id` is left out. Scoped to the
	 * workspace and to what the person sees, so nobody clears what is not theirs, and told how
	 * many rows it actually changed.
	 */
	read(workspaceId: string, viewer: string, id?: string): number {
		return this.mark(
			workspaceId,
			viewer,
			id === undefined ? "" : "AND id = ?",
			id === undefined ? [] : [id],
		);
	}

	private mark(workspace: string, viewer: string, filter: string, values: string[]): number {
		const now = new Date().toISOString();
		const where = `${VISIBLE} AND read_at IS NULL ${filter}`;
		return this.db.transaction(() => {
			const seen = this.db
				.query(`INSERT OR IGNORE INTO inbox_decision_seen (item_id, viewer, seen_at)
				SELECT id, ?, ? FROM inbox_items WHERE ${where} AND ${DECISION}`)
				.run(viewer, now, workspace, viewer, ...values);
			const read = this.db
				.query(`UPDATE inbox_items SET read_at = ?
				WHERE ${where} AND NOT ${DECISION}`)
				.run(now, workspace, viewer, ...values);
			return seen.changes + read.changes;
		})();
	}

	/**
	 * Deletes items this person can see: the ones named, or every read one with `read`. They stay
	 * deleted if the same event is kept again. How many went.
	 */
	remove(
		workspaceId: string,
		viewer: string,
		which: { ids?: readonly string[]; read?: boolean },
	): number {
		return this.db.transaction(() => {
			const ids = which.read
				? this.db
						.query<{ id: string }, [string, string]>(
							`SELECT id FROM inbox_items WHERE ${VISIBLE} AND read_at IS NOT NULL`,
						)
						.all(workspaceId, viewer)
						.map((row) => row.id)
				: [...(which.ids ?? [])];
			const now = new Date().toISOString();
			let removed = 0;
			for (const id of ids) {
				const gone = this.db
					.query(`DELETE FROM inbox_items WHERE ${VISIBLE} AND id = ? AND NOT ${PENDING}`)
					.run(workspaceId, viewer, id).changes;
				if (!gone) continue;
				removed += gone;
				this.db
					.query("INSERT OR REPLACE INTO inbox_removed (id, removed_at) VALUES (?, ?)")
					.run(id, now);
			}
			// What was deleted long ago cannot come back as the same event: forget it.
			this.db
				.query("DELETE FROM inbox_removed WHERE removed_at < ?")
				.run(new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString());
			return removed;
		})();
	}

	/**
	 * Marks one item read for everyone who could see it: an approval someone answered is no longer
	 * waiting on anybody. Unlike `read`, not scoped to a viewer, since the runner settles it.
	 */
	settle(id: string): boolean {
		this.db.query("DELETE FROM inbox_decision_seen WHERE item_id = ?").run(id);
		return (
			this.db
				.query("UPDATE inbox_items SET read_at = ? WHERE id = ? AND read_at IS NULL")
				.run(new Date().toISOString(), id).changes > 0
		);
	}

	/**
	 * Marks read everything pointing at one page — a thread, or a project's pull requests — or
	 * every item in the workspace when no path is given. Opening what was waiting is what reading
	 * it means.
	 */
	readAt(workspaceId: string, viewer: string, path?: string): number {
		if (path === undefined) return this.read(workspaceId, viewer);
		// An item points at `/pulls/grid?pr=12`, so a page matches it whole or with a query after it.
		return this.mark(workspaceId, viewer, "AND (url = ? OR url LIKE ?)", [path, `${path}?%`]);
	}

	/**
	 * Forgets the items of a refresh's kinds that it did not see again — a pull request merged, a
	 * check fixed, a review given. Scoped to one project and to the kinds a refresh supplies, so a
	 * turn that finished still happened and one project's failure cannot clear another's.
	 */
	forgetMissing(
		workspaceId: string,
		project: string,
		kinds: readonly InboxKind[],
		seen: readonly string[],
	): number {
		if (kinds.length === 0) return 0;
		const placeholders = kinds.map(() => "?").join(", ");
		const seenPlaceholders = seen.map(() => "?").join(", ");
		const clause = seen.length > 0 ? `AND id NOT IN (${seenPlaceholders})` : "";
		return this.db
			.query(
				`DELETE FROM inbox_items
				 WHERE workspace_id = ? AND project = ? AND kind IN (${placeholders})
				   AND read_at IS NULL ${clause}`,
			)
			.run(workspaceId, project, ...kinds, ...seen).changes;
	}

	/** Read and long past: a month old, an item is not "waiting" any more. */
	private prune(workspaceId: string, keepReadFor: number): void {
		const cutoff = new Date(Date.now() - keepReadFor).toISOString();
		this.db
			.query(
				"DELETE FROM inbox_items WHERE workspace_id = ? AND read_at IS NOT NULL AND read_at <= ?",
			)
			.run(workspaceId, cutoff);
	}

	/** Operational alerts are a bounded timeline, even when never read. */
	trimOperate(workspace: string, project: string): void {
		this.db
			.query(`DELETE FROM inbox_items WHERE workspace_id = ? AND project = ?
		 AND kind IN ('incident_open', 'incident_resolved') AND id NOT IN
		 (SELECT id FROM inbox_items WHERE workspace_id = ? AND project = ?
		 AND kind IN ('incident_open', 'incident_resolved') ORDER BY created_at DESC, id DESC LIMIT 400)`)
			.run(workspace, project, workspace, project);
	}

	close(): void {
		this.db.close();
	}
}

/** How long a read item stays on the list. */
const READ_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

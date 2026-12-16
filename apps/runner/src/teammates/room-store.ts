import type { Database } from "bun:sqlite";

import { openPrivateDatabase } from "../private-database";

export type Profile = { id: string; name: string; icon: string };
type Author = { userId: string } | { agent: Profile } | { system: true };
export type Message = {
	id: number;
	author: Author;
	text: string;
	createdAt: string;
	idea?: string;
	replyTo?: { id: number; author: Author; text: string };
	target?: Profile;
	thread?: { project: string; id: string };
};

export type Participation = "automatic" | "direct" | "quiet";
type Row = { id: number; payload: string };
function read(row: Row): Message {
	return { ...JSON.parse(row.payload), id: row.id };
}

/** Append-only. A pending thread points to the request whose first answer belongs in the room. */
export class RoomStore {
	private db: Database;

	constructor(path: string) {
		this.db = openPrivateDatabase(path);
		this.db.run(`CREATE TABLE IF NOT EXISTS team_messages (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			workspace TEXT NOT NULL,
			receipt TEXT NOT NULL,
			payload TEXT NOT NULL,
			pending TEXT UNIQUE,
			UNIQUE(workspace, receipt)
		)`);
		this.db.run("CREATE INDEX IF NOT EXISTS team_history ON team_messages(workspace, id)");
		this.db.run(`CREATE TABLE IF NOT EXISTS team_participation (
 workspace TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'automatic', last_check INTEGER NOT NULL DEFAULT 0
 )`);
	}

	participation(workspace: string): Participation {
		return (
			this.db
				.query<{ mode: Participation }, [string]>(
					"SELECT mode FROM team_participation WHERE workspace=?",
				)
				.get(workspace)?.mode ?? "automatic"
		);
	}
	setParticipation(workspace: string, mode: Participation) {
		this.db.run(
			"INSERT INTO team_participation(workspace,mode) VALUES (?,?) ON CONFLICT(workspace) DO UPDATE SET mode=excluded.mode",
			[workspace, mode],
		);
	}
	// One check-in attempt per 24 hours, even across reloads and runner restarts.
	claimCheckIn(workspace: string, now: number): boolean {
		return (
			this.db.run(
				`INSERT INTO team_participation(workspace,last_check) VALUES (?,?)
 ON CONFLICT(workspace) DO UPDATE SET last_check=excluded.last_check
 WHERE mode='automatic' AND last_check <= ?`,
				[workspace, now, now - 86400000],
			).changes === 1
		);
	}

	// Older releases stored just the first 180 characters of a quote.
	private hydrate(workspace: string, row: Row) {
		const message = read(row);
		const quote = message.replyTo;
		if (quote?.text.length === 181 && quote.text.endsWith("…")) {
			const original = this.db
				.query<Row, [string, number]>(
					"SELECT id,payload FROM team_messages WHERE workspace=? AND id=?",
				)
				.get(workspace, quote.id);
			if (original) quote.text = read(original).text;
		}
		return message;
	}

	page(workspace: string, before?: number, after?: number, limit = 50): Message[] {
		const newer = after !== undefined;
		const rows = this.db
			.query<Row, [string, number, number]>(
				`SELECT id, payload FROM team_messages WHERE workspace = ? AND id ${newer ? ">" : "<"} ?
			ORDER BY id ${newer ? "ASC" : "DESC"} LIMIT ?`,
			)
			.all(workspace, after ?? before ?? Number.MAX_SAFE_INTEGER, limit);
		return (newer ? rows : rows.reverse()).map((row) => this.hydrate(workspace, row));
	}

	get(workspace: string, id: number): Message | null {
		const row = this.db
			.query<Row, [string, number]>(
				"SELECT id, payload FROM team_messages WHERE workspace = ? AND id = ?",
			)
			.get(workspace, id);
		return row ? this.hydrate(workspace, row) : null;
	}

	sent(workspace: string, receipt: string): Message | null {
		const row = this.db
			.query<Row, [string, string]>(
				"SELECT id, payload FROM team_messages WHERE workspace = ? AND receipt = ?",
			)
			.get(workspace, receipt);
		return row ? this.hydrate(workspace, row) : null;
	}

	add(workspace: string, receipt: string, data: Omit<Message, "id" | "createdAt">): Message {
		const payload = { ...data, createdAt: new Date().toISOString() };
		const { lastInsertRowid } = this.db.run(
			"INSERT INTO team_messages(workspace,receipt,payload,pending) VALUES (?,?,?,?)",
			[workspace, receipt, JSON.stringify(payload), data.target ? (data.thread?.id ?? null) : null],
		);
		return { id: Number(lastInsertRowid), ...payload };
	}

	pending(): string[] {
		return this.db
			.query<{ pending: string }, []>("SELECT pending FROM team_messages WHERE pending IS NOT NULL")
			.all()
			.map((row) => row.pending);
	}

	finish(thread: string, answer: string, failed: boolean): void {
		this.db.transaction(() => {
			const row = this.db
				.query<Row & { workspace: string }, [string]>(
					"UPDATE team_messages SET pending = NULL WHERE pending = ? RETURNING id, workspace, payload",
				)
				.get(thread);
			if (!row) return;
			const request = read(row);
			this.add(row.workspace, "answer:" + thread, {
				author: failed || !request.target ? { system: true } : { agent: request.target },
				text: answer,
				thread: request.thread,
				replyTo: quote(request),
			});
		})();
	}
}

export function quote(message: Message): Message["replyTo"] {
	const { id, author, text } = message;
	return { id, author, text };
}

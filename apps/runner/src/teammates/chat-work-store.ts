import type { Database } from "bun:sqlite";

/** One link per message and per board task on this runner. A project can be recreated. */
export type TrackedTask = {
	message: number;
	project: string;
	number: number;
	key: string;
	title: string;
	createdAt: string;
	owner: string | null;
};

export type Revision = { head: string; pullNumber: number };
export type Verdict = Revision & {
	decision: "accept" | "send_back";
	note: string;
	userId: string;
	at: string;
	checks: readonly string[];
};

type Row = { payload: string };

/** Same connection as the run state: no gap between the last local check and the verdict. */
export class ChatWorkStore {
	constructor(private readonly db: Database) {
		db.exec(`
			CREATE TABLE IF NOT EXISTS team_work_links (
				workspace TEXT NOT NULL, message INTEGER NOT NULL,
				project TEXT NOT NULL, number INTEGER NOT NULL, task_created TEXT NOT NULL,
				linked_by TEXT NOT NULL, payload TEXT NOT NULL,
				PRIMARY KEY (workspace,message), UNIQUE (workspace,project,number,task_created)
			);
			CREATE TABLE IF NOT EXISTS team_work_verdicts (
				workspace TEXT NOT NULL, message INTEGER NOT NULL,
				run_id TEXT NOT NULL REFERENCES teammate_runs(id),
				head TEXT NOT NULL, pull_number INTEGER NOT NULL, payload TEXT NOT NULL,
				PRIMARY KEY (workspace,run_id,head,pull_number),
				FOREIGN KEY (workspace,message) REFERENCES team_work_links(workspace,message)
			);
		`);
	}

	attach(workspace: string, user: string, task: TrackedTask): boolean {
		const { message, project, number, createdAt } = task;
		this.db.run(
			`INSERT INTO team_work_links(workspace,message,project,number,task_created,linked_by,payload)
			 VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
			[workspace, message, project, number, createdAt, user, JSON.stringify(task)],
		);
		const saved = this.links(workspace, message, message)[0];
		return saved?.project === project && saved.number === number && saved.createdAt === createdAt;
	}

	links(workspace: string, first: number, last: number): TrackedTask[] {
		return this.db
			.query<Row, [string, number, number]>(
				"SELECT payload FROM team_work_links WHERE workspace=? AND message BETWEEN ? AND ? ORDER BY message",
			)
			.all(workspace, first, last)
			.map((row) => JSON.parse(row.payload) as TrackedTask);
	}

	tracks(workspace: string, project: string, number: number, started: string): boolean {
		return Boolean(
			this.db
				.query(
					"SELECT 1 FROM team_work_links WHERE workspace=? AND project=? AND number=? AND task_created<=?",
				)
				.get(workspace, project, number, started),
		);
	}

	/** rowid breaks ties between an original and a handoff inserted within the same millisecond. */
	latest(workspace: string, task: TrackedTask): string | null {
		return (
			this.db
				.query<{ id: string }, [string, string, number, string]>(
					`SELECT id FROM teammate_runs WHERE workspace_id=? AND project=? AND task_number=?
			 AND created_at >= ? ORDER BY rowid DESC LIMIT 1`,
				)
				.get(workspace, task.project, task.number, task.createdAt)?.id ?? null
		);
	}

	otherActive(workspace: string, task: TrackedTask, run: string): boolean {
		return Boolean(
			this.db
				.query(
					`SELECT 1 FROM teammate_runs WHERE workspace_id=? AND project=? AND task_number=?
			 AND created_at >= ? AND id != ? AND state IN ('queued','planning','plan_ready','working') LIMIT 1`,
				)
				.get(workspace, task.project, task.number, task.createdAt, run),
		);
	}

	verdict(workspace: string, run: string, revision: Revision): Verdict | null {
		const row = this.db
			.query<Row, [string, string, string, number]>(
				"SELECT payload FROM team_work_verdicts WHERE workspace=? AND run_id=? AND head=? AND pull_number=?",
			)
			.get(workspace, run, revision.head, revision.pullNumber);
		return row ? (JSON.parse(row.payload) as Verdict) : null;
	}

	/** The first decision wins, including across clients and runner restarts. */
	decide(workspace: string, message: number, run: string, verdict: Verdict, validate: () => void) {
		this.db
			.transaction(() => {
				validate();
				this.db.run(
					"INSERT INTO team_work_verdicts(workspace,message,run_id,head,pull_number,payload) VALUES(?,?,?,?,?,?)",
					[workspace, message, run, verdict.head, verdict.pullNumber, JSON.stringify(verdict)],
				);
			})
			.immediate();
	}
}

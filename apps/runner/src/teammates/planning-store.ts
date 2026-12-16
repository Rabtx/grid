import { openPrivateDatabase } from "../private-database";
import { ChatError } from "../chat/hub";

export type Step = {
	id: string;
	kind: "Research" | "Feature" | "Fix" | "Test";
	title: string;
	owner: string;
};
export type Proposal = {
	id: string;
	title: string;
	summary: string;
	slug: string;
	existing: boolean;
	author: string;
	source?: number;
	created: string;
	steps: Step[];
	reviewers: string[];
	votes: Record<string, { yes: boolean; note: string }>;
	state: "open" | "publishing" | "published" | "closed";
	numbers?: number[];
	issue?: string;
};
export type ProfileCard = {
	id: string;
	specialty: string;
	skills: string;
	context: string;
	photo: string;
};
export class PlanningStore {
	private db;
	constructor(path: string) {
		this.db = openPrivateDatabase(path);
		this.db
			.exec(`CREATE TABLE IF NOT EXISTS team_ideas(workspace TEXT NOT NULL,id TEXT NOT NULL,receipt TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(workspace,id), UNIQUE(workspace,receipt));
 CREATE TABLE IF NOT EXISTS team_profiles(workspace TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(workspace,id));
 CREATE TABLE IF NOT EXISTS team_planning_policy(workspace TEXT PRIMARY KEY, autonomous INTEGER NOT NULL);`);
	}
	autonomous(workspace: string) {
		return !!this.db
			.query<{ autonomous: number }, [string]>(
				"SELECT autonomous FROM team_planning_policy WHERE workspace=?",
			)
			.get(workspace)?.autonomous;
	}
	policy(workspace: string, enabled: boolean) {
		this.db.run("INSERT OR REPLACE INTO team_planning_policy VALUES(?,?)", [
			workspace,
			Number(enabled),
		]);
	}
	profiles(workspace: string): ProfileCard[] {
		return this.db
			.query<{ payload: string }, [string]>("SELECT payload FROM team_profiles WHERE workspace=?")
			.all(workspace)
			.map((row) => JSON.parse(row.payload));
	}
	save(workspace: string, card: ProfileCard) {
		this.db.run("INSERT OR REPLACE INTO team_profiles VALUES(?,?,?)", [
			workspace,
			card.id,
			JSON.stringify(card),
		]);
	}
	list(workspace: string): Proposal[] {
		return this.db
			.query<{ payload: string }, [string]>(
				"SELECT payload FROM team_ideas WHERE workspace=? ORDER BY rowid DESC",
			)
			.all(workspace)
			.map((row) => JSON.parse(row.payload));
	}
	previous(workspace: string, key: string): Proposal | null {
		const row = this.db
			.query<{ payload: string }, [string, string]>(
				"SELECT payload FROM team_ideas WHERE workspace=? AND receipt=?",
			)
			.get(workspace, key);
		return row ? JSON.parse(row.payload) : null;
	}
	add(workspace: string, key: string, plan: Proposal) {
		this.db.run("INSERT INTO team_ideas VALUES(?,?,?,?)", [
			workspace,
			plan.id,
			key,
			JSON.stringify(plan),
		]);
	}
	get(workspace: string, id: string): Proposal {
		const row = this.db
			.query<{ payload: string }, [string, string]>(
				"SELECT payload FROM team_ideas WHERE workspace=? AND id=?",
			)
			.get(workspace, id);
		if (!row) throw new ChatError("Idea not found", 404);
		return JSON.parse(row.payload);
	}
	update(workspace: string, id: string, change: (item: Proposal) => void) {
		return this.db.transaction(() => {
			const item = this.get(workspace, id);
			change(item);
			this.db.run("UPDATE team_ideas SET payload=? WHERE workspace=? AND id=?", [
				JSON.stringify(item),
				workspace,
				id,
			]);
			return item;
		})();
	}
}

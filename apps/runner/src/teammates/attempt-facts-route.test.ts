import { expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { ChatHub } from "../chat/hub";
import { ChatStore } from "../chat/store";
import { teammateRequest, type TeammateDeps } from "./routes";
import { TeammateStore } from "./store";

function fixture() {
	const store = new TeammateStore(":memory:");
	const add = (workspaceId: string, project: string, taskNumber: number) =>
		store.createRun({
			workspaceId,
			project,
			taskNumber,
			taskKey: "GRID-" + taskNumber,
			taskTitle: "Test title",
			taskBody: "",
			teammateId: "t",
			ownerId: "u",
			fromRun: null,
			sessionId: null,
			state: "review",
		});
	const forbidden = new Proxy(
		{},
		{
			get() {
				throw new Error("Replay must never run a worker or change a role");
			},
		},
	);
	const deps = {
		work: forbidden as TeammateDeps["work"],
		roles: forbidden as TeammateDeps["roles"],
		store,
	} as TeammateDeps;
	const call = async (q: string, method = "GET") => {
		const url = new URL("http://localhost/teammates/attempt-facts?" + q);
		const response = await teammateRequest(
			new Request(url.href, { method }),
			url,
			{ workspace: "w", userId: "reader", role: "viewer" },
			deps,
		);
		if (!response) throw new Error("Route was not found");
		return {
			status: response.status,
			body: (await response.json()) as {
				data: {
					currentRequiredChecks: string[] | null;
					attempts: Array<{ attemptId: string; lastCheck?: unknown }>;
					hasMore: boolean;
				};
			},
		};
	};
	return { store, add, call, deps };
}
it("returns only historical positive checkpoints, never deriving acceptance from review or from today's checks", async () => {
	const { store, add, call, deps } = fixture(),
		a = add("w", "demo", 42),
		b = add("w", "demo", 42);
	store.beginVerification(a.id);
	store.recordVerification(a.id, "a".repeat(40), 184);
	store.beginVerification(b.id);
	const original = store.runs("w", { project: "demo" });
	let response = await call("project=demo&task=42");
	expect(response.status).toBe(200);
	expect(response.body.data.currentRequiredChecks).toBeNull();
	expect(
		response.body.data.attempts.find((v: { attemptId: string }) => v.attemptId === a.id),
	).toMatchObject({
		submittedForReview: true,
		checks: "not-recorded",
		decision: "not-recorded",
		checkpoint: { head: "a".repeat(40), pull: 184 },
	});
	expect(
		response.body.data.attempts.find((v: { attemptId: string }) => v.attemptId === b.id),
	).toMatchObject({
		submittedForReview: true,
		checks: "not-recorded",
		decision: "not-recorded",
		checkpoint: null,
	});
	deps.currentRequiredChecks = () => [];
	response = await call("project=demo&task=42&attempt=" + a.id);
	expect(response.body.data.currentRequiredChecks).toEqual([]);
	expect((await call("project=demo", "POST")).status).toBe(405);
	expect(store.runs("w", { project: "demo" })).toEqual(original);
});
it("filters before limiting, rejects invalid scope rather than listing every issue, and returns 404 for a foreign selected run", async () => {
	const { store, add, call } = fixture(),
		first = add("w", "demo", 42),
		other = add("w", "demo", 9),
		foreign = add("different", "demo", 42),
		project = add("w", "other", 42);
	for (let i = 0; i < 102; i++) add("w", "demo", 9);
	const res = await call("project=demo&task=42");
	expect(res.status).toBe(200);
	expect(res.body.data.hasMore).toBe(false);
	expect(res.body.data.attempts.map((v: { attemptId: string }) => v.attemptId)).toEqual([first.id]);
	const full = (await call("project=demo")).body.data;
	expect(full.hasMore).toBe(true);
	expect(full.attempts.length).toBe(100);
	for (const row of [other, foreign, project])
		expect((await call("project=demo&task=42&attempt=" + row.id)).status).toBe(404);
	for (const task of ["0", "-42", "", "all", "42.1", "NaN", "1e3", "9007199254740992"])
		expect((await call("project=demo&task=" + task)).status).toBe(400);
	for (const row of [project, foreign]) {
		store.beginVerification(row.id);
		store.recordVerification(row.id, "b".repeat(40), 3);
	}
	expect(store.recordedCheckpoints("w", "demo", [project.id, foreign.id]).size).toBe(0);
	expect(
		(await call("project=demo&task=42&attempt=" + first.id)).body.data.attempts[0].attemptId,
	).toBe(first.id);
	expect((await call("project=")).status).toBe(400);
});

it("links a recorded attempt only to its exact readable workspace, project and thread", async () => {
	const { store, add, call, deps } = fixture(),
		here = add("w", "demo", 42),
		there = add("w", "demo", 96),
		foreign = add("different", "demo", 42),
		other = add("w", "other", 42);
	for (const row of [here, foreign, other])
		store.updateRun(row.id, { sessionId: "approved-thread" });
	store.updateRun(there.id, { sessionId: "another-thread" });
	expect((await call("project=demo&session=approved-thread")).status).toBe(404);
	const chatRecords = new ChatStore(":memory:");
	// Actual production thread authorization; no model, provider, agent launch or transcript write.
	deps.sessions = new ChatHub(chatRecords, new Map(), tmpdir());
	for (const [id, workspaceId, project] of [
		["approved-thread", "w", "demo"],
		["empty-thread", "w", "demo"],
		["another-thread", "different", "demo"],
		["moved", "w", "other"],
	]) {
		chatRecords.create({
			id,
			workspaceId,
			project,
			ownerId: "reader",
			provider: "fixture",
			title: id,
			cwd: tmpdir(),
			model: null,
			mode: null,
			effort: null,
			worktree: null,
		});
	}
	for (let i = 0; i < 101; i++)
		store.updateRun(add("w", "demo", i + 150).id, { sessionId: "another-thread" });
	const r = await call("project=demo&session=approved-thread");
	expect(r.body.data.hasMore).toBe(false);
	expect(r.body.data.attempts.map((t) => t.attemptId)).toEqual([here.id]);
	expect((await call("project=demo&session=moved")).status).toBe(404);
	expect((await call("project=demo&session=approved-thread&attempt=" + there.id)).status).toBe(404);
	expect((await call("project=demo&session=another-thread")).status).toBe(404);
	expect((await call("project=other&session=approved-thread")).status).toBe(404);
	expect((await call("project=demo&session=")).status).toBe(400);
	expect((await call("project=demo&session=empty-thread")).body.data.attempts).toEqual([]);
	expect((await call("project=demo&session=approved-thread&task=96")).body.data.attempts).toEqual(
		[],
	);
});
it("does not label an incomplete or malformed stored commit reference as a verification checkpoint", async () => {
	const { store, add, call } = fixture(),
		run = add("w", "demo", 42);
	store.beginVerification(run.id);
	for (const [head, present] of [
		["c".repeat(39), false],
		["c".repeat(41), false],
		["c".repeat(63), false],
		["c".repeat(64), true],
	] as const) {
		store.recordVerification(run.id, head, 184);
		const response = await call("project=demo&task=42");
		expect(response.body.data.attempts[0]).toMatchObject({
			checkpoint: present ? { head, pull: 184 } : null,
			decision: "not-recorded",
		});
	}
});

it("keeps failed and blocked observations scoped to one run across a repair", async () => {
	const { store, add, call } = fixture();
	const run = add("w", "demo", 42);
	const head = "f".repeat(40);
	store.recordCheck(run.id, { status: "failed", head, pull: 17, checks: ["test"] });
	const latest = async () => (await call("project=demo&task=42")).body.data.attempts[0]?.lastCheck;
	expect(await latest()).toMatchObject({ status: "failed", head, pull: 17 });
	expect(store.latestChecks("other", "demo", [run.id]).size).toBe(0);
	store.recordCheck(run.id, { status: "blocked", reason: "private detail" });
	expect(await latest()).toEqual({
		status: "blocked",
		head: null,
		pull: null,
		observedAt: expect.any(String),
	});
	store.recordCheck(run.id, { status: "passed", head: "a".repeat(40), pull: 17 });
	expect(await latest()).toMatchObject({ status: "passed", head: "a".repeat(40) });
});

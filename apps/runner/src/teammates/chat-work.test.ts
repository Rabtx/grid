import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AuditDraft } from "../audit/audit-log";
import type { Who } from "../auth";
import type { PullDetail, PullSummary } from "../github/pulls";
import type { InboxDraft } from "../inbox/store";
import { RoleStore } from "../roles/store";
import { ChatWork } from "./chat-work";
import { RoomStore } from "./room-store";
import { teammateRequest } from "./routes";
import { TeammateStore } from "./store";
import { verifyRevision, type Verification } from "./verification";
import { TeammateWork } from "./work";

const person: Who = { userId: "lead", role: "member", workspace: "studio" };
const other: Who = { ...person, userId: "other" };
const task = {
	key: "TASK-6",
	number: 6,
	title: "Improve signup",
	description: "Check phone layout",
	createdAt: "2025-01-01T00:00:00.000Z",
	status: "review",
	owner: null,
};
const head = "a".repeat(40);
const revision = { head, pullNumber: 12 };
const branch = "grid/signup";

function setup(path = ":memory:") {
	const store = new TeammateStore(path);
	const room = new RoomStore(":memory:");
	const message = room.add("studio", "human", {
		text: "Try this on my phone",
		author: { userId: person.userId },
	}).id;
	const roles = new RoleStore(":memory:");
	const audit: AuditDraft[] = [],
		inbox: InboxDraft[] = [];
	const board = { ...task };
	const checks = new Map([["studio/demo", ["test"]]]);
	let calls = 0;
	let live: Partial<PullDetail> = {};
	let override: (() => Promise<Verification>) | undefined;
	const work = new TeammateWork({
		store,
		roles,
		inbox: { keep: (draft) => inbox.push(draft) },
		chat: {
			createAutomation: async () => {
				throw new Error("Do not start an agent");
			},
			prompt: async () => {
				throw new Error("Do not prompt");
			},
			cancel: () => {},
			rename: () => {},
			turnOutcome: () => null,
			events: () => [],
		},
		verification: {
			enabled: () => true,
			check: async (run) => {
				calls++;
				if (override) return override();
				const summary = { number: 12, head, branch } as PullSummary;
				return verifyRevision(run, ["test"], {
					revision: async () => head,
					pulls: async () => [summary],
					view: async () =>
						({
							...summary,
							state: "OPEN",
							fork: false,
							files: [],
							checkList: [{ name: "test", state: "success", workflow: "CI", url: null }],
							...live,
						}) as PullDetail,
				});
			},
		},
	});
	const chatWork = new ChatWork({
		store,
		room,
		checks,
		linked: (workspace, project) => workspace === "studio" && project === "demo",
		task: async (_who, _project, number) => (number === task.number ? board : null),
		name: (_workspace, id) => (id === "engineer" ? "Fran" : "Sam"),
		verify: (run) => work.reviewProof(run),
		audit: { record: (draft) => audit.push(draft) },
		inbox: { keep: (draft) => inbox.push(draft) },
	});
	async function call(body?: unknown, who = person, path = "/teammates/chat/work?first=1&last=20") {
		const url = new URL("http://localhost" + path);
		const request = new Request(
			url.href,
			body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) },
		);
		const response = await teammateRequest(request, url, who, { store, work, chatWork, roles });
		if (!response) throw new Error("Route missing");
		return {
			status: response.status,
			...((await response.json()) as { data: unknown; message?: string }),
		};
	}
	const link = {
		action: "attach",
		message,
		project: "demo",
		number: task.number,
		createdAt: task.createdAt,
	};
	function create(fromRun: string | null = null) {
		return store.createRun({
			project: "demo",
			workspaceId: person.workspace,
			teammateId: fromRun ? "qa" : "engineer",
			taskNumber: task.number,
			taskKey: task.key,
			taskTitle: task.title,
			taskBody: fromRun ? "handoff" : task.description,
			ownerId: person.userId,
			sessionId: "thread",
			state: "review",
			branch,
			fromRun,
		});
	}
	function proof(id: string) {
		store.beginVerification(id);
		store.recordVerification(id, head, 12);
	}
	async function ready() {
		const run = create();
		proof(run.id);
		expect((await call(link)).status).toBe(200);
		return {
			...revision,
			runId: run.id,
			message,
			action: "accept",
			note: "Signup works at 320 px.",
		};
	}
	return {
		store,
		room,
		message,
		call,
		link,
		create,
		proof,
		ready,
		audit,
		inbox,
		board,
		checks,
		calls: () => calls,
		live: (value: Partial<PullDetail>) => {
			live = value;
		},
		override: (value: () => Promise<Verification>) => {
			override = value;
		},
	};
}

describe("Team Chat work cards", () => {
	it("links one existing task idempotently without starting work; ordinary messages stay plain", async () => {
		const f = setup();
		expect((await f.call()).data).toEqual([]);
		expect(
			(await f.call({ ...f.link, title: "fake", owner: "fake", startThread: true })).data,
		).toMatchObject({ title: task.title, owner: null, run: null });
		expect((await f.call(f.link)).status).toBe(200);
		const second = f.room.add("studio", "another", {
			author: { userId: "other" },
			text: "also",
		}).id;
		expect((await f.call({ ...f.link, message: second })).status).toBe(409);
		expect((await f.call()).data).toHaveLength(1);
		expect(f.store.runs("studio")).toEqual([]);
		expect(f.calls()).toBe(0);
		expect(f.inbox).toHaveLength(0);
	});
	it("refuses cross-room, unlinked, missing, stale, roleless or viewer writes", async () => {
		const f = setup();
		expect((await f.call(f.link, { ...person, workspace: "elsewhere" })).status).toBe(404);
		expect((await f.call({ ...f.link, project: "off-machine" })).status).toBe(409);
		expect((await f.call({ ...f.link, number: 7 })).status).toBe(404);
		expect((await f.call({ ...f.link, createdAt: "old" })).status).toBe(404);
		for (const role of ["viewer", undefined] as const)
			expect((await f.call(f.link, { ...person, role })).status).toBe(403);
		expect((await f.call(null)).status).toBe(400);
		expect((await f.call()).data).toEqual([]);
	});
	it("shows the latest handoff and its blocker, never a previous pass", async () => {
		const f = setup();
		const request = await f.ready();
		const next = f.create(request.runId);
		f.store.updateRun(next.id, { state: "needs_you", error: "Check failed" });
		expect((await f.call()).data).toMatchObject([
			{
				owner: "Sam",
				revision: null,
				canReview: false,
				run: { id: next.id, error: "Check failed" },
			},
		]);
		expect((await f.call(request)).status).toBe(409);
		expect((await f.call({ ...request, runId: next.id })).status).toBe(409);
		expect(f.calls()).toBe(0);
		f.store.updateRun(next.id, { state: "review" });
		expect((await f.call({ ...request, runId: next.id })).status).toBe(409);
		f.proof(next.id);
		expect((await f.call({ ...request, runId: next.id })).status).toBe(200);
	});
	it("never treats a client pass or unauthorised caller as approval", async () => {
		const f = setup();
		const request = await f.ready();
		for (const who of [
			other,
			{ ...person, role: "viewer" as const },
			{ ...person, role: undefined },
			{ ...person, settings: { rolePermissions: { member: { approveCommands: false } } } },
		])
			expect(
				(await f.call({ ...request, userId: "lead", role: "owner", passed: true }, who)).status,
			).toBe(403);
		expect((await f.call(request, { ...person, workspace: "other" })).status).toBe(404);
		expect((await f.call(undefined, other)).data).toMatchObject([{ canReview: false }]);
		expect((await f.call(undefined, { ...person, workspace: "other" })).data).toEqual([]);
		expect((await f.call({ ...request, note: " " })).status).toBe(400);
		expect((await f.call({ ...request, head: "wrong" })).status).toBe(409);
		expect((await f.call({ ...request, pullNumber: 3 })).status).toBe(409);
		f.checks.clear();
		expect((await f.call(request)).status).toBe(409);
		expect(f.calls()).toBe(0);
		expect(f.audit).toHaveLength(0);
	});
	it("refreshes live evidence on inspection AND on save; rejects stale, missing and failed checks", async () => {
		const f = setup();
		const request = await f.ready();
		expect((await f.call({ ...request, action: "inspect" })).data).toMatchObject({
			...revision,
			checks: ["test"],
			description: task.description,
		});
		expect(f.calls()).toBe(1);
		for (const changed of [
			{ head: "b".repeat(40) },
			{ number: 21 },
			{ fork: true },
			{ state: "CLOSED" as const },
			{ checkList: [] },
			{ checkList: [{ name: "test", state: "failure" as const, workflow: "CI", url: null }] },
		]) {
			f.live(changed);
			expect((await f.call({ ...request, passed: true })).status).toBe(409);
		}
		expect(f.calls()).toBe(7);
		f.live({});
		f.board.description = "A different request";
		expect((await f.call(request)).status).toBe(409);
		expect(f.audit).toHaveLength(0);
		expect(f.inbox).toHaveLength(0);
	});
	it("cannot accept a run stopped or superseded while checks were in flight", async () => {
		for (const change of ["stop", "replace"]) {
			const f = setup();
			const request = await f.ready();
			f.override(async () => {
				if (change === "stop") f.store.updateRun(request.runId, { state: "stopped" });
				else f.create(request.runId);
				return { status: "passed", head, pull: 12 };
			});
			expect((await f.call(request)).status).toBe(409);
			expect(f.audit).toHaveLength(0);
		}
	});
	it("records one personal verdict in a race, with durable exact evidence, not release", async () => {
		const dir = mkdtempSync(join(tmpdir(), "grid-team-review-"));
		try {
			const path = join(dir, "work.sqlite");
			const f = setup(path);
			const request = await f.ready();
			const responses = await Promise.all([f.call(request), f.call(request)]);
			expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
			expect(f.store.run(request.runId)?.state).toBe("review");
			expect(f.audit).toMatchObject([
				{ action: "teammate.accept", actor: { kind: "person", id: "lead" } },
			]);
			expect(f.inbox).toHaveLength(1);
			f.store.close();
			const reopened = setup(path);
			expect((await reopened.call()).data).toMatchObject([
				{
					canReview: false,
					verdict: {
						...revision,
						decision: "accept",
						userId: "lead",
						note: request.note,
						checks: ["test"],
					},
				},
			]);
			expect((await reopened.call(request)).status).toBe(409);
			reopened.store.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it("returns feedback to the original task, does not restart agents, and clears it from the next run", async () => {
		const f = setup();
		const request = await f.ready();
		const reviewer = { ...other, role: "admin" as const };
		const note = "Please check long names on a phone.";
		expect(
			(await f.call({ ...request, action: "send_back", note, userId: "fake" }, reviewer)).status,
		).toBe(200);
		expect(f.inbox).toMatchObject([{ ownerId: "lead", body: note, url: "/board/demo/tasks/6" }]);
		expect(
			(await f.call(undefined, person, "/teammates/runs?project=demo&task=6")).data,
		).toMatchObject([{ verdict: { decision: "send_back", userId: "other", note } }]);
		expect(f.store.runs("studio")).toHaveLength(1);
		f.create();
		expect((await f.call()).data).toMatchObject([{ verdict: null, canReview: false }]);
	});
});

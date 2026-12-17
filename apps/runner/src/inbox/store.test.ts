import { describe, expect, it } from "bun:test";

import { InboxStore, type InboxDraft } from "./store";

const draft = (over: Partial<InboxDraft> = {}): InboxDraft => ({
	id: "turn_done:s1:2026-09-28T09:00:00.000Z",
	workspaceId: "acme",
	kind: "turn_done",
	project: "grid",
	title: "Fix the login",
	body: "Finished — tap to see what it did.",
	url: "/chat/grid/s1",
	createdAt: "2026-09-28T09:00:00.000Z",
	...over,
});

describe("InboxStore", () => {
	it("keeps one row per event, newest first, and counts what is unread", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(
			draft({ id: "approval:s1:a1", kind: "approval", createdAt: "2026-09-28T10:00:00.000Z" }),
		);
		// The same event heard twice is still one row, and an agent that restates it is not a new one.
		store.keep(draft({ title: "Fix the login (again)" }));
		const { items, unread } = store.list("acme", "me");
		expect(items.map((item) => item.kind)).toEqual(["approval", "turn_done"]);
		expect(unread).toBe(2);
		expect(store.list("acme", "me").items[1]?.title).toBe("Fix the login (again)");
		store.close();
	});

	it("keeps a read decision visible for everyone until the live owner settles it", () => {
		const store = new InboxStore(":memory:");
		const request = draft({ id: "approval:s1:a1", kind: "approval" });
		const plan = draft({
			id: "teammate:r1:plan",
			kind: "teammate",
			ownerId: "maya",
			url: "/board/grid/tasks/1",
		});
		store.keep(draft());
		store.syncDecisions("acme", [request, plan]);
		expect(store.readAt("acme", "maya", "/chat/grid/s1")).toBe(2);
		expect(store.read("acme", "maya", request.id)).toBe(0);
		expect(store.read("acme", "maya")).toBe(1);
		expect(store.unread("acme", "maya")).toBe(0);
		expect(store.unread("acme", "sam")).toBe(1);
		expect(store.remove("acme", "maya", { ids: [request.id, plan.id] })).toBe(0);
		expect(store.remove("acme", "maya", { read: true })).toBe(1);
		expect(store.list("acme", "maya", 0).items).toHaveLength(2);
		for (const row of store.list("acme", "maya").items) {
			expect(row.pending).toBe(true);
			expect(row.readAt).not.toBeNull();
		}
		expect(store.list("acme", "sam").items).toMatchObject([
			{ id: request.id, pending: true, readAt: null },
		]);
		store.syncDecisions("other", []);
		expect(store.unread("acme", "sam")).toBe(1);
		store.syncDecisions("acme", [plan]);
		expect(store.unread("acme", "sam")).toBe(0);
		expect(
			store
				.list("acme", "maya")
				.items.filter((item) => item.pending)
				.map((item) => item.id),
		).toEqual([plan.id]);
		store.syncDecisions("acme", []);
		expect(store.list("acme", "maya").items.some((item) => item.pending)).toBe(false);
		store.close();
	});

	it("restores live legacy rows even after deletion and prioritizes them before the page limit", () => {
		const store = new InboxStore(":memory:");
		const request = draft({
			id: "approval:s1:a1",
			kind: "approval",
			createdAt: "2020-01-01T00:00:00.000Z",
		});
		store.keep(request);
		store.settle(request.id);
		store.remove("acme", "me", { read: true });
		for (let i = 0; i < 205; i++) store.keep(draft({ id: `turn_done:${i}` }));
		store.syncDecisions("acme", [request]);
		store.read("acme", "me", request.id);
		expect(store.list("acme", "me", 0).items[0]).toMatchObject({ id: request.id, pending: true });
		expect(store.unread("acme", "me")).toBe(205);
		store.close();
	});

	it("settles an answered approval for everyone who could see it, once", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft({ id: "approval:s1:a1", kind: "approval", ownerId: "maya" }));
		store.keep(draft());
		expect(store.settle("approval:s1:a1")).toBe(true);
		expect(store.settle("approval:s1:a1")).toBe(false);
		expect(store.settle("approval:s1:missing")).toBe(false);
		const { items, unread } = store.list("acme", "maya");
		expect(items.find((item) => item.kind === "approval")?.readAt).not.toBeNull();
		expect(unread).toBe(1);
		store.close();
	});

	it("keeps each workspace to itself", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(draft({ id: "turn_done:s2:x", workspaceId: "other" }));
		expect(store.list("acme", "me").unread).toBe(1);
		expect(store.unread("other", "me")).toBe(1);
		expect(store.list("nobody", "me").items).toEqual([]);
		store.close();
	});

	it("marks one item read, or all of them, and says how many it changed", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(draft({ id: "pull_review:grid:12", kind: "pull_review", project: "grid" }));
		expect(store.read("acme", "me", "pull_review:grid:12")).toBe(1);
		// Asking again about the same item is not a failure and changes nothing.
		expect(store.read("acme", "me", "pull_review:grid:12")).toBe(0);
		expect(store.unread("acme", "me")).toBe(1);
		// Another workspace's items are not this one's to clear.
		expect(store.read("other", "me")).toBe(0);
		expect(store.read("acme", "me")).toBe(1);
		expect(store.unread("acme", "me")).toBe(0);
		expect(store.read("acme", "me")).toBe(0);
		store.close();
	});

	it("marks read everything pointing at a page, and nothing else", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(draft({ id: "turn_error:s1:later", kind: "turn_error" }));
		store.keep(
			draft({
				id: "pull_checks:grid:12",
				kind: "pull_checks",
				url: "/pulls/grid?pr=12",
				project: "grid",
			}),
		);
		expect(store.readAt("acme", "me", "/chat/grid/s1")).toBe(2);
		// A page stands for its own pull requests, query and all.
		expect(store.readAt("acme", "me", "/pulls/grid")).toBe(1);
		expect(store.unread("acme", "me")).toBe(0);
		// Nothing left, so a whole-workspace read changes nothing.
		expect(store.readAt("acme", "me")).toBe(0);
		store.close();
	});

	it("does not read a page that is only the start of another one's path", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft({ url: "/pulls/grid-api?pr=3", project: "grid-api" }));
		expect(store.readAt("acme", "me", "/pulls/grid")).toBe(0);
		expect(store.unread("acme", "me")).toBe(1);
		store.close();
	});

	it("lists two items from the same moment in a fixed order, not at random", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft({ id: "pull_checks:grid:12", kind: "pull_checks" }));
		store.keep(draft({ id: "pull_review:grid:12", kind: "pull_review" }));
		expect(store.list("acme", "me").items.map((item) => item.id)).toEqual([
			"pull_review:grid:12",
			"pull_checks:grid:12",
		]);
		store.close();
	});

	it("forgets what a refresh no longer sees, and only its own kinds", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(draft({ id: "pull_review:grid:12", kind: "pull_review" }));
		store.keep(draft({ id: "pull_checks:grid:12", kind: "pull_checks" }));
		// The pull request merged, so only the check row is still there to keep.
		expect(
			store.forgetMissing("acme", "grid", ["pull_review", "pull_checks"], ["pull_checks:grid:12"]),
		).toBe(1);
		expect(store.list("acme", "me").items.map((item) => item.id)).toEqual([
			"turn_done:s1:2026-09-28T09:00:00.000Z",
			"pull_checks:grid:12",
		]);
		// A refresh that saw nothing at all clears its kinds, but the finished turn still happened.
		expect(store.forgetMissing("acme", "grid", ["pull_review", "pull_checks"], [])).toBe(1);
		expect(store.list("acme", "me").items.map((item) => item.id)).toEqual([
			"turn_done:s1:2026-09-28T09:00:00.000Z",
		]);
		// A read item is history, not something waiting: a refresh leaves it be.
		store.read("acme", "me");
		expect(store.forgetMissing("acme", "grid", ["turn_done"], [])).toBe(0);
		store.close();
	});

	it("keeps read items for a month, then lets them go", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.read("acme", "me");
		expect(store.list("acme", "me", 60_000).unread).toBe(0);
		expect(store.list("acme", "me", 0).items).toEqual([]);
		store.close();
	});

	it("shows a person's own items only to them, beside the workspace's", () => {
		const store = new InboxStore(":memory:");
		store.keep(draft());
		store.keep(draft({ id: "pull_review:acme:grid:12", kind: "pull_review", ownerId: "me" }));
		expect(store.list("acme", "me").items).toHaveLength(2);
		expect(store.list("acme", "teammate").items.map((item) => item.id)).toEqual([draft().id]);
		expect(store.unread("acme", "teammate")).toBe(1);
		// Reading everything reads only what the person can see.
		expect(store.read("acme", "teammate")).toBe(1);
		expect(store.read("acme", "teammate", "pull_review:acme:grid:12")).toBe(0);
		expect(store.unread("acme", "me")).toBe(1);
		store.close();
	});

	it("answers a bounded list, while the count still counts everything", () => {
		const store = new InboxStore(":memory:");
		for (let n = 0; n < 205; n += 1) store.keep(draft({ id: `turn_done:s${n}:x` }));
		const { items, unread } = store.list("acme", "me");
		expect(items).toHaveLength(200);
		expect(unread).toBe(205);
		store.close();
	});
});

describe("deleting from the inbox", () => {
	it("deletes the items named, or every read one, and keeps them deleted when they come again", () => {
		const store = new InboxStore(":memory:");
		const item = (id: string) => ({
			id,
			workspaceId: "w1",
			kind: "turn_done" as const,
			project: "grid",
			title: id,
			body: "",
			url: "/chat/grid/s1",
			createdAt: new Date().toISOString(),
		});
		store.keep(item("a"));
		store.keep(item("b"));
		store.keep(item("c"));
		store.read("w1", "u1", "b");
		expect(store.remove("w1", "u1", { ids: ["a"] })).toBe(1);
		expect(store.remove("w1", "u1", { read: true })).toBe(1);
		expect(store.list("w1", "u1").items.map((row) => row.id)).toEqual(["c"]);
		// The same event again (a GitHub refresh) does not bring it back.
		store.keep(item("a"));
		expect(store.list("w1", "u1").items.map((row) => row.id)).toEqual(["c"]);
		// Nobody deletes what is not theirs.
		store.keep({ ...item("mine"), ownerId: "u2" } as never);
		expect(store.remove("w1", "u1", { ids: ["mine"] })).toBe(0);
	});
});

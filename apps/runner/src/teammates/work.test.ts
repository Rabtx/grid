import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ChatEvent } from "../agents/events";
import type { InboxDraft } from "../inbox/store";
import { RoleStore } from "../roles/store";
import { teammateBrief } from "./brief";
import { rememberTool, teammateRequest } from "./routes";
import { TeammateStore } from "./store";
import type { Verification } from "./verification";
import { TeammateWork, type TeammateWorkDeps } from "./work";

const who = { userId: "u1", workspace: "w1" };
const card = (number: number) => ({
	number,
	key: `GRID-${number}`,
	title: `Card ${number}`,
	description: "Make it better",
});

/** A chat that answers every turn at once, or as `outcome` says; and remembers what it was told. */
function fakeChat(outcome: () => "done" | "error" = () => "done") {
	let next = 0;
	const prompts: { id: string; text: string }[] = [];
	const ends = new Map<string, Extract<ChatEvent, { type: "turn_end" }>>();
	const gates: (() => void)[] = [];
	let hold = false;
	return {
		prompts,
		hold: (on: boolean) => {
			hold = on;
			if (!on) for (const open of gates.splice(0)) open();
		},
		chat: {
			createAutomation: async (_who: unknown, input: { base?: string }) => {
				next++;
				return {
					id: `s${next}`,
					cwd: "/tmp",
					worktree: { branch: input.base ? `${input.base}-review` : `grid/s${next}` },
				} as never;
			},
			prompt: async (_workspace: string, id: string, text: string) => {
				prompts.push({ id, text });
				if (hold) await new Promise<void>((resolve) => gates.push(resolve));
				const reason = outcome();
				ends.set(id, {
					type: "turn_end",
					reason,
					...(reason === "error" ? { error: "The agent fell over" } : {}),
				} as never);
			},
			turnOutcome: (_workspace: string, id: string) => ends.get(id) ?? null,
			cancel: () => {},
			rename: () => {},
			events: () => [] as ChatEvent[],
		},
	};
}

function setup(
	outcome?: () => "done" | "error",
	path = ":memory:",
	verification?: TeammateWorkDeps["verification"],
) {
	const roles = new RoleStore(":memory:");
	const store = new TeammateStore(path);
	const inbox: InboxDraft[] = [];
	const moves: string[] = [];
	const updates: string[] = [];
	const fake = fakeChat(outcome);
	const work = new TeammateWork({
		chat: fake.chat,
		...(verification ? { verification } : {}),
		cardDone: (run, role, next) =>
			updates.push([run.taskKey, role.name, next?.name ?? "review"].join("/")),
		roles,
		store,
		inbox: { keep: (item) => inbox.push(item) },
		board: async (_owner, _workspace, _project, number, status) => {
			moves.push(`${number}:${status}`);
		},
	});
	const mate = (name: string, extra: Record<string, unknown> = {}) =>
		roles.create("w1", { name, icon: "code", brief: "", provider: "claude", ...extra });
	return { roles, store, inbox, moves, updates, fake, work, mate };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("a teammate on a card", () => {
	it("writes a plan, waits for approval, then does the card and sends it to review", async () => {
		const { work, mate, store, inbox, moves, fake } = setup();
		const riley = mate("Riley");
		const run = work.start(who, riley?.id ?? "", "grid", card(12));
		await settle();
		expect(store.run(run.id)?.state).toBe("plan_ready");
		expect(fake.prompts[0]?.text).toContain("First write your plan");
		expect(fake.prompts[0]?.text).toContain("GRID-12: Card 12");
		expect(inbox.at(-1)?.body).toBe("Its plan is ready for you to approve");
		expect(work.pendingPlans("w1")).toMatchObject([
			{ id: `teammate:${run.id}:plan`, ownerId: who.userId },
		]);
		expect(work.pendingPlans("other")).toHaveLength(0);
		expect(moves).toEqual(["12:in_progress"]);

		work.approve("w1", run.id, "Keep it small");
		expect(work.pendingPlans("w1")).toHaveLength(0);
		await settle();
		expect(fake.prompts[1]?.text).toContain("A note from the team: Keep it small");
		expect(store.run(run.id)?.state).toBe("review");
		expect(moves).toEqual(["12:in_progress", "12:review"]);
		// Given again once it is done, the card starts a new run.
		expect(work.start(who, riley?.id ?? "", "grid", card(12)).id).not.toBe(run.id);
	});

	it("goes straight to work without a plan, and hands a finished card to the next teammate", async () => {
		const { work, mate, store, moves, updates } = setup();
		const sam = mate("Sam", { planFirst: false });
		const riley = mate("Riley", { planFirst: false, handoffTo: sam?.id });
		const run = work.start(who, riley?.id ?? "", "grid", card(3));
		await settle();
		expect(store.run(run.id)?.state).toBe("review");
		const relay = store.runs("w1", { teammateId: sam?.id });
		expect(relay).toHaveLength(1);
		expect(updates).toEqual(["GRID-3/Riley/Sam", "GRID-3/Sam/review"]);
		expect(relay[0]?.taskBody).toContain(store.run(run.id)?.sessionId ?? "missing thread");
		expect(relay[0]?.fromRun).toBe(run.id);
		expect(relay[0]?.taskBody).toContain(
			`Riley finished this card on branch ${store.run(run.id)?.branch}`,
		);
		expect(relay[0]?.state).toBe("review");
		// Reviewed on top of the builder's branch; only the last one moves the card to review.
		expect(relay[0]?.branch).toBe(`${store.run(run.id)?.branch}-review`);
		expect(moves.filter((move) => move.endsWith("review"))).toEqual(["3:review"]);
	});

	it("works on as many cards as it may at once, and starts the next when one ends", async () => {
		const { work, mate, store, fake } = setup();
		const riley = mate("Riley", { planFirst: false, parallel: 1 });
		fake.hold(true);
		const first = work.start(who, riley?.id ?? "", "grid", card(1));
		const second = work.start(who, riley?.id ?? "", "grid", card(2));
		await settle();
		expect(store.run(first.id)?.state).toBe("working");
		expect(store.run(second.id)?.state).toBe("queued");
		fake.hold(false);
		await settle();
		await settle();
		expect(store.run(first.id)?.state).toBe("review");
		expect(store.run(second.id)?.state).toBe("review");
	});

	it("waits for a person when a turn fails, and carries on in its thread on retry", async () => {
		let fail = true;
		const { work, mate, store, inbox, fake } = setup(() => (fail ? "error" : "done"));
		const riley = mate("Riley", { planFirst: false });
		const run = work.start(who, riley?.id ?? "", "grid", card(5));
		await settle();
		expect(store.run(run.id)).toMatchObject({ state: "needs_you", error: "The agent fell over" });
		expect(inbox.at(-1)?.kind).toBe("turn_error");
		fail = false;
		work.retry("w1", run.id);
		await settle();
		expect(fake.prompts.at(-1)?.text).toContain("Carry on with GRID-5");
		expect(store.run(run.id)?.state).toBe("review");
	});

	it("stops where it is, and keeps a stopped card stopped when its turn ends", async () => {
		const { work, mate, store, fake } = setup();
		const riley = mate("Riley", { planFirst: false });
		fake.hold(true);
		const run = work.start(who, riley?.id ?? "", "grid", card(7));
		await settle();
		work.stop("w1", run.id);
		fake.hold(false);
		await settle();
		expect(store.run(run.id)?.state).toBe("stopped");
		expect(() => work.approve("w1", run.id)).toThrow("no plan waiting");
	});

	it("retries a failed plan in its own thread without starting work", async () => {
		let fail = true;
		const { work, mate, store, fake, moves } = setup(() => (fail ? "error" : "done"));
		const run = work.start(who, mate("Sam")?.id ?? "", "grid", card(1));
		await settle();
		fail = false;
		expect(work.retry("w1", run.id).state).toBe("planning");
		await settle();
		expect(fake.prompts[1]).toEqual(fake.prompts[0]);
		expect(store.run(run.id)?.state).toBe("plan_ready");
		expect(moves).toEqual(["1:in_progress"]);
		work.stop("w1", run.id);
		expect(work.retry("w1", run.id).state).toBe("planning");
		await settle();
		expect(store.run(run.id)?.state).toBe("plan_ready");
		expect(fake.prompts[2]?.text).toContain("Do not change any files yet");
	});

	it("keeps an approved work checkpoint through a failed turn", async () => {
		let fail = false;
		const { work, mate, store, fake } = setup(() => (fail ? "error" : "done"));
		const run = work.start(who, mate("Sam")?.id ?? "", "grid", card(2));
		await settle();
		fail = true;
		work.approve("w1", run.id);
		await settle();
		expect(store.run(run.id)?.state).toBe("needs_you");
		fail = false;
		expect(work.retry("w1", run.id).state).toBe("working");
		await settle();
		expect(fake.prompts[2]?.text).toContain("Carry on with GRID-2");
		expect(store.run(run.id)?.state).toBe("review");
	});

	for (const phase of ["planning", "working", "legacy"] as const) {
		it(`recovers a ${phase} session from disk without inferring approval from a thread`, async () => {
			const dir = mkdtempSync(join(tmpdir(), "grid-checkpoint-"));
			const path = join(dir, "runs.sqlite");
			try {
				const first = setup(undefined, path);
				const run = first.work.start(who, first.mate("Sam")?.id ?? "", "grid", card(3));
				await settle();
				// The last durable write before a restart, without leaving a real turn running.
				first.store.updateRun(run.id, { state: phase === "planning" ? "planning" : "working" });
				first.store.close();
				if (phase === "legacy") {
					const old = new Database(path);
					old.exec("ALTER TABLE teammate_runs DROP COLUMN resume_phase");
					old.close();
				}
				const { work, fake, store } = setup(undefined, path);
				work.recover();
				expect(store.run(run.id)?.state).toBe("needs_you");
				const planning = phase !== "working";
				expect(work.retry("w1", run.id).state).toBe(planning ? "planning" : "working");
				await settle();
				expect(fake.prompts[0]?.text).toContain(planning ? "First write your plan" : "Carry on");
				expect(store.run(run.id)?.state).toBe(planning ? "plan_ready" : "review");
				store.close();
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	}

	for (const fail of [false, true]) {
		it(`ignores a stopped launch that later ${fail ? "fails" : "succeeds"}`, async () => {
			const { work, mate, store, fake, roles, inbox, moves } = setup();
			const original = fake.chat.createAutomation;
			const gate = Promise.withResolvers<void>();
			fake.chat.createAutomation = async (...args) => {
				await gate.promise;
				if (fail) throw new Error("Startup failed");
				return original(...args);
			};
			const run = work.start(who, mate("Sam")?.id ?? "", "grid", card(4));
			work.stop("w1", run.id);
			const url = new URL(`http://localhost/teammates/runs/${run.id}/retry`);
			const response = await teammateRequest(new Request(url.href, { method: "POST" }), url, who, {
				work,
				roles,
				store,
			});
			expect(response?.status).toBe(409);
			gate.resolve();
			await settle();
			expect(store.run(run.id)).toMatchObject({ state: "stopped", sessionId: null });
			expect(fake.prompts).toHaveLength(0);
			expect(moves).toEqual([]);
			expect(inbox).toEqual([]);
			fake.chat.createAutomation = original;
			work.retry("w1", run.id);
			await settle();
			expect(fake.prompts).toHaveLength(1);
			expect(store.run(run.id)?.state).toBe("plan_ready");
		});
	}

	it("refuses retries until the previous turn settles and ignores late completion", async () => {
		const { work, mate, store, fake, updates } = setup();
		fake.hold(true);
		const run = work.start(who, mate("Sam")?.id ?? "", "grid", card(7));
		await settle();
		work.stop("w1", run.id);
		expect(() => work.retry("w1", run.id)).toThrow("still stopping");
		fake.hold(false);
		await settle();
		expect(store.run(run.id)?.state).toBe("stopped");
		expect(updates).toEqual([]);
		work.retry("w1", run.id);
		await settle();
		expect(fake.prompts[1]).toEqual(fake.prompts[0]);
		expect(store.run(run.id)?.state).toBe("plan_ready");
	});

	it("keeps a scorecard of what it finished and what it got stuck on", async () => {
		let fail = false;
		const { work, mate } = setup(() => (fail ? "error" : "done"));
		const riley = mate("Riley", { planFirst: false, parallel: 2 });
		work.start(who, riley?.id ?? "", "grid", card(1));
		await settle();
		fail = true;
		work.start(who, riley?.id ?? "", "grid", card(2));
		await settle();
		const [stats] = work.stats("w1");
		expect(stats).toMatchObject({ finished: 1, stuck: 1, successRate: 0.5, active: 0 });
	});
});

describe("what a teammate learns", () => {
	it("proposes a lesson from its thread, kept once a person approves it, then in its brief", () => {
		const { store, roles, inbox, mate } = setup();
		const riley = mate("Riley", { specialty: "Frontend engineer" });
		const tool = rememberTool({ store, roles, inbox: { keep: (item) => inbox.push(item) } });
		const session = {
			id: "s1",
			workspaceId: "w1",
			ownerId: "u1",
			project: "grid",
			role: { id: riley?.id ?? "", name: "Riley", icon: "code", brief: "" },
		} as never;
		expect(tool.offered?.(session)).toBe(true);
		expect(tool.run(session, { lesson: "Use Badge, not rounded-pill" })).toContain("Proposed");
		expect(inbox.at(-1)).toMatchObject({ kind: "teammate", title: "Riley wants to remember" });
		const [lesson] = store.proposed("w1");
		expect(
			teammateBrief(riley as never, { skills: "", lessons: store.lessons("w1", riley?.id ?? "") }),
		).not.toContain("Use Badge");
		store.updateLesson("w1", lesson?.id ?? "", { state: "kept" });
		const brief = teammateBrief(riley as never, {
			skills: "- Design system: tokens",
			lessons: store.lessons("w1", riley?.id ?? ""),
		});
		expect(brief).toContain("Your specialty: Frontend engineer.");
		expect(brief).toContain("- Use Badge, not rounded-pill");
		expect(brief).toContain("- Design system: tokens");
		// The same lesson twice is one lesson.
		expect(tool.run(session, { lesson: "use badge, not rounded-pill" })).toContain("already known");
	});
});

describe("a teammate’s verification loop", () => {
	const passed: Verification = { status: "passed", head: "b".repeat(40), pull: 15 };
	const failed: Verification = {
		status: "failed",
		head: "a".repeat(40),
		pull: 15,
		checks: ["test"],
	};
	const pending: Verification = { status: "blocked", reason: "Waiting for required checks." };

	const waiting: Verification = { status: "pending", head: failed.head, pull: failed.pull };
	const green: Verification = { ...waiting, status: "passed" };

	it("rechecks on watcher ticks without extra prompts, duplicate in-flight checks or review moves", async () => {
		const gate = Promise.withResolvers<Verification>();
		const recorded: string[] = [];
		let checks = 0;
		const { work, mate, store, moves, fake, inbox } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: async () =>
				++checks === 1
					? waiting
					: checks === 2
						? { status: "blocked", temporary: true, reason: "offline" }
						: gate.promise,
			record: (_run, result) => recorded.push(result),
		});
		const run = work.start(who, mate("Riley", { planFirst: false })!.id, "grid", card(5));
		await settle();
		expect(store.pendingChecks()).toMatchObject([{ id: run.id, head: waiting.head, pull: 15 }]);
		expect(store.run(run.id)?.state).toBe("working");
		expect(inbox).toHaveLength(0);
		work.recheckPending();
		await settle();
		work.recheckPending();
		work.recheckPending();
		expect(checks).toBe(3);
		gate.resolve(green);
		await settle();
		work.recheckPending();
		expect(checks).toBe(3);
		expect(fake.prompts).toHaveLength(1);
		expect(moves).toEqual(["5:in_progress", "5:review"]);
		expect(recorded).toEqual(["pending", "passed"]);
		expect(store.pendingChecks()).toHaveLength(0);
		expect(store.run(run.id)?.state).toBe("review");
	});

	it("pins a fresh repair head, limiting the same thread to a single confirmed repair", async () => {
		const sequence: Verification[] = [
			waiting,
			waiting,
			failed,
			{ ...passed, status: "pending" },
			{ ...failed, head: passed.head },
		];
		const { work, mate, store, moves, fake } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: async () => sequence.shift()!,
		});
		const run = work.start(who, mate("Riley", { planFirst: false })!.id, "grid", card(6));
		await settle();
		work.recheckPending();
		await settle();
		expect(fake.prompts).toHaveLength(1);
		work.recheckPending();
		await settle();
		expect(store.pendingChecks()[0]?.head).toBe(passed.head);
		work.recheckPending();
		await settle();
		work.recheckPending();
		expect(store.run(run.id)?.state).toBe("needs_you");
		expect(fake.prompts).toHaveLength(2);
		expect(fake.prompts[1]?.id).toBe(fake.prompts[0]?.id);
		expect(moves).toEqual(["6:in_progress"]);
		expect(store.pendingChecks()).toHaveLength(0);
	});

	it("refuses swapped PRs, switched repositories and stale heads without repair or review", async () => {
		for (const proof of [
			passed,
			{ ...failed, pull: 16 },
			{ ...failed, url: "https://github.com/x/y/pull/15" },
		]) {
			let checks = 0;
			const { work, mate, store, moves, fake } = setup(undefined, ":memory:", {
				enabled: () => true,
				check: async () => (++checks === 1 ? waiting : proof),
			});
			const run = work.start(who, mate("Riley", { planFirst: false })!.id, "grid", card(7));
			await settle();
			work.recheckPending();
			await settle();
			work.recheckPending();
			expect(checks).toBe(2);
			expect(store.run(run.id)?.state).toBe("needs_you");
			expect(fake.prompts).toHaveLength(1);
			expect(moves).toEqual(["7:in_progress"]);
		}
	});

	it("does not accept a different PR returned by the repair turn", async () => {
		let checks = 0;
		const { work, mate, store, fake, moves } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: async () => (++checks === 1 ? failed : { ...passed, pull: 99 }),
		});
		const run = work.start(who, mate("Riley", { planFirst: false })!.id, "grid", card(10));
		await settle();
		expect(fake.prompts).toHaveLength(2);
		expect(store.run(run.id)?.state).toBe("needs_you");
		expect(moves).toEqual(["10:in_progress"]);
	});

	it("lets Stop win during a poll without a late repair, new wait or review", async () => {
		for (const proof of [green, failed, waiting]) {
			const gate = Promise.withResolvers<Verification>();
			let checks = 0;
			const { work, mate, store, fake, moves } = setup(undefined, ":memory:", {
				enabled: () => true,
				check: async () => (++checks === 1 ? waiting : gate.promise),
			});
			const run = work.start(who, mate("Riley", { planFirst: false })!.id, "grid", card(8));
			await settle();
			work.recheckPending();
			work.stop("w1", run.id);
			expect(() => work.retry("w1", run.id)).toThrow("still stopping");
			gate.resolve(proof);
			await settle();
			work.recheckPending();
			expect(checks).toBe(2);
			expect(store.run(run.id)?.state).toBe("stopped");
			expect(store.pendingChecks()).toHaveLength(0);
			expect(fake.prompts).toHaveLength(1);
			expect(moves).toEqual(["8:in_progress"]);
		}
	});

	it("resumes only pending evidence across restart and times out a missing job safely", async () => {
		for (const expired of [false, true]) {
			const folder = mkdtempSync(join(tmpdir(), "grid-ci-wait-"));
			try {
				const file = join(folder, "runner.db");
				const first = setup(undefined, file, { enabled: () => true, check: async () => waiting });
				const run = first.work.start(
					who,
					first.mate("Riley", { planFirst: false })!.id,
					"grid",
					card(9),
				);
				await settle();
				first.store.close();
				if (expired) {
					const old = new Database(file);
					old.exec("UPDATE teammate_pending_checks SET since = 1");
					old.close();
				}
				const { work, fake, moves, store } = setup(undefined, file, {
					enabled: () => true,
					check: async () => green,
				});
				work.recover();
				expect(store.run(run.id)?.state).toBe("working");
				work.recheckPending();
				await settle();
				expect(fake.prompts).toHaveLength(0);
				expect(moves).toEqual(expired ? [] : ["9:review"]);
				expect(store.run(run.id)?.state).toBe(expired ? "needs_you" : "review");
				expect(store.pendingChecks()).toHaveLength(0);
				store.close();
			} finally {
				rmSync(folder, { recursive: true, force: true });
			}
		}
	});

	it("repairs exactly once using the same card and thread before moving to review", async () => {
		let checks = 0;
		const { work, mate, store, moves, fake, inbox } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: async () => (++checks === 1 ? failed : passed),
		});
		const role = mate("Riley", { planFirst: false });
		const run = work.start(who, role?.id ?? "", "grid", card(1));
		await settle();
		expect(fake.prompts).toHaveLength(2);
		expect(fake.prompts[1]?.id).toBe(fake.prompts[0]?.id);
		expect(fake.prompts[1]?.text).toContain(card(1).description);
		expect(store.run(run.id)?.state).toBe("review");
		expect(inbox.at(-1)?.body).toContain("Required checks passed");
		expect(moves).toEqual(["1:in_progress", "1:review"]);
	});

	it("does not re-prompt for pending checks or reset a spent repair on Retry", async () => {
		let result: Verification = pending;
		const { work, mate, store, moves, fake } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: async () => result,
		});
		const role = mate("Riley", { planFirst: false });
		const run = work.start(who, role?.id ?? "", "grid", card(2));
		await settle();
		expect(fake.prompts).toHaveLength(1);
		expect(store.run(run.id)?.state).toBe("needs_you");
		work.retry("w1", run.id);
		await settle();
		expect(fake.prompts).toHaveLength(1);
		result = failed;
		work.retry("w1", run.id);
		await settle();
		expect(fake.prompts).toHaveLength(2);
		work.retry("w1", run.id);
		await settle();
		expect(fake.prompts).toHaveLength(2);
		expect(moves).toEqual(["2:in_progress"]);
	});

	it("keeps its spent repair after reopening the runner database", async () => {
		const folder = mkdtempSync(join(tmpdir(), "grid-teammate-verification-"));
		try {
			const file = join(folder, "runner.db");
			const { work, mate, store } = setup(undefined, file, {
				enabled: () => true,
				check: async () => failed,
			});
			const role = mate("Riley", { planFirst: false });
			const run = work.start(who, role?.id ?? "", "grid", card(4));
			await settle();
			expect(store.run(run.id)?.state).toBe("needs_you");
			store.close();
			const restarted = new TeammateStore(file);
			expect(restarted.isVerifying(run.id)).toBe(true);
			expect(restarted.claimVerificationRepair(run.id)).toBe(false);
			restarted.close();
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it("ignores late verification after Stop", async () => {
		const gate = Promise.withResolvers<Verification>();
		const { work, mate, store, moves, fake } = setup(undefined, ":memory:", {
			enabled: () => true,
			check: () => gate.promise,
		});
		const role = mate("Riley", { planFirst: false });
		const run = work.start(who, role?.id ?? "", "grid", card(3));
		await settle();
		expect(store.isVerifying(run.id)).toBe(true);
		work.stop("w1", run.id);
		gate.resolve(failed);
		await settle();
		expect(fake.prompts).toHaveLength(1);
		expect(store.run(run.id)?.state).toBe("stopped");
		expect(moves).toEqual(["3:in_progress"]);
	});
});

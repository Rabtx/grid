import { describe, expect, it } from "bun:test";
import { readCheck, type Check, type PullDetail, type PullSummary } from "../github/pulls";
import { verificationPolicy, verifyRevision } from "./verification";

const head = "a".repeat(40);
const branch = "grid/work";
const run = { branch };
const summary = { number: 7, head, branch } as PullSummary;
const check = (state: Check["state"]) => ({ name: "test", state, workflow: "CI", url: null });
function input(overrides: Partial<PullDetail> = {}) {
	const pull = {
		...summary,
		state: "OPEN",
		fork: false,
		files: [],
		checkList: [check("success")],
		...overrides,
	} as PullDetail;
	return { revision: async () => head, pulls: async () => [summary], view: async () => pull };
}

describe("authoritative teammate verification", () => {
	it("limits policy to explicit workspace/project entries", () => {
		expect(verificationPolicy().size).toBe(0);
		expect(verificationPolicy('{"w1/grid":["test","test"]}').get("w1/grid")).toEqual(["test"]);
		expect(() => verificationPolicy('{"grid":["test"]}')).toThrow();
		expect(() => verificationPolicy('{"w1/grid":[]}')).toThrow();
	});
	it("passes only named checks on the current branch and revision", async () => {
		expect(await verifyRevision(run, ["test"], input())).toEqual({
			status: "passed",
			head,
			pull: 7,
		});
		expect((await verifyRevision(run, ["test"], input({ head: "b".repeat(40) }))).status).toBe(
			"blocked",
		);
		expect((await verifyRevision(run, ["test"], input({ fork: true }))).status).toBe("blocked");
		expect(
			(
				await verifyRevision(
					run,
					["test"],
					input({ files: [{ path: ".github/workflows/ci.yml", additions: 1, deletions: 1 }] }),
				)
			).status,
		).toBe("blocked");
	});
	it("pins missing or incomplete jobs, even if another required job failed", async () => {
		for (const checkList of [[], [check("pending")]]) {
			expect(await verifyRevision(run, ["test"], input({ checkList }))).toEqual({
				status: "pending",
				head,
				pull: 7,
			});
		}
		const checkList = [check("failure"), { ...check("pending"), name: "lint" }];
		expect((await verifyRevision(run, ["test", "lint"], input({ checkList }))).status).toBe(
			"pending",
		);
	});

	it("blocks skipped, neutral, cancelled, timed out and ambiguous checks without repair", async () => {
		for (const checkList of [
			[readCheck({ name: "test", status: "COMPLETED", conclusion: "CANCELLED" })],
			[readCheck({ name: "test", status: "COMPLETED", conclusion: "TIMED_OUT" })],
			[readCheck({ context: "test", state: "ERROR" })],
			[check("skipped")],
			[check("neutral")],
			[check("success"), check("success")],
		]) {
			expect((await verifyRevision(run, ["test"], input({ checkList }))).status).toBe("blocked");
		}
	});
	it("blocks a swapped pull, a changed repository or a dirty worktree after GitHub answers", async () => {
		for (const changed of [{ number: 8 }, { url: "https://github.com/other/project/pull/7" }]) {
			expect((await verifyRevision(run, ["test"], input(changed))).status).toBe("blocked");
		}
		let reads = 0;
		const moved = { ...input(), revision: async () => (++reads === 1 ? head : null) };
		expect((await verifyRevision(run, ["test"], moved)).status).toBe("blocked");
	});

	it("distinguishes an observed failure from missing evidence", async () => {
		expect(await verifyRevision(run, ["test"], input({ checkList: [check("failure")] }))).toEqual({
			status: "failed",
			head,
			pull: 7,
			checks: ["test"],
		});
	});
});

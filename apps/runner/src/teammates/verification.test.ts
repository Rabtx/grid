import { describe, expect, it } from "bun:test";
import type { Check, PullDetail, PullSummary } from "../github/pulls";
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
	it("does not pass missing, pending, skipped, neutral or duplicate checks", async () => {
		for (const checkList of [
			[],
			[check("pending")],
			[check("skipped")],
			[check("neutral")],
			[check("success"), check("success")],
		]) {
			expect((await verifyRevision(run, ["test"], input({ checkList }))).status).toBe("blocked");
		}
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

import { expect, it } from "vitest";
import { checkObservation, checkPolicy } from "./project-attempt-facts";

it("distinguishes current policy from missing and historical evidence", () => {
	expect(checkPolicy(null)).toContain("unavailable");
	expect(checkPolicy([])).toContain("No required checks configured");
	expect(checkPolicy(["build"])).toBe("Required now · build");
	expect(checkObservation({ checkpoint: null })).toBe("No check results recorded");
	expect(checkObservation({ checkpoint: { pull: 3, head: "a".repeat(40) } })).toContain(
		"Historical",
	);
});
it("only attributes a result to a complete revision and pull", () => {
	const fact = { head: "d".repeat(40), pull: 24, observedAt: "2026-12-19T00:00:00Z" };
	for (const status of ["failed", "passed"] as const) {
		expect(checkObservation({ checkpoint: null, lastCheck: { ...fact, status } })).toBe(
			"Checks " + status + " · PR #24 · dddddddddddd",
		);
		expect(
			checkObservation({ checkpoint: null, lastCheck: { ...fact, status, head: "abc" } }),
		).toBe("No check results recorded");
	}
	expect(
		checkObservation({ checkpoint: null, lastCheck: { ...fact, status: "blocked" } }),
	).toContain("blocked");
});

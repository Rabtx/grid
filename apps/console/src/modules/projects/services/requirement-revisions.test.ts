import { afterEach, describe, expect, it, vi } from "vitest";
import {
	documentRequirementHref,
	getDocumentRequirement,
	listRequirementRevisions,
	requirementLabel,
	type RequirementVersionSummary,
} from "./requirement-revisions";
const current: RequirementVersionSummary = {
	workspaceId: "w",
	projectId: "p",
	requirementId: "r",
	sourceId: "old-note",
	sourceKind: "document",
	key: "REQ-17",
	revision: 3,
	isLatest: true,
	sourceMatches: true,
	title: "Keep links",
	linkedIssues: [{ number: 42, key: "TASK-42" }],
	decision: {
		actorId: "person1",
		actorName: "Maya",
		at: "2026-12-19T09:00:00.000Z",
		authority: "Project owner",
		policyVersion: "scope/1",
		outcome: "approved",
	},
};
function mock(value: unknown) {
	vi.stubGlobal(
		"fetch",
		async () =>
			new Response(JSON.stringify({ success: true, statusCode: 200, data: value }), {
				status: 200,
			}),
	);
}
afterEach(() => vi.unstubAllGlobals());
describe("document requirement reading", () => {
	it("uses the unchanged note UUID and names the specific version in shared links", () => {
		expect(documentRequirementHref("demo", { sourceId: "old-note", revision: 3 })).toMatch(
			/\/notes\/demo\/old-note\?revision=3$/,
		);
	});
	it("requires an actual approval record and never shows current approval for obsolete or changed source", () => {
		expect(requirementLabel(current)).toBe("Approved");
		expect(requirementLabel({ ...current, decision: null })).toBe("Draft");
		expect(requirementLabel({ ...current, isLatest: false })).toBe(
			"Approved snapshot · Historical",
		);
		expect(requirementLabel({ ...current, sourceMatches: false })).toBe(
			"Source changed · Review needed",
		);
		expect(
			requirementLabel({
				...current,
				sourceMatches: false,
				decision: { ...current.decision!, outcome: "withdrawn" },
			}),
		).toBe("Withdrawn · Source changed");
	});
	it("keeps unknown distinct from no history, missing provenance and a substituted version", async () => {
		mock([]);
		expect(await listRequirementRevisions("token", "demo")).toEqual([]);
		mock({});
		await expect(listRequirementRevisions("token", "demo")).rejects.toThrow();
		mock([{ ...current, decision: { outcome: "approved" } }]);
		await expect(listRequirementRevisions("token", "demo")).rejects.toThrow();
		mock({ ...current, scope: "Original", scenarios: ["Open"], exclusions: [] });
		await expect(getDocumentRequirement("token", "demo", "old-note", 2)).rejects.toThrow();
		await expect(getDocumentRequirement("token", "demo", "old-note", 3)).resolves.toMatchObject({
			sourceId: "old-note",
			revision: 3,
			scope: "Original",
			linkedIssues: [{ number: 42, key: "TASK-42" }],
		});
	});
});

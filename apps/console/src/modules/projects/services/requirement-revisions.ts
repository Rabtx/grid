import { inWorkspace, workspaceHref } from "@/lib/active-workspace";
import { apiClient } from "@/lib/api-client";

/** Read-only, intentionally separate from the mutable note Markdown and the acceptance of delivered work. */
export interface RequirementVersionSummary {
	workspaceId: string;
	projectId: string;
	requirementId: string;
	sourceKind: "document" | "card";
	sourceId: string;
	key: string;
	revision: number;
	isLatest: boolean;
	sourceMatches: boolean;
	title: string;
	decision: {
		outcome: "approved" | "returned" | "withdrawn";
		actorId: string;
		actorName: string;
		authority: string;
		policyVersion: string;
		at: string;
	} | null;
	linkedIssues: { number: number; key: string }[];
}

export interface RequirementDocumentRevision extends RequirementVersionSummary {
	scope: string;
	scenarios: string[];
	exclusions: string[];
}

function record(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object";
}
function hasText(value: unknown): value is string {
	return typeof value === "string" && !!value.trim();
}
function summary(value: unknown): value is RequirementVersionSummary {
	if (!record(value)) return false;
	const decision = value.decision;
	return (
		["workspaceId", "projectId", "requirementId", "sourceId", "title", "key"].every((k) =>
			hasText(value[k]),
		) &&
		(value.sourceKind === "card" || value.sourceKind === "document") &&
		typeof value.revision === "number" &&
		Number.isSafeInteger(value.revision) &&
		value.revision > 0 &&
		typeof value.isLatest === "boolean" &&
		typeof value.sourceMatches === "boolean" &&
		(decision === null ||
			(record(decision) &&
				["approved", "returned", "withdrawn"].includes(String(decision.outcome)) &&
				["actorId", "actorName", "authority", "policyVersion", "at"].every((k) =>
					hasText(decision[k]),
				))) &&
		Array.isArray(value.linkedIssues) &&
		value.linkedIssues.every(
			(issue: unknown) =>
				record(issue) &&
				typeof issue.number === "number" &&
				Number.isSafeInteger(issue.number) &&
				issue.number > 0 &&
				hasText(issue.key),
		)
	);
}

export async function listRequirementRevisions(accessToken: string, slug: string) {
	const rows = await apiClient.get<unknown>(
		inWorkspace(`/projects/${encodeURIComponent(slug)}/requirement-revisions`),
		{ accessToken },
	);
	if (!Array.isArray(rows) || !rows.every(summary))
		throw new Error("Grid could not verify the requirement revision list.");
	return rows;
}
export async function getDocumentRequirement(
	accessToken: string,
	slug: string,
	id: string,
	revision: number,
) {
	const value = await apiClient.get<unknown>(
		inWorkspace(
			`/projects/${encodeURIComponent(slug)}/requirement-revisions/document/${encodeURIComponent(id)}/${revision}`,
		),
		{ accessToken },
	);
	const strings = (v: unknown): v is string[] =>
		Array.isArray(v) && v.every((item: unknown) => typeof item === "string");
	if (
		!summary(value) ||
		value.sourceKind !== "document" ||
		value.sourceId !== id ||
		value.revision !== revision ||
		!("scope" in value) ||
		typeof value.scope !== "string" ||
		!("scenarios" in value) ||
		!strings(value.scenarios) ||
		!("exclusions" in value) ||
		!strings(value.exclusions)
	)
		throw new Error("Grid could not verify that exact document revision.");
	return {
		...value,
		scope: value.scope,
		scenarios: value.scenarios,
		exclusions: value.exclusions,
	} satisfies RequirementDocumentRevision;
}

/** Reopening an old pointer must never silently upgrade to a different revision. */
export function documentRequirementHref(
	slug: string,
	ref: { sourceId: string; revision: number },
): string {
	return workspaceHref(
		`/notes/${encodeURIComponent(slug)}/${encodeURIComponent(ref.sourceId)}?revision=${ref.revision}`,
	);
}

export function requirementLabel(revision: RequirementVersionSummary): string {
	const state = revision.decision?.outcome;
	let label: string;
	switch (state) {
		case "approved":
			label = "Approved";
			break;
		case "returned":
			label = "Returned";
			break;
		case "withdrawn":
			label = "Withdrawn";
			break;
		default:
			label = "Draft";
	}
	if (!revision.isLatest)
		return (state === "approved" ? "Approved snapshot" : label) + " · Historical";
	if (!revision.sourceMatches)
		return state === "returned" || state === "withdrawn"
			? label + " · Source changed"
			: "Source changed · Review needed";
	return label;
}

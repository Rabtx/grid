import { type Database, schema } from "@grid/db";
import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { notFound } from "../../http/errors";
import { type WorkspaceScope, workspaceAccess } from "../workspaces/access";
import { findProject } from "./queries";

const {
	requirements: req,
	requirementRevisions: rev,
	requirementDecisions: dec,
	issueRequirementLinks: link,
	notes,
	tasks,
} = schema;
type Kind = "document" | "card";

/** Read-only: a legacy note's body, timestamp or agent-sharing switch cannot create any of these rows. */
export async function readRequirementRevisions(
	db: Database,
	who: WorkspaceScope,
	slug: string,
	exact?: { kind: Kind; id: string; revision: number },
) {
	const { workspace } = await workspaceAccess(db, who),
		project = await findProject(db, workspace.id, slug);
	if (!project) throw notFound("Project not found");
	const latest = sql<boolean>`not exists (select 1 from requirement_revisions newer where newer.requirement_id = ${req.id} and newer.revision > ${rev.revision})`;
	const linked = sql<boolean>`exists (select 1 from issue_requirement_links binding join tasks issue on issue.id = binding.task_id where binding.revision_id = ${rev.id} and issue.project_id = ${req.projectId})`;
	const rows = await db
		.select({
			revisionId: rev.id,
			requirementId: req.id,
			key: req.key,
			sourceKind: req.sourceKind,
			sourceId: req.sourceId,
			revision: rev.revision,
			title: rev.title,
			isLatest: latest,
			sourceMatches: sql<boolean>`case when ${req.sourceKind} = 'document' then ${notes.body} = ${rev.sourceBody} else ${tasks.title} = ${rev.sourceTitle} and coalesce(${tasks.description}, '') = ${rev.sourceBody} end`,
			...(exact ? { scope: rev.scope, scenarios: rev.scenarios, exclusions: rev.exclusions } : {}),
		})
		.from(req)
		.innerJoin(rev, eq(rev.requirementId, req.id))
		.leftJoin(
			notes,
			and(
				eq(req.sourceKind, "document"),
				eq(notes.projectId, req.projectId),
				eq(notes.id, req.sourceId),
			),
		)
		.leftJoin(
			tasks,
			and(
				eq(req.sourceKind, "card"),
				eq(tasks.projectId, req.projectId),
				eq(tasks.id, req.sourceId),
			),
		)
		.where(
			and(
				eq(req.projectId, project.id),
				or(isNotNull(notes.id), isNotNull(tasks.id)),
				exact
					? and(
							eq(req.sourceKind, exact.kind),
							eq(req.sourceId, exact.id),
							eq(rev.revision, exact.revision),
						)
					: or(latest, linked),
			),
		)
		.orderBy(asc(req.key), desc(rev.revision));
	if (!rows.length) {
		if (exact) throw notFound("Requirement revision not found");
		return [];
	}
	const ids = rows.map((row) => row.revisionId);
	const [decisions, bindings] = await Promise.all([
		db.select().from(dec).where(inArray(dec.revisionId, ids)).orderBy(desc(dec.sequence)),
		db
			.select({ revisionId: link.revisionId, number: tasks.number })
			.from(link)
			.innerJoin(tasks, and(eq(tasks.id, link.taskId), eq(tasks.projectId, project.id)))
			.where(inArray(link.revisionId, ids))
			.orderBy(asc(tasks.number)),
	]);
	const effective = new Map<string, (typeof decisions)[number]>();
	for (const d of decisions) if (!effective.has(d.revisionId)) effective.set(d.revisionId, d);
	const indexed = new Map<string, Array<{ number: number; key: string }>>();
	for (const issue of bindings) {
		const next = indexed.get(issue.revisionId) ?? [];
		next.push({ number: issue.number, key: `TASK-${issue.number}` });
		indexed.set(issue.revisionId, next);
	}
	return rows.map(({ revisionId, ...row }) => {
		const d = effective.get(revisionId);
		return {
			...row,
			workspaceId: workspace.id,
			projectId: project.id,
			decision: d
				? {
						outcome: d.outcome,
						actorId: d.actorId,
						actorName: d.actorName,
						authority: d.authority,
						policyVersion: d.policyVersion,
						at: d.decidedAt.toISOString(),
					}
				: null,
			linkedIssues: indexed.get(revisionId) ?? [],
		};
	});
}

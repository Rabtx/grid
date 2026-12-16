import { type Database, schema } from "@grid/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { conflict, notFound } from "../../http/errors";
import { requireRole, workspaceAccess, type WorkspaceScope } from "../workspaces/access";
import { listMembers } from "../workspaces/queries";
import { createProjectSchema } from "./schema";

export const roadmapSchema = z
	.object({
		user: z.uuid(),
		id: z.uuid(),
		project: createProjectSchema.pick({ slug: true, name: true, summary: true }),
		existing: z.boolean(),
		reviewers: z.array(z.uuid()).max(50),
		tasks: z
			.array(
				z.object({
					id: z.uuid(),
					title: z.string().trim().min(1).max(200),
					description: z.string().max(4000),
					owner: z.union([
						z.object({ kind: z.literal("human"), id: z.uuid() }),
						z.object({ kind: z.literal("agent"), name: z.string().trim().min(1).max(120) }),
					]),
				}),
			)
			.min(1)
			.max(20),
	})
	.strict();

export async function planningMembers(db: Database, scope: WorkspaceScope) {
	const access = await workspaceAccess(db, scope);
	requireRole(access, "member");
	return (await listMembers(db, access.workspace.id))
		.filter((m) => m.role !== "viewer")
		.map((m) => ({ id: m.userId, name: m.displayName || m.username, username: m.username }));
}

/** One commit for the entire plan. Stable ids let a runner recover a lost response without duplicating work. */
export async function publishRoadmap(
	db: Database,
	scope: WorkspaceScope,
	input: z.infer<typeof roadmapSchema>,
) {
	const access = await workspaceAccess(db, scope);
	requireRole(access, "member");
	const { projects, tasks } = schema;
	const workspaceId = access.workspace.id;
	const members = await planningMembers(db, scope);
	const memberName = (id: string) => {
		const person = members.find((m) => m.id === id);
		if (!person) throw conflict("A reviewer or assignee is no longer a working member");
		return person.username;
	};
	input.reviewers.forEach(memberName);
	const rows = input.tasks.map((t) => ({
		id: t.id,
		title: t.title,
		description: t.description,
		ownerKind: t.owner.kind,
		ownerName: t.owner.kind === "human" ? memberName(t.owner.id) : t.owner.name,
	}));
	if (new Set(rows.map((t) => t.id)).size !== rows.length)
		throw conflict("Each step needs a separate task");
	return db.transaction(async (tx) => {
		const { slug, name, summary } = input.project;
		if (!input.existing)
			await tx
				.insert(projects)
				.values({ id: input.id, workspaceId, slug, name, summary, createdBy: scope.userId })
				.onConflictDoNothing();
		const [board] = await tx
			.select()
			.from(projects)
			.where(and(eq(projects.workspaceId, workspaceId), eq(projects.slug, slug)))
			.for("update");
		if (!board) throw notFound("Project not found");
		if (!input.existing && board.id !== input.id)
			throw conflict(
				"This project name is already taken. Revise the proposal or choose an existing project.",
			);
		if (board.status !== "active") throw conflict("This project is archived");
		const existing = await tx
			.select({ id: tasks.id, number: tasks.number })
			.from(tasks)
			.where(
				and(
					eq(tasks.projectId, board.id),
					inArray(
						tasks.id,
						rows.map((t) => t.id),
					),
				),
			);
		if (existing.length) {
			if (existing.length !== rows.length)
				throw conflict("This roadmap has changed on the board. Check the existing tasks.");
			return rows.map((row) => existing.find((t) => t.id === row.id)!.number);
		}
		const [last] = await tx
			.select({
				number: sql<number>`coalesce(max(${tasks.number}),0)`,
				position: sql<number>`coalesce(max(${tasks.position}),0)`,
			})
			.from(tasks)
			.where(eq(tasks.projectId, board.id));
		const entries = rows.map((row, index) => ({
			...row,
			projectId: board.id,
			number: Number(last?.number ?? 0) + index + 1,
			position: Number(last?.position ?? 0) + index + 1,
			status: "backlog",
		}));
		await tx.insert(tasks).values(entries);
		return entries.map((t) => t.number);
	});
}

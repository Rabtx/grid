import {
	check,
	index,
	integer,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { projects } from "./projects.schema";
import { tasks } from "./tasks.schema";

/** Stable within its project; sourceId is the existing note or task UUID, not a display key. */
export const requirements = pgTable(
	"requirements",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		sourceKind: varchar("source_kind", { length: 12 }).$type<"document" | "card">().notNull(),
		sourceId: uuid("source_id").notNull(),
		key: varchar("key", { length: 64 }).notNull(),
	},
	(t) => [
		uniqueIndex("requirements_project_source_idx").on(t.projectId, t.sourceKind, t.sourceId),
		uniqueIndex("requirements_project_key_idx").on(t.projectId, t.key),
		check("requirements_kind", sql`${t.sourceKind} in ('document','card')`),
	],
);
/** Snapshots are opt-in. Existing Markdown is never implicitly approved or converted to v1. */
export const requirementRevisions = pgTable(
	"requirement_revisions",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		requirementId: uuid("requirement_id")
			.notNull()
			.references(() => requirements.id, { onDelete: "cascade" }),
		revision: integer("revision").notNull(),
		title: text("title").notNull(),
		sourceTitle: text("source_title"),
		sourceBody: text("source_body").notNull(),
		scope: text("scope").notNull(),
		scenarios: text("scenarios").array().notNull(),
		exclusions: text("exclusions").array().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		uniqueIndex("requirement_revisions_version_idx").on(t.requirementId, t.revision),
		check("requirement_revisions_positive", sql`${t.revision} > 0`),
	],
);
/** Decisions are append-only facts. A withdrawal takes precedence over an earlier approval. */
export const requirementDecisions = pgTable(
	"requirement_decisions",
	{
		sequence: serial("sequence").primaryKey(),
		revisionId: uuid("revision_id")
			.notNull()
			.references(() => requirementRevisions.id, { onDelete: "cascade" }),
		outcome: varchar("outcome", { length: 12 })
			.$type<"approved" | "returned" | "withdrawn">()
			.notNull(),
		actorId: uuid("actor_id").notNull(),
		actorName: text("actor_name").notNull(),
		authority: text("authority").notNull(),
		policyVersion: text("policy_version").notNull(),
		decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		index("requirement_decisions_revision_idx").on(t.revisionId, t.sequence),
		check(
			"requirement_decisions_outcome",
			sql`${t.outcome} in ('approved','returned','withdrawn')`,
		),
	],
);
/** Explicit governing revision, not an inferred relationship based on a title or project slug. */
export const issueRequirementLinks = pgTable(
	"issue_requirement_links",
	{
		taskId: uuid("task_id")
			.primaryKey()
			.references(() => tasks.id, { onDelete: "cascade" }),
		revisionId: uuid("revision_id")
			.notNull()
			.references(() => requirementRevisions.id, { onDelete: "cascade" }),
	},
	(t) => [index("issue_requirement_links_revision_idx").on(t.revisionId)],
);

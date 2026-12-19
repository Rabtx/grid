-- Additive only: no update, copy or backfill of existing notes, cards or approvals.
CREATE TABLE "issue_requirement_links" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"revision_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirement_decisions" (
	"sequence" serial PRIMARY KEY NOT NULL,
	"revision_id" uuid NOT NULL,
	"outcome" varchar(12) NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_name" text NOT NULL,
	"authority" text NOT NULL,
	"policy_version" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_decisions_outcome" CHECK ("requirement_decisions"."outcome" in ('approved','returned','withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "requirement_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requirement_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"title" text NOT NULL,
	"source_title" text,
	"source_body" text NOT NULL,
	"scope" text NOT NULL,
	"scenarios" text[] NOT NULL,
	"exclusions" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_revisions_positive" CHECK ("requirement_revisions"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source_kind" varchar(12) NOT NULL,
	"source_id" uuid NOT NULL,
	"key" varchar(64) NOT NULL,
	CONSTRAINT "requirements_kind" CHECK ("requirements"."source_kind" in ('document','card'))
);
--> statement-breakpoint
ALTER TABLE "issue_requirement_links" ADD CONSTRAINT "issue_requirement_links_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_requirement_links" ADD CONSTRAINT "issue_requirement_links_revision_id_requirement_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."requirement_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_decisions" ADD CONSTRAINT "requirement_decisions_revision_id_requirement_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."requirement_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_revisions" ADD CONSTRAINT "requirement_revisions_requirement_id_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_requirement_links_revision_idx" ON "issue_requirement_links" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "requirement_decisions_revision_idx" ON "requirement_decisions" USING btree ("revision_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_revisions_version_idx" ON "requirement_revisions" USING btree ("requirement_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "requirements_project_source_idx" ON "requirements" USING btree ("project_id","source_kind","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "requirements_project_key_idx" ON "requirements" USING btree ("project_id","key");

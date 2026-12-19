import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createDatabase, type DatabaseInstance, schema } from "@grid/db";
import { SignJWT } from "jose";

import { createApp } from "../../app";
import { createConfig } from "../../config/config";
import { parseEnv } from "../../config/env";

/** The Notes URLs, identifiers and human permissions are compatibility surfaces for Documents. */
describe("project note preservation through the existing HTTP API", () => {
	let instance: DatabaseInstance;
	let app: ReturnType<typeof createApp>;
	const ids = {
		member: "b21187de-5ad4-40b7-84fa-b61990179491",
		viewer: "b21187de-5ad4-40b7-84fa-b61990179492",
	};
	type Actor = keyof typeof ids;
	const auth: Record<Actor, string> = { member: "", viewer: "" };
	const jwtKey = "local-note-preservation-fixture-only-32-chars";
	const notes = "/api/v1/workspaces/studio/projects/demo/notes";
	const baseNote = {
		body: "# Decision\n\nKeep the file `src/index.ts:12`.\n\n![Draft](/uploads/notes/eb2eda84-74cf-4b19-b7dd-d5dbe19f61fd.png)",
		source: "Saved from kickoff",
		threadId: "source-thread",
	};

	function request(as: Actor, path: string, method = "GET", body?: unknown) {
		return app.request(path, {
			method,
			headers: { authorization: auth[as], "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	}
	async function payload(response: Response): Promise<unknown> {
		return ((await response.json()) as { data: unknown }).data;
	}
	async function add(input: Record<string, unknown> = {}) {
		const r = await request("member", notes, "POST", { ...baseNote, ...input });
		expect(r.status).toBe(201);
		return (await payload(r)) as { id: string; updatedAt: string };
	}

	beforeAll(async () => {
		// Never consult DATABASE_URL or connect to a running instance.
		instance = createDatabase(":memory:");
		await instance.ready;
		await instance.migrate();
		const workspaces = [
			{ id: "562e6298-a19d-4215-a7da-449aa828a173", slug: "studio", name: "Studio" },
			{ id: "562e6298-a19d-4215-a7da-449aa828a174", slug: "elsewhere", name: "Elsewhere" },
		] as const;
		await instance.db.insert(schema.workspaces).values([...workspaces]);
		for (const role of ["member", "viewer"] as const) {
			const userId = ids[role];
			await instance.db
				.insert(schema.users)
				.values({ id: userId, username: role, email: role + "@example.invalid" });
			await instance.db
				.insert(schema.workspaceMembers)
				.values({ workspaceId: workspaces[0].id, userId, role });
			auth[role] =
				"Bearer " +
				(await new SignJWT({ sid: role })
					.setProtectedHeader({ alg: "HS256" })
					.setSubject(userId)
					.setExpirationTime("5m")
					.sign(new TextEncoder().encode(jwtKey)));
		}
		// The same person has two projects with the same slug in different workspaces.
		await instance.db
			.insert(schema.workspaceMembers)
			.values({ workspaceId: workspaces[1].id, userId: ids.member, role: "member" });
		for (const w of workspaces)
			await instance.db
				.insert(schema.projects)
				.values({ workspaceId: w.id, slug: "demo", name: "Demo" });
		app = createApp({
			db: instance.db,
			config: createConfig(parseEnv({ NODE_ENV: "test", JWT_SECRET: jwtKey })),
			send: async () => {},
			sessions: {
				session: async (sid) =>
					sid === "member" || sid === "viewer"
						? { userId: ids[sid], revokedAt: null, expiresAt: new Date(Date.now() + 300_000) }
						: null,
				userIsActive: async () => true,
			},
		});
	}, 60_000);
	afterAll(async () => {
		await instance?.close();
	});

	it("retains the UUID, Markdown attachment/file links and source thread, including the default-workspace read path", async () => {
		const created = await add();
		expect(created.id).toMatch(/^[a-f0-9-]{36}$/i);
		const listed = await request("viewer", "/api/v1/projects/demo/notes");
		expect(listed.status).toBe(200);
		expect(await payload(listed)).toContainEqual(
			expect.objectContaining({ ...baseNote, id: created.id }),
		);
		const pin = await request("member", notes + "/" + created.id, "PATCH", {
			pinned: true,
			icon: "check",
			shared: true,
			agents: ["claude"],
		});
		expect(pin.status).toBe(200);
		expect(await payload(pin)).toMatchObject({
			...baseNote,
			id: created.id,
			updatedAt: created.updatedAt,
			pinned: true,
			shared: true,
			agents: ["claude"],
		});
		const changed = await request("member", notes + "/" + created.id, "PATCH", {
			body: baseNote.body + "\nUpdated text.",
		});
		expect(changed.status).toBe(200);
		expect(await payload(changed)).toMatchObject({
			id: created.id,
			source: baseNote.source,
			threadId: baseNote.threadId,
			body: baseNote.body + "\nUpdated text.",
		});
	});

	it("preserves workspace reader access without treating agent sharing as human read/write permission", async () => {
		const created = await add({ shared: false });
		const list = await request("viewer", notes);
		expect(list.status).toBe(200);
		expect(await payload(list)).toContainEqual(
			expect.objectContaining({ id: created.id, shared: false }),
		);
		const response = await request("viewer", notes + "/" + created.id, "PATCH", {
			body: "Viewer cannot edit",
			shared: true,
		});
		expect(response.status).toBe(403);
		const after = await request("viewer", notes);
		expect(await payload(after)).toContainEqual(
			expect.objectContaining({ ...baseNote, id: created.id, shared: false }),
		);
	});

	it("preserves project/workspace identity even when project slugs match", async () => {
		const created = await add();
		const elsewhere = await request("member", "/api/v1/workspaces/elsewhere/projects/demo/notes");
		expect(elsewhere.status).toBe(200);
		expect(await payload(elsewhere)).toEqual([]);
		const local = await request("member", notes);
		expect(await payload(local)).toContainEqual(
			expect.objectContaining({ id: created.id, ...baseNote }),
		);
	});
	it("leaves legacy notes unversioned and returns only explicit scoped requirement, decision and issue provenance", async () => {
		const project = (await instance.db.select().from(schema.projects)).find(
			(p) => p.workspaceId === "562e6298-a19d-4215-a7da-449aa828a173",
		)!;
		const source = await add();
		const prefix = notes.replace(/notes$/, "requirement-revisions");
		const revisions = prefix + "/document/" + source.id + "/";
		expect(await payload(await request("viewer", prefix))).toEqual([]);
		expect((await request("viewer", revisions + "1")).status).toBe(404);
		const [req] = await instance.db
			.insert(schema.requirements)
			.values({ projectId: project.id, sourceKind: "document", sourceId: source.id, key: "REQ-17" })
			.returning();
		const rg = {
			requirementId: req.id,
			title: "Decision",
			sourceBody: baseNote.body,
			scope: "Preserve links",
			scenarios: ["Open the original URL"],
			exclusions: ["Creating a second document"],
		};
		const [old, current] = await instance.db
			.insert(schema.requirementRevisions)
			.values([
				{ ...rg, revision: 2 },
				{ ...rg, revision: 3 },
			])
			.returning();
		const [issue] = await instance.db
			.insert(schema.tasks)
			.values({ number: 42, projectId: project.id, title: "Keep original links" })
			.returning();
		await instance.db
			.insert(schema.issueRequirementLinks)
			.values({ revisionId: old.id, taskId: issue.id });
		const fact = {
			actorId: ids.member,
			actorName: "Maya",
			authority: "Project owner",
			policyVersion: "scope-policy/1",
		};
		await instance.db.insert(schema.requirementDecisions).values([
			{ ...fact, revisionId: old.id, outcome: "approved" },
			{ ...fact, revisionId: current.id, outcome: "approved" },
		]);
		expect(await payload(await request("viewer", revisions + "2"))).toMatchObject({
			title: rg.title,
			scope: rg.scope,
			revision: 2,
			isLatest: false,
			sourceMatches: true,
			linkedIssues: [{ number: 42, key: "TASK-42" }],
			decision: { outcome: "approved", ...fact },
			sourceId: source.id,
		});
		expect(await payload(await request("viewer", revisions + "3"))).toMatchObject({
			key: "REQ-17",
			scope: "Preserve links",
			scenarios: rg.scenarios,
			exclusions: rg.exclusions,
			isLatest: true,
			sourceMatches: true,
			linkedIssues: [],
			decision: { outcome: "approved", ...fact },
		});
		// An approved snapshot is not the same as approving source changes or task delivery.
		await request("member", notes + "/" + source.id, "PATCH", {
			body: baseNote.body + "\nNew scope",
		});
		expect(await payload(await request("viewer", revisions + "3"))).toMatchObject({
			isLatest: true,
			sourceMatches: false,
			scope: "Preserve links",
			decision: { outcome: "approved" },
		});
		await instance.db
			.insert(schema.requirementDecisions)
			.values({ ...fact, revisionId: current.id, outcome: "withdrawn" });
		expect(await payload(await request("viewer", prefix))).toMatchObject([
			{ revision: 3, sourceMatches: false, decision: { outcome: "withdrawn" }, linkedIssues: [] },
			{
				revision: 2,
				isLatest: false,
				decision: { outcome: "approved" },
				linkedIssues: [{ number: 42, key: "TASK-42" }],
			},
		]);
		expect((await request("member", revisions + "999")).status).toBe(404);
		expect(
			(await request("member", revisions.replace("/studio/", "/elsewhere/") + "3")).status,
		).toBe(404);
		expect((await request("viewer", revisions + "3", "POST", { outcome: "approved" })).status).toBe(
			404,
		);
	});
});

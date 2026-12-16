import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Provider } from "../agents/provider";
import type { Who } from "../auth";
import { ChatHub } from "../chat/hub";
import { ChatStore } from "../chat/store";
import { ThreadTools } from "../chat/thread-tools";
import { RoleStore } from "../roles/store";
import { Planning } from "./planning";
import { PlanningStore } from "./planning-store";
import { TeamRoom } from "./room";
import { RoomStore } from "./room-store";

const me: Who = { userId: "person", workspace: "acme", role: "member" };
const cleanup: (() => void)[] = [];
afterEach(() => {
	for (const done of cleanup.splice(0)) done();
});

async function answered(store: RoomStore) {
	const until = Date.now() + 2000;
	while (store.pending().length) {
		if (Date.now() > until) throw new Error("Team reply did not arrive");
		await Bun.sleep(5);
	}
}

function setup() {
	const store = new RoomStore(":memory:");
	const chats = new ChatStore(":memory:");
	chats.setProjectFolder("acme", "demo", tmpdir());
	const prompts: string[] = [];
	const provider: Provider = {
		info: () => ({ id: "agent", name: "Agent", models: [], available: true, modes: [] }),
		start: async (ctx) => ({
			prompt: async (text) => {
				prompts.push(text);
				if (text.includes("simulate failure")) return { reason: "error", error: "private error" };
				ctx.emit({ type: "message", text: "Connected the list" });
				return { reason: "done" };
			},
			cancel: () => {},
			approve: () => {},
			close: () => {},
			setMode: async () => {},
			setEffort: async () => {},
			setModel: async () => {},
		}),
	};
	const hub = new ChatHub(chats, new Map([["agent", provider]]), tmpdir());
	cleanup.push(() => hub.closeAll());
	hub.setGridTools(() => "http://runner");
	const key = (hub as unknown as { tools: { key: string } }).tools.key;
	const roles = new RoleStore(":memory:");
	const mate = (name: string, mode?: string) =>
		roles.create("acme", {
			name,
			provider: "agent",
			brief: "Be helpful",
			icon: "code",
			mode: mode ?? null,
		})!;
	const front = mate("Frontend");
	const back = mate("Backend");
	const threads = new ThreadTools(hub, { whoFor: () => me, reportDelayMs: 50000 });
	const room = new TeamRoom(store, hub, roles, threads);
	const url = new URL("http://runner/teammates/chat");
	const post = (data: Record<string, unknown>, who = me) =>
		room.request(
			new Request(url.href, {
				method: "POST",
				body: JSON.stringify({ requestId: crypto.randomUUID(), ...data }),
			}),
			url,
			who,
		);
	return { store, hub, prompts, roles, front, back, room, post, key, mate, threads };
}

describe("Team chat", () => {
	it("keeps ordered history across restarts and isolates each workspace", () => {
		const dir = mkdtempSync(join(tmpdir(), "team-"));
		try {
			const path = join(dir, "chat.db");
			const first = new RoomStore(path);
			for (let i = 0; i < 55; i++)
				first.add("acme", String(i), { author: { userId: "a" }, text: String(i) });
			const second = new RoomStore(path);
			expect(second.page("elsewhere")).toEqual([]);
			const page = second.page("acme");
			expect(page).toHaveLength(50);
			expect(page[0].text).toBe("5");
			expect(second.page("acme", page[0].id)).toHaveLength(5);
			expect(second.page("acme", undefined, page[48].id)).toEqual([page[49]]);
		} finally {
			rmSync(dir, { force: true, recursive: true });
		}
	});
	it("recovers interrupted handoffs once and leaves resumed work pending", () => {
		const { store, hub, roles, threads, front } = setup();
		for (const id of ["stopped", "carried"])
			store.add("acme", id, {
				author: { userId: "person" },
				text: "Can you check?",
				target: front,
				thread: { id, project: "demo" },
			});
		const recovered = new TeamRoom(store, hub, roles, threads);
		recovered.recover(["carried"]);
		recovered.recover(["carried"]);
		expect(store.pending()).toEqual(["carried"]);
		expect(store.page("acme")).toHaveLength(3);
		expect(store.page("acme").at(-1)).toMatchObject({
			author: { system: true },
			thread: { id: "stopped" },
		});
	});
	it("lets another member catch up and reply without starting work", async () => {
		const { room, post, store, hub } = setup();
		await post({ text: "Sprint planning" });
		const other = { ...me, userId: "coworker" };
		await post({ text: "Friday?", replyTo: 1 }, other);
		const url = new URL("http://runner/teammates/chat?after=1");
		const response = await room.request(new Request(url.href), url, me);
		expect(await response.json()).toEqual({ data: store.page("acme").slice(1) });
		expect(store.page("acme")[1]).toMatchObject({
			author: { userId: "coworker" },
			replyTo: { text: "Sprint planning" },
		});
		expect(hub.list("acme", "demo")).toEqual([]);
		url.searchParams.set("before", "2");
		expect((await room.request(new Request(url.href), url, me)).status).toBe(400);
	});
	it("derives authors from the session, rejects invalid posts and never quotes across workspaces", async () => {
		const { post, store, front } = setup();
		expect((await post({ text: " " })).status).toBe(400);
		expect((await post({ text: "x".repeat(8001) })).status).toBe(400);
		expect((await post({ text: "hey" }, { ...me, role: "viewer" })).status).toBe(403);
		expect((await post({ text: "hi", author: { agent: front } })).status).toBe(201);
		const [row] = store.page("acme");
		expect(row.author).toEqual({ userId: me.userId });
		const other = { ...me, workspace: "second" };
		expect((await post({ text: "test", replyTo: row.id }, other)).status).toBe(404);
		expect((await post({ text: "test", target: front.id, project: "demo" }, other)).status).toBe(
			404,
		);
		expect(
			(
				await post(
					{ text: "ship", target: front.id, project: "demo" },
					{ ...me, settings: { agentAccess: { agent: "admins" } } },
				)
			).status,
		).toBe(403);
		expect(store.page("acme")).toHaveLength(1);
	});
	it("sends quoted context to a real profile thread once and only shares its first turn", async () => {
		const { post, store, front, prompts, hub } = setup();
		await post({ text: "GET /projects" });
		const input = {
			text: "Connect the UI",
			replyTo: 1,
			target: front.id,
			project: "demo",
			requestId: "once",
		};
		expect((await post(input)).status).toBe(201);
		await post(input);
		await answered(store);
		const rows = store.page("acme");
		expect(rows).toHaveLength(3);
		expect(prompts[0]).toContain("GET /projects");
		expect(prompts[0]).toContain("Frontend");
		expect(rows[2]).toMatchObject({
			text: "Connected the list",
			author: { agent: { id: front.id } },
			replyTo: { id: rows[1].id },
		});
		expect(hub.list("acme", "demo")).toHaveLength(1);
		await hub.prompt("acme", rows[1].thread!.id, "later");
		expect(store.page("acme")).toHaveLength(3);
	});
	it("reports failure without leaking provider errors", async () => {
		const { post, store, front } = setup();
		await post({ text: "simulate failure", target: front.id, project: "demo" });
		await answered(store);
		const last = store.page("acme").at(-1);
		expect(last?.author).toEqual({ system: true });
		expect(last?.text).not.toContain("private error");
	});
	it("lets a working agent ask another profile, bounded by its own permissions", async () => {
		const { store, front, back, hub, key, mate } = setup();
		const start = hub.create(me, {
			provider: "agent",
			project: "demo",
			role: back,
			mode: "default",
		});
		const call = (args: Record<string, unknown>) => hub.callTool(key, start.id, "team_post", args);
		const args = { text: "API ready, check GET /projects", requestId: "send", target: front.id };
		await expect(call(args)).rejects.toThrow("during your turn");
		const work = hub.prompt("acme", start.id, "Backend implementation");
		expect(await hub.callTool(key, start.id, "team_read", {})).toContain(front.id);
		await expect(call({ ...args, target: mate("Wide", "bypassPermissions").id })).rejects.toThrow(
			"broader",
		);
		await call(args);
		await work;
		await answered(store);
		const [sent, reply] = store.page("acme");
		expect(sent.author).toMatchObject({ agent: { id: back.id } });
		expect(hub.thread("acme", sent.thread!.id).delegatedBy).toBe(start.id);
		expect(reply.author).toMatchObject({ agent: { id: front.id } });
	});
});

it("lets a running profile propose from chat and records only its own vote", async () => {
	const { store, roles, threads, front, hub, key } = setup();
	const plans = new PlanningStore(":memory:");
	const planning = new Planning({
		store: plans,
		room: store,
		roles,
		linked: () => false,
		refusal: () => null,
		work: {
			runs: () => [],
			start: () => {
				throw Error("unexpected run");
			},
		},
		board: { members: async () => [{ id: me.userId, name: "Maya" }], publish: async () => [1] },
	});
	hub.registerTool(planning.tool(hub, threads));
	const thread = hub.create(me, { project: "demo", provider: "agent", role: front });
	const call = (args: Record<string, unknown>) => hub.callTool(key, thread.id, "team_plan", args);
	await expect(call({ action: "list" })).rejects.toThrow("active teammates");
	const work = hub.prompt("acme", thread.id, "Suggest a feature");
	const human = "human:" + me.userId;
	const proposal = await call({
		action: "propose",
		author: human,
		requestId: "r1",
		slug: "class-report",
		title: "Class report",
		summary: "Count absences",
		steps: [{ kind: "Feature", title: "Totals", owner: human }],
		reviewers: [human],
	});
	const item = JSON.parse(proposal);
	expect(item.author).toBe("agent:" + front.id);
	expect(store.page("acme")[0].idea).toBe(item.id);
	await work;
	const turn = hub.prompt("acme", thread.id, "Review your proposal");
	await call({ action: "vote", id: item.id, yes: true, actor: human });
	await turn;
	const voted = plans.get("acme", item.id);
	expect(Object.keys(voted.votes)).toEqual(["agent:" + front.id]);
	expect(voted.state).toBe("open");
	await planning.act(me, { action: "vote", id: item.id, yes: true });
	expect(plans.get("acme", item.id).state).toBe("published");
});

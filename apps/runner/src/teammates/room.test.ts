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

function setup(chat = false, answer = "Connected the list") {
	const store = new RoomStore(":memory:");
	const chats = new ChatStore(":memory:");
	chats.setProjectFolder("acme", "demo", tmpdir());
	const prompts: string[] = [];
	const provider: Provider = {
		info: () => ({
			id: "agent",
			name: "Agent",
			roomChat: chat,
			models: [],
			available: true,
			modes: [],
		}),
		start: async (ctx) => ({
			prompt: async (text) => {
				prompts.push(text);
				if (text.includes("simulate failure")) return { reason: "error", error: "private error" };
				ctx.emit({ type: "message", text: answer });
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
	const status = (input?: Record<string, unknown>, who = me) => {
		const endpoint = new URL(url.href + "?participation=1");
		return room.request(
			new Request(endpoint.href, input ? { method: "POST", body: JSON.stringify(input) } : {}),
			endpoint,
			who,
		);
	};
	const idle = async () => {
		for (let i = 0; i < 100; i++) {
			const body = (await (await status()).json()) as { data: { typing: string | null } };
			if (!body.data.typing) return;
			await Bun.sleep(5);
		}
		throw Error("Room did not settle");
	};
	return {
		provider,
		store,
		hub,
		prompts,
		roles,
		front,
		back,
		room,
		post,
		key,
		mate,
		threads,
		status,
		idle,
	};
}

describe("Team chat", () => {
	it("releases a single runner slot on startup timeout and closes a late session", async () => {
		const { hub, provider } = setup(true);
		hub.setTurnLimit(1);
		const start = provider.start;
		let finish = () => {};
		let closed = false;
		provider.start = async (ctx) => {
			const session = await start(ctx);
			await new Promise<void>((resolve) => {
				finish = resolve;
			});
			return {
				...session,
				close: () => {
					closed = true;
				},
			};
		};
		const once = {
			provider: "agent",
			cwd: tmpdir(),
			prompt: "test",
			roomChat: { guard: () => {}, cost: () => {} },
		};
		await expect(hub.answerOnce(once, 20)).rejects.toThrow("too long");
		provider.start = start;
		expect(await hub.answerOnce(once, 500)).toBe("Connected the list");
		finish();
		await Bun.sleep(1);
		expect(closed).toBe(true);
	});
	it("respects personal provider settings for check-ins and replies", async () => {
		const { hub, post, status, prompts, front, idle } = setup(true);
		hub.setProviderSettings(me.userId, "agent", { enabled: false });
		await status({ checkIn: true });
		await post({ text: "What are we doing today?" });
		expect((await post({ text: "Hi", target: front.id })).status).toBe(400);
		await idle();
		expect(prompts).toHaveLength(0);
	});
	it("answers complete room messages, including targeted questions, without threads or repeated quotes", async () => {
		const { post, store, prompts, front, hub, idle } = setup(true);
		const text = "x".repeat(7500) + " Backend over here";
		await post({ text, requestId: "retry" });
		await post({ text, requestId: "retry" });
		await idle();
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain(text);
		const rows = store.page("acme");
		expect(rows[1].author).toMatchObject({ agent: { name: "Backend" } });
		await post({ text: "How about the UI?", target: front.id, project: "demo", replyTo: 1 });
		await idle();
		const after = store.page("acme");
		expect(after).toHaveLength(4);
		expect(after[2].replyTo?.text).toBe(text);
		expect(after[3].replyTo).toBeUndefined();
		expect(after[3].author).toMatchObject({ agent: { name: "Frontend" } });
		expect(after.every((row) => !row.thread)).toBe(true);
		expect(hub.list("acme", "demo")).toEqual([]);
		expect(store.pending()).toEqual([]);
	});
	it("lets one other teammate answer an agent without a feedback loop", async () => {
		const { post, store, prompts, idle } = setup(true, "@Backend @Frontend how is the API?");
		await post({ text: "Frontend, thoughts?" });
		await idle();
		expect(prompts).toHaveLength(2);
		expect(store.page("acme").map((row) => row.author)).toMatchObject([
			{ userId: "person" },
			{ agent: { name: "Frontend" } },
			{ agent: { name: "Backend" } },
		]);
	});
	it("checks in once across tabs and obeys admin controls", async () => {
		const { status, idle, post, prompts, store, front } = setup(true);
		const admin = { ...me, role: "admin" as const };
		expect((await status({ mode: "quiet" })).status).toBe(403);
		expect((await status({ checkIn: true }, { ...me, role: "viewer" })).status).toBe(403);
		await status();
		expect(prompts).toHaveLength(0);
		await Promise.all([status({ checkIn: true }), status({ checkIn: true })]);
		await idle();
		expect(prompts).toHaveLength(1);
		expect(store.claimCheckIn(me.workspace, Date.now() + 86300000)).toBe(false);
		await status({ mode: "direct" }, admin);
		await post({ text: "just talking" });
		await idle();
		expect(prompts).toHaveLength(1);
		await post({ text: "@Frontend what do you think?" });
		await idle();
		expect(prompts).toHaveLength(2);
		await status({ mode: "quiet" }, admin);
		await post({ text: "Are you there?", target: front.id });
		await idle();
		expect(prompts).toHaveLength(2);
	});
	it("honours access and budgets without preventing ordinary human conversations", async () => {
		const { post, front, hub, prompts, idle } = setup(true);
		const restricted = { ...me, settings: { agentAccess: { agent: "admins" as const } } };
		expect((await post({ text: "hi" }, restricted)).status).toBe(201);
		expect((await post({ text: "hey", target: front.id }, restricted)).status).toBe(403);
		hub.setGate(() => "Budget reached");
		expect((await post({ text: "hello" })).status).toBe(201);
		expect((await post({ text: "hi", target: front.id })).status).toBe(402);
		await idle();
		expect(prompts).toHaveLength(0);
	});
	it("gives working agents full history and an in-room handoff without spawning work", async () => {
		const { hub, key, front, back, store, idle } = setup(true);
		const text = "details ".repeat(800) + "last detail";
		store.add("acme", "old", { text, author: { userId: "me" } });
		for (let n = 0; n < 20; n++)
			store.add("acme", String(n), { text: "message", author: { userId: "me" } });
		const start = hub.create(me, { provider: "agent", project: "demo", role: back });
		const work = hub.prompt("acme", start.id, "handoff");
		expect(await hub.callTool(key, start.id, "team_read", { before: 2 })).toContain(text);
		const result = await hub.callTool(key, start.id, "team_post", {
			text: "Ready",
			target: front.id,
			requestId: "update",
		});
		expect(result).not.toContain("thread");
		await work;
		await idle();
		expect(store.page("acme").every((row) => !row.thread)).toBe(true);
		expect(hub.list("acme", "demo")).toHaveLength(1);
	});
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
		expect(
			(await post({ text: "test", target: front.id, startThread: true, project: "demo" }, other))
				.status,
		).toBe(404);
		expect(
			(
				await post(
					{ text: "ship", target: front.id, startThread: true, project: "demo" },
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
			startThread: true,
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
		await post({ text: "simulate failure", target: front.id, startThread: true, project: "demo" });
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
		const args = {
			text: "API ready, check GET /projects",
			requestId: "send",
			startThread: true,
			target: front.id,
		};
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

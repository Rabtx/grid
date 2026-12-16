import { describe, expect, it } from "bun:test";
import { ChatError } from "../chat/hub";
import type { Who } from "../auth";
import { RoleStore } from "../roles/store";
import { RoomStore } from "./room-store";
import { PlanningStore } from "./planning-store";
import { Planning } from "./planning";
import type { TeammateRun } from "./store";

const maya: Who = { workspace: "studio", userId: "maya", role: "owner" };
const lee: Who = { ...maya, userId: "lee", role: "member" };
const viewer: Who = { ...lee, role: "viewer" };
function setup() {
	const roles = new RoleStore(":memory:");
	const add = (name: string) =>
		roles.create("studio", {
			name,
			provider: "codex",
			brief: "",
			icon: "test",
			mode: null,
			autoStart: true,
		})!;
	const first = add("Research"),
		second = add("QA");
	const store = new PlanningStore(":memory:");
	const room = new RoomStore(":memory:");
	const calls: string[] = [];
	let fail: boolean | "conflict" = false;
	const planning = new Planning({
		store,
		room,
		roles,
		linked: () => true,
		refusal: () => null,
		work: {
			runs: () => [],
			start: (_who, id) => {
				calls.push("run:" + id);
				return {} as TeammateRun;
			},
		},
		board: {
			members: async () => [
				{ id: "maya", name: "Maya" },
				{ id: "lee", name: "Lee" },
			],
			publish: async (_who, p) => {
				calls.push(p.slug);
				if (fail === "conflict") throw new ChatError("Slug taken", 409);
				if (fail) throw new Error("Disconnected");
				return [5, 6];
			},
		},
	});
	const draft = {
		action: "propose",
		title: "Student absence",
		summary: "Find missed days",
		slug: "absence",
		requestId: "test",
		steps: [
			{ kind: "Research", title: "Interview", owner: "agent:" + first.id },
			{ kind: "Test", title: "Audit", owner: "human:lee" },
		],
		reviewers: ["agent:" + second.id],
	};
	const propose = async (extra: object = {}, agent?: string) => {
		const result = await planning.act(maya, { ...draft, ...extra }, agent);
		if (result === true) throw Error("Expected proposal");
		return result;
	};
	return {
		planning,
		store,
		room,
		calls,
		propose,
		first,
		second,
		disconnect: (offline: boolean | "conflict") => {
			fail = offline;
		},
	};
}
describe("Team planning", () => {
	it("requires real reviewers and agreement and publishes once", async () => {
		const { planning, store, room, propose, calls, first, second } = setup();
		const idea = await propose({ existing: true });
		expect((await propose()).id).toBe(idea.id);
		const vote = { action: "vote", yes: true, id: idea.id };
		await expect(planning.act(lee, { ...vote, author: "human:maya" })).rejects.toThrow(
			"selected reviewers",
		);
		await expect(planning.act(viewer, vote)).rejects.toThrow();
		await expect(planning.act({ ...maya, workspace: "other" }, vote)).rejects.toThrow("not found");
		await planning.act(maya, { ...vote, yes: false, note: "Missing QA" });
		await planning.act(maya, vote, second.id);
		expect(calls).toHaveLength(0);
		expect(store.get("studio", idea.id).votes["human:maya"].note).toBe("Missing QA");
		await planning.act(maya, vote);
		await planning.act(maya, vote);
		expect(store.get("studio", idea.id).numbers).toEqual([5, 6]);
		expect(calls).toEqual(["absence", "run:" + first.id]);
		expect(room.page("studio").map((m) => m.idea)).toEqual([idea.id, idea.id]);
	});
	it("limits autonomous launches to opted-in teams with two different agent votes", async () => {
		const { planning, propose, calls, first, second } = setup();
		await expect(propose({}, first.id)).rejects.toThrow("Include a person");
		const enable = { action: "policy", enabled: true };
		await expect(planning.act(lee, enable)).rejects.toThrow();
		await expect(planning.act(maya, enable, first.id)).rejects.toThrow();
		await planning.act(maya, enable);
		await expect(propose({ reviewers: ["agent:" + first.id] }, first.id)).rejects.toThrow();
		const idea = await propose({}, first.id);
		const vote = { action: "vote", id: idea.id, yes: true };
		await planning.act(maya, vote, first.id);
		await planning.act(maya, vote, first.id);
		expect(calls).toHaveLength(0);
		await planning.act(maya, vote, second.id);
		expect(calls).toEqual(["absence"]);
	});
	it("never turns a restricted vote or tool call into unattended work", async () => {
		const { planning, propose, calls, second } = setup();
		const item = await propose({ existing: true });
		const vote = { action: "vote", id: item.id, yes: true };
		await planning.act(maya, vote);
		await planning.act(maya, vote, second.id);
		expect(calls).toEqual(["absence"]);
		const next = await propose({ requestId: "second", existing: true, reviewers: ["human:lee"] });
		await planning.act(maya, { ...vote, id: next.id });
		await planning.act(
			{ ...lee, settings: { agentAccess: { codex: "admins" } } },
			{ ...vote, id: next.id },
		);
		expect(calls).toEqual(["absence", "absence"]);
	});
	it("permits closure or revision when the API definitively rejects a project", async () => {
		const { planning, propose, store, disconnect } = setup();
		const { id } = await propose({ reviewers: [] });
		disconnect("conflict");
		await expect(planning.act(maya, { action: "vote", yes: true, id })).rejects.toThrow(
			"Slug taken",
		);
		expect(store.get("studio", id).state).toBe("open");
		await planning.act(maya, { action: "close", id });
		expect(store.get("studio", id).state).toBe("closed");
	});
	it("keeps the exact agreed roadmap for retries after interruption", async () => {
		const { planning, propose, store, disconnect } = setup();
		const { id } = await propose({ reviewers: [] });
		disconnect(true);
		await expect(planning.act(maya, { action: "vote", yes: true, id })).rejects.toThrow();
		expect(store.get("studio", id).state).toBe("publishing");
		disconnect(false);
		await planning.act(maya, { action: "retry", id });
		expect(store.get("studio", id).state).toBe("published");
	});
	it("validates source, owner, profile and photo scope", async () => {
		const { planning, propose, store, first } = setup();
		await expect(propose({ source: 500 })).rejects.toThrow("Message not found");
		await expect(
			propose({ steps: [{ title: "X", owner: "human:stranger", kind: "Fix" }] }),
		).rejects.toThrow();
		await expect(propose({ reviewers: ["agent:unknown"] })).rejects.toThrow();
		const edit = { action: "profile", id: "human:lee", skills: "Research", context: "Interviews" };
		await expect(planning.act(maya, edit)).rejects.toThrow();
		await expect(planning.act(viewer, edit)).rejects.toThrow();
		await expect(
			planning.act(maya, { ...edit, id: "agent:" + first.id, photo: "https://example.test/photo" }),
		).rejects.toThrow();
		await planning.act(lee, edit);
		expect(store.profiles("studio")[0].skills).toBe("Research");
		expect(store.profiles("other")).toEqual([]);
	});
});

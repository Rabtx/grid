import { authorization } from "../api-auth";
import type { Who } from "../auth";
import type { BoardApi } from "../chat/board-tools";
import { ChatError } from "../chat/hub";
import type { Proposal, Step } from "./planning-store";
import type { RoleStore } from "../roles/store";

export type Person = { id: string; name: string };
export interface Board {
	members(who: Who): Promise<Person[]>;
	publish(who: Who, item: Proposal): Promise<number[]>;
}
export const agentId = (key: string) => (key.startsWith("agent:") ? key.slice(6) : "");
export function words(value: unknown, max: number, label: string, optional = false) {
	if (optional && value === undefined) return "";
	if (typeof value !== "string" || value.length > max || (!optional && !value.trim()))
		throw new ChatError("Check " + label + " (up to " + max + " characters)", 400);
	return value.trim();
}
export function validate(
	item: Proposal,
	people: Person[],
	workspace: string,
	roles: Pick<RoleStore, "get" | "list">,
	autonomous: boolean,
) {
	const ids = [item.author, ...item.reviewers, ...item.steps.map((step) => step.owner)];
	for (const id of ids) {
		const agent = agentId(id);
		if (
			!(agent ? roles.get(workspace, agent) : people.some((person) => "human:" + person.id === id))
		)
			throw new ChatError("Choose current team members for this idea", 400);
	}
	const team = roles.list(workspace);
	for (const step of item.steps) {
		const role = team.find((r) => r.id === agentId(step.owner));
		if (
			role &&
			team.some(
				(r) => r.id !== role.id && r.name.trim().toLowerCase() === role.name.trim().toLowerCase(),
			)
		)
			throw new ChatError("Give agents distinct names before assigning their cards", 409);
	}
	if (
		!item.reviewers.some((id) => id.startsWith("human:")) &&
		(!autonomous || item.reviewers.length < 2)
	)
		throw new ChatError(
			"Include a person in the decision or enable approval by two or more agents",
			403,
		);
}

export function proposal(input: Record<string, unknown>, author: string): Proposal {
	const title = words(input.title, 120, "the idea name");
	const summary = words(input.summary, 280, "the goal");
	const slug = words(input.slug, 64, "the project address");
	if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(slug))
		throw new ChatError("Use 2–64 lowercase letters, numbers or dashes for the project", 400);
	if (!Array.isArray(input.steps) || !input.steps.length || input.steps.length > 20)
		throw new ChatError("Add 1–20 roadmap steps", 400);
	const steps: Step[] = input.steps.map((step) => {
		if (!step || !["Research", "Feature", "Fix", "Test"].includes(step.kind))
			throw new ChatError("Choose the kind of work", 400);
		return {
			id: crypto.randomUUID(),
			kind: step.kind,
			title: words(step.title, 180, "each step"),
			owner: words(step.owner, 100, "each assignee"),
		};
	});
	if (!Array.isArray(input.reviewers) || input.reviewers.length > 49)
		throw new ChatError("Choose up to 49 additional reviewers", 400);
	const reviewers = [
		...new Set([author, ...input.reviewers.map((id) => words(id, 100, "reviewers"))]),
	];
	return {
		id: crypto.randomUUID(),
		title,
		summary,
		slug,
		existing: input.existing === true,
		author,
		created: new Date().toISOString(),
		reviewers,
		steps,
		votes: {},
		state: "open",
	};
}

export function cardTitle(step: Step) {
	return step.kind + " · " + step.title;
}
export function cardBody(item: Proposal, index: number) {
	return item.summary + "\n\n" + item.title + " · Step " + (index + 1) + " of " + item.steps.length;
}

export function roadmapBoard(api: BoardApi | null, roles: Pick<RoleStore, "get">): Board {
	async function send<T>(who: Who, body?: unknown): Promise<T> {
		if (!api) throw new ChatError("Connect the runner to the Grid API to publish roadmaps", 503);
		const path = "/api/v1/runner/roadmaps/" + encodeURIComponent(who.workspace);
		const endpoint = body ? path : path + "/members?user=" + encodeURIComponent(who.userId);
		const response = await fetch(api.url + endpoint, {
			headers: { authorization: authorization(api), "content-type": "application/json" },
			method: body ? "POST" : "GET",
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.timeout(15000),
		}).catch(() => null);
		if (!response) throw new ChatError("Grid could not reach the board. Try again.", 503);
		const result = (await response.json().catch(() => null)) as {
			data?: T;
			message?: string;
			error?: { message?: string };
		} | null;
		if (!response.ok || !Array.isArray(result?.data))
			throw new ChatError(
				result?.error?.message ?? result?.message ?? "The board could not accept this roadmap",
				response.ok ? 502 : response.status,
			);
		return result.data;
	}
	return {
		members: (who) => send<Person[]>(who),
		publish: (who, item) =>
			send<number[]>(who, {
				id: item.id,
				user: who.userId,
				existing: item.existing,
				project: { slug: item.slug, name: item.title, summary: item.summary },
				reviewers: item.reviewers.filter((id) => id.startsWith("human:")).map((id) => id.slice(6)),
				tasks: item.steps.map((step, i) => {
					const agent = agentId(step.owner);
					return {
						id: step.id,
						title: cardTitle(step),
						description: cardBody(item, i),
						owner: agent
							? { kind: "agent", name: roles.get(who.workspace, agent)?.name }
							: { kind: "human", id: step.owner.slice(6) },
					};
				}),
			}),
	};
}

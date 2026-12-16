import { runnerCall } from "@/lib/runner-client";

export type Step = { kind: string; title: string; owner: string };
export type Idea = {
	id: string;
	title: string;
	summary: string;
	slug: string;
	existing: boolean;
	author: string;
	source?: number;
	created: string;
	steps: Step[];
	reviewers: string[];
	votes: Record<string, { yes: boolean; note: string }>;
	state: "open" | "publishing" | "published" | "closed";
	numbers?: number[];
	issue?: string;
};
export type ProfileCard = {
	id: string;
	specialty: string;
	skills: string;
	context: string;
	photo: string;
};
export type Plans = { ideas: Idea[]; profiles: ProfileCard[]; autonomous: boolean };
export type Choice = { value: string; label: string; description?: string };
export const planning = {
	read: (token: string, scope = "") =>
		runnerCall<Plans>(scope + "/teammates/planning?view=ideas", token),
	profiles: (token: string, scope = "") =>
		runnerCall<ProfileCard[]>(scope + "/teammates/planning?view=profiles", token),
	act: (token: string, body: unknown, scope = "") =>
		runnerCall<Idea | true>(scope + "/teammates/planning", token, {
			method: "POST",
			body: JSON.stringify(body),
		}),
};
export function requestId() {
	return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
		n.toString(16).padStart(2, "0"),
	).join("");
}

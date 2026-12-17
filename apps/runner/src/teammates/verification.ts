import { git } from "../folders/project-git";
import type { PullDetail, PullSummary } from "../github/pulls";
import type { TeammateRun } from "./store";

export type Verification =
	| { status: "passed"; head: string; pull: number }
	| { status: "blocked"; reason: string }
	| { status: "failed"; head: string; pull: number; checks: string[] };

/** Runner-owner configuration, scoped to a workspace and project; never comes from chat. */
export function verificationPolicy(raw?: string): ReadonlyMap<string, readonly string[]> {
	if (!raw?.trim()) return new Map();
	const input: unknown = JSON.parse(raw);
	if (!input || typeof input !== "object" || Array.isArray(input))
		throw new Error("GRID_TEAMMATE_REQUIRED_CHECKS must be a workspace/project map");
	const config = new Map<string, string[]>();
	for (const [key, checks] of Object.entries(input)) {
		if (
			!/^[-\w]+\/[-\w]+$/.test(key) ||
			!Array.isArray(checks) ||
			checks.length === 0 ||
			checks.length > 30 ||
			checks.some(
				(check: unknown) => typeof check !== "string" || !check.trim() || check.length > 120,
			)
		)
			throw new Error(
				"Invalid workspace/project or required check list in GRID_TEAMMATE_REQUIRED_CHECKS",
			);
		config.set(key, [...new Set(checks as string[])]);
	}
	return config;
}

type Evidence = {
	revision: () => Promise<string | null>;
	pulls: () => Promise<PullSummary[]>;
	view: (number: number) => Promise<PullDetail>;
};

/** Only server-observed evidence for this worktree and PR can move a card to review. */
export async function verifyRevision(
	run: Pick<TeammateRun, "branch">,
	required: readonly string[],
	evidence: Evidence,
): Promise<Verification> {
	const blocked = (reason: string): Verification => ({ status: "blocked", reason });
	if (!run.branch) return blocked("Verification needs an isolated Git worktree.");
	const head = await evidence.revision();
	if (!head) return blocked("Verification needs a clean, committed worktree.");
	const candidates = (await evidence.pulls()).filter(
		(pull) => pull.branch === run.branch && pull.head === head,
	);
	if (candidates.length !== 1)
		return blocked("Verification needs one open pull request for the current commit.");
	const pull = await evidence.view(candidates[0]!.number);
	if (
		pull.head !== head ||
		pull.branch !== run.branch ||
		pull.state !== "OPEN" ||
		pull.fork ||
		(await evidence.revision()) !== head
	)
		return blocked("The worktree or pull request changed; verify its current commit.");
	if (pull.files.some((file) => file.path.startsWith(".github/workflows/")))
		return blocked("A person must review changes to the verification workflows.");
	const failed: string[] = [];
	for (const check of required) {
		const matches = pull.checkList.filter((job) => job.name === check);
		const match = matches.length === 1 ? matches[0] : undefined;
		if (!match || (match.state !== "success" && match.state !== "failure"))
			return blocked("Required checks are missing, ambiguous, pending, or did not run.");
		if (match.state === "failure") failed.push(check);
	}
	return failed.length
		? { status: "failed", head, pull: pull.number, checks: failed }
		: { status: "passed", head, pull: pull.number };
}

/** Read Git metadata only; do not run project commands as part of the verification gate. */
export async function cleanRevision(cwd: string): Promise<string | null> {
	const state = await git(cwd, [
		"-c",
		"core.fsmonitor=false",
		"status",
		"--porcelain",
		"--untracked-files=normal",
	]);
	if (!state.ok || state.out.trim()) return null;
	const rev = await git(cwd, ["rev-parse", "--verify", "HEAD"]);
	const head = rev.out.trim();
	return rev.ok && /^[a-f0-9]{40,64}$/.test(head) ? head : null;
}

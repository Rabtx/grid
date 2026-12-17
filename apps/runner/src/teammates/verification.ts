import { git } from "../folders/project-git";
import type { PullDetail, PullSummary } from "../github/pulls";
import type { TeammateRun } from "./store";

export type VerificationTarget = { head: string; pull: number; url?: string };
export type Verification =
	| ({ status: "passed" } & VerificationTarget)
	| ({ status: "pending" } & VerificationTarget)
	| { status: "blocked"; reason: string; temporary?: boolean }
	| ({ status: "failed"; checks: string[] } & VerificationTarget);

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
		pull.number !== candidates[0]!.number ||
		pull.url !== candidates[0]!.url ||
		pull.head !== head ||
		pull.branch !== run.branch ||
		pull.state !== "OPEN" ||
		pull.fork ||
		(await evidence.revision()) !== head
	)
		return blocked("The worktree or pull request changed; verify its current commit.");
	if (pull.files.some((file) => file.path.startsWith(".github/workflows/")))
		return blocked("A person must review changes to the verification workflows.");
	const target = { head, pull: pull.number, ...(pull.url ? { url: pull.url } : {}) };
	const failed: string[] = [];
	let pending = false;
	for (const check of required) {
		const matches = pull.checkList.filter((job) => job.name === check);
		const match = matches[0];
		if (
			matches.length > 1 ||
			match?.inconclusive ||
			match?.state === "skipped" ||
			match?.state === "neutral"
		)
			return blocked("Required checks are ambiguous or did not run to completion.");
		// Actions jobs can appear a little after the push. Do not repair a partial rollup.
		if (!match || match.state === "pending") pending = true;
		else if (match.state === "failure") failed.push(check);
		else if (match.state !== "success") return blocked("Unknown required check result.");
	}
	if (pending) return { status: "pending", ...target };
	return failed.length
		? { status: "failed", ...target, checks: failed }
		: { status: "passed", ...target };
}

/** Read Git metadata only; do not run project commands as part of the verification gate. */
export async function cleanRevision(cwd: string, branch?: string): Promise<string | null> {
	if (branch) {
		const ref = await git(cwd, ["symbolic-ref", "--quiet", "HEAD"]);
		if (!ref.ok || ref.out.trim() !== "refs/heads/" + branch) return null;
	}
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

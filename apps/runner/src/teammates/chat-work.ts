import { authorization } from "../api-auth";
import type { AuditDraft } from "../audit/audit-log";
import type { Who } from "../auth";
import type { BoardApi } from "../chat/board-tools";
import type { InboxDraft } from "../inbox/store";
import { isAdmin, may, readOnly } from "../permissions";
import type { RoomStore } from "./room-store";
import type { TrackedTask, Verdict } from "./chat-work-store";
import type { TeammateRun, TeammateStore } from "./store";
import type { Verification } from "./verification";
import { TeammateError } from "./work";

type BoardTask = Pick<TrackedTask, "key" | "number" | "title" | "createdAt"> & {
	description: string | null;
	owner: { name: string | null } | null;
	status: string;
};

/** Use the runner's existing board grant, scoped to the signed-in person. Never trust a client title. */
export function readBoardTask(api: BoardApi | null) {
	return async (who: Who, project: string, number: number): Promise<BoardTask | null> => {
		if (!api) throw new TeammateError("Connect the runner to the Grid API to read the board.", 503);
		const path = `/api/v1/runner/tasks/${encodeURIComponent(who.workspace)}/${encodeURIComponent(project)}`;
		const response = await fetch(api.url + path + "?user=" + encodeURIComponent(who.userId), {
			headers: { authorization: authorization(api) },
			signal: AbortSignal.timeout(10000),
		}).catch(() => null);
		if (response?.status === 403 || response?.status === 404) return null;
		const result = response?.ok
			? ((await response.json().catch(() => null)) as { data?: BoardTask[] } | null)
			: null;
		if (!Array.isArray(result?.data))
			throw new TeammateError("The board could not be checked. Try again.", 503);
		return result.data.find((item) => item.number === number) ?? null;
	};
}

type Deps = {
	room: Pick<RoomStore, "get">;
	store: TeammateStore;
	task: ReturnType<typeof readBoardTask>;
	linked: (workspace: string, project: string) => boolean;
	name: (workspace: string, teammate: string) => string | undefined;
	verify: (run: TeammateRun) => Promise<Verification>;
	checks: ReadonlyMap<string, readonly string[]>;
	inbox: { keep: (draft: InboxDraft) => void };
	audit: { record: (draft: AuditDraft) => void };
};

const validId = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const canReview = (who: Who, run: TeammateRun) =>
	Boolean(who.role) &&
	!readOnly(who) &&
	may(who, "approveCommands") &&
	(isAdmin(who) || run.ownerId === who.userId);

/** Chat is a view of the original board task and its latest run, not a second execution engine. */
export class ChatWork {
	constructor(private readonly deps: Deps) {}

	private latest(workspace: string, task: TrackedTask) {
		const store = this.deps.store;
		const id = store.cards.latest(workspace, task);
		return id ? store.run(id) : null;
	}

	verdict(run: TeammateRun) {
		const revision = this.deps.store.verifiedRevision(run.id);
		return revision && this.deps.store.cards.verdict(run.workspaceId, run.id, revision);
	}

	private view(who: Who, task: TrackedTask) {
		const { store, name } = this.deps;
		const run = this.latest(who.workspace, task);
		const revision = run?.state === "review" ? store.verifiedRevision(run.id) : null;
		const verdict = revision && run ? store.cards.verdict(who.workspace, run.id, revision) : null;
		return {
			...task,
			title: run?.taskTitle ?? task.title,
			owner: run ? (name(who.workspace, run.teammateId) ?? "Former teammate") : task.owner,
			run: run
				? {
						id: run.id,
						state: run.state,
						error: run.error,
						sessionId: run.sessionId,
						verifying: run.state === "working" && store.isVerifying(run.id),
					}
				: null,
			revision,
			verdict,
			canReview: Boolean(revision && run && !verdict && canReview(who, run)),
		};
	}

	private async attach(who: Who, message: number, input: Record<string, unknown>) {
		const { workspace } = who;
		const { project, number, createdAt } = input;
		if (
			typeof project !== "string" ||
			!/^[a-z0-9-]{1,64}$/.test(project) ||
			!validId(number) ||
			typeof createdAt !== "string"
		)
			throw new TeammateError("Choose a board task.", 400);
		if (!this.deps.linked(workspace, project))
			throw new TeammateError("Link this project on the room's machine first.");
		const task = await this.deps.task(who, project, number);
		if (!task || task.number !== number || task.createdAt !== createdAt)
			throw new TeammateError("That board task is no longer available.", 404);
		const link = {
			message,
			project,
			number,
			createdAt,
			key: task.key,
			title: task.title,
			owner: task.owner?.name ?? null,
		};
		if (!this.deps.store.cards.attach(workspace, who.userId, link))
			throw new TeammateError("This message or task already tracks other work.");
		return this.view(who, link);
	}

	/** A handed-off run has extra instructions; the original still has the scope the team approved. */
	private original(run: TeammateRun) {
		let current = run;
		const seen = new Set<string>();
		while (current.fromRun) {
			const previous = this.deps.store.run(current.fromRun);
			if (
				!previous ||
				seen.has(previous.id) ||
				previous.workspaceId !== run.workspaceId ||
				previous.project !== run.project ||
				previous.taskNumber !== run.taskNumber
			)
				throw new TeammateError("The original task could not be established.");
			seen.add(previous.id);
			current = previous;
		}
		return current;
	}

	private async review(who: Who, message: number, input: Record<string, unknown>) {
		const { workspace } = who;
		const { store, checks } = this.deps;
		const { action } = input;
		if (action !== "inspect" && action !== "accept" && action !== "send_back")
			throw new TeammateError("Choose a review action.", 400);
		const note = typeof input.note === "string" ? input.note.trim() : "";
		if (action !== "inspect" && (!note || note.length > 1000))
			throw new TeammateError(
				"Describe what you checked or what needs to change (1–1000 characters).",
				400,
			);
		const task = store.cards.links(workspace, message, message)[0];
		if (!task) throw new TeammateError("No work is tracked on this message.", 404);
		const run = this.latest(workspace, task);
		if (!run || run.id !== input.runId || run.state !== "review")
			throw new TeammateError("The run changed. Refresh the work card.");
		if (!canReview(who, run))
			throw new TeammateError(
				"Only the person who assigned this run or an admin with approval permission can review it.",
				403,
			);
		const revision = store.verifiedRevision(run.id);
		const required = checks.get(workspace + "/" + task.project);
		if (
			!revision ||
			!required?.length ||
			revision.head !== input.head ||
			revision.pullNumber !== input.pullNumber
		)
			throw new TeammateError("The required checks have not verified this revision.");
		const validate = () => {
			const latest = this.latest(workspace, task);
			const proof = store.verifiedRevision(run.id);
			if (
				latest?.id !== run.id ||
				latest.state !== "review" ||
				latest.updatedAt !== run.updatedAt ||
				proof?.head !== revision.head ||
				proof.pullNumber !== revision.pullNumber ||
				store.cards.otherActive(workspace, task, run.id)
			)
				throw new TeammateError("Work changed or another run is active. Refresh before reviewing.");
			if (store.cards.verdict(workspace, run.id, revision))
				throw new TeammateError("A person already reviewed this revision.");
		};
		validate();
		const original = this.original(run);
		const board = await this.deps.task(who, task.project, task.number);
		if (
			!board ||
			board.createdAt !== task.createdAt ||
			board.key !== original.taskKey ||
			board.title !== original.taskTitle ||
			(board.description ?? "") !== original.taskBody ||
			(board.status !== "review" && board.status !== "qa")
		)
			throw new TeammateError(
				"The task changed or is not in review. Check its scope and status on the board.",
			);
		// Re-read GitHub both on opening the sheet and on submit. No caller-supplied pass flag.
		const result = await this.deps.verify(run);
		if (
			result.status !== "passed" ||
			result.head !== revision.head ||
			result.pull !== revision.pullNumber
		)
			throw new TeammateError("The PR or checks changed. Verify the current commit before review.");
		if (action === "inspect") {
			validate();
			return { ...revision, checks: required, description: board.description };
		}
		const verdict: Verdict = {
			...revision,
			decision: action,
			note,
			userId: who.userId,
			at: new Date().toISOString(),
			checks: required,
		};
		store.cards.decide(workspace, message, run.id, verdict, validate);
		this.report(who, run, verdict);
		return this.view(who, task);
	}

	private report(who: Who, run: TeammateRun, verdict: Verdict) {
		const reference = `PR #${verdict.pullNumber}, commit ${verdict.head}`;
		try {
			this.deps.audit.record({
				workspaceId: who.workspace,
				actor: { kind: "person", id: who.userId, name: "Team reviewer" },
				action: "teammate." + verdict.decision,
				project: run.project,
				sessionId: run.sessionId,
				target: run.taskKey,
				detail: reference,
				at: verdict.at,
			});
		} catch {
			console.warn("[team] Could not mirror work card verdict to audit log");
		}
		try {
			this.deps.inbox.keep({
				id: `teammate:${run.id}:review:${verdict.head}`,
				workspaceId: who.workspace,
				ownerId: run.ownerId,
				kind: "teammate",
				project: run.project,
				title: `${run.taskKey} · ${verdict.decision === "accept" ? "Accepted" : "Changes requested"}`,
				body: verdict.note,
				url: `/board/${run.project}/tasks/${run.taskNumber}`,
				createdAt: verdict.at,
			});
		} catch {
			console.warn("[team] Could not mirror work card verdict to Inbox");
		}
	}

	async request(request: Request, url: URL, who: Who): Promise<Response> {
		const { workspace } = who;
		if (request.method === "GET") {
			const first = Number(url.searchParams.get("first")),
				last = Number(url.searchParams.get("last"));
			if (!validId(first) || !validId(last) || first > last)
				throw new TeammateError("Choose a message range.", 400);
			return Response.json({
				data: this.deps.store.cards
					.links(workspace, first, last)
					.map((task) => this.view(who, task)),
			});
		}
		if (request.method !== "POST") throw new TeammateError("Use GET or POST.", 405);
		if (!who.role || readOnly(who))
			throw new TeammateError("Sign in as a team member to track or review work.", 403);
		const input = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!input || !validId(input.message)) throw new TeammateError("Choose a message.", 400);
		if (!this.deps.room.get(workspace, input.message))
			throw new TeammateError("Message not found.", 404);
		const data =
			input.action === "attach"
				? await this.attach(who, input.message, input)
				: await this.review(who, input.message, input);
		return Response.json({ data });
	}
}

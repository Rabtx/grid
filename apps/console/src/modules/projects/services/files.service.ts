import { runnerCall, RunnerError } from "@/lib/runner-client";
import { placementsStore } from "@/modules/environments";

export type ProjectFile = { name: string; path: string; kind: "file" | "folder" };

/**
 * A file changed since the last commit, as git counts it. `agent` is the agent (a provider id)
 * that made the change, when an agent was the last to edit the file, and `editedAt` when.
 */
export type FileChange = {
	path: string;
	status: "modified" | "added" | "deleted" | "renamed";
	added: number | null;
	removed: number | null;
	agent?: string | null;
	editedAt?: string | null;
	/** The thread the agent was working in. */
	thread?: { id: string; title: string | null } | null;
};
/**
 * The last commit that touched a path: who and when, the agent that made it (a provider id, read
 * from the commit's co-author), and whether it was committed as this machine's git user.
 */
export type LastChange = {
	author: string;
	email?: string;
	at: string;
	subject: string;
	agent?: string | null;
	mine?: boolean;
};

/** A commit lines are blamed on; `sha` is null for lines not committed yet. */
export type BlameCommit = {
	sha: string | null;
	author: string;
	email: string;
	at: string | null;
	subject: string;
	agent: string | null;
	mine: boolean;
};
/** Who wrote each line: `lines[n]` is line n+1's index into `commits`. */
export type FileBlame = { path: string; commits: BlameCommit[]; lines: number[] };

export type ProjectFileListing = {
	path: string;
	entries: ProjectFile[];
	/** Asked for with `git`: the branch, what is changed, and each entry's last commit. */
	git?: {
		branch: string | null;
		changes: FileChange[];
		last: Record<string, LastChange>;
	} | null;
};
/** One file to read; `text` is null when it is binary or too large to show. */
export type ProjectFileContent = {
	path: string;
	name: string;
	size: number;
	text: string | null;
	binary: boolean;
	tooLarge: boolean;
	/** Of `text`, the version a save is based on; null when there is no text. */
	hash: string | null;
	/** How it stands in git, when the project is a repository. */
	git?: {
		branch: string | null;
		/** Files changed in the project. */
		changed: number;
		change: FileChange | null;
		last: LastChange | null;
		/** The file at the last commit, to show what changed; null when new or large. */
		base: string | null;
	} | null;
};

/** A project's files, on whichever machine the project runs. */
export const filesService = {
	list: async (token: string, project: string, path: string, git = false) => {
		const listing = await runnerCall<ProjectFileListing | null>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}?path=${encodeURIComponent(path)}${git ? "&git=1" : ""}`,
			token,
		);
		// A successful HTTP status does not mean a runner returned a directory. Never render
		// malformed data as an empty folder or pass Array.prototype.entries to the file reader.
		if (
			!listing ||
			typeof listing.path !== "string" ||
			!Array.isArray(listing.entries) ||
			listing.entries.some(
				(entry) =>
					!entry ||
					typeof entry.name !== "string" ||
					typeof entry.path !== "string" ||
					(entry.kind !== "file" && entry.kind !== "folder"),
			) ||
			(listing.git != null && !Array.isArray(listing.git.changes))
		)
			throw new Error("The runner returned an unreadable file list.");
		return listing;
	},
	read: (token: string, project: string, path: string) =>
		runnerCall<ProjectFileContent>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}/content?path=${encodeURIComponent(path)}`,
			token,
		),
	create: (token: string, project: string, path: string, name: string, kind: ProjectFile["kind"]) =>
		runnerCall<ProjectFile>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}`,
			token,
			{
				method: "POST",
				body: JSON.stringify({ path, name, kind }),
			},
		),
	blame: (token: string, project: string, path: string) =>
		runnerCall<FileBlame>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}/blame?path=${encodeURIComponent(path)}`,
			token,
		),
	search: (token: string, project: string, query = "") =>
		runnerCall<string[]>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}/search?q=${encodeURIComponent(query)}`,
			token,
		),
	/**
	 * Saves an edit onto the version of the file that was read. A refusal because the file
	 * changed on disk since comes back as a `FileConflictError`, so the console can offer a
	 * reload or an overwrite instead of quietly losing someone's work.
	 */
	save: (token: string, project: string, path: string, text: string, base: string) =>
		runnerCall<ProjectFileContent>(
			`${placementsStore.scopeOf(project)}/projects/files/${project}/content`,
			token,
			{ method: "PUT", body: JSON.stringify({ path, text, base }) },
		).catch((cause: unknown) => {
			throw cause instanceof RunnerError && cause.status === STALE_SAVE
				? new FileConflictError(cause.message)
				: cause;
		}),
};

/** The runner's status for "this file is no longer the version you read". */
const STALE_SAVE = 409;

/** A save refused because the file on disk is no longer the version the edit was based on. */
export class FileConflictError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FileConflictError";
	}
}

/** Whether a save failed because the file changed underneath it. */
export function isFileConflict(cause: unknown): cause is FileConflictError {
	return cause instanceof FileConflictError;
}

/** Where a project stands in git, for its source control (Files → Source control). */
export type SourceStatus = {
	repo: boolean;
	/** The project's folder is the top of its repository. */
	top: boolean;
	branch: string | null;
	remote: { name: string; url: string } | null;
	upstream: string | null;
	ahead: number;
	behind: number;
	commits: boolean;
	identity: { name: string | null; email: string | null };
	recent: { sha: string; subject: string; author: string; at: string }[];
	changes: (FileChange & { from?: string })[];
};
/** One file's diff against the last commit; null when binary or too large. */
export type SourceDiff = { path: string; diff: string | null; tooLarge: boolean; binary: boolean };

const sourcePath = (project: string, action = "") =>
	`${placementsStore.scopeOf(project)}/projects/files/${project}/source${action ? `/${action}` : ""}`;
const post = (body: unknown = {}) => ({ method: "POST", body: JSON.stringify(body) });

/** A project's source control: status, diffs, starting git, committing, a message, pushing. */
export const sourceService = {
	/** With `fetch`, the remote is asked first, so what there is to pull is current. */
	status: (token: string, project: string, fetch = false) =>
		runnerCall<SourceStatus>(`${sourcePath(project)}${fetch ? "?fetch=1" : ""}`, token),
	diff: (token: string, project: string, path: string) =>
		runnerCall<SourceDiff>(
			`${sourcePath(project, "diff")}?path=${encodeURIComponent(path)}`,
			token,
		),
	init: (token: string, project: string) =>
		runnerCall<SourceStatus>(sourcePath(project, "init"), token, post()),
	commit: (
		token: string,
		project: string,
		input: { paths: string[]; message: string; author?: { name: string; email: string } },
	) =>
		runnerCall<{ commit: { sha: string; subject: string }; status: SourceStatus }>(
			sourcePath(project, "commit"),
			token,
			post(input),
		),
	message: (token: string, project: string, paths: string[]) =>
		runnerCall<{ message: string; agent: string }>(
			sourcePath(project, "message"),
			token,
			post({ paths }),
		),
	push: (token: string, project: string) =>
		runnerCall<SourceStatus>(sourcePath(project, "push"), token, post()),
	pull: (token: string, project: string, author?: { name: string; email: string }) =>
		runnerCall<SourceStatus>(sourcePath(project, "pull"), token, post(author ? { author } : {})),
	/** Make a GitHub repository for the project, add it as `origin`, and push what is committed. */
	github: (
		token: string,
		project: string,
		input: { name: string; private: boolean; description?: string },
	) =>
		runnerCall<{ url: string; pushed: boolean; status: SourceStatus }>(
			sourcePath(project, "github"),
			token,
			post(input),
		),
};

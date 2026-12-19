import {
	useBeforeLeave,
	useLocation,
	useMatch,
	useNavigate,
	useSearchParams,
} from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Loading, Show, untrack } from "solid-js";

import { workspaceHref } from "@/lib/active-workspace";
import { accountStorage } from "@/lib/account-storage";
import {
	AgentLogo,
	Avatar,
	type BlameBlock,
	BlameLines,
	BranchIcon,
	Button,
	ButtonLink,
	ChevronRightIcon,
	Count,
	CodeAskAction,
	CodeAskBar,
	CodeLines,
	CodeMinimap,
	type Caret,
	ConfirmDialog,
	CopyIcon,
	DiffCard,
	Dialog,
	DiffStat,
	EditIcon,
	EntryIcon,
	Field,
	FileIcon,
	FileRow,
	type FolderEntry,
	FolderIcon,
	FolderTree,
	GitBadge,
	GitMark,
	HeaderTabs,
	IconButton,
	iconButton,
	Input,
	LaptopIcon,
	type LineRange,
	Menu,
	type MenuGroup,
	MoreIcon,
	NavLink,
	NavNote,
	notify,
	PlusIcon,
	type PopoverControl,
	Prose,
	SearchIcon,
	SearchInput,
	Segmented,
	SparklesIcon,
	StatusDot,
	StatusStrip,
	Table,
	Td,
	Th,
	Tr,
} from "@/kit";
import { diffLines } from "@/kit/diff";
import { ScreenState } from "@/kit/screen-state";
import { RunnerError } from "@/lib/runner-client";
import { useAuth } from "@/modules/auth";
import { highlightLines, languageFor, renderMarkdown } from "@/modules/chat/lib/markdown";
import { draftsStore } from "@/modules/chat/stores/drafts";
import { providersStore } from "@/modules/chat/stores/providers";
import { placementsStore } from "@/modules/environments";
import { ShellSlot } from "@/modules/shell";
import { useWorkspaces } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { blameRuns, changeOf, changesIn, indentation, isMine, lineMarks } from "../lib/file-git";
import { type CodeSymbol, fileSymbols, symbolsAt } from "../lib/symbols";
import { relativeTime } from "../lib/relative-time";
import {
	type FileBlame,
	type FileChange,
	filesService,
	type LastChange,
	type ProjectFile,
	type ProjectFileContent,
	type ProjectFileListing,
} from "../services/files.service";

import { FileEditor } from "./file-editor";
import { ProjectRecordHeading } from "./project-record-heading";
import { SourceControl } from "./source-control";

const NEEDS_FOLDER = "Choose this project's folder";

type FileIssue = { text: string; status: number | undefined };
function fileIssue(cause: unknown, fallback: string): FileIssue {
	return {
		text: message(cause, fallback),
		status: cause instanceof RunnerError ? cause.status : undefined,
	};
}
const restricted = (error: FileIssue) => error.status === 401 || error.status === 403;

function fileRoute(slug: string, item: { file?: string; dir?: string }): string {
	const query = new URLSearchParams();
	if (item.file) query.set("file", item.file);
	else if (item.dir) query.set("dir", item.dir);
	return `/files/${slug}${query.size ? `?${query}` : ""}`;
}

function parent(path: string): string {
	return path.split("/").slice(0, -1).join("/");
}

function baseName(path: string): string {
	return path.split("/").pop() ?? path;
}

function message(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

async function copy(value: string, what: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(value);
		notify({ title: `Copied ${what}` });
	} catch {
		notify({ title: "Could not copy to the clipboard", tone: "danger" });
	}
}

/** "Sam · Round ETAs · 2h ago": who last changed something, what, and when. */
function lastLine(last: LastChange | null | undefined): string | undefined {
	if (!last) return undefined;
	return [last.subject, relativeTime(last.at)].filter(Boolean).join(" · ");
}

/** Agents by their own name, for when a machine's agent list has not been read yet. */
const AGENT_NAMES: Record<string, string> = {
	claude: "Claude Code",
	codex: "Codex",
	opencode: "opencode",
	antigravity: "Antigravity",
};

/** An agent's name from the machine's agent list, by its provider id. */
function agentName(id: string, scope: string): string {
	return (
		providersStore.providers(scope).find((provider) => provider.id === id)?.name ??
		AGENT_NAMES[id] ??
		id
	);
}

const tabsKey = (slug: string) => `grid.files.tabs.${slug}`;

function rememberedTabs(slug: string): string[] {
	try {
		const saved: unknown = JSON.parse(accountStorage.get(tabsKey(slug)) ?? "[]");
		return Array.isArray(saved)
			? saved.filter((item): item is string => typeof item === "string")
			: [];
	} catch {
		return [];
	}
}

function rememberTabs(slug: string, paths: string[]): void {
	try {
		accountStorage.set(tabsKey(slug), JSON.stringify(paths));
	} catch {
		// Not kept; the tabs start empty next time.
	}
}

/**
 * A project's files (Figma 13 · Files & Editor): the tree in the panel, a folder as a table of its
 * entries with who last changed each (a list on phones, its changes first), and a file to read
 * with what changed since the last commit marked in its margin. The open folder and file are in
 * the URL (`?dir=`, `?file=`), so a link or a reload lands on them.
 */
export function FilesScreen(): JSX.Element {
	return (
		<Loading
			fallback={
				<div class="project-record-page">
					<ProjectRecordHeading title="Files" />
					<ScreenState kind="loading" title="Opening project files" />
				</div>
			}
		>
			<FilesView />
		</Loading>
	);
}

function FilesView(): JSX.Element {
	// Each row's menu by path, so a long press on the row (touch) opens the same menu as its ⋯.
	const entryMenus = new Map<string, PopoverControl>();
	const auth = useAuth();
	/** Signed in or not; a memo so a renewed token is not mistaken for a new session. */
	const signedIn = createMemo(() => auth.token() !== null);
	const workspace = useWorkspace();
	const workspaces = useWorkspaces();
	const writable = () => {
		const role = workspaces.current()?.role;
		return Boolean(role && role !== "viewer");
	};
	const location = useLocation();
	const navigate = useNavigate();
	const match = useMatch(() => "/files/:slug");
	const [search, setSearch] = useSearchParams<{
		file?: string;
		dir?: string;
		show?: string;
		view?: string;
	}>();
	const slug = () => match()?.params.slug ?? "";
	const project = () => workspace.projects().find((item) => item.slug === slug());
	const file = () => search.file ?? "";
	// The folder on screen: the open file's, or the one asked for.
	const dir = () => (file() ? parent(file()) : (search.dir ?? ""));
	const [listings, setListings] = createSignal<ReadonlyMap<string, readonly FolderEntry[]>>(
		new Map(),
	);
	const [errors, setErrors] = createSignal<ReadonlyMap<string, FileIssue>>(new Map());
	// The project's git story, read with the folder on screen: branch, changes, last commits.
	const [repo, setRepo] = createSignal<ProjectFileListing["git"]>(null);
	const [lasts, setLasts] = createSignal<Record<string, LastChange>>({});
	const [creating, setCreating] = createSignal<{ kind: ProjectFile["kind"]; in: string } | null>(
		null,
	);
	// Bumped to read the tree again from the root: after linking a folder, or "Try again".
	const [revision, setRevision] = createSignal(0);
	/** The file being edited with unsaved changes, so its row carries a dirty dot. */
	const [dirtyPath, setDirtyPath] = createSignal<string | null>(null);
	/** Where to go once unsaved changes are confirmed away; wrapped, as a signal cannot hold a bare function. */
	const [leaving, setLeaving] = createSignal<{ go: () => void } | null>(null);
	let discarded = false;
	const unsaved = () => !discarded && dirtyPath() !== null;
	/** The file whose editor should open as soon as it is read: a file just created. */
	const [editOnOpen, setEditOnOpen] = createSignal<string | null>(null);
	const changes = () => repo()?.changes ?? [];
	/** Folder reads under way, so a reveal and a click do not read the same folder twice. */
	const inFlight = new Set<string>();
	let listingGeneration = 0;

	/**
	 * The token and project are passed in rather than read here: this runs from the effects below,
	 * which already track both. A listing for another project than the one on screen is dropped.
	 * `git` asks for the folder's git story too (the folder on screen).
	 */
	async function load(
		path: string,
		token: string | null,
		project: string | null,
		git = false,
	): Promise<void> {
		if (!token || !project) return;
		const started = listingGeneration;
		const where = placementsStore.scopeOf(project);
		const current = () =>
			started === listingGeneration &&
			project === slug() &&
			// Still signed in, not the same token: a renewal mid-read leaves the answer just as good.
			auth.token() !== null &&
			where === placementsStore.scopeOf(project);
		const key = `${started}\n${project}\n${path}\n${git}`;
		if (inFlight.has(key)) return;
		inFlight.add(key);
		try {
			const listing = await filesService.list(token, project, path, git);
			if (!current()) return;
			setListings((current) => new Map(current).set(path, listing.entries));
			setErrors((current) => {
				const next = new Map(current);
				next.delete(path);
				return next;
			});
			if (git) {
				if (path === dir()) setRepo(listing.git ?? null);
				setLasts((current) => ({ ...current, ...listing.git?.last }));
			}
		} catch (cause) {
			if (!current()) return;
			setErrors((current) =>
				new Map(current).set(path, fileIssue(cause, "Could not read this folder")),
			);
		} finally {
			inFlight.delete(key);
		}
	}

	// A new project, a newly linked folder or a retry starts the tree over from its root. Signing
	// in counts too, but not a renewed token: that would fold the whole tree back up every few minutes.
	createEffect(
		() =>
			[
				signedIn(),
				slug(),
				workspace.folders()[slug()],
				revision(),
				placementsStore.environmentOf(slug()),
			] as const,
		([, project]) => {
			const token = untrack(auth.token);
			listingGeneration++;
			setListings(new Map());
			setErrors(new Map());
			setRepo(null);
			setLasts({});
			// The root for the tree; with its git story when it is the folder on screen.
			void load("", token, project, untrack(dir) === "");
		},
	);
	// The folder on screen is read with its git story (the root's came with the read above).
	createEffect(
		() => [signedIn(), slug(), dir(), workspace.folders()[slug()], revision()] as const,
		([, project, folder]) => {
			if (folder) void load(folder, untrack(auth.token), project, true);
		},
	);
	// Going back up to the root after a folder: its git story again.
	let lastDir = untrack(dir);
	createEffect(dir, (folder) => {
		if (folder === "" && lastDir !== "") void load("", untrack(auth.token), untrack(slug), true);
		lastDir = folder;
	});

	// Open files are tabs along the top, kept per project.
	const [tabs, setTabs] = createSignal<string[]>([]);
	// One place decides the tabs: the project's remembered ones, plus the file opened. (Two
	// effects would each see the other's write only after a flush, and lose the remembered tabs.)
	let tabsOf: string | null = null;
	createEffect(
		() => [slug(), file()] as const,
		([current, path]) => {
			if (!current) return;
			const base = tabsOf === current ? untrack(tabs) : rememberedTabs(current);
			tabsOf = current;
			const next = path && !base.includes(path) ? [...base, path] : base;
			setTabs(next);
			if (next !== base) rememberTabs(current, next);
		},
	);
	function closeTab(path: string): void {
		const drop = () => {
			const open = tabs();
			const next = open.filter((item) => item !== path);
			setTabs(next);
			rememberTabs(slug(), next);
			return { open, next };
		};
		if (file() !== path) {
			drop();
			return;
		}
		// The open file: closing it is leaving it, so unsaved changes are asked about first.
		leave(() => {
			const { open, next } = drop();
			const index = open.indexOf(path);
			const neighbour = next[index] ?? next[index - 1];
			navigate(fileRoute(slug(), neighbour ? { file: neighbour } : { dir: parent(path) }));
		});
	}

	/** Run `go` now, or once unsaved changes in the open file are confirmed away. */
	function leave(go: () => void): void {
		if (unsaved()) setLeaving({ go });
		else go();
	}

	function open(path: string | null): void {
		if ((path ?? "") === file()) return;
		leave(() => navigate(fileRoute(slug(), path ? { file: path } : {})));
	}

	// Any other way out (a link, the sidebar, the browser's back) asks too.
	useBeforeLeave((event) => {
		if (!unsaved() || event.defaultPrevented) return;
		event.preventDefault();
		setLeaving({ go: () => event.retry(true) });
	});

	/** Read one folder again, keeping the rest of the tree as it is. */
	function refresh(path: string): void {
		setListings((current) => {
			const next = new Map(current);
			next.delete(path);
			return next;
		});
		setErrors((current) => {
			const next = new Map(current);
			next.delete(path);
			return next;
		});
		void load(path, auth.token(), slug(), path === dir());
	}

	const rootError = () => errors().get("") ?? null;
	const href = (params: { file?: string; dir?: string }) =>
		workspaceHref(fileRoute(slug(), params));
	const requestedView = (): FileView =>
		search.view === "changes" || search.view === "blame" ? search.view : "code";
	const anchored = () => Number(/^#L([1-9]\d*)$/.exec(location.hash)?.[1]) || null;
	/** Source control is open in place of the folder (`?show=source`). */
	const sourceOpen = () => !file() && search.show === "source";
	const sourceHref = () => workspaceHref(`/files/${slug()}?show=source`);
	const machine = () => placementsStore.labelOf(placementsStore.environmentOf(slug()));

	return (
		<Show
			when={project()}
			fallback={
				<div class="project-record-page">
					<ProjectRecordHeading title="Files" />
					<ScreenState
						kind="error"
						title="Project not found"
						description="Choose an available project from the workspace."
					/>
				</div>
			}
		>
			<ShellSlot name="panel">
				<div class="flex items-center justify-between gap-2 pr-1 pb-1 pl-2.5">
					<a
						href={href({})}
						class="focus-ring flex min-w-0 items-center gap-2 px-0 py-1 font-medium text-body text-fg"
					>
						<EntryIcon name={project()?.name ?? ""} folder open />
						<span class="truncate">{project()?.name}</span>
					</a>
					<Show when={!rootError() && writable()}>
						<span class="flex shrink-0 items-center">
							<IconButton
								size="xs"
								label="New folder"
								onClick={() => setCreating({ kind: "folder", in: dir() })}
							>
								<FolderIcon />
							</IconButton>
							<IconButton
								size="xs"
								label="New file"
								onClick={() => setCreating({ kind: "file", in: dir() })}
							>
								<PlusIcon />
							</IconButton>
						</span>
					</Show>
				</div>
				<Show when={!rootError()}>
					<NavLink
						href={sourceHref()}
						icon={<BranchIcon />}
						label="Source control"
						current={sourceOpen()}
						trailing={changes().length > 0 ? <Count quiet>{changes().length}</Count> : undefined}
					/>
				</Show>
				<Show
					when={!rootError()}
					fallback={
						<NavNote>
							{rootError()?.text.startsWith(NEEDS_FOLDER) ? "No folder yet." : rootError()?.text}
						</NavNote>
					}
				>
					<FolderTree
						entries={(path) => listings().get(path)}
						error={(path) => (path === "" ? null : (errors().get(path)?.text ?? null))}
						onExpand={(path) => {
							// The folder on screen is already being read, with its git story.
							if (!listings().has(path) && path !== dir()) void load(path, auth.token(), slug());
						}}
						selected={file() || dir()}
						reveal={dir()}
						onSelect={(entry) => {
							if (entry.kind === "file") open(entry.path);
							else leave(() => navigate(fileRoute(slug(), { dir: entry.path })));
						}}
						mark={(entry) => {
							if (dirtyPath() === entry.path)
								return <StatusDot status="busy" size="sm" label="Unsaved changes" />;
							const status = entry.kind === "file" ? changeOf(changes(), entry.path, false) : null;
							return status ? <GitMark status={status} /> : <></>;
						}}
						actions={(entry) => (
							<EntryMenu
								entry={entry}
								writable={writable()}
								onCreate={setCreating}
								onRefresh={refresh}
								register={(path, control) => entryMenus.set(path, control)}
							/>
						)}
						onMenuAt={(entry, point) => entryMenus.get(entry.path)?.open(point)}
					/>
				</Show>
			</ShellSlot>
			<Show when={tabs().length > 0 && file()}>
				<ShellSlot name="tabs">
					<HeaderTabs
						current={file()}
						onClose={closeTab}
						tabs={tabs().map((path) => {
							const status = changeOf(changes(), path, false);
							return {
								id: path,
								label: baseName(path),
								href: href({ file: path }),
								icon: <EntryIcon name={baseName(path)} folder={false} />,
								badge: status === "modified" ? "M" : status === "added" ? "A" : undefined,
							};
						})}
					/>
				</ShellSlot>
			</Show>
			<Show when={!file()}>
				<ShellSlot name="crumb">
					<Crumbs
						path={dir()}
						root={project()?.name ?? slug()}
						href={(path) => href({ dir: path })}
					/>
				</ShellSlot>
			</Show>
			<ShellSlot name="subtitle">
				{[project()?.name, repo()?.branch].filter(Boolean).join(" · ")}
			</ShellSlot>

			<Show
				when={!rootError()}
				fallback={
					<div class="project-record-page">
						<ProjectRecordHeading title="Files" project={slug()} context={project()?.name ?? slug()} />
						<Show when={rootError()}>
							{(error) => (
								<Show
									when={!error().text.startsWith(NEEDS_FOLDER)}
									fallback={
										<ScreenState
											kind="empty"
											title="No folder yet"
											description={
												writable()
													? "Link this project to a folder on the selected machine to browse its files."
													: "A project member needs to link a folder before you can browse its files."
											}
											action={
												<Show when={writable()}>
													<Button
														variant="primary"
														onClick={() => workspace.chooseFolderFor(slug())}
													>
														Choose folder
													</Button>
												</Show>
											}
										/>
									}
								>
									<ScreenState
										kind="error"
										title={
											restricted(error()) ? "Files are restricted" : "Could not read the files"
										}
										description={error().text}
										action={
											<Show when={!restricted(error())}>
												<Button onClick={() => setRevision((n) => n + 1)}>Try again</Button>
											</Show>
										}
									/>
								</Show>
							)}
						</Show>
					</div>
				}
			>
				<Show
					when={file()}
					fallback={
						<Show
							when={!sourceOpen()}
							fallback={
								<SourceControl
									slug={slug()}
									name={project()?.name ?? slug()}
									writable={writable()}
									filesHref={href({})}
									fileHref={(path) => href({ file: path })}
									onChanged={() => refresh(dir())}
								/>
							}
						>
							<FolderView
								slug={slug()}
								projectName={project()?.name ?? slug()}
								path={dir()}
								name={dir() ? baseName(dir()) : (project()?.name ?? slug())}
								entries={listings().get(dir())}
								error={errors().get(dir()) ?? null}
								changes={changesIn(changes(), dir())}
								lasts={lasts()}
								branch={repo()?.branch ?? null}
								inGit={repo() !== null && repo() !== undefined}
								show={search.show === "changed" || search.show === "mine" ? search.show : "all"}
								onShow={(show) =>
									setSearch({ show: show === "all" ? undefined : show }, { replace: true })
								}
								href={href}
								sourceHref={sourceHref()}
								writable={writable()}
								onRetry={() => refresh(dir())}
								onCreate={(kind) => setCreating({ kind, in: dir() })}
								onCreateAt={setCreating}
								onRefresh={refresh}
							/>
						</Show>
					}
				>
					{(path) => (
						<FilePane
							path={path()}
							slug={slug()}
							root={project()?.name ?? slug()}
							machine={machine()}
							crumbHref={(folder) => href({ dir: folder })}
							view={requestedView()}
							anchor={anchored()}
							onView={(view) =>
								setSearch(
									{ view: view === "code" ? undefined : view },
									{ replace: true, scroll: false },
								)
							}
							writable={writable()}
							openInEditor={editOnOpen() === path()}
							onOpened={() => setEditOnOpen(null)}
							onDirty={(dirty) => {
								if (dirty) discarded = false;
								setDirtyPath(dirty ? path() : null);
							}}
							onBack={() => leave(() => navigate(fileRoute(slug(), { dir: parent(path()) })))}
							onAsk={(text) => {
								draftsStore.set(slug(), text);
								navigate(`/chat/${slug()}`);
							}}
						/>
					)}
				</Show>
			</Show>
			<Show when={leaving()}>
				<ConfirmDialog
					open
					onClose={() => setLeaving(null)}
					onConfirm={() => {
						const next = leaving();
						setLeaving(null);
						discarded = true;
						setDirtyPath(null);
						next?.go();
					}}
					title="Leave without saving?"
					description={`${dirtyPath()?.split("/").pop() ?? "This file"} has changes that are not saved. Leaving now throws them away.`}
					confirm="Discard changes"
					danger
				/>
			</Show>
			<CreateDialog
				request={creating()}
				slug={slug()}
				onClose={() => setCreating(null)}
				onCreated={(item) => {
					refresh(parent(item.path));
					if (item.kind === "file") {
						// A file made to be written in, so it opens in the editor.
						setEditOnOpen(item.path);
						open(item.path);
					}
				}}
			/>
		</Show>
	);
}

/** Where a folder or file is: the project, then each folder, each a link back up. */
function Crumbs(props: {
	path: string;
	root: string;
	href: (path: string) => string;
}): JSX.Element {
	const parts = () => (props.path ? props.path.split("/") : []);
	return (
		<span class="flex min-w-0 items-center gap-1 text-body">
			<a href={props.href("")} class="focus-ring min-w-0 truncate text-fg-subtle hover:text-fg">
				{props.root}
			</a>
			<For each={parts()}>
				{(part, index) => (
					<>
						<ChevronRightIcon size="xs" class="shrink-0 text-fg-faint" />
						<Show
							when={index() < parts().length - 1}
							fallback={<span class="min-w-0 truncate text-fg">{part}</span>}
						>
							<a
								href={props.href(
									parts()
										.slice(0, index() + 1)
										.join("/"),
								)}
								class="focus-ring min-w-0 truncate text-fg-subtle hover:text-fg"
							>
								{part}
							</a>
						</Show>
					</>
				)}
			</For>
		</span>
	);
}

/**
 * A folder (Figma 13 · Files): its name and the last commit to touch it, a filter, then its
 * entries with their last commit and when — a table on desktop; on phones a list, with what is
 * changed in it first. A README in the folder is shown under it.
 */
/** What a folder lists: everything, what is changed, or what was changed by me. */
type FolderShow = "all" | "changed" | "mine";

function FolderView(props: {
	slug: string;
	path: string;
	name: string;
	projectName: string;
	entries: readonly FolderEntry[] | undefined;
	error: FileIssue | null;
	changes: FileChange[];
	lasts: Record<string, LastChange>;
	branch: string | null;
	/** The project is in git, so changes and who made them can be told apart. */
	inGit: boolean;
	show: FolderShow;
	onShow: (show: FolderShow) => void;
	href: (params: { file?: string; dir?: string }) => string;
	/** The project's source control: commit, view changes, push (or start git). */
	sourceHref: string;
	writable: boolean;
	onRetry: () => void;
	onCreate: (kind: ProjectFile["kind"]) => void;
	onCreateAt: (request: { kind: ProjectFile["kind"]; in: string }) => void;
	onRefresh: (path: string) => void;
}): JSX.Element {
	const auth = useAuth();
	const scope = () => {
		placementsStore.placements();
		return placementsStore.scopeOf(props.slug);
	};
	const [filter, setFilter] = createSignal("");
	// The query describes this folder, not the next one opened from its results.
	createEffect(
		() => [props.slug, props.path] as const,
		() => {
			setFilter("");
		},
	);
	const changeFor = (path: string) => props.changes.find((change) => change.path === path);
	/** A file is mine by its own change or last commit; a folder by anything inside it. */
	const mine = (entry: FolderEntry) =>
		entry.kind === "file"
			? isMine(changeFor(entry.path), props.lasts[entry.path])
			: props.changes.some(
					(change) => change.path.startsWith(`${entry.path}/`) && isMine(change, null),
				) || props.lasts[entry.path]?.mine === true;
	const shown = createMemo(() => {
		const query = filter().trim().toLowerCase();
		const entries = props.entries ?? [];
		const listed =
			props.show === "changed"
				? props.changes.map((change) => ({
						name: change.path.slice(props.path ? props.path.length + 1 : 0),
						path: change.path,
						kind: "file" as const,
					}))
				: props.show === "mine"
					? entries.filter(mine)
					: entries;
		return query ? listed.filter((entry) => entry.name.toLowerCase().includes(query)) : listed;
	});
	const deleted = (path: string) => changeFor(path)?.status === "deleted";
	// A deleted file has nothing to open: its row stays where it is.
	const linkTo = (entry: FolderEntry) =>
		deleted(entry.path)
			? undefined
			: entry.kind === "file"
				? props.href({ file: entry.path })
				: props.href({ dir: entry.path });
	const statusOf = (entry: FolderEntry) =>
		changeOf(props.changes, entry.path, entry.kind === "folder");
	/** The changes agents made here, newest first; the rest were made by hand on this machine. */
	const byAgents = createMemo(() =>
		props.changes
			.filter((change) => change.agent)
			.sort((a, b) => (b.editedAt ?? "").localeCompare(a.editedAt ?? "")),
	);
	const byHand = () => props.changes.filter((change) => !change.agent);
	/**
	 * An entry's latest change: an agent's work not committed yet (named by its thread), or else
	 * the last commit to touch it.
	 */
	const latest = (path: string): LastChange | undefined => {
		const change = changeFor(path);
		if (change?.agent && change.editedAt) {
			return {
				author: agentName(change.agent, scope()),
				at: change.editedAt,
				subject: change.thread?.title || "Not committed yet",
				agent: change.agent,
			};
		}
		return props.lasts[path];
	};

	// The folder's README, read when there is one.
	const readme = () =>
		(props.entries ?? []).find(
			(entry) => entry.kind === "file" && /^readme\.md$/i.test(entry.name),
		) ?? null;
	const [readmeText, setReadmeText] = createSignal<string | null>(null);
	const [readmeError, setReadmeError] = createSignal<FileIssue | null>(null);
	const [readmeRevision, setReadmeRevision] = createSignal(0);
	let readmeRequest = 0;
	createEffect(
		() => [auth.token(), props.slug, readme()?.path, readmeRevision()] as const,
		([token, slug, path]) => {
			const current = ++readmeRequest;
			setReadmeText(null);
			setReadmeError(null);
			if (!token || !path) return;
			void filesService.read(token, slug, path).then(
				(value) => {
					if (current === readmeRequest) setReadmeText(value.text ?? "");
				},
				(cause: unknown) => {
					if (current === readmeRequest)
						setReadmeError(fileIssue(cause, "Could not read this preview"));
				},
			);
		},
	);

	const last = () => props.lasts[props.path];
	/** Who made a commit: its agent by name, or its author. */
	const who = (change: LastChange | undefined) =>
		change?.agent ? agentName(change.agent, scope()) : (change?.author ?? "");
	/**
	 * The folder's story under its name (Figma: "Claude Code changed 2 files · 2m ago · Round job
	 * ETAs"): what agents changed and when, what else is changed, then the last commit.
	 */
	const story = createMemo(() => {
		const agents = byAgents();
		const ids = new Set(agents.map((change) => change.agent));
		const lead = agents[0]?.agent ?? null;
		const others = byHand().length;
		const parts = [
			agents.length
				? `${ids.size === 1 && lead ? agentName(lead, scope()) : "Agents"} changed ${agents.length} file${agents.length === 1 ? "" : "s"} · ${relativeTime(agents[0]?.editedAt ?? "")}`
				: null,
			others ? `${others} ${agents.length ? "more " : ""}changed since the last commit` : null,
			last()
				? agents.length || others
					? last()?.subject
					: `${who(last())} · ${lastLine(last())}`
				: null,
		].filter(Boolean);
		return {
			agent: agents.length ? (ids.size === 1 ? lead : null) : (last()?.agent ?? null),
			text: parts.join(" · ") || (props.inGit ? "Working tree" : ""),
		};
	});

	return (
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
			<div class="project-record project-record-page">
				<ProjectRecordHeading
					title={props.path ? baseName(props.path) : "Files"}
					project={props.slug}
					context={
						<>
							<span>{props.projectName}</span>
							<Show when={props.branch}>
								{(branch) => (
									<span class="flex min-w-0 items-center gap-1">
										<BranchIcon size="xs" /> {branch()}
									</span>
								)}
							</Show>
						</>
					}
					description={
						props.path
							? parent(props.path)
								? `Inside ${parent(props.path)}`
								: "In the project folder"
							: story().text || "Browse project files and review changes."
					}
					actions={
						<Show when={props.writable && props.entries && !props.error}>
							<Menu
								label="Create in this folder"
								title="Create in this folder"
								trigger={<PlusIcon />}
								triggerClass={iconButton({
									size: "lg",
									variant: "secondary",
									shape: "round",
									class: "project-add project-record-touch",
								})}
								groups={[
									{
										items: [
											{ id: "file", label: "New file", icon: <FileIcon /> },
											{ id: "folder", label: "New folder", icon: <FolderIcon /> },
										],
									},
								]}
								onSelect={(id) => {
									if (id === "file" || id === "folder") props.onCreate(id);
								}}
							/>
						</Show>
					}
				/>
				<Show when={!props.writable}>
					<p class="project-record-meta">Read only. Your role can browse files and changes.</p>
				</Show>
				<div class="project-tools project-record-tools">
					<Show when={props.path}>
						<ButtonLink
							class="project-record-touch lg:hidden"
							href={props.href({ dir: parent(props.path) })}
							variant="ghost"
							icon={<ChevronRightIcon class="rotate-180" />}
						>
							Parent folder
						</ButtonLink>
					</Show>

					<div class="flex w-full min-w-0 flex-1 basis-full items-center gap-2 sm:basis-0">
						<SearchInput
							icon={<SearchIcon />}
							type="search"
							value={filter()}
							aria-label={`Filter files in ${props.name}`}
							placeholder={`Filter files in ${props.name}`}
							onInput={(event) => setFilter(event.currentTarget.value)}
							class="min-w-0 flex-1"
						/>
					</div>
					<Show when={props.inGit}>
						<Segmented<FolderShow>
							label="Show"
							value={props.show}
							onChange={props.onShow}
							options={[
								{ value: "all", label: "All" },
								{
									value: "changed",
									label: "Changed",
									count: props.changes.length || undefined,
									countTone: "quiet",
								},
								{ value: "mine", label: "Mine" },
							]}
						/>
					</Show>
					<ButtonLink href={props.sourceHref} variant="ghost" icon={<BranchIcon />}>
						Source control
					</ButtonLink>
				</div>

				<Show when={props.error}>
					{(error) => (
						<ScreenState
							kind="error"
							title={
								restricted(error())
									? "Folder is restricted"
									: error().status === 404
										? "Folder not found"
										: "Could not read this folder"
							}
							description={error().text}
							action={
								restricted(error()) || error().status === 404 ? (
									<ButtonLink href={props.href({ dir: parent(props.path) })}>
										Back to files
									</ButtonLink>
								) : (
									<Button onClick={props.onRetry}>Try again</Button>
								)
							}
						/>
					)}
				</Show>
				<Show
					when={props.entries && !props.error}
					fallback={
						<Show when={!props.error}>
							<ScreenState kind="loading" title="Loading files" />
						</Show>
					}
				>
					{/* Phones: what agents changed here, then what else is changed, then the folder. */}
					<div class="project-file-list flex flex-col md:hidden">
						<Show when={shown().length > 0}>
							<h2 class="project-record-subheading px-1 pt-1 pb-1">
								{props.show === "all"
									? "In this folder"
									: props.show === "mine"
										? "Changed by you"
										: "Changes"}{" "}
								<span class="project-record-meta">· {shown().length}</span>
							</h2>
						</Show>
						<For each={shown()}>
							{(entry) => (
								<div class="project-file-mobile-row flex min-w-0 items-center">
									<div class="min-w-0 flex-1">
										<FileRow
											href={linkTo(entry)}
											name={entry.name}
											folder={entry.kind === "folder"}
											detail={lastLine(latest(entry.path))}
											mark={
												statusOf(entry) && entry.kind === "file" ? (
													<GitMark status={statusOf(entry) ?? "modified"} />
												) : undefined
											}
										/>
									</div>
									<EntryMenu
										entry={entry}
										writable={props.writable}
										visible
										onCreate={props.onCreateAt}
										onRefresh={props.onRefresh}
										register={() => {}}
									/>
								</div>
							)}
						</For>
						<div class="mt-3 flex flex-col gap-1" aria-label="Working changes">
							<Show when={props.show === "all" && !filter().trim() && byAgents().length > 0}>
								<div class="flex items-center justify-between px-1 pt-1 pb-1">
									<h2 class="project-record-subheading">Changed by agents</h2>
									<Button size="sm" variant="ghost" onClick={() => props.onShow("changed")}>
										Review
									</Button>
								</div>
								<For each={byAgents().slice(0, 5)}>
									{(change) => (
										<ChangeRow
											change={change}
											scope={scope()}
											href={
												change.status === "deleted" ? undefined : props.href({ file: change.path })
											}
										/>
									)}
								</For>
								<div class="my-2 h-px bg-line" />
							</Show>
							<Show when={props.show === "all" && !filter().trim() && byHand().length > 0}>
								<h2 class="project-record-subheading px-1 pt-1 pb-1">
									Changed since the last commit
								</h2>
								<For each={byHand().slice(0, 5)}>
									{(change) => (
										<ChangeRow
											change={change}
											scope={scope()}
											href={
												change.status === "deleted" ? undefined : props.href({ file: change.path })
											}
											detail={
												parent(change.path).slice(props.path ? props.path.length + 1 : 0) ||
												undefined
											}
										/>
									)}
								</For>
								<div class="my-2 h-px bg-line" />
							</Show>
						</div>
					</div>
					{/* Desktop: a table of the entries and their last commit. */}
					<div class="hidden md:block">
						<Table>
							<thead>
								<tr>
									<Th>Name</Th>
									<Th>Last change</Th>
									<Th align="right">Updated</Th>
								</tr>
							</thead>
							<tbody>
								<For each={shown()}>
									{(entry) => (
										<Tr>
											<Td>
												<a
													href={linkTo(entry)}
													class="focus-ring flex min-w-0 items-center gap-2.5 font-medium text-fg"
												>
													<EntryIcon name={entry.name} folder={entry.kind === "folder"} />
													<span class="truncate">{entry.name}</span>
													<Show when={entry.kind === "file" ? statusOf(entry) : null}>
														{(status) => <GitBadge status={status()} />}
													</Show>
												</a>
											</Td>
											<Td>
												<Show
													when={latest(entry.path)}
													fallback={<span class="text-fg-faint">—</span>}
												>
													{(change) => (
														<span class="flex min-w-0 items-center gap-2">
															<ChangeMark
																agent={change().agent}
																author={change().author}
																scope={scope()}
															/>
															<span
																class="max-w-96 truncate"
																title={`${who(change())}: ${change().subject}`}
															>
																{change().subject}
															</span>
														</span>
													)}
												</Show>
											</Td>
											<Td align="right">
												<span class="text-caption text-fg-subtle">
													{latest(entry.path) ? relativeTime(latest(entry.path)?.at ?? "") : ""}
												</span>
											</Td>
										</Tr>
									)}
								</For>
							</tbody>
						</Table>
					</div>
					<Show when={shown().length === 0}>
						<ScreenState
							kind="empty"
							title={
								filter()
									? "No files match"
									: props.show === "mine"
										? "Nothing here was last changed by you"
										: props.show === "changed"
											? "Nothing changed since the last commit"
											: "This folder is empty"
							}
							description={
								filter()
									? `No names match “${filter()}”.`
									: props.show === "all" && props.writable
										? "Create a file or folder here when you need it."
										: undefined
							}
							action={
								<Show when={filter() || props.show !== "all"}>
									<Button
										variant="ghost"
										onClick={() => {
											setFilter("");
											props.onShow("all");
										}}
									>
										Clear filters
									</Button>
								</Show>
							}
						/>
					</Show>
				</Show>

				<Show when={props.error ? null : readme()}>
					{(entry) => (
						<section aria-label={entry().name} class="project-record-group">
							<h2 class="project-record-subheading">
								<a
									href={props.href({ file: entry().path })}
									class="project-record-touch focus-ring inline-flex items-center gap-2"
								>
									<EntryIcon name={entry().name} folder={false} />
									{entry().name}
								</a>
							</h2>
							<Show when={readmeError()}>
								{(error) => (
									<ScreenState
										kind="error"
										variant="compact"
										title="README preview unavailable"
										description={error().text}
										action={
											<Show when={!restricted(error())}>
												<Button size="sm" onClick={() => setReadmeRevision((n) => n + 1)}>
													Retry preview
												</Button>
											</Show>
										}
									/>
								)}
							</Show>
							<Show
								when={readmeText() !== null && !readmeError()}
								fallback={
									<Show when={!readmeError()}>
										<ScreenState kind="loading" variant="compact" title="Opening README preview" />
									</Show>
								}
							>
								<Show
									when={readmeText()}
									fallback={<ScreenState kind="empty" variant="compact" title="No text preview" />}
								>
									{(text) => <Prose html={renderMarkdown(text())} framed />}
								</Show>
							</Show>
						</section>
					)}
				</Show>
			</div>
		</div>
	);
}

/** Who made a change, as a mark: the agent's logo, or the person's initial. */
function ChangeMark(props: { agent?: string | null; author: string; scope: string }): JSX.Element {
	return (
		<Show when={props.agent} fallback={<Avatar name={props.author || "?"} size="xs" />}>
			{(agent) => (
				<AgentLogo id={agent()} name={agentName(agent(), props.scope)} class="size-3.5" />
			)}
		</Show>
	);
}

/**
 * A changed file on phones: its name and how much changed, then who changed it (the agent, in
 * which thread, when) or where it is.
 */
function ChangeRow(props: {
	change: FileChange;
	scope: string;
	href: string | undefined;
	detail?: string;
}): JSX.Element {
	const agent = () => props.change.agent ?? null;
	return (
		<FileRow
			href={props.href}
			name={baseName(props.change.path)}
			folder={false}
			stat={
				props.change.added !== null ? (
					<DiffStat added={props.change.added} removed={props.change.removed ?? 0} />
				) : undefined
			}
			detailLead={
				agent() ? (
					<AgentLogo id={agent() ?? ""} name={agentName(agent() ?? "", props.scope)} />
				) : undefined
			}
			detail={
				agent()
					? [
							agentName(agent() ?? "", props.scope),
							props.change.thread?.title,
							props.change.editedAt ? relativeTime(props.change.editedAt) : null,
						]
							.filter(Boolean)
							.join(" · ")
					: props.detail
			}
			mark={<GitMark status={props.change.status} />}
		/>
	);
}

/** Language names for the status strip, by the highlighter's language. */
const LANGUAGE_NAME: Record<string, string> = {
	typescript: "TypeScript",
	javascript: "JavaScript",
	json: "JSON",
	css: "CSS",
	xml: "HTML",
	markdown: "Markdown",
	python: "Python",
	rust: "Rust",
	go: "Go",
	sql: "SQL",
	bash: "Shell",
	yaml: "YAML",
};

type FileView = "code" | "changes" | "blame";

/**
 * The open file (Figma 13 · Editor): where it is and who last changed it over its lines, with what
 * changed since the last commit marked in the margin; the changes on their own as a diff; the
 * editor once someone asks to change it. Selecting lines offers to ask an agent about them.
 * Along the foot, the branch and the machine.
 */
function FilePane(props: {
	path: string;
	slug: string;
	root: string;
	machine: string;
	writable: boolean;
	view: FileView;
	anchor: number | null;
	onView: (view: FileView) => void;
	crumbHref: (folder: string) => string;
	/** Open straight into the editor: a file just created to be written in. */
	openInEditor?: boolean;
	onOpened?: () => void;
	/** This file has unsaved changes (or no longer does). */
	onDirty?: (dirty: boolean) => void;
	onBack: () => void;
	/** Start a thread with this text in its composer. */
	onAsk: (text: string) => void;
}): JSX.Element {
	const auth = useAuth();
	const [content, setContent] = createSignal<ProjectFileContent | null>(null);
	const [error, setError] = createSignal<FileIssue | null>(null);
	const [reading, setReading] = createSignal(0);
	const [editing, setEditing] = createSignal(false);
	const view = () =>
		props.view === "changes" && (change() === null || before() === null)
			? "code"
			: props.view === "blame" && !tracked()
				? "code"
				: props.view;
	/** The lines picked in the code, for the bar's Ask. */
	const [selected, setSelected] = createSignal<LineRange | null>(null);
	/** Where the caret is, for the status strip and the symbol in the path. */
	const [caret, setCaret] = createSignal<Caret | null>(null);
	/** The file's functions and classes, from the editor's parser. */
	const [symbols, setSymbols] = createSignal<CodeSymbol[]>([]);
	/** Who wrote each line; read when Blame is first opened. */
	const [blamed, setBlamed] = createSignal<FileBlame | null>(null);
	const [blameError, setBlameError] = createSignal<FileIssue | null>(null);
	const [blameRevision, setBlameRevision] = createSignal(0);
	/** The element the code scrolls in, for the minimap. */
	const [scroller, setScroller] = createSignal<HTMLElement>();
	// Memos, so the read below runs again only when these really change: read directly, a renewed
	// token or a refetched placement list would send it round with the same values.
	const signedIn = createMemo(() => auth.token() !== null);
	const scope = createMemo(() => {
		placementsStore.placements();
		return placementsStore.scopeOf(props.slug);
	});
	let request = 0;
	let blameRequest = 0;

	// Keyed on whether there is a token, not on the token itself: it is replaced every few minutes
	// (and on every tab switch near expiry), and re-reading on each rotation tore down the editor
	// mid-edit, silently discarding an unsaved draft.
	createEffect(
		() => [signedIn(), props.slug, props.path, scope(), reading()] as const,
		([, slug, path]) => {
			// Read untracked: the flag is consumed here and cleared by `onOpened`, which must not
			// send this effect round again and close the editor it just opened.
			const openInEditor = untrack(() => props.openInEditor);
			// Read untracked for the same reason: a renewed token is still a valid one to read with.
			const token = untrack(auth.token);
			const current = ++request;
			setContent(null);
			setError(null);
			setEditing(false);
			blameRequest++;
			setCaret(null);
			setSelected(null);
			setSymbols([]);
			setBlamed(null);
			setBlameError(null);
			if (!token) return;
			void filesService.read(token, slug, path).then(
				(value) => {
					if (current !== request) return;
					setContent(value);
					if (openInEditor && value.text !== null && props.writable) {
						setEditing(true);
						props.onOpened?.();
					}
				},
				(cause) => {
					if (current === request) setError(fileIssue(cause, "Could not read this file"));
				},
			);
		},
	);

	const name = () => baseName(props.path);
	const git = () => content()?.git ?? null;
	const change = () => git()?.change ?? null;
	const language = () => languageFor(props.path);
	const editable = () => {
		const file = content();
		return props.writable && file !== null && file.text !== null && file.hash !== null;
	};
	/** What the file was at the last commit: its text, or nothing for a new file. */
	const before = () => (change()?.status === "added" ? "" : (git()?.base ?? null));
	const lines = createMemo(() => highlightLines(content()?.text ?? "", language()));
	const marks = createMemo(() => {
		const text = content()?.text;
		const base = before();
		return text !== null && text !== undefined && base !== null && change()
			? lineMarks(base, text)
			: new Map();
	});
	const diff = createMemo(() => {
		const text = content()?.text;
		const base = before();
		return text !== null && text !== undefined && base !== null ? diffLines(base, text) : [];
	});

	// The functions and classes in the file, for naming where the caret is.
	createEffect(
		() => [props.path, content()?.text ?? null] as const,
		([path, text]) => {
			if (!text) return;
			let current = true;
			void fileSymbols(path, text).then(
				(found) => {
					if (current) setSymbols(found);
				},
				() => {
					if (current) setSymbols([]);
				},
			);
			return () => {
				current = false;
			};
		},
	);
	/** The declarations around the caret (or the picked lines), outermost first. */
	const here = createMemo(() => {
		const line = caret()?.line ?? selected()?.from ?? null;
		return line === null ? [] : symbolsAt(symbols(), line);
	});

	// Blame is read when it is first shown, and again for a file that changed since.
	createEffect(
		() =>
			[
				view(),
				auth.token(),
				props.slug,
				props.path,
				content()?.hash ?? null,
				blameRevision(),
			] as const,
		([shown, token, slug, path]) => {
			if (shown !== "blame" || !token) return;
			const current = ++blameRequest;
			setBlamed(null);
			setBlameError(null);
			void filesService.blame(token, slug, path).then(
				(value) => {
					if (current === blameRequest) setBlamed(value);
				},
				(cause) => {
					if (current === blameRequest)
						setBlameError(fileIssue(cause, "Could not read who wrote this"));
				},
			);
		},
	);
	const blameBlocks = createMemo((): BlameBlock[] => {
		const result = blamed();
		if (!result) return [];
		return blameRuns(result.commits, result.lines).map((run) => {
			const commit = run.commit;
			const name = commit.agent
				? agentName(commit.agent, scope())
				: commit.sha === null
					? "You"
					: commit.author;
			const when = commit.at ? relativeTime(commit.at) : "";
			return {
				from: run.from,
				to: run.to,
				who: <ChangeMark agent={commit.agent} author={name} scope={scope()} />,
				subject: commit.subject,
				when,
				label: `${name}: ${commit.subject}${when ? `, ${when}` : ""} (lines ${run.from}–${run.to})`,
			};
		});
	});
	/** The file is in git's history, so it has lines to blame. */
	const tracked = () => Boolean(git()?.last);
	const indent = createMemo(() => indentation(content()?.text ?? ""));
	/** Who changed the file last: the agent editing it now, or its last commit. */
	const lastWord = () => {
		const changed = change();
		if (changed?.agent) {
			return {
				agent: changed.agent,
				text: `Edited by ${agentName(changed.agent, scope())}${changed.editedAt ? ` · ${relativeTime(changed.editedAt)}` : ""}`,
			};
		}
		if (changed) return { agent: null, text: "Changed since the last commit" };
		const last = git()?.last;
		if (!last) return null;
		return {
			agent: last.agent ?? null,
			text: `${last.agent ? `Committed by ${agentName(last.agent, scope())}` : `Last commit by ${last.author}`} · ${relativeTime(last.at)}`,
		};
	};

	function ask(range: LineRange | null, ending = ""): void {
		const text = content()?.text ?? "";
		if (!range) {
			props.onAsk(`About ${props.path}:\n\n${ending}`);
			return;
		}
		const snippet = text
			.split("\n")
			.slice(range.from - 1, range.to)
			.join("\n");
		const where =
			range.from === range.to ? `line ${range.from}` : `lines ${range.from}–${range.to}`;
		props.onAsk(
			`About ${props.path}, ${where}:\n\n\`\`\`${language() ?? ""}\n${snippet}\n\`\`\`\n\n${ending}`,
		);
	}

	const folder = () => parent(props.path);
	/** Code, the changes and Blame: what there is to switch between for this file. */
	const showViews = () => !editing() && ((change() !== null && before() !== null) || tracked());
	const views = () => (
		<Segmented<FileView>
			label="View"
			value={view()}
			onChange={props.onView}
			size="sm"
			options={[
				{ value: "code", label: "Code" },
				...(change() && before() !== null
					? [
							{
								value: "changes" as const,
								label: "Changes",
								count: (change()?.added ?? 0) + (change()?.removed ?? 0) || undefined,
								countTone: "quiet" as const,
							},
						]
					: []),
				...(tracked() ? [{ value: "blame" as const, label: "Blame" }] : []),
			]}
		/>
	);
	createEffect(
		() => [scroller(), content()?.path, props.anchor, view(), editing()] as const,
		([frame, path, line, mode, isEditing]) => {
			if (!frame || !path || !line || mode !== "code" || isEditing) return;
			let row: Element | null = null;
			const frameId = requestAnimationFrame(() => {
				row = frame.querySelector(`[data-line="${line}"]`);
				row?.classList.add("project-files-line-target");
				row?.scrollIntoView({ block: "nearest", inline: "nearest" });
			});
			return () => {
				cancelAnimationFrame(frameId);
				row?.classList.remove("project-files-line-target");
			};
		},
	);
	return (
		<div class="project-record project-file-view project-files-reader">
			<div class="project-files-toolbar">
				<ProjectRecordHeading
					title={name()}
					project={props.slug}
					context={
						<>
							<IconButton
								class="project-record-touch md:hidden"
								size="sm"
								label="Back to the folder"
								onClick={props.onBack}
							>
								<ChevronRightIcon class="rotate-180" />
							</IconButton>
							<Crumbs path={folder()} root={props.root} href={props.crumbHref} />
						</>
					}
					description={editing() ? "Editing" : lastWord()?.text}
					actions={
						<>
							<Show when={!editing() && editable()}>
								<Button
									size="sm"
									variant="primary"
									icon={<EditIcon size="sm" />}
									onClick={() => setEditing(true)}
								>
									Edit
								</Button>
							</Show>
							<IconButton
								class="project-record-touch"
								size="sm"
								label="Copy path"
								onClick={() => void copy(props.path, "the path")}
							>
								<CopyIcon />
							</IconButton>
						</>
					}
				/>
				<Show when={showViews()}>
					<div class="project-record-tools mt-2">
						{views()}
						<Show when={content()?.text}>
							<span class="hidden md:inline">
								<Button
									size="sm"

									variant="ghost"
									icon={<SparklesIcon size="sm" />}
									onClick={() => ask(selected())}
								>
									{selected() ? "Ask about the selection" : "Ask an agent"}
								</Button>
							</span>
						</Show>
					</div>
				</Show>
				<Show when={!showViews() && !editing() && content()?.text}>
					<span class="mt-1 hidden md:inline">
						<Button
							size="sm"

							variant="ghost"
							icon={<SparklesIcon size="sm" />}
							onClick={() => ask(selected())}
						>
							Ask an agent
						</Button>
					</span>
				</Show>
			</div>

			<Show
				when={editing() && content()}
				fallback={
					<div class="flex min-h-0 flex-1">
						<div ref={setScroller} class="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
							<Show
								when={content()}
								fallback={
									<div class="px-gutter py-3">
										<Show
											when={error()}
											fallback={
												<ScreenState kind="loading" variant="detail" title="Reading file" />
											}
										>
											{(error) => (
												<ScreenState
													kind="error"
													variant="detail"
													title={
														restricted(error())
															? "File access is restricted"
															: error().status === 404
																? "File not found"
																: "Could not read this file"
													}
													description={error().text}
													action={
														restricted(error()) || error().status === 404 ? (
															<Button variant="ghost" onClick={props.onBack}>
																Back to files
															</Button>
														) : (
															<Button onClick={() => setReading((n) => n + 1)}>Try again</Button>
														)
													}
												/>
											)}
										</Show>
									</div>
								}
							>
								{(file) => (
									<Show
										when={file().text !== null}
										fallback={
											<div class="px-gutter py-3">
												<ScreenState
													kind="empty"
													variant="detail"
													title={file().binary ? "Not a text file" : "Too large to show"}
													description={
														file().binary
															? "This binary file has no text preview."
															: `This file is ${Math.round(file().size / 1024)} KB; files over 512 KB are not shown.`
													}
												/>
											</div>
										}
									>
										<Show
											when={(file().text ?? "").length > 0}
											fallback={
												<div class="px-gutter py-3">
													<ScreenState
														kind="empty"
														variant="detail"
														title="Empty file"
														description="There is nothing in it yet."
														action={
															<Show when={editable()}>
																<Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
																	Write in it
																</Button>
															</Show>
														}
													/>
												</div>
											}
										>
											<Show
												when={view() === "changes"}
												fallback={
													<Show
														when={view() === "blame"}
														fallback={
															<CodeLines
																label={props.path}
																lines={lines()}
																marks={marks()}
																onSelect={setSelected}
																onCaret={setCaret}
																actions={(range) => (
																	<CodeAskBar>
																		<CodeAskAction
																			primary
																			icon={<SparklesIcon />}
																			onClick={() => ask(range)}
																		>
																			Ask about{" "}
																			{range.from === range.to
																				? `line ${range.from}`
																				: `lines ${range.from}–${range.to}`}
																		</CodeAskAction>
																		<CodeAskAction
																			onClick={() => ask(range, "Explain what these lines do.")}
																		>
																			Explain
																		</CodeAskAction>
																		<CodeAskAction
																			onClick={() =>
																				ask(range, "Write a test that covers these lines.")
																			}
																		>
																			Add test
																		</CodeAskAction>
																	</CodeAskBar>
																)}
															/>
														}
													>
														<Show
															when={blamed()}
															fallback={
																<div class="px-gutter py-3">
																	<Show
																		when={blameError()}
																		fallback={
																			<ScreenState
																				kind="loading"
																				variant="detail"
																				title="Looking up line history"
																			/>
																		}
																	>
																		{(error) => (
																			<ScreenState
																				kind="error"
																				variant="detail"
																				title="Could not read line history"
																				description={error().text}
																				action={
																					<Show when={!restricted(error())}>
																						<Button
																							size="sm"
																							onClick={() => setBlameRevision((n) => n + 1)}
																						>
																							Try again
																						</Button>
																					</Show>
																				}
																			/>
																		)}
																	</Show>
																</div>
															}
														>
															<BlameLines
																label={`Who wrote ${props.path}`}
																lines={lines()}
																blocks={blameBlocks()}
															/>
														</Show>
													</Show>
												}
											>
												<div class="p-4 md:p-6">
													<DiffCard
														path={props.path}
														lines={diff()}
														added={change()?.added ?? undefined}
														removed={change()?.removed ?? undefined}
													/>
												</div>
											</Show>
										</Show>
									</Show>
								)}
							</Show>
						</div>
						<Show when={view() === "code" && content()?.text}>
							{(text) => <CodeMinimap text={text()} marks={marks()} scroller={scroller()} />}
						</Show>
						<Show when={content() && (view() === "changes" || view() === "blame")}>
							<aside class="project-file-inspector" aria-label="File context">
								<h2 class="project-record-subheading">File context</h2>
								<p class="project-record-meta">{props.path}</p>
								<Show when={here().length}>
									<p class="project-record-meta">
										{here()
											.map((symbol) => symbol.name)
											.join(" · ")}
									</p>
								</Show>
								<Show when={lastWord()}>
									{(word) => <p class="project-record-meta">{word().text}</p>}
								</Show>
								<Show when={change()}>
									{(changed) => (
										<DiffStat added={changed().added ?? 0} removed={changed().removed ?? 0} />
									)}
								</Show>
							</aside>
						</Show>
					</div>
				}
			>
				{(file) => (
					<FileEditor
						slug={props.slug}
						file={file()}
						onDirty={(dirty) => props.onDirty?.(dirty)}
						onSaved={(saved) => {
							setContent({ ...saved, git: content()?.git ?? null });
							// What changed (and how much) moves with the save: read the file's git story again.
							const token = auth.token();
							if (!token) return;
							const current = request;
							void filesService.read(token, props.slug, props.path).then(
								(fresh) => {
									if (current === request && fresh.hash === saved.hash)
										setContent((now) => (now ? { ...now, git: fresh.git ?? null } : now));
								},
								() => {},
							);
						}}
						onClose={() => {
							props.onDirty?.(false);
							setEditing(false);
						}}
					/>
				)}
			</Show>

			<Show when={!editing()}>
				<StatusStrip
					start={
						<>
							<Show when={git()?.branch}>
								{(branch) => (
									<span class="flex items-center gap-1.5">
										<BranchIcon />
										{branch()}
									</span>
								)}
							</Show>
							<Show when={git()?.changed}>{(count) => <span>{count()} changed</span>}</Show>
						</>
					}
					end={
						<>
							<Show when={view() === "code" ? caret() : null}>
								{(at) => (
									<span class="tabular-nums">
										Ln {at().line}, Col {at().column}
									</span>
								)}
							</Show>
							<Show when={indent()}>{(text) => <span>{text()}</span>}</Show>
							<Show when={language()}>{(id) => <span>{LANGUAGE_NAME[id()] ?? id()}</span>}</Show>
							<span class="flex items-center gap-1.5">
								<LaptopIcon />
								{props.machine}
							</span>
						</>
					}
				/>
				<Show when={content()?.text}>
					<div class="project-file-footer flex flex-wrap items-center gap-2 md:hidden">
						<Show when={view() === "code" ? caret() : null}>
							{(at) => <span class="project-record-meta tabular-nums">Line {at().line}</span>}
						</Show>
						<span class="flex-1" />
						<Button
							class="project-record-touch"
							size="sm"
							variant="ghost"
							icon={<SparklesIcon />}
							onClick={() => ask(selected())}
						>
							{selected() ? "Ask about the selection" : "Ask an agent"}
						</Button>
					</div>
				</Show>
			</Show>
		</div>
	);
}

/** A tree row's ⋯: new items inside a folder, and copying its path or name. */
function EntryMenu(props: {
	entry: FolderEntry;
	writable: boolean;
	visible?: boolean;
	onCreate: (request: { kind: ProjectFile["kind"]; in: string }) => void;
	onRefresh: (path: string) => void;
	/** Hands over this row's menu, so a long press on the row can open it. */
	register: (path: string, control: PopoverControl) => void;
}): JSX.Element {
	let menu: PopoverControl | undefined;
	const groups = (): MenuGroup[] => [
		...(props.entry.kind === "folder" && props.writable
			? [
					{
						items: [
							{ id: "new-file", label: "New file here", icon: <PlusIcon size="sm" /> },
							{ id: "new-folder", label: "New folder here", icon: <FolderIcon size="sm" /> },
							{ id: "refresh", label: "Refresh" },
						],
					},
				]
			: []),
		{
			items: [
				{ id: "path", label: "Copy relative path" },
				{ id: "name", label: "Copy name" },
			],
		},
	];
	return (
		<Menu
			label={`Actions for ${props.entry.name}`}
			trigger={<MoreIcon size="sm" />}
			triggerClass={iconButton({
				size: props.visible ? "lg" : "xs",
				class: props.visible ? "project-record-touch" : undefined,
			})}
			groups={groups()}
			placement="bottom-end"
			pointerOnly={!props.visible}
			control={(control) => {
				menu = control;
				props.register(props.entry.path, control);
			}}
			onSelect={(id) => {
				if (id === "new-file") props.onCreate({ kind: "file", in: props.entry.path });
				else if (id === "new-folder") props.onCreate({ kind: "folder", in: props.entry.path });
				else if (id === "refresh") props.onRefresh(props.entry.path);
				else if (id === "path") void copy(props.entry.path, "the path");
				else void copy(props.entry.name, "the name");
				menu?.close();
			}}
		/>
	);
}

/** Name a new file or folder; names with slashes or control characters are refused here first. */
function CreateDialog(props: {
	request: { kind: ProjectFile["kind"]; in: string } | null;
	slug: string;
	onClose: () => void;
	onCreated: (item: ProjectFile) => void;
}): JSX.Element {
	const auth = useAuth();
	const [name, setName] = createSignal("");
	const [error, setError] = createSignal<string | null>(null);
	const [saving, setSaving] = createSignal(false);
	const kind = () => props.request?.kind ?? "file";

	createEffect(
		() => props.request,
		(request) => {
			if (!request) return;
			setName("");
			setError(null);
		},
	);

	async function create(): Promise<void> {
		const token = auth.token();
		const request = props.request;
		const value = name().trim();
		if (!token || !request || saving()) return;
		if (
			!value ||
			value === "." ||
			value === ".." ||
			/[\\/]/.test(value) ||
			[...value].some((letter) => letter.charCodeAt(0) < 32)
		) {
			setError("Use a name without slashes or control characters");
			return;
		}
		setSaving(true);
		setError(null);
		try {
			const item = await filesService.create(token, props.slug, request.in, value, request.kind);
			props.onClose();
			props.onCreated(item);
		} catch (cause) {
			setError(message(cause, "Could not create this item"));
		} finally {
			setSaving(false);
		}
	}

	return (
		<Dialog
			open={props.request !== null}
			onClose={props.onClose}
			title={kind() === "file" ? "New file" : "New folder"}
			description={props.request?.in ? `In ${props.request.in}` : "At the top of the project"}
			width="26rem"
			footer={
				<>
					<Button variant="ghost" onClick={props.onClose}>
						Cancel
					</Button>
					<Button type="submit" form="create-file-form" variant="primary" disabled={saving()}>
						{saving() ? "Creating…" : "Create"}
					</Button>
				</>
			}
		>
			<form
				id="create-file-form"
				class="project-sheet"
				onSubmit={(event) => {
					event.preventDefault();
					void create();
				}}
			>
				<Field label="Name" error={error()}>
					{(id) => (
						<Input
							id={id}
							ref={(el: HTMLInputElement) => queueMicrotask(() => el.focus())}
							value={name()}
							onInput={(event) => setName(event.currentTarget.value)}
							autocomplete="off"
							autocapitalize="off"
							spellcheck={false}
							placeholder={kind() === "file" ? "notes.md" : "New folder"}
						/>
					)}
				</Field>
			</form>
		</Dialog>
	);
}

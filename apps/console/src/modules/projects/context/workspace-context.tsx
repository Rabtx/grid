import { useLocation, useMatch, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
	createContext,
	createEffect,
	createMemo,
	createSignal,
	onSettled,
	untrack,
	useContext,
} from "solid-js";

import { ApiError } from "@/lib/api-client";
import { localStore } from "@/lib/local-store";
import { accountStorage } from "@/lib/account-storage";
import { useAuth } from "@/modules/auth";
import { placementsStore, scopeFor } from "@/modules/environments";

import { foldersService } from "../services/folders.service";
import { projectsService } from "../services/projects.service";
import { workflowOf } from "../lib/workflow";
import type {
	Project,
	Task,
	TaskOwnerKind,
	TaskStatus,
	WorkflowState,
} from "../types/project.types";

type BoardFocusReturn = {
	from: string;
	path: string;
	search: string;
	number: number;
	ready: boolean;
};

type WorkspaceState = {
	projects: () => Project[];
	/** A failed directory is not an empty workspace. Keep the shell and the requested route alive. */
	projectProblem: () => string | null;
	/** Slug from `/board/:slug` or `/board/:slug/tasks/:number`, or null on any other route. */
	activeSlug: () => string | null;
	/** The project the URL points at; null when there is no slug or it matches nothing. */
	activeProject: () => Project | null;
	tasks: () => Task[];
	/** The active project's statuses in order: its board's columns. */
	workflow: () => WorkflowState[];
	/**
	 * Save the active project's statuses. The board shows the change at once; a refusal puts the
	 * last saved workflow back and is thrown to the caller to say.
	 */
	saveWorkflow: (next: WorkflowState[]) => Promise<void>;
	/** Re-read the active project's tasks after a write. */
	refreshTasks: () => void;
	/** Task number the URL opens, or null when no task is open. */
	activeTaskNumber: () => number | null;
	/** The open task, looked up in the loaded tasks; null while they load or when none matches. */
	activeTask: () => Task | null;
	/** Open a task over the board, keeping the board's filters. */
	openTask: (number: number) => void;
	/** Leave the panel for the board; on desktop, refocus after pending edits settle. */
	closeTask: (afterEdits?: Promise<unknown>) => void;
	boardFocusReturn: () => BoardFocusReturn | null;
	clearBoardFocusReturn: (request: BoardFocusReturn) => void;
	newTaskOpen: () => boolean;
	setNewTaskOpen: (open: boolean) => void;
	/** What a new task starts with: the lane it was added from, say. */
	newTaskDefaults: () => NewTaskDefaults;
	/** Open the new-task sheet, optionally starting in a status or with an owner. */
	openNewTask: (defaults?: NewTaskDefaults) => void;
	/**
	 * The project everything else is about: the one the URL names (board or chat), else the last
	 * one used, else the first. Board, Chat and a new terminal all follow it.
	 */
	currentSlug: () => string | null;
	currentProject: () => Project | null;
	/** Re-read the project list, e.g. after adding one. */
	refreshProjects: () => void;
	/** Each project's folder on this machine (from the runner); empty when the runner is down. */
	folders: () => Record<string, string>;
	refreshFolders: () => void;
	/** The "Add project" sheet, opened from any "+" in the navigation. */
	addProjectOpen: () => boolean;
	setAddProjectOpen: (open: boolean) => void;
	/** The "Choose folder" sheet for one project, or null. */
	choosingFolderFor: () => string | null;
	chooseFolderFor: (slug: string | null) => void;
	/**
	 * Where a project opens: its last chat, else a new one. Projects are where the chats live, so
	 * picking one never lands on the board.
	 */
	projectHref: (slug: string) => string;
	/** Remember the chat open in a project, so coming back to the project reopens it. */
	rememberChat: (slug: string, id: string | null) => void;
	/** The rename or remove dialog for one project, or null. */
	projectAction: () => ProjectAction | null;
	setProjectAction: (action: ProjectAction | null) => void;
	renameProject: (slug: string, name: string) => Promise<void>;
	/** Save how a project is drawn: its icon and colour (null for the defaults). */
	styleProject: (
		slug: string,
		look: { icon: string | null; color: string | null },
	) => Promise<void>;
	/** Archive the project: it leaves the console; its folder and chats are untouched. */
	removeProject: (slug: string) => Promise<void>;
};

export type ProjectAction = { kind: "rename" | "remove" | "customize"; slug: string };

export type NewTaskDefaults = {
	status?: TaskStatus;
	ownerKind?: TaskOwnerKind | null;
	ownerName?: string | null;
};

const lastChatKey = (slug: string) => `grid.chat.last.${slug}`;

const CURRENT_KEY = "grid.project";

function rememberedProject(): string | null {
	try {
		return localStorage.getItem(CURRENT_KEY);
	} catch {
		return null;
	}
}

const WorkspaceContext = createContext<WorkspaceState>();

/**
 * The signed-in workspace: the project list, the project the URL selects, and its tasks.
 *
 * It lives in the root layout so the sidebar, top bar and board read one copy of the data —
 * one request per project switch, and no way for the navigation and the board to disagree
 * about which project is open.
 */
export function WorkspaceProvider(props: { children: JSX.Element }): JSX.Element {
	const auth = useAuth();
	const navigate = useNavigate();
	const location = useLocation();
	// The board, and the same board with one task open over it.
	const boardMatch = useMatch(() => "/board/:slug");
	const taskMatch = useMatch(() => "/board/:slug/tasks/:number");
	const filesMatch = useMatch(() => "/files/:slug");
	const memoryMatch = useMatch(() => "/memory/:slug");
	const notesMatch = useMatch(() => "/notes/:slug/*");
	const pullsMatch = useMatch(() => "/pulls/:slug/*");
	const shipMatch = useMatch(() => "/ship/:slug/*");
	const operateMatch = useMatch(() => "/operate/:slug");
	const overviewMatch = useMatch(() => "/home/projects/:slug");
	const blueprintGraphMatch = useMatch(() => "/home/blueprints/:slug/graph");
	const projectPulseMatch = useMatch(() => "/home/blueprints/:slug/pulse");
	// Bumped after every write so the task read re-runs; the dependency stays visible in the memo.
	const [revision, setRevision] = createSignal(0);
	const [newTaskOpen, setNewTaskOpen] = createSignal(false);
	const [newTaskDefaults, setNewTaskDefaults] = createSignal<NewTaskDefaults>({});
	// Chat pages are per project too: `/chat/:slug` and `/chat/:slug/:id`.
	const chatMatch = useMatch(() => "/chat/:slug/*");
	const [projectsRevision, setProjectsRevision] = createSignal(0);
	const [foldersRevision, setFoldersRevision] = createSignal(0);
	const [addProjectOpen, setAddProjectOpen] = createSignal(false);
	const [choosingFolderFor, chooseFolderFor] = createSignal<string | null>(null);
	const [remembered, setRemembered] = createSignal(rememberedProject());

	// Coming back to the app (switching back to it, unlocking the phone, the network returning)
	// re-reads the board, so what shows is current without a manual reload. A quick glance away
	// does not: the board was just read.
	onSettled(() => {
		let hiddenAt = 0;
		const onVisibility = () => {
			if (document.visibilityState === "hidden") {
				hiddenAt = Date.now();
			} else if (hiddenAt && Date.now() - hiddenAt > 30_000) {
				setRevision((n) => n + 1);
			}
		};
		const onOnline = () => setRevision((n) => n + 1);
		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("online", onOnline);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("online", onOnline);
		};
	});

	// Projects, their folders and the open project's tasks are kept on the device too: while the
	// session is confirmed on opening, the app shows the last known ones rather than nothing.
	const directory = createMemo(async (): Promise<{ items: Project[]; problem: string | null }> => {
		projectsRevision();
		const token = auth.token();
		const started = localStore.version();
		const empty = { items: [], problem: null };
		if (!token)
			return { items: (await localStore.get<Project[]>("projects")) ?? [], problem: null };
		try {
			const list = (await projectsService.list(token)).filter(
				(project) => project.status !== "archived",
			);
			if (started !== localStore.version()) return empty;
			void localStore.set("projects", list);
			return { items: list, problem: null };
		} catch (cause) {
			if (started !== localStore.version()) return empty;
			// An unavailable or refused directory cannot establish project access. Do not publish
			// a previous cached list as current; Retry reads the authoritative list again.
			return {
				items: [],
				problem:
					cause instanceof ApiError && cause.statusCode === 403
						? "Your account does not have access to this workspace’s project list."
						: "The project list is unavailable. You can still use workspace navigation.",
			};
		}
	});
	const projects = () => directory().items;
	const projectProblem = () => directory().problem;

	// The task URL is the board URL plus a panel, so both spell the same project.
	const activeSlug = createMemo(() => (taskMatch() ?? boardMatch())?.params.slug ?? null);
	const activeProject = createMemo(
		() => projects().find((project) => project.slug === activeSlug()) ?? null,
	);
	// A workflow change shows at once, ahead of the project list catching up with it.
	const [workflowDraft, setWorkflowDraft] = createSignal<{
		slug: string;
		states: WorkflowState[];
	} | null>(null);
	const workflow = createMemo(() => {
		const draft = workflowDraft();
		return draft && draft.slug === activeSlug() ? draft.states : workflowOf(activeProject());
	});
	// Once the project list carries the saved workflow, it is the truth again.
	createEffect(activeProject, (project) => {
		const draft = untrack(workflowDraft);
		if (
			draft &&
			project?.slug === draft.slug &&
			JSON.stringify(workflowOf(project)) === JSON.stringify(draft.states)
		)
			setWorkflowDraft(null);
	});
	async function saveWorkflow(next: WorkflowState[]): Promise<void> {
		const token = untrack(auth.token);
		const slug = untrack(activeSlug);
		if (!token || !slug) return;
		setWorkflowDraft({ slug, states: next });
		try {
			await projectsService.update(token, slug, { workflow: next });
			setProjectsRevision((n) => n + 1);
			// Tasks of a removed status moved to Backlog on the server: read them again.
			setRevision((n) => n + 1);
		} catch (cause) {
			setWorkflowDraft(null);
			throw cause;
		}
	}

	const currentSlug = createMemo(() => {
		const list = projects();
		const known = (slug: string | null | undefined) =>
			slug && list.some((project) => project.slug === slug) ? slug : null;
		return (
			known(activeSlug()) ??
			known(filesMatch()?.params.slug) ??
			known(notesMatch()?.params.slug) ??
			known(memoryMatch()?.params.slug) ??
			known(pullsMatch()?.params.slug) ??
			known(shipMatch()?.params.slug) ??
			known(operateMatch()?.params.slug) ??
			known(chatMatch()?.params.slug) ??
			known(overviewMatch()?.params.slug) ??
			known((blueprintGraphMatch() ?? projectPulseMatch())?.params.slug) ??
			known(remembered()) ??
			list[0]?.slug ??
			null
		);
	});
	const currentProject = createMemo(
		() => projects().find((project) => project.slug === currentSlug()) ?? null,
	);
	createEffect(currentSlug, (slug) => {
		if (!slug) return;
		setRemembered(slug);
		try {
			localStorage.setItem(CURRENT_KEY, slug);
		} catch {
			// Not remembered; the URL still says which project is open.
		}
	});

	// Folder links live with the runner on the machine each project runs on: this one, or the
	// environment holding the project's folder. A machine that cannot be reached leaves its
	// projects' folders unknown rather than failing the rest.
	const folders = createMemo(async () => {
		foldersRevision();
		const token = auth.token();
		const started = localStore.version();
		if (!token) return (await localStore.get<Record<string, string>>("folders")) ?? {};
		await placementsStore.reload(token);
		if (started !== localStore.version()) return {};
		const placed = untrack(placementsStore.placements);
		const here = await foldersService.projectFolders(token).catch(() => ({}));
		const merged: Record<string, string> = Object.fromEntries(
			Object.entries(here).filter(([project]) => !placed[project]),
		);
		const environments = [...new Set(Object.values(placed))];
		await Promise.all(
			environments.map(async (environment) => {
				const there = await foldersService
					.projectFolders(token, scopeFor(environment))
					.catch(() => ({}) as Record<string, string>);
				for (const [project, path] of Object.entries(there)) {
					if (placed[project] === environment) merged[project] = path;
				}
			}),
		);
		if (started === localStore.version()) void localStore.set("folders", merged);
		return merged;
	});

	const tasks = createMemo(async () => {
		revision();
		const token = auth.token();
		const started = localStore.version();
		const project = activeProject();
		if (!project) return [];
		if (!token) return (await localStore.get<Task[]>(`tasks:${project.slug}`)) ?? [];
		const list = await projectsService.listTasks(token, project.slug);
		if (started === localStore.version()) void localStore.set(`tasks:${project.slug}`, list);
		return list;
	});

	const activeTaskNumber = createMemo(() => {
		const raw = taskMatch()?.params.number;
		if (raw === undefined) return null;
		const number = Number(raw);
		return Number.isInteger(number) && number > 0 ? number : null;
	});

	const activeTask = createMemo(() => {
		const number = activeTaskNumber();
		if (number === null) return null;
		return tasks().find((task) => task.number === number) ?? null;
	});

	// Opening a task is a URL change, so the open task is linkable and survives a reload.
	// The reads are untracked on purpose: these run from clicks and from the sheet's own close
	// event, which a `Sheet` fires while closing itself from inside an effect.
	function openTask(number: number): void {
		const slug = untrack(activeSlug);
		if (!slug) return;
		const search = untrack(() => location.search);
		navigate(`/board/${slug}/tasks/${number}${search}`, { scroll: false });
	}

	// The task and plain Board are distinct route instances. Keep this transient
	// request above them so an old or still-loading list cannot consume it.
	const [boardFocusReturn, setBoardFocusReturn] = createSignal<BoardFocusReturn | null>(null);
	function clearBoardFocusReturn(request: BoardFocusReturn): void {
		setBoardFocusReturn((current) => (current === request ? null : current));
	}
	createEffect(
		() => [boardFocusReturn(), location.pathname, location.search] as const,
		([request, path, search]) => {
			if (
				request &&
				(search !== request.search || (path !== request.from && path !== request.path))
			) {
				clearBoardFocusReturn(request);
			}
		},
	);

	function closeTask(afterEdits?: Promise<unknown>): void {
		const [slug, from, search, number] = untrack(
			() => [activeSlug(), location.pathname, location.search, activeTaskNumber()] as const,
		);
		if (!slug) return;
		const path = `/board/${slug}`;
		if (afterEdits && number !== null) {
			const request = { from, path, search, number, ready: false };
			setBoardFocusReturn(request);
			void afterEdits.then(() => {
				setBoardFocusReturn((current) =>
					current === request ? { ...request, ready: true } : current,
				);
			});
		} else {
			setBoardFocusReturn(null);
		}
		navigate(`${path}${search}`, { scroll: false });
	}

	const [projectAction, setProjectAction] = createSignal<ProjectAction | null>(null);

	function projectHref(slug: string): string {
		let last: string | null = null;
		try {
			last = accountStorage.get(lastChatKey(slug));
		} catch {
			// Nothing remembered; the project opens on a new chat.
		}
		return last ? `/chat/${slug}/${last}` : `/chat/${slug}`;
	}

	function rememberChat(slug: string, id: string | null): void {
		try {
			if (id) accountStorage.set(lastChatKey(slug), id);
			else accountStorage.delete(lastChatKey(slug));
		} catch {
			// Not remembered; the project opens on a new chat next time.
		}
	}

	async function renameProject(slug: string, name: string): Promise<void> {
		const token = untrack(auth.token);
		if (!token) return;
		await projectsService.update(token, slug, { name });
		setProjectsRevision((n) => n + 1);
	}

	async function styleProject(
		slug: string,
		look: { icon: string | null; color: string | null },
	): Promise<void> {
		const token = untrack(auth.token);
		if (!token) return;
		await projectsService.update(token, slug, look);
		setProjectsRevision((n) => n + 1);
	}

	async function removeProject(slug: string): Promise<void> {
		const token = untrack(auth.token);
		if (!token) return;
		await projectsService.update(token, slug, { status: "archived" });
		rememberChat(slug, null);
		const next = untrack(projects).find((project) => project.slug !== slug);
		setProjectsRevision((n) => n + 1);
		// Leaving the removed project: open the next one, or the empty start.
		if (untrack(currentSlug) === slug) navigate(next ? projectHref(next.slug) : "/chat");
	}

	const state: WorkspaceState = {
		projects,
		projectProblem,
		activeSlug,
		activeProject,
		tasks,
		workflow,
		saveWorkflow,
		refreshTasks: () => setRevision((n) => n + 1),
		activeTaskNumber,
		activeTask,
		openTask,
		closeTask,
		boardFocusReturn,
		clearBoardFocusReturn,
		newTaskOpen,
		setNewTaskOpen: (open) => {
			if (open) setNewTaskDefaults({});
			setNewTaskOpen(open);
		},
		newTaskDefaults,
		openNewTask: (defaults = {}) => {
			setNewTaskDefaults(defaults);
			setNewTaskOpen(true);
		},
		currentSlug,
		currentProject,
		refreshProjects: () => setProjectsRevision((n) => n + 1),
		folders,
		refreshFolders: () => setFoldersRevision((n) => n + 1),
		addProjectOpen,
		setAddProjectOpen,
		choosingFolderFor,
		chooseFolderFor,
		projectHref,
		rememberChat,
		projectAction,
		setProjectAction,
		renameProject,
		styleProject,
		removeProject,
	};

	return <WorkspaceContext value={state}>{props.children}</WorkspaceContext>;
}

/** Throws `ContextNotFoundError` outside a `WorkspaceProvider`: the context has no default. */
export function useWorkspace(): WorkspaceState {
	return useContext(WorkspaceContext);
}

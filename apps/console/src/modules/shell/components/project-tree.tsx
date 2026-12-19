import { useMatch, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, onSettled, Show, untrack } from "solid-js";

import {
	BoardIcon,
	Button,
	BranchIcon,
	CheckIcon,
	ChevronDownIcon,
	ClockIcon,
	ConfirmDialog,
	Dialog,
	Field as FormField,
	EditIcon,
	FileIcon,
	FolderIcon,
	IconButton,
	LinkIcon,
	iconButton,
	InlineInput,
	Input,
	Menu,
	MenuList,
	Popover,
	type MenuGroup,
	MoreIcon,
	NavButton,
	NavGroup,
	NavLink,
	NavNote,
	IdeaIcon,
	NoteIcon,
	ShieldIcon,
	notify,
	PullRequestIcon,
	PlusIcon,
	type PopoverControl,
	Shimmer,
	Skeleton,
	Stack,
	Text,
	TrashIcon,
	WorkingDots,
	StatusDot,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { now } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import {
	SNOOZE_CHOICES,
	type SnoozeChoice,
	snoozed,
	snoozeLabel,
	snoozeUntil,
} from "@/modules/chat/lib/snooze";
import { chatService } from "@/modules/chat/services/chat.service";
import { threadsStore } from "@/modules/chat/stores/threads";
import { inboxStore } from "@/modules/inbox";
import { placementsStore } from "@/modules/environments/stores/placements";
import type { ChatSession, ProjectChatSettings } from "@/modules/chat/types/chat.types";
import { type Project, ProjectIcon, useWorkspace } from "@/modules/projects";

import { useProjectCreation } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";

import { CleanThreadsDialog } from "./clean-threads-dialog";
import { ShareDialog } from "./share-dialog";
import { WorktreeDialog } from "./worktree-dialog";

const OPEN_KEY = "grid.sidebar.open";

/**
 * A project's menu. `settings` says whether its new threads get their own git worktree and
 * whether idle Claude Code threads are compacted (null while that is not known yet).
 */
function projectMenu(settings: ProjectChatSettings | null): MenuGroup[] {
	return [
		{
			items: [
				{ id: "new", label: "New thread", icon: <PlusIcon /> },
				{ id: "rename", label: "Rename", icon: <EditIcon /> },
				{ id: "customize", label: "Customize…" },
				{ id: "folder", label: "Change folder", icon: <FolderIcon /> },
			],
		},
		{
			items: [
				{ id: "board", label: "Open board", icon: <BoardIcon /> },
				{ id: "files", label: "Open files", icon: <FileIcon /> },
				{ id: "pulls", label: "Open pull requests", icon: <PullRequestIcon /> },
				{ id: "notes", label: "Open notes", icon: <NoteIcon /> },
				{ id: "memory", label: "Open memory", icon: <IdeaIcon /> },
			],
		},
		{
			items: [
				{
					id: "worktrees",
					label: "Start threads in a worktree",
					icon: <BranchIcon />,
					disabled: settings === null,
					trailing: settings?.worktrees ? <CheckIcon size="sm" /> : undefined,
				},
				{
					id: "idleCompact",
					label: "Compact idle Claude Code threads",
					disabled: settings === null,
					trailing: settings?.idleCompact ? <CheckIcon size="sm" /> : undefined,
				},
				{
					id: "sandbox",
					label: "Run agents in a sandbox",
					icon: <ShieldIcon />,
					disabled: settings === null,
					trailing: settings?.sandbox ? <CheckIcon size="sm" /> : undefined,
				},
			],
		},
		{
			items: [
				{ id: "clean", label: "Delete threads…", icon: <TrashIcon /> },
				{ id: "remove", label: "Remove from Grid", icon: <TrashIcon />, danger: true },
			],
		},
	];
}

/** A thread's menu; one with its own worktree can remove it. */
function threadMenu(session: ChatSession): MenuGroup[] {
	return [
		{
			items: [
				{ id: "rename", label: "Rename", icon: <EditIcon /> },
				{ id: "share", label: "Share with a guest…", icon: <LinkIcon /> },
				...(session.worktree
					? [{ id: "worktree", label: "Remove worktree…", icon: <BranchIcon /> }]
					: []),
			],
		},
		{
			items: snoozed(session)
				? [{ id: "wake", label: "Wake", icon: <ClockIcon /> }]
				: SNOOZE_CHOICES.map((choice) => ({
						id: `snooze:${choice.id}`,
						label: choice.label,
						icon: <ClockIcon />,
					})),
		},
		{ items: [{ id: "delete", label: "Delete", icon: <TrashIcon />, danger: true }] },
	];
}

function rememberedOpen(): string[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
		return Array.isArray(saved)
			? saved.filter((slug): slug is string => typeof slug === "string")
			: [];
	} catch {
		return [];
	}
}

function relative(iso: string): string {
	const minutes = Math.round((now() - Date.parse(iso)) / 60_000);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
}

const DEFAULT_PROJECT_LIMIT = 5;
const DEFAULT_THREAD_LIMIT = 5;

/**
 * Projects as folders you open and close, each holding its pages and threads. A project is a
 * folder on this machine: opening it lists its threads, picking it goes back to the thread you
 * were in. Projects and threads each have a menu: ⋯ on hover, right-click, or a long press.
 */
export function ProjectTree(): JSX.Element {
	const workspace = useWorkspace();
	const canAdd = useProjectCreation();
	const auth = useAuth();
	const [open, setOpen] = createSignal<string[]>(rememberedOpen());
	const threadDialogs = createThreadDialogs();
	const [cleaning, setCleaning] = createSignal<string | null>(null);
	const [projectLimit, setProjectLimit] = createSignal(DEFAULT_PROJECT_LIMIT);

	const allProjects = () => workspace.projects();
	const totalProjects = () => allProjects().length;
	const visibleProjects = () => allProjects().slice(0, projectLimit());
	const hasMoreProjects = () => totalProjects() > projectLimit();
	const remainingProjects = () => totalProjects() - projectLimit();

	// QoL: Ensure the active project is always in view even if beyond index 4
	createEffect(
		() => [workspace.currentSlug(), allProjects()] as const,
		([currentSlug, list]) => {
			if (!currentSlug) return;
			const idx = list.findIndex((p) => p.slug === currentSlug);
			if (idx >= untrack(projectLimit)) {
				setProjectLimit(Math.ceil((idx + 1) / DEFAULT_PROJECT_LIMIT) * DEFAULT_PROJECT_LIMIT);
			}
		},
	);

	function setOpenFor(slug: string, value: boolean): void {
		const current = untrack(open);
		const next = value ? [...new Set([...current, slug])] : current.filter((item) => item !== slug);
		setOpen(next);
		try {
			localStorage.setItem(OPEN_KEY, JSON.stringify(next));
		} catch {
			// Not remembered; the tree opens on the current project next time.
		}
	}

	// Which threads are working, for the shimmer and the moving project icons.
	onSettled(() => threadsStore.watchRunning(() => auth.token()));

	// The project you are in is always open.
	createEffect(
		() => workspace.currentSlug(),
		(slug) => {
			if (slug && !untrack(open).includes(slug)) setOpenFor(slug, true);
		},
	);

	return (
		<>
			<Show
				when={workspace.projects().length > 0}
				fallback={
					<Show
						when={!workspace.projectProblem()}
						fallback={<p class="px-2 py-2 text-caption text-fg-muted">Project list unavailable.</p>}
					>
						<Show
							when={canAdd()}
							fallback={
								<p class="px-2 py-2 text-caption text-fg-subtle">No projects in this workspace.</p>
							}
						>
							<NavButton
								icon={<PlusIcon />}
								label="Open a folder as a project"
								onClick={() => workspace.setAddProjectOpen(true)}
							/>
						</Show>
					</Show>
				}
			>
				<Stack gap={0.5}>
					<For each={visibleProjects()}>
						{(project) => (
							<ProjectNode
								project={project}
								open={open().includes(project.slug)}
								onToggle={(value) => setOpenFor(project.slug, value)}
								onDelete={threadDialogs.onDelete}
								onWorktree={threadDialogs.onWorktree}
								onShare={threadDialogs.onShare}
								onClean={setCleaning}
							/>
						)}
					</For>
					<Show when={hasMoreProjects()}>
						<NavButton
							level={0}
							tone="default"
							icon={<ChevronDownIcon size="xs" />}
							label={`Show ${Math.min(DEFAULT_PROJECT_LIMIT, remainingProjects())} more projects`}
							trailing={
								<span class="text-caption text-fg-subtle tabular-nums">
									{remainingProjects()} left
								</span>
							}
							onClick={() => setProjectLimit((prev) => prev + DEFAULT_PROJECT_LIMIT)}
						/>
					</Show>
					<Show when={!hasMoreProjects() && totalProjects() > DEFAULT_PROJECT_LIMIT}>
						<NavButton
							level={0}
							tone="default"
							icon={<ChevronDownIcon size="xs" class="rotate-180" />}
							label="Show fewer projects"
							onClick={() => setProjectLimit(DEFAULT_PROJECT_LIMIT)}
						/>
					</Show>
				</Stack>
			</Show>
			{threadDialogs.render()}
			<CleanThreadsDialog project={cleaning()} onClose={() => setCleaning(null)} />
		</>
	);
}

function ProjectNode(props: {
	project: Project;
	open: boolean;
	onWorktree: (session: ChatSession) => void;
	onShare: (session: ChatSession) => void;
	/** Delete many of its threads at once. */
	onClean: (project: string) => void;
	onToggle: (open: boolean) => void;
	onDelete: (session: ChatSession) => void;
}): JSX.Element {
	const auth = useAuth();
	const shell = useShell();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const slug = () => props.project.slug;
	const current = () => slug() === workspace.currentSlug();
	const folder = () => workspace.folders()[slug()];
	let menu: PopoverControl | undefined;

	const [threadLimit, setThreadLimit] = createSignal(DEFAULT_THREAD_LIMIT);
	const allThreads = () => threadsStore.threads(slug());
	const totalThreads = () => threadsStore.total(slug());
	const visibleThreads = () => allThreads().slice(0, threadLimit());
	const hasMoreThreads = () =>
		visibleThreads().length < totalThreads() || threadsStore.hasMore(slug());
	const remainingThreads = () => Math.max(totalThreads() - visibleThreads().length, 0);

	/** Reveal more of what is here; when all of it shows, read the next page from the runner. */
	function loadMoreThreads(): void {
		if (allThreads().length > threadLimit()) {
			setThreadLimit((prev) => prev + DEFAULT_THREAD_LIMIT);
			return;
		}
		const token = auth.token();
		if (!token || threadsStore.loadingMore(slug()) || !threadsStore.hasMore(slug())) return;
		void threadsStore
			.loadMore(token, slug())
			.then(() => setThreadLimit((prev) => prev + DEFAULT_THREAD_LIMIT));
	}

	// QoL: Ensure the active thread in this project is visible even if deep in history
	const inThread = useMatch(() => "/chat/:project/:id");
	createEffect(
		() => [inThread()?.params.id, allThreads(), current()] as const,
		([activeId, list, isCurrent]) => {
			if (!activeId || !isCurrent) return;
			const idx = list.findIndex((t) => t.id === activeId);
			if (idx >= untrack(threadLimit)) {
				setThreadLimit(Math.ceil((idx + 1) / DEFAULT_THREAD_LIMIT) * DEFAULT_THREAD_LIMIT);
			}
		},
	);

	// A project's threads are read the first time it is opened.
	createEffect(
		() => [props.open, auth.token(), slug(), threadsStore.loaded(slug())] as const,
		([open, token, project, loaded]) => {
			if (open && token && !loaded) void threadsStore.load(token, project);
		},
	);

	// The project's chat settings on its machine, read when the project is opened.
	const [settings, setSettings] = createSignal<ProjectChatSettings | null>(null);
	createEffect(
		() => [props.open, auth.token(), slug()] as const,
		([open, token, project]) => {
			if (!open || !token) return;
			chatService
				.projectSettings(token, project, placementsStore.scopeOf(project))
				.then((loaded) => setSettings(loaded))
				.catch(() => setSettings(null));
		},
	);

	/** Flip one of the project's chat settings, saying what it now does. */
	async function toggleSetting(key: "worktrees" | "idleCompact" | "sandbox"): Promise<void> {
		const token = auth.token();
		const current = settings();
		if (!token || !current) return;
		const next = !current[key];
		setSettings({ ...current, [key]: next });
		try {
			await chatService.saveProjectSettings(
				token,
				slug(),
				{ [key]: next } as Partial<ProjectChatSettings>,
				placementsStore.scopeOf(slug()),
			);
			notify({
				title:
					key === "worktrees"
						? next
							? "New threads get their own worktree"
							: "New threads work in the project folder"
						: key === "sandbox"
							? next
								? "New threads run their agent in a throwaway container"
								: "New threads run their agent on the machine"
							: next
								? "Idle Claude Code threads are compacted before their cache expires"
								: "Idle threads are left as they are",
			});
		} catch (cause) {
			setSettings(current);
			notify({ title: cause instanceof Error ? cause.message : "Not saved", tone: "danger" });
		}
	}

	function onMenu(id: string): void {
		if (id === "worktrees" || id === "idleCompact" || id === "sandbox")
			return void toggleSetting(id);
		// Project actions live in the page shell, but bulk thread cleanup is a child of this
		// tree. Closing its drawer first would unmount its own confirmation before it opens.
		if (id !== "new" && id !== "board" && id !== "clean") shell.setDrawerOpen(false);
		if (id === "new") navigate(`/chat/${slug()}`);
		else if (id === "rename" || id === "remove" || id === "customize")
			workspace.setProjectAction({ kind: id, slug: slug() });
		else if (id === "folder") workspace.chooseFolderFor(slug());
		else if (id === "board") navigate(`/board/${slug()}`);
		else if (id === "files") navigate(`/files/${slug()}`);
		else if (id === "notes") navigate(`/notes/${slug()}`);
		else if (id === "memory") navigate(`/memory/${slug()}`);
		else if (id === "pulls") navigate(`/pulls/${slug()}`);
		else if (id === "clean") props.onClean(slug());
	}

	return (
		<div>
			<NavLink
				href={workspaceHref(`/chat/${slug()}`)}
				aria-expanded={props.open ? "true" : "false"}
				icon={<ProjectIcon project={props.project} running={threadsStore.runningIn(slug()) > 0} />}
				label={props.project.name}
				trailingAction={
					<IconButton
						size="xs"
						label={props.open ? `Collapse ${props.project.name}` : `Expand ${props.project.name}`}
						onClick={(event: MouseEvent) => {
							event.preventDefault();
							event.stopPropagation();
							props.onToggle(!props.open);
						}}
					>
						<ChevronDownIcon
							size="xs"
							class={`transition-transform duration-fast ${props.open ? "" : "-rotate-90"}`}
						/>
					</IconButton>
				}
				touchMenu
				onMenuAt={(point) => menu?.open(point)}
				onClick={(event: MouseEvent) => {
					if (event.metaKey || event.ctrlKey || event.shiftKey) return;
					event.preventDefault();
					// Clicking the project row opens and navigates to it
					props.onToggle(true);
					// Read at click time: the last thread changes as you work.
					navigate(workspace.projectHref(slug()));
				}}
				actions={
					<>
						<IconButton
							size="xs"
							label={`New thread in ${props.project.name}`}
							onClick={() => navigate(`/chat/${slug()}`)}
						>
							<PlusIcon size="sm" />
						</IconButton>
						<Menu
							label={`${props.project.name} options`}
							width="md:w-56"
							triggerClass={iconButton({ size: "xs", class: "phone-row-menu" })}
							trigger={<MoreIcon />}
							groups={projectMenu(settings())}
							onSelect={onMenu}
							control={(control) => {
								menu = control;
							}}
						/>
					</>
				}
			/>
			<Show when={props.open}>
				<NavGroup>
					<Show when={!folder()}>
						<NavButton
							level={1}
							tone="accent"
							icon={<FolderIcon size="sm" />}
							label="Choose its folder"
							onClick={() => {
								shell.setDrawerOpen(false);
								workspace.chooseFolderFor(slug());
							}}
						/>
					</Show>
					<Show when={threadsStore.loaded(slug())} fallback={<Skeleton class="my-0.5 h-6" />}>
						<Show
							when={totalThreads() > 0}
							fallback={<NavNote>{threadsStore.error(slug()) ?? "No threads yet"}</NavNote>}
						>
							<For each={visibleThreads()}>
								{(session) => (
									<ThreadRow
										session={session}
										onDelete={props.onDelete}
										onWorktree={props.onWorktree}
										onShare={props.onShare}
									/>
								)}
							</For>
							<Show when={hasMoreThreads()}>
								<NavButton
									level={1}
									tone="default"
									icon={<ChevronDownIcon size="xs" />}
									label={
										threadsStore.loadingMore(slug())
											? "Loading threads…"
											: `Load ${Math.min(DEFAULT_THREAD_LIMIT, remainingThreads()) || DEFAULT_THREAD_LIMIT} more`
									}
									trailing={
										<span class="text-caption text-fg-subtle tabular-nums">
											{remainingThreads()} left
										</span>
									}
									onClick={loadMoreThreads}
								/>
							</Show>
							<Show when={!hasMoreThreads() && totalThreads() > DEFAULT_THREAD_LIMIT}>
								<NavButton
									level={1}
									tone="default"
									icon={<ChevronDownIcon size="xs" class="rotate-180" />}
									label="Show fewer threads"
									onClick={() => setThreadLimit(DEFAULT_THREAD_LIMIT)}
								/>
							</Show>
						</Show>
						<Show when={folder()}>
							<NavLink
								level={1}
								href={workspaceHref(`/chat/${slug()}`)}
								icon={<PlusIcon size="sm" />}
								label="New thread"
								tone="default"
								class="text-fg-subtle"
							/>
						</Show>
					</Show>
				</NavGroup>
			</Show>
		</div>
	);
}

/** Both thread rails open the same scoped dialogs and keep destructive actions confirmable. */
function createThreadDialogs() {
	const auth = useAuth();
	const [deleting, setDeleting] = createSignal<ChatSession | null>(null);
	const [discarding, setDiscarding] = createSignal<ChatSession | null>(null);
	const [sharing, setSharing] = createSignal<ChatSession | null>(null);
	const [pending, setPending] = createSignal(false);

	return {
		onDelete: setDeleting,
		onWorktree: setDiscarding,
		onShare: setSharing,
		render: () => (
			<>
				<WorktreeDialog session={discarding()} onClose={() => setDiscarding(null)} />
				<ShareDialog session={sharing()} onClose={() => setSharing(null)} />
				<ConfirmDialog
					open={deleting() !== null}
					onClose={() => setDeleting(null)}
					title={`Delete “${deleting()?.title ?? "this thread"}”?`}
					description="The thread and its history are removed. Its worktree goes too if nothing in it is uncommitted or unpushed; otherwise it stays, with its branch."
					confirm="Delete"
					danger
					stayOpen
					pending={pending()}
					onConfirm={() => {
						const session = deleting();
						const token = auth.token();
						if (!session || !token) return;
						setPending(true);
						void threadsStore.remove(token, session).finally(() => {
							setPending(false);
							setDeleting(null);
						});
					}}
				/>
			</>
		),
	};
}

/** The same snooze write and choices serve the desktop rail and the phone thread header. */
async function applyThreadSnooze(
	token: string | null,
	session: ChatSession,
	until: Date | null,
): Promise<boolean> {
	if (!token) return false;
	try {
		await threadsStore.snooze(token, session, until);
		return true;
	} catch (cause) {
		notify({
			title: cause instanceof Error ? cause.message : "Could not snooze the thread",
			tone: "danger",
		});
		return false;
	}
}

/** On phones, the thread's single More button keeps the existing runner actions available. */
export function ThreadActionsButton(props: {
	session: ChatSession;
	class: string;
	icon: JSX.Element;
	tools?: (afterClose: (action: () => void) => void) => JSX.Element;
}): JSX.Element {
	const auth = useAuth();
	const dialogs = createThreadDialogs();
	let pendingAction: (() => void) | undefined;
	const [renaming, setRenaming] = createSignal<ChatSession | null>(null);
	const [name, setName] = createSignal("");
	const [saving, setSaving] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);

	function select(id: string): void {
		const session = untrack(() => props.session);
		if (id === "rename") {
			setName(session.title);
			setError(null);
			setRenaming(session);
		} else if (id === "wake") {
			void applyThreadSnooze(auth.token(), session, null);
		} else if (id.startsWith("snooze:")) {
			void applyThreadSnooze(
				auth.token(),
				session,
				snoozeUntil(id.slice("snooze:".length) as SnoozeChoice),
			);
		} else if (id === "share") dialogs.onShare(session);
		else if (id === "worktree") dialogs.onWorktree(session);
		else if (id === "delete") dialogs.onDelete(session);
	}

	async function save(): Promise<void> {
		const session = renaming();
		const token = auth.token();
		if (!session || !token || saving() || !name().trim()) return;
		setSaving(true);
		setError(null);
		try {
			const next = name().trim();
			if (next !== session.title) await threadsStore.rename(token, session, next);
			setRenaming(null);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not rename the thread");
		} finally {
			setSaving(false);
		}
	}

	return (
		<>
			<Popover
				label="Thread options"
				title="Thread actions"
				trigger={props.icon}
				triggerClass={props.class}
				placement="bottom-end"
				onDismiss={() => {
					const action = pendingAction;
					pendingAction = undefined;
					action?.();
				}}
			>
				{(close) => {
					// The outer sheet restores focus to More as it closes. Open the next
					// dialog or focus a workspace file only once that restoration is over.
					const afterClose = (action: () => void) => {
						pendingAction = action;
						close();
					};
					return (
						<>
							{props.tools?.(afterClose)}
							<MenuList
								groups={threadMenu(props.session)}
								onClose={close}
								onSelect={(id) => afterClose(() => select(id))}
							/>
						</>
					);
				}}
			</Popover>
			{dialogs.render()}
			<Dialog
				open={renaming() !== null}
				title="Rename thread"
				onClose={() => setRenaming(null)}
				onSubmit={() => void save()}
				footer={
					<Button type="button" disabled={!name().trim() || saving()} onClick={() => void save()}>
						{saving() ? "Saving…" : "Save"}
					</Button>
				}
			>
				<FormField label="Thread name" error={error()}>
					{(id) => (
						<Input id={id} value={name()} onInput={(event) => setName(event.currentTarget.value)} />
					)}
				</FormField>
			</Dialog>
		</>
	);
}

/** The dedicated desktop thread pane is an alternate layout of the existing actionable row. */
export function ContextThreadRow(props: {
	session: ChatSession;
	href: string;
	detail?: string;
}): JSX.Element {
	const dialogs = createThreadDialogs();
	return (
		<>
			<ThreadRow
				session={props.session}
				context
				href={props.href}
				detail={props.detail}
				onDelete={dialogs.onDelete}
				onWorktree={dialogs.onWorktree}
				onShare={dialogs.onShare}
			/>
			{dialogs.render()}
		</>
	);
}

function ThreadRow(props: {
	context?: boolean;
	href?: string;
	detail?: string;
	session: ChatSession;
	onDelete: (session: ChatSession) => void;
	onWorktree: (session: ChatSession) => void;
	onShare: (session: ChatSession) => void;
}): JSX.Element {
	const auth = useAuth();
	const inThread = useMatch(() => "/chat/:project/:id");
	const [renaming, setRenaming] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);
	const active = () => inThread()?.params.id === props.session.id;
	const running = () => threadsStore.isRunning(props.session.id);
	// Something in the Inbox points at this thread and is unread: an approval, a finished run.
	const waiting = () =>
		inboxStore
			.items()
			.some(
				(item) =>
					item.readAt === null && item.url === `/chat/${props.session.project}/${props.session.id}`,
			);
	let menu: PopoverControl | undefined;

	async function snooze(until: Date | null): Promise<void> {
		if (
			await applyThreadSnooze(
				untrack(auth.token),
				untrack(() => props.session),
				until,
			)
		)
			setError(null);
	}

	async function save(title: string): Promise<void> {
		const token = untrack(auth.token);
		const next = title.trim();
		const session = untrack(() => props.session);
		setRenaming(false);
		if (!token || !next || next === session.title) return;
		try {
			await threadsStore.rename(token, session, next);
			setError(null);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not rename the thread");
		}
	}

	return (
		<Show
			when={!renaming()}
			fallback={
				<InlineInput
					label="Thread name"
					value={props.session.title}
					onSave={(value) => void save(value)}
					onCancel={() => setRenaming(false)}
				/>
			}
		>
			<NavLink
				level={1}
				href={props.href ?? workspaceHref(`/chat/${props.session.project}/${props.session.id}`)}
				data-grid2-current-thread={props.context ? "" : undefined}
				detail={props.detail}
				current={active()}
				tone={error() ? "danger" : "default"}
				title={error() ?? props.session.title}
				icon={
					!props.context && (
						<StatusDot
							size="sm"
							status={running() ? "busy" : waiting() ? "unread" : "offline"}
							label={running() ? "Working" : waiting() ? "Waiting on you" : undefined}
						/>
					)
				}
				label={<Shimmer active={running()}>{props.session.title}</Shimmer>}
				trailing={
					<Show
						when={running()}
						fallback={
							<Show
								when={snoozed(props.session, now()) ? props.session.snoozedUntil : null}
								fallback={
									!props.context && (
										<Text as="span" size="caption" tone="subtle" tabular>
											{relative(props.session.updatedAt)}
										</Text>
									)
								}
							>
								{(until) => (
									<span title={snoozeLabel(until())} class="inline-flex text-fg-subtle">
										<ClockIcon size="xs" />
										<span class="sr-only">{snoozeLabel(until())}</span>
									</span>
								)}
							</Show>
						}
					>
						<WorkingDots />
					</Show>
				}
				onDblClick={(event: MouseEvent) => {
					event.preventDefault();
					setRenaming(true);
				}}
				touchMenu
				onMenuAt={(point) => menu?.open(point)}
				actions={
					<Menu
						label={`${props.session.title} options`}
						width="md:w-44"
						triggerClass={iconButton({ size: "xs", class: "phone-row-menu" })}
						trigger={<MoreIcon />}
						groups={threadMenu(props.session)}
						control={(control) => {
							menu = control;
						}}
						onSelect={(id) => {
							if (id === "rename") setRenaming(true);
							else if (id === "wake") void snooze(null);
							else if (id.startsWith("snooze:"))
								void snooze(snoozeUntil(id.slice("snooze:".length) as SnoozeChoice));
							// The confirmations are modals of their own, above the drawer.
							else if (id === "share") props.onShare(props.session);
							else if (id === "worktree") props.onWorktree(props.session);
							else props.onDelete(props.session);
						}}
					/>
				}
			/>
		</Show>
	);
}

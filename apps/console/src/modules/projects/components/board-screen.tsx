import { useIsRouting, useLocation, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
	createEffect,
	createMemo,
	createSignal,
	Errored,
	For,
	isPending,
	Loading,
	onSettled,
	Show,
	untrack,
} from "solid-js";

import { workspaceHref } from "@/lib/active-workspace";
import {
	AgentLogo,
	Avatar,
	BoardStat,
	BoardStats,
	Button,
	button,
	IconButton,
	CheckIcon,
	CloseIcon,
	EmptyState,
	FilterIcon,
	Menu,
	InfoStrip,
	LinkButton,
	LoadingBar,
	MiniBars,
	NavLink,
	NavNote,
	NavSection,
	NobodyMark,
	PlusIcon,
	PullRequestIcon,
	SearchIcon,
	SearchInput,
	Select,
	SparklesIcon,
	StatusDot,
	Text,
	UserIcon,
	ChatIcon,
	ToneTile,
} from "@/kit";
import "@/kit/delivery-mobile.css";
import "@/kit/delivery-desktop.css";
import "./board-workbench.css";
import { ScreenState } from "@/kit/screen-state";
import { useAuth } from "@/modules/auth";
import { placementsStore, scopeFor } from "@/modules/environments";
import { providersStore } from "@/modules/chat/stores/providers";
import { rolesStore } from "@/modules/chat/stores/roles";
import { threadsStore } from "@/modules/chat/stores/threads";
import { cardRunsStore } from "@/modules/team/stores/card-runs";
import { inboxStore } from "@/modules/inbox";
import { ShellSlot, useShell } from "@/modules/shell";
import { useProjectCreation } from "@/modules/workspaces";

import { useWorkspace } from "../context/workspace-context";
import { doneByDay, filterTasks, groupByOwner, ownedBy, ownerOptions } from "../lib/board";
import { rememberDesktopBoard } from "../lib/board-return";
import { boardStates, stateOf } from "../lib/workflow";
import type { Task, WorkflowState } from "../types/project.types";

import { BoardLanes, boardLaneId, type BoardLane } from "./board-lanes";
import { IssueQueue } from "./issue-queue";
import { IssueToolbar } from "./issue-toolbar";
import "./issue-workbench.css";
import { StageTabs } from "./stage-tabs";
import { StatusDialog } from "./status-dialog";
import { StatusIcon } from "./status-icon";
import { TaskList } from "./task-list";

/** Columns by status (the board), a list grouped by status, or columns by who has each task. */
export type BoardView = "status" | "list" | "owner";
const BOARD_VIEWS = [
	{ value: "status", label: "Board" },
	{ value: "list", label: "List" },
	{ value: "owner", label: "By owner" },
] as const;

function currentChoice(selected: boolean): JSX.Element | undefined {
	return selected ? (
		<>
			<CheckIcon />
			<span class="sr-only">Selected</span>
		</>
	) : undefined;
}

/**
 * A project's board (Figma 12 · Board): what the agents and the team are doing across the top,
 * then four columns — Todo, In progress, In review, Done — that run to the bottom of the screen,
 * each scrolling its own cards. The panel picks whose tasks to show and lists the agents at work.
 */
export function BoardScreen(): JSX.Element {
	const workspace = useWorkspace();
	const auth = useAuth();
	const shell = useShell();
	const canEdit = useProjectCreation();
	const [searchParams, setSearchParams] = useSearchParams();
	const location = useLocation();
	createEffect(
		() => [location.pathname, location.search, auth.user()?.id] as const,
		([path, search, account]) => rememberDesktopBoard(workspaceHref(path), search, account),
	);
	let queue: HTMLDivElement | undefined;
	const routing = useIsRouting();
	createEffect(
		() => {
			const request = workspace.boardFocusReturn();
			if (
				!request?.ready ||
				location.pathname !== request.path ||
				location.search !== request.search ||
				routing() ||
				isPending(workspace.tasks)
			)
				return null;
			return request;
		},
		(request) => {
			if (!request) return;
			// Now the destination has its current rows, including changes of status group.
			const paint = requestAnimationFrame(() => {
				if (!queue?.isConnected || workspace.boardFocusReturn() !== request) return;
				workspace.clearBoardFocusReturn(request);
				if (!window.matchMedia?.("(min-width: 64rem)")?.matches) return;
				// A slow write or route must not steal focus from a newly chosen control.
				if (document.activeElement && document.activeElement !== document.body) return;
				const links = queue.querySelectorAll<HTMLAnchorElement>("a[href]");
				const row = Array.from(links)
					.filter((link) => link.tabIndex !== -1)
					.find(
						(link) =>
							link.pathname.endsWith(`/tasks/${request.number}`) &&
							link.getClientRects().length > 0,
					);
				(
					row ??
					queue.querySelector<HTMLElement>("[data-issue-filter-toggle]") ??
					queue.querySelector<HTMLInputElement>('input[aria-label="Filter tasks"]')
				)?.focus({
					preventScroll: true,
				});
			});
			return () => cancelAnimationFrame(paint);
		},
	);

	const view = createMemo<BoardView>(() =>
		searchParams.view === "owner" ? "owner" : searchParams.view === "list" ? "list" : "status",
	);
	const owner = createMemo(() =>
		typeof searchParams.owner === "string" ? searchParams.owner : "all",
	);
	const query = createMemo(() => (typeof searchParams.q === "string" ? searchParams.q : ""));
	const issueList = () =>
		shell.desktop() && searchParams.view !== "owner" && searchParams.view !== "status";
	// The panel and the header read the tasks through this copy: the board's own read can wait on
	// the network, and the shell around it must never wait with it.
	// Undefined until this project's tasks have been read, so the panel never shows a stale count.
	const [known, setKnown] = createSignal<{ slug: string | null; name: string; tasks: Task[] }>();
	const [activityOpen, setActivityOpen] = createSignal(false);
	const me = () => auth.user()?.username ?? null;
	const slug = () => workspace.activeSlug();
	const shown = () => (known()?.slug === slug() ? known() : undefined);

	// The agents at work in this project come from its threads, polled while the board is open.
	const scope = () => scopeFor(placementsStore.environmentOf(slug()));
	createEffect(
		() => [auth.token(), slug(), scope()] as const,
		([token, project, where]) => {
			if (!token || !project) return;
			void threadsStore.reload(token, project);
			void providersStore.load(token, where);
			void rolesStore.load(token, where);
			void cardRunsStore.read(token, project, where);
		},
	);
	// What teammates are doing on the cards, read again while the board is open.
	onSettled(() => {
		const timer = setInterval(() => {
			const token = auth.token();
			const project = slug();
			if (token && project) void cardRunsStore.read(token, project, scope());
		}, 15_000);
		return () => clearInterval(timer);
	});
	onSettled(() => threadsStore.watchRunning(() => auth.token()));
	const working = createMemo(() =>
		threadsStore.threads(slug() ?? "").filter((thread) => threadsStore.isRunning(thread.id)),
	);
	const agentName = (id: string) =>
		providersStore.providers(scope()).find((provider) => provider.id === id)?.name ?? id;
	// What waits on you here: the Inbox's unread items for this project.
	const waiting = createMemo(() =>
		inboxStore
			.items()
			.filter(
				(item) => item.project === slug() && item.readAt === null && item.kind === "approval",
			),
	);

	const viewHref = (next: string) => {
		const params = new URLSearchParams();
		if (next !== "all") params.set("owner", next);
		if (view() !== "status") params.set("view", view());
		if (query()) params.set("q", query());
		if (typeof searchParams.lane === "string") params.set("lane", searchParams.lane);
		const search = params.toString();
		return workspaceHref(`/board/${slug()}${search ? `?${search}` : ""}`);
	};
	const count = (which: string): string | undefined => {
		const current = shown();
		return current
			? String(current.tasks.filter((task) => ownedBy(task, which, me())).length)
			: undefined;
	};
	// Everyone who has a task here, for one owner's view.
	// The busiest few, and whoever is picked: a long tail would push the rest out of sight.
	const owners = () => {
		const all = groupByOwner(shown()?.tasks ?? []).filter((lane) => lane.id !== "unassigned");
		const top = [...all].sort((a, b) => b.tasks.length - a.tasks.length).slice(0, 6);
		const picked = all.find((lane) => lane.id === owner());
		return picked && !top.includes(picked) ? [...top, picked] : top;
	};

	// Project location belongs to the shell; view and action controls belong to the queue.
	const createTask = () => (
		<Button
			variant="primary"
			size="sm"
			icon={<PlusIcon />}
			kbd="C"
			aria-label="New task"
			aria-keyshortcuts="C"
			aria-haspopup="dialog"
			onClick={() => workspace.setNewTaskOpen(true)}
		>
			New task
		</Button>
	);
	const ownerFilters = () => [
		{ value: "all", label: "All owners" },
		{ value: "me", label: "Assigned to me" },
		{ value: "agents", label: "Given to agents" },
		...ownerOptions(shown()?.tasks ?? []).filter((item) => item.value !== "all"),
	];

	return (
		<div
			ref={(element) => {
				queue = element;
			}}
			class="board-work-queue flex min-h-0 min-w-0 flex-1 flex-col"
		>
			<ShellSlot name="actions">
				<div class="flex items-center gap-2 lg:hidden">
					<Select<BoardView>
						label="Board view"
						look="chip"
						placement="bottom-end"
						value={view()}
						onChange={(next) => setSearchParams({ view: next === "status" ? undefined : next })}
						groups={[{ options: BOARD_VIEWS }]}
					/>
					{createTask()}
				</div>
			</ShellSlot>
			{/* Phones: the header's one action here is a new task, not a new thread. */}
			<ShellSlot name="trailing">
				<IconButton
					label="New task"
					variant="secondary"
					shape="round"
					size="lg"
					aria-haspopup="dialog"
					onClick={() => workspace.setNewTaskOpen(true)}
				>
					<PlusIcon />
				</IconButton>
			</ShellSlot>
			<ShellSlot name="subtitle">
				{[
					shown()?.name,
					working().length > 0
						? `${working().length} agent${working().length === 1 ? "" : "s"} working`
						: null,
				]
					.filter(Boolean)
					.join(" · ")}
			</ShellSlot>
			<ShellSlot name="panel">
				<NavLink
					href={viewHref("all")}
					current={owner() === "all"}
					icon={<CheckIcon />}
					label="All tasks"
					trailing={count("all")}
				/>
				<NavLink
					href={viewHref("agents")}
					current={owner() === "agents"}
					icon={<SparklesIcon />}
					label="Given to agents"
					trailing={count("agents")}
				/>
				<NavLink
					href={viewHref("me")}
					current={owner() === "me"}
					icon={<UserIcon />}
					label="Assigned to me"
					trailing={count("me")}
				/>
				<div class="mt-3">
					<NavSection label="Agents now">
						<Show
							when={working().length > 0}
							fallback={<NavNote>No agent is working here.</NavNote>}
						>
							<For each={working()}>
								{(thread) => (
									<NavLink
										href={workspaceHref(`/chat/${thread.project}/${thread.id}`)}
										icon={<AgentLogo id={thread.provider} name={agentName(thread.provider)} />}
										label={agentName(thread.provider)}
										detail={thread.title}
										trailing={<StatusDot status="busy" size="sm" />}
									/>
								)}
							</For>
						</Show>
					</NavSection>
				</div>
				<Show when={owners().length > 0}>
					<div class="mt-3">
						<NavSection label="Who has tasks">
							<For each={owners()}>
								{(lane) => (
									<NavLink
										href={viewHref(lane.id)}
										current={owner() === lane.id}
										icon={<Avatar name={lane.title} size="xs" />}
										label={lane.title}
										trailing={String(lane.tasks.length)}
									/>
								)}
							</For>
						</NavSection>
					</div>
				</Show>
			</ShellSlot>
			<div class="board-content flex min-h-0 flex-1 flex-col px-gutter pt-3 md:pt-4">
				<Show when={shell.desktop()}>
					<IssueToolbar
						slug={slug()}
						query={query()}
						owner={owner()}
						ownerFilters={ownerFilters()}
						activityOpen={activityOpen()}
						view={issueList() ? "list" : view()}
						onLayout={(next) => setSearchParams({ view: next })}
						onQuery={(next) => setSearchParams({ q: next || undefined }, { replace: true })}
						onOwner={(next) => setSearchParams({ owner: next === "all" ? undefined : next })}
						toggleActivity={() => setActivityOpen((value) => !value)}
					/>
				</Show>
				<header class="delivery-page-title delivery-board-heading">
					<h1>Board</h1>
					<Show when={shown()}>
						{(current) => (
							<p>
								{current().tasks.length} {current().tasks.length === 1 ? "task" : "tasks"} in this
								project
							</p>
						)}
					</Show>
					<div class="board-desktop-heading-actions hidden">
						<button
							type="button"
							class="board-activity-toggle focus-ring"
							aria-expanded={activityOpen() ? "true" : "false"}
							aria-controls="board-project-activity"
							disabled={!shown()}
							onClick={() => setActivityOpen((open) => !open)}
						>
							Project activity
						</button>
						{createTask()}
					</div>
				</header>
				<div class="board-desktop-controls hidden">
					<fieldset aria-label="Task layout" class="board-layout-choices">
						<For each={BOARD_VIEWS}>
							{(option) => (
								<button
									type="button"
									class="focus-ring"
									aria-pressed={view() === option.value ? "true" : "false"}
									onClick={() =>
										setSearchParams({ view: option.value === "status" ? undefined : option.value })
									}
								>
									{option.label}
								</button>
							)}
						</For>
					</fieldset>
					<div class="board-desktop-filters">
						<Select<string>
							label="Filter by owner"
							look="chip"
							width="md:w-60"
							value={owner()}
							onChange={(next) => setSearchParams({ owner: next === "all" ? undefined : next })}
							groups={[{ label: "Show tasks", options: ownerFilters() }]}
						/>
						<SearchInput
							aria-label="Filter tasks"
							type="search"
							icon={<SearchIcon />}
							placeholder="Filter tasks…"
							value={query()}
							onInput={(event) =>
								setSearchParams({ q: event.currentTarget.value || undefined }, { replace: true })
							}
							class="board-desktop-search"
						/>
					</div>
				</div>
				<div class="board-toolbar mb-3 flex shrink-0 items-center gap-2 lg:hidden">
					<SearchInput
						icon={<SearchIcon />}
						type="search"
						enterkeyhint="search"
						aria-label="Search tasks"
						placeholder="Search tasks"
						value={query()}
						onInput={(event) =>
							setSearchParams({ q: event.currentTarget.value || undefined }, { replace: true })
						}
						class="board-search min-w-0 flex-1"
					/>
					<Menu
						label="Board options"
						title="Board options"
						trigger={
							<FilterIcon
								class={owner() !== "all" || view() !== "status" ? "text-link" : undefined}
							/>
						}
						triggerClass="phone-tool board-options"
						placement="bottom-end"
						groups={[
							{
								label: "View",
								items: BOARD_VIEWS.map((option) => ({
									id: `view:${option.value}`,
									label: option.label,
									trailing: currentChoice(option.value === view()),
								})),
							},
							{
								label: "Show tasks",
								items: [
									{ value: "all", label: "All tasks" },
									{ value: "agents", label: "Given to agents" },
									{ value: "me", label: "Assigned to me" },
									...ownerOptions(shown()?.tasks ?? []).filter((option) => option.value !== "all"),
								].map((option) => ({
									id: `owner:${option.value}`,
									label: option.label,
									trailing: currentChoice(option.value === owner()),
								})),
							},
							{
								label: "Project",
								items: [
									{
										id: "activity",
										label: activityOpen() ? "Close project activity" : "Project activity",
									},
								],
							},
						]}
						onSelect={(next) => {
							if (next === "activity") setActivityOpen(!activityOpen());
							else if (next === "view:status" || next === "view:list" || next === "view:owner")
								setSearchParams({ view: next === "view:status" ? undefined : next.slice(5) });
							else if (next.startsWith("owner:"))
								setSearchParams({ owner: next === "owner:all" ? undefined : next.slice(6) });
						}}
					/>
				</div>
				<Loading fallback={<ScreenState kind="loading" title="Loading board tasks" />}>
					<Errored fallback={(error, reset) => <BoardError error={error()} onRetry={reset} />}>
						<Board
							issueList={issueList()}
							readOnly={shell.desktop() && !canEdit()}
							view={view()}
							lane={typeof searchParams.lane === "string" ? searchParams.lane : ""}
							onLane={(lane) => setSearchParams({ lane }, { replace: true })}
							owner={owner()}
							query={query()}
							me={me()}
							onTasks={(tasks) =>
								setKnown({ slug: slug(), name: workspace.activeProject()?.name ?? "", tasks })
							}
							activityOpen={activityOpen()}
							onCloseActivity={() => setActivityOpen(false)}
							onOwner={(next) => setSearchParams({ owner: next === "all" ? undefined : next })}
							working={working().map((thread) => ({
								provider: thread.provider,
								name: agentName(thread.provider),
								title: thread.title,
							}))}
							waiting={waiting().map((item) => ({
								title: item.title,
								body: item.body,
								url: item.url,
							}))}
							onClearFilters={() => setSearchParams({ q: undefined, owner: undefined })}
						/>
					</Errored>
				</Loading>
			</div>
		</div>
	);
}

type Working = { provider: string; name: string; title: string };
type Waiting = { title: string; body: string; url: string };

function Board(props: {
	issueList: boolean;
	readOnly: boolean;
	view: BoardView;
	lane: string;
	onLane: (lane: string) => void;
	owner: string;
	query: string;
	me: string | null;
	onTasks: (tasks: Task[]) => void;
	activityOpen: boolean;
	onCloseActivity: () => void;
	onOwner: (owner: string) => void;
	working: Working[];
	waiting: Waiting[];
	onClearFilters: () => void;
}): JSX.Element {
	const workspace = useWorkspace();
	const shell = useShell();
	createEffect(workspace.tasks, (tasks) => {
		untrack(() => props.onTasks(tasks));
	});
	const phoneOwner = () =>
		props.owner === "agents"
			? "Given to agents"
			: props.owner === "me"
				? "Assigned to me"
				: (ownerOptions(workspace.tasks()).find((item) => item.value === props.owner)?.label ??
					props.owner.replace(/^(human|agent):/, ""));
	const filteredTasks = createMemo(() =>
		filterTasks(workspace.tasks(), { query: props.query, owner: props.owner, me: props.me }),
	);
	// One column per status the board shows: its shown statuses, and a hidden one while it has a
	// task (decided on every task, so a filter never makes a column come and go).
	const states = createMemo<WorkflowState[]>(() =>
		boardStates(workspace.workflow(), workspace.tasks()),
	);
	const statusLanes = createMemo<BoardLane[]>(() =>
		states().map((state) => ({
			id: state.key,
			title: state.name,
			short: state.name,
			icon: () => <StatusIcon status={state.key} category={state.category} />,
			tasks: filteredTasks().filter((task) => task.status === state.key),
			status: state,
		})),
	);
	const ownerLanes = createMemo<BoardLane[]>(() =>
		groupByOwner(filteredTasks()).map((lane) => ({
			id: lane.id,
			title: lane.title,
			short: lane.title,
			icon: () =>
				lane.id === "unassigned" ? (
					<NobodyMark size="xs" />
				) : (
					<Avatar name={lane.title} size="xs" />
				),
			tasks: lane.tasks,
		})),
	);
	const lanes = createMemo(() => (props.view === "owner" ? ownerLanes() : statusLanes()));
	const [statusDialog, setStatusDialog] = createSignal<{ editing: WorkflowState | null } | null>(
		null,
	);
	const categoryOf = (task: Task) => stateOf(workspace.workflow(), task.status).category;
	const isFiltered = createMemo(() => props.query.trim().length > 0 || props.owner !== "all");
	const filteredEmpty = createMemo(() => isFiltered() && filteredTasks().length === 0);
	// A phone shows a single column at a time. A match in Review must not leave
	// search showing an empty Backlog; desktop keeps all its drop targets.
	const phoneLanes = createMemo(() =>
		isFiltered() ? lanes().filter((lane) => lane.tasks.length > 0) : lanes(),
	);
	const [selectedLane, setSelectedLane] = createSignal("");
	const activeLane = createMemo(() => {
		const selected = props.lane || selectedLane();
		const currentLanes = phoneLanes();
		return currentLanes.some((lane) => lane.id === selected)
			? selected
			: (currentLanes[0]?.id ?? "");
	});

	// The strip's numbers: in review now, and what was finished this week against the last.
	const inReview = createMemo(() =>
		workspace.tasks().filter((task) => categoryOf(task) === "review"),
	);
	const week = createMemo(() =>
		doneByDay(workspace.tasks(), new Date(), 14, (task) => categoryOf(task) === "done"),
	);
	const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
	const barsLabel = () =>
		week()
			.slice(7)
			.map((n, index) => {
				const day = new Date();
				day.setDate(day.getDate() - (6 - index));
				return `${DAY.format(day)} ${n}`;
			})
			.join(", ");
	const thisWeek = () =>
		week()
			.slice(7)
			.reduce((sum, n) => sum + n, 0);
	const lastWeek = () =>
		week()
			.slice(0, 7)
			.reduce((sum, n) => sum + n, 0);

	// An explicit stage is part of the task URL. Ignore the desktop strip's
	// multiple simultaneous intersections, and put a returning phone back at that stage.
	const phone = typeof matchMedia === "function" ? matchMedia("(width < 48rem)") : undefined;
	// A saved URL owns the lane on arrival. IntersectionObserver also fires on mount,
	// before lazy content settles; those notifications are not a user swipe.
	let acceptsObservedLane = false;
	function beginLaneGesture(): void {
		acceptsObservedLane = true;
		heading = null;
		clearTimeout(headingTimer);
	}
	let heading: string | null = null;
	let headingTimer: ReturnType<typeof setTimeout> | undefined;
	let paint = 0;
	function placeLane(lane: string): void {
		if (!lane || !phone?.matches) return;
		heading = lane;
		clearTimeout(headingTimer);
		headingTimer = setTimeout(() => {
			heading = null;
		}, 500);
		const target = document.getElementById(boardLaneId(lane));
		const strip = target?.parentElement;
		if (!target || !strip) return;
		const style = getComputedStyle(strip);
		const box = target.getBoundingClientRect();
		const frame = strip.getBoundingClientRect();
		const delta =
			style.direction === "rtl"
				? box.right - frame.right + parseFloat(style.paddingRight)
				: box.left - frame.left - parseFloat(style.paddingLeft);
		// Absolute scrolling targets the selected lane. Relative scrollBy is a
		// directional scroll: snap-stop: always can stop it at the very next
		// column even when a link or tab requests one three columns away.
		strip.scrollTo?.({ left: strip.scrollLeft + delta, behavior: "instant" });
	}
	function restoreLane() {
		cancelAnimationFrame(paint);
		paint = requestAnimationFrame(() => placeLane(activeLane()));
	}
	onSettled(() => {
		if (phone?.matches) restoreLane();
		phone?.addEventListener?.("change", restoreLane);
		return () => {
			clearTimeout(headingTimer);
			cancelAnimationFrame(paint);
			phone?.removeEventListener?.("change", restoreLane);
		};
	});
	createEffect(
		() =>
			[
				props.lane,
				phoneLanes()
					.map((lane) => lane.id)
					.join("|"),
			] as const,
		() => {
			if (phone?.matches) restoreLane();
		},
	);
	function selectLane(lane: string): void {
		if (!phone?.matches) return;
		acceptsObservedLane = false;
		setSelectedLane(lane);
		if (props.lane !== lane) props.onLane(lane);
		placeLane(lane);
	}
	function laneInView(lane: string): void {
		if (!acceptsObservedLane || !phone?.matches || !phoneLanes().some((item) => item.id === lane))
			return;
		if (heading) {
			if (lane === heading) heading = null;
			return;
		}
		if (lane === activeLane()) return;
		setSelectedLane(lane);
		props.onLane(lane);
	}

	return (
		<Show when={workspace.activeProject()} fallback={<ProjectNotFound />}>
			<div class="-mt-1 mb-2">
				<LoadingBar active={isPending(() => workspace.tasks())} />
			</div>
			<div
				id="board-project-activity"
				class={["board-project-activity", { hidden: !props.activityOpen }]}
			>
				<div class="flex items-center justify-between lg:hidden">
					<Text as="h2" size="body" weight="medium">
						Project activity
					</Text>
					<button
						type="button"
						class="board-quiet-button focus-ring"
						onClick={props.onCloseActivity}
					>
						Close
					</button>
				</div>
				<BoardStats>
					<BoardStat
						mark={
							<Show
								when={props.working.length > 0}
								fallback={
									<ToneTile tone="neutral">
										<SparklesIcon />
									</ToneTile>
								}
							>
								<span class="flex items-center gap-1">
									<For each={[...new Set(props.working.map((item) => item.provider))].slice(0, 3)}>
										{(provider) => (
											<AgentLogo
												id={provider}
												name={
													props.working.find((item) => item.provider === provider)?.name ?? provider
												}
											/>
										)}
									</For>
								</span>
							</Show>
						}
						title={
							props.working.length === 0
								? "No agent working"
								: `${props.working.length} agent${props.working.length === 1 ? "" : "s"} working`
						}
						detail={
							props.working.map((item) => item.title).join(" · ") ||
							"Start a thread to hand work over"
						}
					/>
					<BoardStat
						mark={
							<ToneTile tone="warning">
								<ChatIcon />
							</ToneTile>
						}
						title={
							props.waiting.length === 0
								? "Nothing waiting on you"
								: `${props.waiting.length} approval${props.waiting.length === 1 ? "" : "s"} waiting`
						}
						detail={
							props.waiting[0]
								? `${props.waiting[0].title} · ${props.waiting[0].body}`
								: "Agents ask here when they need you"
						}
						href={props.waiting[0] ? workspaceHref(props.waiting[0].url) : undefined}
					/>
					<BoardStat
						mark={
							<ToneTile tone="violet">
								<PullRequestIcon />
							</ToneTile>
						}
						title={
							inReview().length === 0 ? "Nothing to review" : `${inReview().length} ready to review`
						}
						detail={
							inReview()
								.slice(0, 3)
								.map((task) => task.key)
								.join(", ") || "Tasks in review show here"
						}
					/>
					<BoardStat
						mark={
							<MiniBars
								values={week().slice(7)}
								label={`Done tasks touched each day: ${barsLabel()}`}
							/>
						}
						title={`${thisWeek()} done in the last 7 days`}
						detail={
							thisWeek() === lastWeek()
								? "As many as the 7 days before"
								: `${Math.abs(thisWeek() - lastWeek())} ${thisWeek() > lastWeek() ? "more" : "fewer"} than the 7 days before`
						}
					/>
				</BoardStats>
			</div>
			{/* Phones: what waits on you, in a line with a way to answer. */}
			<Show when={props.waiting[0]}>
				{(first) => (
					<div class="mb-2 md:hidden">
						<InfoStrip
							trailing={
								<a href={workspaceHref(first().url)} class={button({ size: "sm" })}>
									Answer
								</a>
							}
						>
							Waiting on you: {first().title}
						</InfoStrip>
					</div>
				)}
			</Show>

			<Show when={props.owner !== "all" || props.view !== "status"}>
				<div
					class="board-filter-context flex flex-wrap items-center gap-x-3"
					aria-label="Active board settings"
				>
					<Show when={props.view !== "status"}>
						<span>{BOARD_VIEWS.find((item) => item.value === props.view)?.label} view</span>
					</Show>
					<Show when={props.owner !== "all"}>
						<button
							type="button"
							class="focus-ring"
							aria-label={`Clear owner filter: ${phoneOwner()}`}
							onClick={() => props.onOwner("all")}
						>
							<span>{phoneOwner()}</span>
							<CloseIcon class="size-3.5 shrink-0" />
						</button>
					</Show>
				</div>
			</Show>
			<Show
				when={!filteredEmpty()}
				fallback={
					<ScreenState
						kind="empty"
						title="No tasks match these filters"
						description="Try a different search or clear your filters."
						action={
							<>
								<LinkButton tone="accent" onClick={() => props.onClearFilters()}>
									Clear filters
								</LinkButton>
								{/* No status groups (and no group Add) remain under an empty filter. */}
								<Show when={shell.desktop() && !props.readOnly}>
									<Button
										size="sm"
										class="ms-3"
										icon={<PlusIcon />}
										aria-haspopup="dialog"
										aria-keyshortcuts="C"
										onClick={() => workspace.openNewTask()}
									>
										New task
									</Button>
								</Show>
							</>
						}
					/>
				}
			>
				<Show
					when={!props.issueList}
					fallback={
						<IssueQueue states={states()} tasks={filteredTasks()} filtered={isFiltered()} />
					}
				>
					<Show
						when={props.view !== "list"}
						fallback={
							<TaskList states={states()} tasks={filteredTasks()} filtered={isFiltered()} />
						}
					>
						<Show when={props.view === "owner" && ownerLanes().length === 0}>
							<ScreenState
								kind="empty"
								title="No tasks to group yet"
								description="Add a task to start this board."
								action={
									props.readOnly ? undefined : (
										<Button onClick={() => workspace.openNewTask()}>New task</Button>
									)
								}
							/>
						</Show>
						<StageTabs
							lanes={phoneLanes()}
							active={activeLane()}
							onSelect={selectLane}
							onAdd={
								!props.readOnly && props.view === "status"
									? () => setStatusDialog({ editing: null })
									: undefined
							}
						/>
						<BoardLanes
							lanes={lanes()}
							readOnly={props.readOnly}
							hideEmptyOnPhone={isFiltered()}
							onActiveChange={laneInView}
							onGesture={beginLaneGesture}
							onAddStatus={props.readOnly ? undefined : () => setStatusDialog({ editing: null })}
							onRenameStatus={
								props.readOnly ? undefined : (state) => setStatusDialog({ editing: state })
							}
						/>
					</Show>
				</Show>
				<Show when={statusDialog()}>
					{(dialog) => (
						<StatusDialog open editing={dialog().editing} onClose={() => setStatusDialog(null)} />
					)}
				</Show>
			</Show>
		</Show>
	);
}

function BoardError(props: { error: unknown; onRetry: () => void }): JSX.Element {
	return (
		<ScreenState
			kind="error"
			title="The board could not load"
			description={
				props.error instanceof Error ? props.error.message : "The project could not be reached."
			}
			action={
				<Button size="sm" onClick={props.onRetry}>
					Try again
				</Button>
			}
		/>
	);
}

function ProjectNotFound(): JSX.Element {
	return (
		<EmptyState
			title="Project not found"
			description="It may have been renamed or archived."
			action={
				<a href={workspaceHref("/board")} class={button({ size: "sm" })}>
					Open your first project
				</a>
			}
		/>
	);
}

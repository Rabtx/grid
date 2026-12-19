import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { useAuth } from "@/modules/auth";
import {
	Alert,
	BoardColumn,
	button,
	DoneRow,
	IconButton,
	iconButton,
	InlineAdd,
	LaneStrip,
	LinkButton,
	Menu,
	type MenuGroup,
	MoreIcon,
	notify,
	PlusIcon,
	Text,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";

import { type NewTaskDefaults, useWorkspace } from "../context/workspace-context";
import { ownerKey } from "../lib/board";
import { applyMove, nextPosition } from "../lib/move-task";
import { isBuiltIn, moveState, removeState, setHidden } from "../lib/workflow";
import { projectsService } from "../services/projects.service";
import type { Task, TaskStatus, WorkflowState } from "../types/project.types";

import { OwnerMark, TaskCard } from "./task-card";

export type BoardLane = {
	id: string;
	title: string;
	/** Its name in the phone tabs: "Doing" for In progress. */
	short: string;
	/** Drawn fresh for each place that shows it: one DOM node can only sit in one place. */
	icon: () => JSX.Element;
	tasks: Task[];
	/** A status lane's status (the board by status); an owner lane has none. */
	status?: WorkflowState;
};

/** How long a failed move stays on screen before it clears itself. */
const MOVE_ERROR_MS = 6000;

/** One shared empty list, so an empty lane keeps the same value between reads. */
const NO_TASKS: Task[] = [];

/** A move on its way to the API; `landed` once the write succeeded and the board is re-reading. */
type PendingMove = { number: number; status: TaskStatus; landed?: boolean };

export function boardLaneId(id: string): string {
	return `lane-${encodeURIComponent(id)}`;
}

/**
 * The board's lanes. Stages are also drop targets, so a task can be dragged from one to another
 * where the pointer allows it; everywhere else the card's own menu moves it. Both paths go
 * through the same optimistic move.
 */
export function BoardLanes(props: {
	lanes: BoardLane[];
	readOnly?: boolean;
	hideEmptyOnPhone?: boolean;
	hiddenDetails?: readonly ("id" | "assignee" | "project")[];
	onActiveChange: (laneId: string) => void;
	onGesture: () => void;
	/** Ask for a new status (the "Add status" column) or a new name for one. */
	onAddStatus?: () => void;
	onRenameStatus?: (state: WorkflowState) => void;
}): JSX.Element {
	const workspace = useWorkspace();
	const auth = useAuth();
	const location = useLocation();
	// Read once, in one place: a fine pointer drags, everything else uses the card's menu.
	const canDrag = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;
	// Moves that are on their way to the API, laid over the workspace tasks so the board answers
	// at once. One entry per task: a second move replaces the first before either lands.
	const [pending, setPending] = createSignal<PendingMove[]>([]);
	const [moveError, setMoveError] = createSignal<string | null>(null);
	const [dragging, setDragging] = createSignal<number | null>(null);
	const [dropTarget, setDropTarget] = createSignal<string | null>(null);
	let errorTimer: ReturnType<typeof setTimeout> | undefined;
	let scroller: HTMLElement | undefined;
	let observer: IntersectionObserver | undefined;

	function clearMoveError(): void {
		if (errorTimer !== undefined) {
			clearTimeout(errorTimer);
			errorTimer = undefined;
		}
		setMoveError(null);
	}

	function showMoveError(message: string): void {
		clearMoveError();
		setMoveError(message);
		errorTimer = setTimeout(() => {
			errorTimer = undefined;
			setMoveError(null);
		}, MOVE_ERROR_MS);
	}

	// Every task the lanes currently show, whatever the view and filters are.
	const shownTasks = createMemo(() => props.lanes.flatMap((lane) => lane.tasks));

	const movedTasks = createMemo(() =>
		pending().reduce((tasks, move) => applyMove(tasks, move.number, move.status), shownTasks()),
	);

	// Re-bucket the overlay into the lane each task belongs to: a stage lane by status, an owner
	// lane by owner, which a status change never alters. The lanes themselves keep their identity,
	// so only the task lists inside them change.
	const overlaidByLane = createMemo(() => {
		if (pending().length === 0) {
			return new Map(props.lanes.map((lane) => [lane.id, lane.tasks]));
		}
		const byStatus = props.lanes.some((lane) => lane.status);
		const buckets = new Map<string, Task[]>();
		for (const task of movedTasks()) {
			const key = byStatus ? task.status : ownerKey(task);
			const bucket = buckets.get(key);
			if (bucket) bucket.push(task);
			else buckets.set(key, [task]);
		}
		return buckets;
	});

	async function move(task: Task, status: TaskStatus): Promise<void> {
		if (props.readOnly) return;
		if (task.status === status) return;
		const token = auth.token();
		const slug = workspace.activeSlug();
		if (!token || !slug) return;

		// Appended after whatever is already in the stage, counted with the moves in flight.
		// Position against every task, not just those visible under the current filters.
		const allTasks = pending().reduce(
			(tasks, move) => applyMove(tasks, move.number, move.status),
			workspace.tasks(),
		);
		const position = nextPosition(allTasks, status);
		setPending((moves) => [
			...moves.filter((move) => move.number !== task.number),
			{ number: task.number, status },
		]);
		clearMoveError();
		try {
			await projectsService.updateTask(token, slug, task.number, { status, position });
			// Keep the card where it was dropped until the re-read tasks arrive, so it never
			// jumps back to its old lane in between.
			setPending((moves) =>
				moves.map((move) => (move.number === task.number ? { ...move, landed: true } : move)),
			);
			workspace.refreshTasks();
		} catch (cause) {
			setPending((moves) => moves.filter((move) => move.number !== task.number));
			showMoveError(
				`Couldn't move ${task.key}: ${cause instanceof Error ? cause.message : "the move was rejected"}`,
			);
		}
	}

	function laneStatus(id: string): TaskStatus | null {
		return props.lanes.find((lane) => lane.id === id)?.status?.key ?? null;
	}
	const isDoneLane = (lane: BoardLane) => lane.status?.category === "done";

	/** A status column's own menu: rename, move, hide, or delete one the project added. */
	const statusMenu = (state: WorkflowState): MenuGroup[] => [
		{
			items: [
				{ id: "rename", label: "Rename" },
				{ id: "left", label: "Move left" },
				{ id: "right", label: "Move right" },
				{ id: "hide", label: "Hide column" },
			],
		},
		...(isBuiltIn(state.key)
			? []
			: [{ items: [{ id: "delete", label: "Delete status", danger: true }] }]),
	];
	async function onStatusMenu(state: WorkflowState, id: string): Promise<void> {
		if (id === "rename") {
			props.onRenameStatus?.(state);
			return;
		}
		const flow = workspace.workflow();
		const next =
			id === "left"
				? moveState(flow, state.key, -1)
				: id === "right"
					? moveState(flow, state.key, 1)
					: id === "hide"
						? setHidden(flow, state.key, true)
						: removeState(flow, state.key);
		try {
			await workspace.saveWorkflow(next);
			if (id === "hide")
				notify({
					title: `${state.name} is hidden`,
					action: { label: "Undo", run: () => void workspace.saveWorkflow(flow) },
				});
			if (id === "delete") notify({ title: `Deleted ${state.name}; its tasks are in Backlog` });
		} catch (cause) {
			notify({
				title: cause instanceof Error ? cause.message : "The board did not take that",
				tone: "danger",
			});
		}
	}
	// Done shows its newest few; the rest wait behind "Show more".
	const [showAllDone, setShowAllDone] = createSignal(false);
	const DONE_SHOWN = 5;
	// A new project, view or filter starts folded again.
	createEffect(
		() => `${workspace.activeSlug()}|${props.lanes.map((lane) => lane.id).join(",")}`,
		() => {
			setShowAllDone(false);
		},
	);
	/** Done, newest first: what was just finished is what you look for. */
	const newestFirst = (tasks: Task[]) =>
		[...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

	function endDrag(): void {
		setDragging(null);
		setDropTarget(null);
	}

	function observeCurrentLanes(): void {
		if (!scroller || !observer) return;
		observer.disconnect();
		for (const lane of scroller.querySelectorAll<HTMLElement>("[data-lane]")) {
			observer.observe(lane);
		}
	}

	onSettled(() => {
		observer = new IntersectionObserver(
			(entries) => {
				// Falling below the threshold still reports isIntersecting. Only a
				// mostly visible lane should replace the current URL selection.
				const visible = entries.find(
					(entry) => entry.isIntersecting && entry.intersectionRatio >= 0.6,
				);
				const lane = visible?.target.getAttribute("data-lane");
				if (lane) props.onActiveChange(lane);
			},
			{ root: scroller, threshold: 0.6 },
		);
		observeCurrentLanes();
		return () => {
			observer?.disconnect();
			observer = undefined;
			clearMoveError();
		};
	});

	createEffect(() => props.lanes.map((lane) => lane.id).join("|"), observeCurrentLanes);

	// Fresh tasks from the API already carry every landed move, so those overlays can go.
	createEffect(workspace.tasks, () => {
		setPending((moves) =>
			moves.some((move) => move.landed) ? moves.filter((move) => !move.landed) : moves,
		);
	});

	return (
		<>
			<Show when={moveError()}>
				{(message) => (
					<div class="mb-2 shrink-0">
						<Alert tone="danger" title={message()} onDismiss={clearMoveError} />
					</div>
				)}
			</Show>
			<LaneStrip
				onGesture={props.onGesture}
				ref={(el) => {
					scroller = el;
				}}
			>
				<For each={props.lanes} keyed={false}>
					{(lane) => {
						// This lane's tasks, with the moves that are still in flight laid over them.
						const laneTasks = () => overlaidByLane().get(lane().id) ?? NO_TASKS;
						return (
							<BoardColumn
								id={boardLaneId(lane().id)}
								laneKey={lane().id}
								title={lane().title}
								icon={lane().icon()}
								count={laneTasks().length}
								hideOnPhone={props.hideEmptyOnPhone && laneTasks().length === 0}
								highlight={dropTarget() === lane().id}
								// The lane header also carries its add and status actions on touch.
								action={
									<Show when={!props.readOnly}>
										<IconButton
											size="xs"
											label={`Add a task to ${lane().title}`}
											onClick={() => workspace.openNewTask(laneDefaults(lane()))}
										>
											<PlusIcon size="sm" />
										</IconButton>
										<Show when={lane().status}>
											{(state) => (
												<Menu
													label={`${state().name} options`}
													trigger={<MoreIcon size="sm" />}
													triggerClass={iconButton({ size: "xs" })}
													placement="bottom-end"
													groups={statusMenu(state())}
													onSelect={(id) => void onStatusMenu(state(), id)}
												/>
											)}
										</Show>
									</Show>
								}
								bottom={
									<>
										<Show when={isDoneLane(lane()) && laneTasks().length > DONE_SHOWN}>
											<LinkButton
												onClick={() => setShowAllDone((open) => !open)}
												class="self-start px-2 py-1"
											>
												{showAllDone()
													? "Show less"
													: `Show ${laneTasks().length - DONE_SHOWN} more`}
											</LinkButton>
										</Show>
										{/* Typing a title at a status's foot adds it there (Figma "Add a task"). */}
										<Show
											when={
												!props.readOnly && lane().status && !isDoneLane(lane())
													? lane().status
													: null
											}
										>
											{(state) => <QuickAdd status={state().key} />}
										</Show>
									</>
								}
								onDragOver={(event) => {
									// Only a stage lane can receive the task, and only mid-drag.
									const status = laneStatus(lane().id);
									if (props.readOnly || !canDrag || status === null || dragging() === null) return;
									event.preventDefault();
									if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
									setDropTarget(lane().id);
								}}
								onDragLeave={(event) => {
									const next = event.relatedTarget as Node | null;
									if (next && (event.currentTarget as HTMLElement).contains(next)) return;
									if (dropTarget() === lane().id) setDropTarget(null);
								}}
								onDrop={(event) => {
									const status = laneStatus(lane().id);
									event.preventDefault();
									const number = dragging();
									const task = movedTasks().find((item) => item.number === number);
									endDrag();
									// Dropped back in its own column: it stays as it is.
									if (status === null || !task || task.status === status) return;
									void move(task, status);
								}}
							>
								<Show
									when={laneTasks().length > 0}
									fallback={
										<Text size="caption" tone="faint" class="px-2 py-2">
											No tasks
										</Text>
									}
								>
									<Show
										when={isDoneLane(lane())}
										fallback={
											<For each={laneTasks()}>
												{(task) => (
													<TaskCard
														task={task}
														canDrag={canDrag && !props.readOnly}
														readOnly={props.readOnly}
														hiddenDetails={props.hiddenDetails}
														dragging={dragging() === task.number}
														onDragStart={() => setDragging(task.number)}
														onDragEnd={endDrag}
														onMove={(status) => void move(task, status)}
													/>
												)}
											</For>
										}
									>
										<For
											each={
												showAllDone()
													? newestFirst(laneTasks())
													: newestFirst(laneTasks()).slice(0, DONE_SHOWN)
											}
										>
											{(task) => (
												<DoneRow
													title={task.title}
													current={workspace.activeTaskNumber() === task.number}
													label={`${task.key} ${task.title}, done${task.owner?.name ? `, ${task.owner.name}` : ""}`}
													href={workspaceHref(
														`/board/${workspace.activeSlug()}/tasks/${task.number}${location.search}`,
													)}
													owner={
														props.hiddenDetails?.includes("assignee") ? undefined : (
															<OwnerMark task={task} />
														)
													}
												/>
											)}
										</For>
									</Show>
								</Show>
							</BoardColumn>
						);
					}}
				</For>
				{/* The board's last column: a new status, from desktop. Phones add one from the tabs. */}
				<Show when={props.onAddStatus && props.lanes.some((lane) => lane.status)}>
					<div class="hidden w-56 shrink-0 md:block">
						<button
							type="button"
							class={button({ variant: "ghost", class: "w-full justify-start text-fg-muted" })}
							onClick={() => props.onAddStatus?.()}
						>
							<PlusIcon size="sm" />
							Add status
						</button>
					</div>
				</Show>
			</LaneStrip>
		</>
	);
}

/** What a task added from a lane starts with: the lane's status, or its owner. */
function laneDefaults(lane: BoardLane): NewTaskDefaults {
	if (lane.status) return { status: lane.status.key };
	if (lane.id === "unassigned") return {};
	const [kind, ...name] = lane.id.split(":");
	return kind === "human" || kind === "agent"
		? { ownerKind: kind, ownerName: name.join(":") || null }
		: {};
}

/**
 * Type a title at the top of a lane and press Enter: the task is added to that stage and the
 * field stays ready for the next. Escape (or leaving it empty) closes it.
 */
function QuickAdd(props: { status: TaskStatus }): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();

	return (
		<InlineAdd
			label="Add task"
			icon={<PlusIcon size="sm" />}
			onAdd={async (title) => {
				const token = auth.token();
				const slug = workspace.activeSlug();
				if (!token || !slug) return;
				const task = await projectsService.createTask(token, slug, { title, status: props.status });
				workspace.refreshTasks();
				notify({
					title: `Added ${task.key}`,
					action: { label: "Open", run: () => workspace.openTask(task.number) },
				});
			}}
		/>
	);
}

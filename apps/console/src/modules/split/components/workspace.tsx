import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";

import type { ChangedFile } from "@/modules/chat/lib/thread-facts";
import type { FileDiff } from "@/modules/chat/types/chat.types";
import {
	ChatIcon,
	CodeIcon,
	BrowserIcon,
	GlobeIcon,
	CloseIcon,
	IconButton,
	MaximizeIcon,
	MinimizeIcon,
	PlusIcon,
	SPLIT_TAB_TYPE,
	SplitDropTarget,
	SplitHandle,
	SplitShare,
	type SplitTab,
	SplitDownIcon,
	SplitTabs,
	TerminalIcon,
} from "@/kit";

import {
	activate,
	clampStack,
	closePane,
	closeTab,
	moveToOtherPane,
	openTab,
	type Pane,
	type PaneTab,
	paneOf,
	setMode,
	STACK,
	tabId,
	toggleZoom,
} from "../lib/layout";
import { baseName } from "../lib/paths";
import { splitChooser } from "../stores/chooser";
import { layoutsStore } from "../stores/layouts";
import type { ThreadPlace } from "../stores/thread-terminals";

import "./workspace-phone.css";
import { FilePane } from "./file-pane";
import { BrowserPane } from "./browser-pane";
import { PreviewPane } from "./preview-pane";
import { TerminalPane } from "./terminal-pane";

export type WorkspaceProps = {
	place: ThreadPlace;
	project: string;
	/** The project's folder on its machine. */
	folder: string | undefined;
	/** The files the agent has changed in this thread. */
	files: readonly ChangedFile[];
	diffsFor: (path: string) => FileDiff[];
	/** Diff requested by the header, current file by the inspector. */
	requestedFileView?: { path: string; view: "file" | "changes" };
	/** One pane only, whatever the layout says: the phone's docked card. */
	single?: boolean;
	/** Draws a side chat's tab: the chat module's conversation, which this module cannot import. */
	renderChat?: (id: string) => JSX.Element;
	/** Starts a side chat beside the thread (the chooser's Side chat); the chat module owns it. */
	onSideChat?: () => void;
};

type PaneActions = {
	activate: (id: string) => void;
	close: (id: string) => void;
	open: (tab: PaneTab) => void;
	move: (id: string) => void;
	/** Shut the whole pane (the last one shuts the split). */
	closePane: () => void;
};

function describe(tab: PaneTab): SplitTab {
	if (tab.kind === "terminal") return { id: "terminal", label: "Terminal", icon: <TerminalIcon /> };
	if (tab.kind === "preview") return { id: "preview", label: "Preview", icon: <GlobeIcon /> };
	if (tab.kind === "browser")
		return { id: "browser", label: "Browser", icon: <BrowserIcon />, closable: true };
	if (tab.kind === "chat")
		return { id: tabId(tab), label: tab.title, icon: <ChatIcon />, closable: true };
	return { id: tabId(tab), label: baseName(tab.path), icon: <CodeIcon />, closable: true };
}

/**
 * The thread's workspace: one pane in Split, two stacked in Three. Each pane's tabs stay mounted
 * once opened, so a terminal keeps its connection and a preview its page while other tabs show.
 */
export function Workspace(
	props: WorkspaceProps & { phoneChoice?: { id: string | null } },
): JSX.Element {
	const thread = () => props.place.thread;
	const layout = () => layoutsStore.of(thread());
	// A phone shows one pane holding every tab. Which one it shows is its own choice, so using the
	// phone never rearranges the desktop's layout.
	const [phoneActive, setPhoneActive] = createSignal<string | null>(null);
	// Picking a tool via + should reveal it even after manually switching mobile tabs;
	// only the phone's selection changes, never the desktop arrangement.
	createEffect(
		() => props.phoneChoice,
		(choice) => {
			if (choice) setPhoneActive(choice.id);
		},
	);
	const merged = createMemo((): Pane => {
		const tabs = layout().panes.flatMap((pane) => pane.tabs);
		const wanted = phoneActive();
		const active =
			wanted && tabs.some((tab) => tabId(tab) === wanted) ? wanted : layout().panes[0].active;
		return { tabs, active };
	});
	const panes = createMemo(() => (props.single ? [merged()] : layout().panes));
	const [dragging, setDragging] = createSignal<{ pane: number; id: string } | null>(null);
	let column: HTMLDivElement | undefined;

	const change = (fn: Parameters<typeof layoutsStore.update>[1]) =>
		layoutsStore.update(thread(), fn);

	/** What a pane's tabs and menu do: on a phone, on the merged pane; otherwise on pane `index`. */
	function actionsFor(index: number): PaneActions {
		if (props.single)
			return {
				activate: setPhoneActive,
				close: (id) => change((current) => closeTab(current, paneOf(current, id), id)),
				open: (tab) => {
					change((current) => openTab(current, tab, 0));
					setPhoneActive(tabId(tab));
				},
				move: () => {},
				closePane: () => change((current) => setMode(current, "focus")),
			};
		return {
			activate: (id) => change((current) => activate(current, index, id)),
			close: (id) => change((current) => closeTab(current, index, id)),
			open: (tab) => change((current) => openTab(current, tab, index)),
			move: (id) => change((current) => moveToOtherPane(current, index, id)),
			closePane: () => change((current) => closePane(current, index)),
		};
	}

	function drop(target: number, event: DragEvent): void {
		event.preventDefault();
		setDragging(null);
		const raw = event.dataTransfer?.getData(SPLIT_TAB_TYPE);
		if (!raw) return;
		try {
			const { pane, id } = JSON.parse(raw) as { pane: number; id: string };
			if (typeof pane !== "number" || typeof id !== "string") return;
			// Dropped where it already is with nowhere else to go: nothing to do.
			if (pane === target && layout().panes.length > 1) return;
			change((current) => moveToOtherPane(current, pane, id));
		} catch {
			// Not a tab from this workspace.
		}
	}

	// The divider between the two panes of Three: dragged, or moved with the arrow keys.
	function dragStack(event: PointerEvent): void {
		if (!column) return;
		const box = column.getBoundingClientRect();
		const handle = event.currentTarget as HTMLElement;
		handle.setPointerCapture(event.pointerId);
		const move = (next: PointerEvent) =>
			layoutsStore.preview(thread(), (current) => ({
				...current,
				stack: clampStack((next.clientY - box.top) / box.height),
			}));
		const end = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			layoutsStore.save(thread());
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	}

	return (
		<div
			ref={(el) => {
				column = el;
			}}
			class="flex min-h-0 min-w-0 flex-1 flex-col gap-2"
		>
			{/* By position, not by object: a layout change makes new pane objects, and remounting
			    a pane would drop its terminal's connection. */}
			<For each={panes()} keyed={false}>
				{(pane, index) => (
					<>
						<Show when={index === 1}>
							<SplitHandle
								orientation="horizontal"
								label="Resize panes"
								value={Math.round(layout().stack * 100)}
								min={Math.round(STACK.min * 100)}
								max={Math.round(STACK.max * 100)}
								onPointerDown={dragStack}
								onReset={() => change((current) => ({ ...current, stack: STACK.initial }))}
								onKeyDown={(event) => {
									const step =
										event.key === "ArrowUp" ? -0.05 : event.key === "ArrowDown" ? 0.05 : 0;
									if (!step) return;
									event.preventDefault();
									change((current) => ({ ...current, stack: clampStack(current.stack + step) }));
								}}
							/>
						</Show>
						<PaneView
							{...props}
							index={index}
							pane={pane()}
							grow={panes().length > 1 ? (index === 0 ? layout().stack : 1 - layout().stack) : 1}
							dragging={dragging()}
							canSplit={!props.single}
							onDragStart={(id) => setDragging({ pane: index, id })}
							onDragEnd={() => setDragging(null)}
							onDrop={(event) => drop(index, event)}
							actions={actionsFor(index)}
						/>
					</>
				)}
			</For>
		</div>
	);
}

function PaneView(
	props: WorkspaceProps & {
		index: number;
		pane: Pane;
		/** Its share of the column's height. */
		grow: number;
		dragging: { pane: number; id: string } | null;
		canSplit: boolean;
		onDragStart: (id: string) => void;
		onDragEnd: () => void;
		onDrop: (event: DragEvent) => void;
		actions: PaneActions;
	},
): JSX.Element {
	const layout = () => layoutsStore.of(props.place.thread);
	// Tabs are mounted the first time they show and kept after, hidden while another shows.
	const [mounted, setMounted] = createSignal<string[]>([]);
	createEffect(
		() => props.pane.active,
		(active) => {
			if (!untrack(mounted).includes(active)) setMounted((list) => [...list, active]);
		},
	);
	const live = createMemo(() => props.pane.tabs.filter((tab) => mounted().includes(tabId(tab))));

	// A drag from elsewhere lands here; in a single pane, a drag of one of its own tabs splits it.
	const dropTarget = () => {
		const drag = props.dragging;
		if (!drag || !props.canSplit) return false;
		if (drag.pane !== props.index) return true;
		return layout().panes.length === 1 && props.pane.tabs.length > 1;
	};
	const draggedLabel = () => {
		const drag = props.dragging;
		if (!drag) return "";
		const tab = layout().panes[drag.pane]?.tabs.find((item) => tabId(item) === drag.id);
		return tab ? describe(tab).label : "";
	};

	const many = () => layout().panes.length > 1;
	const zoomed = () => layout().zoomed === true;
	const thread = () => props.place.thread;

	return (
		<SplitShare share={props.grow} enter={props.index === 1 ? "below" : undefined}>
			<section
				aria-label={`Workspace pane ${props.index + 1}`}
				class="tool-pane surface-card relative flex min-h-0 flex-1 flex-col overflow-hidden"
			>
				{/* Its tabs, + to add one (asking what), then the pane's own controls: split down,
				    maximize or restore, close. No menu to open first: each is one click. */}
				<header class="flex h-11 shrink-0 items-center gap-1 border-line border-b px-1.5">
					<SplitTabs
						label="Open in this pane"
						tabs={props.pane.tabs.map(describe)}
						active={props.pane.active}
						pane={props.canSplit ? props.index : undefined}
						onSelect={(id) => props.actions.activate(id)}
						onClose={(id) => props.actions.close(id)}
						onDragStart={props.onDragStart}
						onDragEnd={props.onDragEnd}
					/>
					<IconButton
						size="xs"
						label="Open a tab here"
						onClick={() => splitChooser.open(thread(), props.canSplit ? props.index : 0)}
					>
						<PlusIcon />
					</IconButton>
					<span class="flex-1" />
					<Show when={props.canSplit && !many()}>
						<IconButton
							size="xs"
							label="Split down"
							onClick={() => splitChooser.open(thread(), "below")}
						>
							<SplitDownIcon />
						</IconButton>
					</Show>
					<Show when={props.canSplit}>
						<IconButton
							size="xs"
							label={zoomed() ? "Restore" : "Maximize"}
							shortcut="Mod Shift Enter"
							onClick={() => layoutsStore.update(thread(), toggleZoom)}
						>
							<Show when={zoomed()} fallback={<MaximizeIcon />}>
								<MinimizeIcon />
							</Show>
						</IconButton>
					</Show>
					<IconButton
						size="xs"
						label={props.canSplit && many() ? "Close this pane" : "Close the split"}
						onClick={props.actions.closePane}
					>
						<CloseIcon />
					</IconButton>
				</header>
				<div class="relative flex min-h-0 flex-1 flex-col">
					<For each={live()} keyed={(tab) => tabId(tab)}>
						{(tab) => (
							<div
								class="absolute inset-0 flex flex-col"
								hidden={tabId(tab()) !== props.pane.active}
							>
								<Show when={tab().kind === "terminal"}>
									<TerminalPane place={props.place} active={tabId(tab()) === props.pane.active} />
								</Show>
								<Show when={tab().kind === "preview"}>
									<PreviewPane
										place={props.place}
										active={tabId(tab()) === props.pane.active}
										onShowTerminal={() => props.actions.open({ kind: "terminal" })}
									/>
								</Show>
								<Show when={tab().kind === "browser"}>
									<BrowserPane place={props.place} active={tabId(tab()) === props.pane.active} />
								</Show>
								<Show
									when={
										tab().kind === "chat" && props.renderChat ? (tab() as { id: string }).id : null
									}
								>
									{(id) => props.renderChat?.(id())}
								</Show>
								<Show when={tab().kind === "file" ? (tab() as { path: string }).path : null}>
									{(path) => (
										<FilePane
											project={props.project}
											folder={props.folder}
											cwd={props.place.cwd}
											path={path()}
											diffs={props.diffsFor(path())}
											desktop={props.canSplit}
											requestedView={props.requestedFileView}
											active={tabId(tab()) === props.pane.active}
										/>
									)}
								</Show>
							</div>
						)}
					</For>
					<Show when={dropTarget()}>
						<SplitDropTarget
							label={`Open ${draggedLabel()} here`}
							hint="Release to split"
							icon={<CodeIcon />}
							lower={layout().panes.length === 1}
							onDrop={props.onDrop}
						/>
					</Show>
				</div>
			</section>
		</SplitShare>
	);
}

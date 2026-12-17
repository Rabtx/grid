import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { CheckIcon, CloseIcon, Count, SearchIcon, SettingsIcon, StarIcon } from "@/kit";
import { attachContextMenu } from "@/kit/context-menu";
import { accountStorage } from "@/lib/account-storage";
import { workspaceHref } from "@/lib/active-workspace";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { insertIntoField, MicButton, registerDictationTarget } from "@/modules/voice";
import { useTerminalAccess } from "@/modules/workspaces";

import { ShellSlot, useShell } from "../context/shell-context";

import { type Destination, VIEWS } from "./rail";

const PINS = "grid.mobile.pins";
const COLORS: Record<string, string> = {
	"/inbox": "text-warning",
	"/chat": "text-link",
	"/board": "text-success",
	"/files": "text-link",
	"/notes": "text-warning",
	"/terminal": "phone-automation",
	"/pulls": "text-success",
	"/ship": "text-link",
	"/operate": "text-warning",
	"/automations": "phone-automation",
};

function readPins(): string[] {
	try {
		const saved: unknown = JSON.parse(accountStorage.get(PINS) ?? "[]");
		return Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [];
	} catch {
		// Invalid or unavailable device storage should not cost access to any destination.
		return [];
	}
}

/** The phone's launcher is a workspace page: Back, reload, and resizing keep their usual meaning. */
export function MoreScreen(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const terminals = useTerminalAccess();
	const [pins, setPins] = createSignal(readPins());
	const [editing, setEditing] = createSignal(false);
	const [query, setQuery] = createSignal("");
	const [announcement, setAnnouncement] = createSignal("");
	const results = createMemo(() => {
		const term = query().trim().toLowerCase();
		// Home and Team have their own dock buttons. Never reveal hidden tools through a saved pin.
		const views = VIEWS.filter(
			(view) =>
				view.match !== "/home" &&
				view.match !== "/team" &&
				(view.match !== "/terminal" || terminals()) &&
				view.label.toLowerCase().includes(term),
		);
		const pinned = (view: Destination) => pins().includes(view.match);
		return [...views.filter(pinned), ...views.filter((view) => !pinned(view))];
	});

	const toggle = (view: Destination) => {
		const pinned = pins().includes(view.match);
		const next = pinned ? pins().filter((key) => key !== view.match) : [...pins(), view.match];
		accountStorage.set(PINS, JSON.stringify(next));
		setPins(next);
		setAnnouncement(`${view.label} ${pinned ? "unpinned" : "pinned to the top"}`);
	};

	// Android may dispatch a click at the old coordinates after a hold reorders the grid.
	// Only the tile the pointer started on can open. Keyboard / AT clicks have no detail.
	let pressed: Destination | undefined;
	const open = (view: Destination) => {
		if (editing()) return toggle(view);
		navigate(view.href(workspace.currentSlug()));
	};
	const edit = () => (
		<button
			type="button"
			aria-pressed={editing() ? "true" : "false"}
			aria-label={editing() ? "Done pinning" : "Edit pinned tools"}
			class="phone-pill focus-ring min-h-11 px-3 text-ui-sm text-fg-muted hover:bg-fill-strong aria-pressed:text-link"
			onClick={() => setEditing(!editing())}
		>
			{editing() ? "Done" : "Hold to pin"}
		</button>
	);

	return (
		<>
			<Show when={!shell.desktop()} fallback={<ShellSlot name="actions">{edit()}</ShellSlot>}>
				<ShellSlot name="heading">{edit()}</ShellSlot>
				<ShellSlot name="trailing">
					<a href={workspaceHref("/settings")} class="phone-tool" aria-label="Settings">
						<SettingsIcon size="lg" />
					</a>
				</ShellSlot>
			</Show>
			<section aria-label="More" class="mx-auto flex min-h-0 w-full max-w-160 flex-1 flex-col">
				<h1 class="sr-only">More</h1>
				<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:px-6">
					<Show when={editing()}>
						<p class="pb-3 text-center text-body-lg text-fg-muted">
							Select tools to pin them at the top.
						</p>
					</Show>
					<div class="grid grid-cols-2 gap-4">
						<For
							each={results()}
							fallback={
								<p class="col-span-2 py-12 text-center text-ui text-fg-muted">
									No tools match your search.
								</p>
							}
						>
							{(view) => (
								<ToolTile
									view={view}
									pinned={pins().includes(view.match)}
									editing={editing()}
									onToggle={() => toggle(view)}
									onPress={() => {
										pressed = view;
									}}
									onOpen={(event) => {
										if (!event.detail || pressed === view) open(view);
									}}
								/>
							)}
						</For>
					</div>
				</div>
				<span aria-live="polite" class="sr-only">
					{announcement()}
				</span>
				<ToolSearch
					query={query()}
					onChange={setQuery}
					onSubmit={() => {
						const first = results()[0];
						if (first && query().trim() && !editing()) open(first);
					}}
				/>
			</section>
		</>
	);
}

function ToolTile(props: {
	view: Destination;
	editing: boolean;
	pinned: boolean;
	onToggle: () => void;
	onPress: () => void;
	onOpen: (event: MouseEvent) => void;
}): JSX.Element {
	let tile: HTMLButtonElement | undefined;
	onSettled(() => (tile ? attachContextMenu(tile, props.onToggle) : undefined));
	const hasUnread = () => props.view.match === "/inbox" && inboxStore.unread() > 0;
	return (
		<button
			ref={(el) => {
				tile = el;
			}}
			type="button"
			class="phone-card focus-ring flex min-h-24 min-w-0 flex-col items-start justify-between gap-3 p-4 text-left transition-colors duration-fast hover:bg-selection active:bg-selection-strong aria-pressed:border-accent"
			aria-pressed={props.editing ? (props.pinned ? "true" : "false") : undefined}
			onPointerDown={props.onPress}
			onClick={props.onOpen}
		>
			<span class="w-full text-ui-lg font-medium text-fg break-words">{props.view.label}</span>
			<span class="flex w-full items-center gap-2">
				<span class={`phone-glyph ${COLORS[props.view.match] ?? "text-link"}`}>
					{props.view.icon()}
				</span>
				<Show when={hasUnread()}>
					<Count>
						{inboxStore.unread()}
						<span class="sr-only"> unread</span>
					</Count>
				</Show>
				<Show when={props.pinned}>
					<span class="ml-auto text-link">
						<Show
							when={props.editing}
							fallback={
								<>
									<StarIcon />
									<span class="sr-only"> pinned</span>
								</>
							}
						>
							<CheckIcon />
						</Show>
					</span>
				</Show>
			</span>
		</button>
	);
}

function ToolSearch(props: {
	query: string;
	onChange: (query: string) => void;
	onSubmit: () => void;
}): JSX.Element {
	let field: HTMLInputElement | undefined;
	const target = {
		label: "Search tools",
		floatingMic: false,
		insert: (text: string) => {
			if (field) insertIntoField(field, text);
		},
		focus: () => field?.focus(),
	};
	onSettled(() => (field ? registerDictationTarget(field, target) : undefined));
	return (
		<form
			class="phone-search phone-plate phone-pill mx-4 my-2 flex h-13 shrink-0 items-center px-1.5 sm:mx-6"
			onSubmit={(event) => {
				event.preventDefault();
				props.onSubmit();
			}}
		>
			<label class="flex min-w-0 flex-1 items-center">
				<span class="grid size-11 shrink-0 place-items-center">
					<SearchIcon class="size-5" />
				</span>
				<input
					ref={(el) => {
						field = el;
					}}
					type="search"
					aria-label="Search tools"
					placeholder="Search"
					autocomplete="off"
					enterkeyhint="search"
					value={props.query}
					class="h-11 min-w-0 flex-1 bg-transparent text-center text-ui-input text-fg outline-none placeholder:text-fg-muted"
					onInput={(event) => props.onChange(event.currentTarget.value)}
				/>
			</label>
			<Show
				when={props.query}
				fallback={
					<MicButton
						class="phone-pill focus-ring phone-glyph grid size-11 shrink-0 place-items-center aria-pressed:text-danger"
						target={() => target}
					/>
				}
			>
				<button
					type="button"
					class="phone-pill focus-ring grid size-11 shrink-0 place-items-center"
					aria-label="Clear search"
					onClick={() => {
						props.onChange("");
						field?.focus();
					}}
				>
					<CloseIcon size="lg" />
				</button>
			</Show>
		</form>
	);
}

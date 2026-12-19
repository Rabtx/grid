import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { CheckIcon, CloseIcon, Count, SearchIcon, SettingsIcon, StarIcon } from "@/kit";
import { attachContextMenu } from "@/kit/context-menu";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { insertIntoField, MicButton, registerDictationTarget } from "@/modules/voice";
import { useTerminalAccess } from "@/modules/workspaces";

import { ShellSlot, useShell } from "../context/shell-context";

import { FigmaMoreScreen } from "./figma-more-screen";
import { LauncherSymbol } from "./phone-symbols";
import { phoneTools } from "./phone-tools";
import type { Destination } from "./rail";

const DESCRIPTIONS: Readonly<Record<string, string>> = {
	"/inbox": "Review requests, approvals and updates.",
	"/chat": "Continue project conversations and agent work.",
	"/board": "Plan work, assign owners and track cards.",
	"/files": "Browse and edit the project’s files.",
	"/notes": "Write and find project documents.",
	"/terminal": "Open a shell on the project machine.",
	"/pulls": "Review proposed code changes.",
	"/ship": "Prepare and track project releases.",
	"/operate": "Inspect services, incidents and logs.",
	"/automations": "Manage scheduled work.",
	"/memory": "Keep decisions and conventions with the project.",
	"/agents": "Manage AI providers and models.",
	"/machines": "Inspect runners and their connections.",
};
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
	"/memory": "phone-automation",
	"/agents": "text-link",
	"/machines": "text-success",
};

/** The phone's launcher is a workspace page: Back, reload, and resizing keep their usual meaning. */
export function MoreScreen(): JSX.Element {
	const shell = useShell();
	return (
		<Show when={shell.desktop()} fallback={<FigmaMoreScreen />}>
			<DesktopMoreScreen />
		</Show>
	);
}

function DesktopMoreScreen(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const terminals = useTerminalAccess();
	const pins = shell.phonePins.items;
	const [editing, setEditing] = createSignal(false);
	const [query, setQuery] = createSignal("");
	let search: HTMLInputElement | undefined;
	const [announcement, setAnnouncement] = createSignal("");
	const results = createMemo(() => {
		const views = phoneTools(terminals(), query());
		const order = pins();
		return [
			...order.flatMap((key) => views.filter((view) => view.match === key)),
			...views.filter((view) => !order.includes(view.match)),
		];
	});
	const group = (index: number) => {
		if (query().trim() || !results().some((tool) => pins().includes(tool.match))) return null;
		if (index === 0) return "Pinned";
		const list = results();
		return pins().includes(list[index - 1].match) && !pins().includes(list[index].match)
			? shell.desktop()
				? "Other tools"
				: "All tools"
			: null;
	};

	const toggle = (view: Destination) => {
		const pinned = pins().includes(view.match);
		shell.phonePins.toggle(view.match);
		const first = pins().find((path) =>
			phoneTools(terminals()).some((tool) => tool.match === path),
		);
		setAnnouncement(
			`${view.label} ${pinned ? "unpinned" : first === view.match ? "pinned to navigation and More" : "pinned in More"}`,
		);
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
			class="phone-launcher-hint phone-pill focus-ring min-h-11 px-3 text-ui-sm text-fg-muted hover:bg-fill-strong aria-pressed:text-link"
			onClick={() => setEditing(!editing())}
		>
			{editing() ? "Done" : shell.desktop() ? "Edit pins" : "Hold to pin"}
		</button>
	);

	const toolSearch = () => (
		<ToolSearch
			inputRef={(el) => {
				search = el;
			}}
			query={query()}
			onChange={setQuery}
			onSubmit={() => {
				const first = results()[0];
				if (first && query().trim() && !editing()) open(first);
			}}
		/>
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
			<section
				aria-label="More"
				class="phone-launcher mx-auto flex min-h-0 w-full max-w-160 flex-1 flex-col"
			>
				<Show when={shell.desktop()} fallback={<h1 class="sr-only">More</h1>}>
					<header class="desk-tools-head">
						<h1>All tools</h1>
						<p>Find a tool or pin it to your workspace sidebar.</p>
					</header>
					{toolSearch()}
				</Show>
				<div class="phone-launcher-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:px-6">
					<Show when={editing()}>
						<p class="pb-3 text-center text-body-lg text-fg-muted">
							{shell.desktop()
								? "Select a tool to pin or unpin it in the sidebar. Your first pin also appears in the phone dock."
								: "Your first pin goes in the bottom bar. Find every pin here and in Navigation."}
						</p>
					</Show>
					<div class="phone-launcher-grid grid grid-cols-2 gap-4">
						<For
							each={results()}
							fallback={
								<div class="phone-tool-empty col-span-2">
									<ScreenState
										kind="empty"
										title="No matching tools"
										description={`No tools match “${query().trim()}”. Try a tool name or a task like “review”.`}
										action={
											<button
												type="button"
												class="phone-pill focus-ring min-h-11 px-4 text-body font-medium text-fg"
												onClick={() => {
													setQuery("");
													search?.focus();
												}}
											>
												Show all tools
											</button>
										}
									/>
								</div>
							}
						>
							{(view, index) => (
								<>
									<Show when={group(index())}>
										{(label) => (
											<h2 class="col-span-2 text-ui font-medium text-fg-muted">{label()}</h2>
										)}
									</Show>
									<ToolTile
										view={view}
										mobile={!shell.desktop()}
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
								</>
							)}
						</For>
					</div>
				</div>
				<span aria-live="polite" class="sr-only">
					{announcement()}
				</span>
				<Show when={!shell.desktop()}>{toolSearch()}</Show>
			</section>
		</>
	);
}

function ToolTile(props: {
	view: Destination;
	mobile: boolean;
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
			class="phone-launcher-tile phone-card focus-ring flex min-h-24 min-w-0 flex-col items-start justify-between gap-3 p-4 text-left transition-colors duration-fast hover:bg-selection active:bg-selection-strong aria-pressed:border-accent"
			aria-labelledby={props.mobile ? undefined : `desk-tool-${props.view.match.slice(1)}-label`}
			aria-describedby={props.mobile ? undefined : `desk-tool-${props.view.match.slice(1)}-detail`}
			aria-pressed={props.editing ? (props.pinned ? "true" : "false") : undefined}
			onPointerDown={props.onPress}
			onClick={props.onOpen}
		>
			<span
				id={props.mobile ? undefined : `desk-tool-${props.view.match.slice(1)}-label`}
				class="phone-launcher-label w-full text-ui-lg font-medium text-fg break-words"
			>
				{props.view.label}
			</span>
			<Show when={!props.mobile}>
				<span id={`desk-tool-${props.view.match.slice(1)}-detail`} class="desk-tool-detail">
					{DESCRIPTIONS[props.view.match]}
					<Show when={props.pinned}>
						<span class="sr-only"> Pinned.</span>
					</Show>
					<Show when={hasUnread()}>
						<span class="sr-only"> {inboxStore.unread()} unread.</span>
					</Show>
				</span>
			</Show>
			<span class="flex w-full items-center gap-2">
				<span class={`phone-launcher-icon phone-glyph ${COLORS[props.view.match] ?? "text-link"}`}>
					<Show when={props.mobile} fallback={props.view.icon()}>
						<LauncherSymbol path={props.view.match} fallback={props.view.icon} />
					</Show>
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
									<Show when={!props.mobile}>
										<StarIcon />
									</Show>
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
	inputRef: (el: HTMLInputElement) => void;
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
						props.inputRef(el);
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

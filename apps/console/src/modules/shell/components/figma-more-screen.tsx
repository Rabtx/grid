import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { HomeIcon, SettingsIcon } from "@/kit";
import { attachContextMenu } from "@/kit/context-menu";
import { ScreenState } from "@/kit/screen-state";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";
import { phoneProjectToolPath, phoneThreadsPath } from "../lib/figma-phone-routes";
import { FigmaPhoneGlyph } from "./figma-phone-glyph";
import { phoneTools } from "./phone-tools";

type Tool = {
	id: string;
	label: string;
	href: (slug: string | null) => string;
	icon: () => JSX.Element;
};

const NATIVE = [
	["/chat", "Threads", "threads"],
	["/home/projects", "Projects", "projects"],
	["/board", "Issues", "issues"],
	["/notes", "Documents", "documents"],
	["/home/blueprints", "Blueprints", "blueprints"],
	["/files", "Files", "files"],
	["/pulls", "Pull requests", "pulls"],
	["/terminal", "Terminal", "terminal"],
	["/agents", "Agents", "agents"],
	["/machines", "Machines", "machines"],
	["/automations", "Automations", "automations"],
	["/ship", "Ship", "ship"],
	["/operate", "Operate", "operate"],
	["/memory", "Memory", "memory"],
] as const;

export function FigmaMoreScreen(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const terminals = useTerminalAccess();
	const [query, setQuery] = createSignal("");
	const [editing, setEditing] = createSignal(false);
	const [announcement, setAnnouncement] = createSignal("");
	let input: HTMLInputElement | undefined;
	let pressed: string | undefined;
	const tools = createMemo(() => {
		const legacy = phoneTools(terminals());
		const byPath = new Map(legacy.map((item) => [item.match, item]));
		const inbox: Tool = {
			id: "/inbox",
			label: "Inbox",
			href: () => "/inbox",
			icon: () => <FigmaPhoneGlyph name="tool-inbox" />,
		};
		const result: Tool[] = NATIVE.flatMap(([id, label, glyph]) => {
			const href =
				id === "/home/projects"
					? () => "/home/projects"
					: id === "/home/blueprints"
						? (slug: string | null) => phoneProjectToolPath("blueprints", slug)
						: id === "/chat"
							? phoneThreadsPath
							: byPath.get(id)?.href;
			return href
				? [{ id, label, href, icon: () => <FigmaPhoneGlyph name={`tool-${glyph}`} /> }]
				: [];
		});
		return [
			...result,
			inbox,
			{ id: "/home", label: "Home", href: () => "/home", icon: () => <HomeIcon /> },
			{ id: "/home/today", label: "Today", href: () => "/home/today", icon: () => <HomeIcon /> },
			{ id: "/settings", label: "Settings", href: () => "/settings", icon: () => <SettingsIcon /> },
		];
	});
	const results = createMemo(() => {
		const q = query().trim().toLowerCase();
		const aliases = new Set(phoneTools(terminals(), q).map((item) => item.match));
		return tools().filter(
			(tool) => !q || tool.label.toLowerCase().includes(q) || aliases.has(tool.id),
		);
	});
	const saved = () =>
		shell.phonePins.items().flatMap((id) => results().filter((tool) => tool.id === id));
	const ordinary = () => results().filter((tool) => !shell.phonePins.items().includes(tool.id));
	function close(): void {
		const from = shell.moreReturn();
		shell.setMoreReturn(null);
		navigate(from?.path ?? "/home", { replace: true });
		if (from?.drawer) requestAnimationFrame(() => shell.setDrawerOpen(true));
	}
	function pin(tool: Tool): void {
		const saved = shell.phonePins.items().includes(tool.id);
		shell.phonePins.toggle(tool.id);
		setAnnouncement(`${tool.label} ${saved ? "unpinned" : "pinned"}`);
	}
	const pointerOpen = (tool: Tool, click: MouseEvent) => {
		if (!click.detail || pressed === tool.id) open(tool);
	};
	const press = (tool: Tool) => {
		pressed = tool.id;
	};
	const open = (tool: Tool) => {
		if (editing()) return pin(tool);
		shell.setMoreReturn(null);
		navigate(tool.href(workspace.currentSlug()));
	};

	return (
		<section aria-label="More tools" class="grid-figma-more">
			<header class="grid-figma-more-head">
				<h1>More</h1>
				<button
					type="button"
					class="grid-figma-icon-button focus-ring"
					aria-label="Close More"
					onClick={close}
				>
					<FigmaPhoneGlyph name="more-close" />
				</button>
			</header>
			<search>
				<form
					class="grid-figma-more-search"
					onSubmit={(event) => {
						event.preventDefault();
						if (query().trim() && !editing() && results()[0]) open(results()[0]);
					}}
				>
					<FigmaPhoneGlyph name="more-search" />
					<input
						ref={(node) => {
							input = node;
						}}
						aria-label="Search tools"
						placeholder="Search tools"
						type="search"
						value={query()}
						onInput={(event) => setQuery(event.currentTarget.value)}
					/>
					<Show when={query()}>
						<button
							type="button"
							class="grid-figma-inline-button focus-ring"
							aria-label="Clear search"
							onClick={() => {
								setQuery("");
								input?.focus();
							}}
						>
							<FigmaPhoneGlyph name="more-close" />
						</button>
					</Show>
				</form>
			</search>
			<div class="grid-figma-more-scroll">
				<header class="grid-figma-tool-section">
					<h2>Pinned</h2>
					<button
						type="button"
						class="focus-ring"
						aria-pressed={editing() ? "true" : "false"}
						aria-label={editing() ? "Done pinning" : "Edit pinned tools"}
						onClick={() => setEditing(!editing())}
					>
						{editing() ? "Done" : "Hold a tool to pin"}
					</button>
				</header>
				<For each={saved()}>
					{(tool) => (
						<ToolRow
							tool={tool}
							selected
							editing={editing()}
							open={pointerOpen}
							press={press}
							pin={pin}
						/>
					)}
				</For>
				<header class="grid-figma-tool-section">
					<h2>All tools</h2>
				</header>
				<For each={ordinary()}>
					{(tool) => (
						<ToolRow tool={tool} editing={editing()} open={pointerOpen} press={press} pin={pin} />
					)}
				</For>
				<Show when={query().trim() && !results().length}>
					<ScreenState
						kind="empty"
						title="No matching tools"
						description="Try another name or search for the work you want to do."
						action={
							<button
								type="button"
								class="grid-figma-inline-button focus-ring"
								onClick={() => {
									setQuery("");
									input?.focus();
								}}
							>
								Show all tools
							</button>
						}
					/>
				</Show>
			</div>
			<span class="sr-only" aria-live="polite">
				{announcement()}
			</span>
		</section>
	);
}

function ToolRow(props: {
	tool: Tool;
	selected?: boolean;
	editing: boolean;
	open: (tool: Tool, click: MouseEvent) => void;
	press: (tool: Tool) => void;
	pin: (tool: Tool) => void;
}): JSX.Element {
	let button: HTMLButtonElement | undefined;
	let reordering = false;
	onSettled(() =>
		button
			? attachContextMenu(button, () => {
					reordering = true;
					props.pin(props.tool);
				})
			: undefined,
	);
	return (
		<button
			ref={(node) => {
				button = node;
			}}
			type="button"
			class="grid-figma-nav-row focus-ring"
			data-selected={props.selected ? "" : undefined}
			aria-pressed={props.editing ? (props.selected ? "true" : "false") : undefined}
			aria-label={props.selected && !props.editing ? `${props.tool.label}, pinned` : undefined}
			onPointerDown={() => {
				reordering = false;
				props.press(props.tool);
			}}
			onClick={(event) => {
				if (!event.detail || !reordering) props.open(props.tool, event);
			}}
		>
			{props.tool.icon()}
			<span>{props.tool.label}</span>
			<Show when={props.tool.id === "/inbox" && inboxStore.unread()}>
				<span class="grid-figma-unread">
					{Math.min(inboxStore.unread(), 99)}
					<span class="sr-only"> unread</span>
				</span>
			</Show>
		</button>
	);
}

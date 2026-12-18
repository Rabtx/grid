import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";

import {
	AsteriskIcon,
	BackIcon,
	BellIcon,
	BranchIcon,
	InfoIcon,
	IconButton,
	KeyboardIcon,
	KeyIcon,
	ListIcon,
	LaptopIcon,
	LinkButton,
	NavLink,
	NavSection,
	PaletteIcon,
	PanelHeader,
	PlugIcon,
	SearchIcon,
	SearchInput,
	SettingsIcon,
	SparklesIcon,
	StatusDot,
	TagIcon,
	UserIcon,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { runnerUp } from "@/lib/runner-health";

import {
	filterSettingsSections,
	settingsPageForPath,
	type SettingsHref,
	settingsReturn,
} from "../lib/pages";

/** Each page's glyph. */
const ICONS: Record<SettingsHref, () => JSX.Element> = {
	"/settings/diagnostics": () => <InfoIcon />,
	"/settings/worktrees": () => <BranchIcon />,
	"/settings/profile": () => <UserIcon />,
	"/settings/notifications": () => <BellIcon />,
	"/settings/appearance": () => <PaletteIcon />,
	"/settings/keybindings": () => <KeyboardIcon />,
	"/settings/general": () => <SettingsIcon />,
	"/settings/members": () => <UserIcon />,
	"/settings/connectors": () => <PlugIcon />,
	"/settings/spending": () => <TagIcon />,
	"/settings/audit": () => <ListIcon />,
	"/settings/agents": () => <AsteriskIcon />,
	"/settings/agent-keys": () => <KeyIcon />,
	"/settings/skills": () => <SparklesIcon />,
	"/settings/roles": () => <UserIcon />,
	"/settings/machines": () => <LaptopIcon />,
};

export function settingsIcon(href: SettingsHref): JSX.Element {
	return ICONS[href]();
}

/**
 * While settings are open they take the panel's place beside the rail, as the Figma settings
 * screens draw it: the way back to where you were, then the pages in their groups. The same
 * list is the phone drawer's panel.
 */
export function SettingsSidebar(props: { bare?: boolean } = {}): JSX.Element {
	const location = useLocation();
	const navigate = useNavigate();
	const [query, setQuery] = createSignal("");
	const matches = createMemo(() => filterSettingsSections(query()));
	const selected = createMemo(() => settingsPageForPath(location.pathname)?.page.href);
	let searchBox: HTMLInputElement | undefined;
	// Only what the list cannot say by itself: a machine being up is news, a count of members or
	// roles beside its own name is not. The page answers it better than a stray number in a list.
	const trailing = (href: SettingsHref): JSX.Element => {
		if (href === "/settings/machines")
			return (
				<StatusDot
					status={runnerUp() ? "online" : "offline"}
					size="sm"
					label={runnerUp() ? "This machine is online" : "This machine is offline"}
				/>
			);
		return undefined;
	};

	const sections = (
		<For each={matches()}>
			{(section) => (
				<NavSection label={section.label}>
					<For each={section.pages}>
						{(page) => (
							<NavLink
								href={workspaceHref(page.href)}
								icon={settingsIcon(page.href)}
								label={page.label}
								trailing={trailing(page.href)}
								current={selected() === page.href}
							/>
						)}
					</For>
				</NavSection>
			)}
		</For>
	);

	const directory = (
		<>
			<div class="settings-nav-filter">
				<SearchInput
					aria-label="Filter settings pages"
					placeholder="Find a setting"
					icon={<SearchIcon size="sm" />}
					ref={(node) => {
						searchBox = node;
					}}
					value={query()}
					onInput={(event) => setQuery(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.key === "Escape" && query()) {
							event.preventDefault();
							event.stopPropagation();
							setQuery("");
						}
					}}
				/>
			</div>
			<div class="settings-nav-sections flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2 pb-4">
				{sections}
				<Show when={!matches().length}>
					<div class="settings-nav-empty">
						<output>No matching settings</output>
						<LinkButton
							tone="accent"
							onClick={() => {
								setQuery("");
								searchBox?.focus();
							}}
						>
							Clear filter
						</LinkButton>
					</div>
				</Show>
			</div>
		</>
	);
	// Inside the floating sidebar the card is the frame: the pages alone, its views row the way back.
	if (props.bare)
		return (
			<nav aria-label="Settings" class="settings-nav flex min-h-0 flex-col">
				{directory}
			</nav>
		);

	return (
		<nav aria-label="Settings" class="settings-nav flex h-full min-h-0 flex-col">
			<PanelHeader
				title="Settings"
				actions={
					<IconButton label="Back to app" size="sm" onClick={() => navigate(settingsReturn.path())}>
						<BackIcon />
					</IconButton>
				}
			/>
			{directory}
		</nav>
	);
}

import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import {
	AlertIcon,
	BoardIcon,
	BoltIcon,
	BrandTile,
	ChatIcon,
	CloudIcon,
	FileIcon,
	HomeIcon,
	InboxIcon,
	Menu,
	MoreIcon,
	NoteIcon,
	PullRequestIcon,
	RailButton,
	RailLink,
	railItem,
	TerminalIcon,
	UserIcon,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { desktopBoardHref } from "@/modules/projects/lib/board-return";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";

import { AccountMenu } from "./account-menu";

export type Destination = {
	label: string;
	icon: () => JSX.Element;
	/** Where it opens, from the project you are in. */
	href: (slug: string | null) => string;
	/** The path prefix that marks it current. */
	match: string;
	shortcut?: string;
	/** Used less: under the rail's More button, not a tile of its own. */
	more?: boolean;
};

// The Figma rail, in its order. Browser joins it once its screen ships; a rail
// item that leads nowhere is not drawn.
export const VIEWS: readonly Destination[] = [
	{ label: "Home", icon: () => <HomeIcon />, href: () => "/home", match: "/home" },
	{ label: "Inbox", icon: () => <InboxIcon />, href: () => "/inbox", match: "/inbox" },
	{
		label: "Threads",
		icon: () => <ChatIcon />,
		href: (slug) => (slug ? `/chat/${slug}` : "/chat"),
		match: "/chat",
	},
	{
		label: "Board",
		icon: () => <BoardIcon />,
		href: (slug) => (slug ? `/board/${slug}` : "/board"),
		match: "/board",
	},
	{
		label: "Team",
		icon: () => <UserIcon />,
		href: () => "/team",
		match: "/team",
	},
	{
		label: "Files",
		icon: () => <FileIcon />,
		href: (slug) => (slug ? `/files/${slug}` : "/files"),
		match: "/files",
	},
	{
		label: "Notes",
		icon: () => <NoteIcon />,
		href: (slug) => (slug ? `/notes/${slug}` : "/notes"),
		match: "/notes",
	},
	{
		label: "Terminal",
		icon: () => <TerminalIcon />,
		href: () => "/terminal",
		match: "/terminal",
		shortcut: "g t",
	},
	{
		label: "Pull requests",
		more: true,
		icon: () => <PullRequestIcon />,
		href: (slug) => (slug ? `/pulls/${slug}` : "/pulls"),
		match: "/pulls",
	},
	{
		label: "Ship",
		more: true,
		icon: () => <CloudIcon />,
		href: (slug) => (slug ? `/ship/${slug}` : "/ship"),
		match: "/ship",
	},
	{
		label: "Operate",
		more: true,
		icon: () => <AlertIcon />,
		href: (slug) => (slug ? `/operate/${slug}` : "/operate"),
		match: "/operate",
	},
	{
		label: "Automations",
		more: true,
		icon: () => <BoltIcon />,
		href: () => "/automations",
		match: "/automations",
	},
];

/**
 * The icon rail (the Figma Grid/Sidebar/Rail): the mark, which folds the panel away on desktop,
 * then the places used every day as 32px tiles with their names as tooltips, the rest under More,
 * and at the foot who is signed in. Settings — and with it machines, agents and the rest — is in
 * that account menu (and Mod-,), so the rail does not repeat them.
 */
export function Rail(props: { externalToggle?: boolean } = {}): JSX.Element {
	const shell = useShell();
	const auth = useAuth();
	const workspace = useWorkspace();
	const terminals = useTerminalAccess();
	// Terminals only for roles that may open one.
	const views = () =>
		VIEWS.filter((view) => !view.more && (view.match !== "/terminal" || terminals()));
	const more = VIEWS.filter((view) => view.more);
	const location = useLocation();
	const navigate = useNavigate();
	const at = (prefix: string) =>
		location.pathname === prefix || location.pathname.startsWith(`${prefix}/`);
	const inMore = () => more.some((view) => at(view.match));

	return (
		<nav aria-label="Destinations" class="flex h-full min-h-0 flex-col items-center">
			<div class="flex h-13 w-full shrink-0 items-center justify-center pointer-coarse:h-14">
				<Show when={shell.desktop() && !props.externalToggle} fallback={<BrandTile />}>
					<RailButton
						label={shell.collapsed() ? "Show panel" : "Hide panel"}
						icon={<BrandTile />}
						aria-expanded={shell.collapsed() ? "false" : "true"}
						onClick={() => shell.toggleCollapsed()}
					/>
				</Show>
			</div>
			<div class="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto pt-2 [scrollbar-width:none]">
				<For each={views()}>
					{(view) => (
						<RailLink
							href={
								view.match === "/board"
									? desktopBoardHref(
											workspaceHref(view.href(workspace.currentSlug())),
											auth.user()?.id,
										)
									: workspaceHref(view.href(workspace.currentSlug()))
							}
							label={view.label}
							spoken={
								view.match === "/inbox" && inboxStore.unread() > 0
									? `Inbox, ${inboxStore.unread()} unread`
									: undefined
							}
							icon={view.icon()}
							shortcut={view.shortcut}
							current={at(view.match)}
							dot={view.match === "/inbox" && inboxStore.unread() > 0}
						/>
					)}
				</For>
				<Menu
					label="More"
					placement="bottom-start"
					width="md:w-56"
					triggerClass={`${railItem()} ${inMore() ? "bg-selection text-fg" : ""}`}
					trigger={<MoreIcon />}
					groups={[
						{
							items: more.map((view) => ({
								id: view.match,
								label: view.label,
								icon: view.icon(),
							})),
						},
					]}
					onSelect={(id) => {
						const view = more.find((item) => item.match === id);
						if (view) navigate(view.href(workspace.currentSlug()));
					}}
				/>
			</div>
			<div class="flex shrink-0 flex-col items-center gap-1 pt-2 pb-2">
				<AccountMenu compact />
			</div>
		</nav>
	);
}

import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { runCommand } from "@/lib/keybindings";
import { workspaceHref } from "@/lib/active-workspace";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useShell } from "../context/shell-context";
import { AccountMenu } from "./account-menu";
import { WorkspaceSwitcher } from "./floating";
import { Grid2Glyph } from "./grid2-glyph";

export function Grid2PrimaryRail(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	const slug = () => workspace.currentSlug();
	const at = (target: RegExp) => target.test(location.pathname);
	return (
		<nav class="grid2-rail" aria-label="Primary navigation">
			<WorkspaceSwitcher compact />
			<div class="grid2-rail-items">
				<a
					href={workspaceHref("/home")}
					aria-label="Home"
					title="Home"
					aria-current={
						location.pathname === "/home"
							? "page"
							: at(/^\/(home|board|notes)(\/|$)/)
								? "location"
								: undefined
					}
					class="grid2-rail-button focus-ring"
				>
					<Grid2Glyph name="home" />
				</a>
				<a
					href={workspaceHref("/inbox")}
					aria-label={inboxStore.unread() ? `Inbox, ${inboxStore.unread()} unread` : "Inbox"}
					title={inboxStore.unread() ? `Inbox, ${inboxStore.unread()} unread` : "Inbox"}
					aria-current={at(/^\/inbox(\/|$)/) ? "page" : undefined}
					class="grid2-rail-button focus-ring"
				>
					<Grid2Glyph name="inbox" />
					<Show when={inboxStore.unread()}>
						<span aria-hidden="true" class="grid2-rail-badge" />
					</Show>
				</a>
				<a
					href={workspaceHref(slug() ? workspace.projectHref(slug()!) : "/chat")}
					aria-label="Workbench"
					title="Workbench"
					aria-current={at(/^\/(chat|files|terminal)(\/|$)/) ? "page" : undefined}
					class="grid2-rail-button focus-ring"
				>
					<Grid2Glyph name="workbench" />
				</a>
				<a
					href={workspaceHref(slug() ? `/pulls/${encodeURIComponent(slug()!)}` : "/pulls")}
					aria-label="Reviews"
					title="Reviews"
					aria-current={at(/^\/pulls(\/|$)/) ? "page" : undefined}
					class="grid2-rail-button focus-ring"
				>
					<Grid2Glyph name="reviews" />
				</a>
				<button
					type="button"
					aria-label="Search"
					title="Search"
					aria-pressed={shell.paletteOpen() ? "true" : "false"}
					aria-keyshortcuts="Control+K Meta+K"
					onClick={() => shell.setPaletteOpen(true)}
					class="grid2-rail-button focus-ring"
				>
					<Grid2Glyph name="search" />
				</button>
			</div>
			<Show when={shell.collapsed()}>
				<div class="grid2-rail-account">
					<AccountMenu compact showShortcuts />
				</div>
			</Show>
			<button
				type="button"
				class="grid2-rail-button grid2-help-button focus-ring"
				aria-label="Keyboard shortcuts"
				title="Keyboard shortcuts"
				onClick={() => runCommand("shortcuts.show")}
			>
				<Grid2Glyph name="help" />
			</button>
		</nav>
	);
}

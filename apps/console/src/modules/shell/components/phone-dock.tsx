import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useProjectCreation } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";
import { phoneProjectToolPath, phoneThreadsPath } from "../lib/figma-phone-routes";
import { FigmaPhoneGlyph } from "./figma-phone-glyph";
import "./figma-phone-shell.css";

export type PhoneDockSelection = "inbox" | "workbench" | "issues" | "search";

export function hasPhoneDock(path: string): boolean {
	return path === "/inbox" || /^\/board(?:\/[^/]+)?$/.test(path);
}

export function PhoneDock(
	props: {
		selected?: PhoneDockSelection;
		onOpenNavigation?: () => void;
		/** Router-local destinations; a surrounding dialog can close itself first. */
		onNavigate?: (path: string) => void;
		onCreateIssue?: () => void;
		class?: string;
	} = {},
): JSX.Element {
	const navigate = useNavigate();
	const location = useLocation();
	const shell = useShell();
	const workspace = useWorkspace();
	const canEdit = useProjectCreation();
	const selected = () => props.selected ?? (location.pathname === "/inbox" ? "inbox" : "issues");
	const go = (path: string) => (props.onNavigate ? props.onNavigate(path) : navigate(path));
	const tabs = [
		{ id: "inbox", label: "Inbox", path: () => "/inbox" },
		{ id: "workbench", label: "Threads", path: () => phoneThreadsPath(workspace.currentSlug()) },
		{
			id: "issues",
			label: "Issues",
			path: () => phoneProjectToolPath("board", workspace.currentSlug()),
		},
	] as const;
	return (
		<nav aria-label="Main" class={`grid-figma-dock ${props.class ?? ""}`}>
			<div class="grid-figma-dock-tabs">
				<For each={tabs}>
					{(tab) => (
						<button
							type="button"
							class="grid-figma-dock-tab focus-ring"
							aria-current={selected() === tab.id ? "page" : undefined}
							aria-label={
								tab.id === "inbox" && inboxStore.unread()
									? `Inbox, ${inboxStore.unread()} unread`
									: tab.label
							}
							onClick={() => go(tab.path())}
						>
							<FigmaPhoneGlyph name={`dock-${tab.id}`} />
						</button>
					)}
				</For>
				<button
					type="button"
					aria-current={selected() === "search" ? "page" : undefined}
					class="grid-figma-dock-tab focus-ring"
					aria-label="Open navigation"
					aria-haspopup="dialog"
					aria-expanded={shell.drawerOpen() ? "true" : "false"}
					onClick={() =>
						props.onOpenNavigation ? props.onOpenNavigation() : shell.setDrawerOpen(true)
					}
				>
					<FigmaPhoneGlyph name={selected() === "search" ? "dock-search" : "dock-navigation"} />
					<Show when={selected() === "search"}>
						<FigmaPhoneGlyph name="nav-switch" />
					</Show>
				</button>
			</div>
			<Show when={canEdit() && workspace.currentSlug()}>
				<button
					type="button"
					class="grid-figma-dock-button focus-ring"
					aria-label="Create issue"
					onClick={() => {
						if (props.onCreateIssue) return props.onCreateIssue();
						const slug = workspace.currentSlug();
						if (slug && !workspace.activeSlug()) navigate(phoneProjectToolPath("board", slug));
						workspace.openNewTask();
					}}
				>
					<FigmaPhoneGlyph name="dock-create" />
				</button>
			</Show>
		</nav>
	);
}

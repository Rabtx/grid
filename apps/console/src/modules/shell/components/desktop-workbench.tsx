import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import {
	BackIcon,
	CheckIcon,
	EditIcon,
	IconButton,
	Menu,
	MoreIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	SidebarIcon,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { UsageRings } from "@/modules/chat/components/usage-rings";
import { MachineBadge } from "@/modules/environments";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";
import { useProjectCreation, useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";
import { AccountMenu } from "./account-menu";
import { WorkspaceSwitcher } from "./floating";
import { phoneTools } from "./phone-tools";
import { ProjectTree } from "./project-tree";
import { VIEWS } from "./rail";
import { sectionTitle } from "./sidebar";
import "./desktop-workbench.css";

/** The same Grid identities and feature-owned controls, composed for a desktop window. */
export function DesktopWorkbench(props: {
	settings?: () => JSX.Element;
	back?: () => void;
}): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const canAdd = useProjectCreation();
	const terminals = useTerminalAccess();
	const location = useLocation();
	const navigate = useNavigate();
	const section = () => sectionTitle(location.pathname);
	const current = (prefix: string) =>
		location.pathname === prefix || location.pathname.startsWith(`${prefix}/`);
	const fast = () =>
		VIEWS.filter((view) => !view.more && (view.match !== "/terminal" || terminals()));
	const pinned = createMemo(() => {
		const allowed = phoneTools(terminals());
		return shell.phonePins.items().flatMap((pin) => {
			const tool = allowed.find((v) => v.match === pin);
			return tool ? [tool] : [];
		});
	});
	const extra = () =>
		phoneTools(terminals()).filter((view) => !fast().some((one) => one.match === view.match));
	// An explicitly requested project tree stays in view within the same tool. Entering a
	// different tool restores its own filters/files. This does not modify the route or selection.
	const [projectsIn, setProjectsIn] = createSignal<string | null>(null);
	const contextual = () => Boolean(props.settings || shell.panel());
	const showingContext = () => contextual() && projectsIn() !== section();
	const openThread = () => {
		const slug = workspace.currentSlug();
		navigate(slug ? `/chat/${slug}` : "/chat");
	};
	return (
		<div class="desk-workbench">
			<header class="desk-workspace-head">
				<WorkspaceSwitcher />
				<IconButton
					label="Hide panel"
					size="sm"
					variant="bare"
					aria-expanded="true"
					onClick={shell.toggleCollapsed}
				>
					<SidebarIcon />
				</IconButton>
			</header>

			<div class="desk-scroll">
				<div class="desk-quick">
					<button class="desk-command focus-ring" type="button" onClick={openThread}>
						<EditIcon />
						<span>New thread</span>
					</button>
					<button
						class="desk-command focus-ring"
						type="button"
						onClick={() => shell.setPaletteOpen(true)}
						aria-keyshortcuts="Control+K Meta+K"
						data-shortcut="Mod K"
					>
						<SearchIcon />
						<span>Search</span>
					</button>
				</div>

				<Show when={pinned().length > 0}>
					<nav class="desk-destinations" aria-label="Pinned tools">
						<h2 class="desk-group-title">Pinned tools</h2>
						<For each={pinned()}>
							{(view) => (
								<a
									class="desk-command focus-ring"
									href={workspaceHref(view.href(workspace.currentSlug()))}
									aria-current={current(view.match) ? "page" : undefined}
								>
									{view.icon()}
									<span>{view.label}</span>
								</a>
							)}
						</For>
					</nav>
				</Show>

				<nav class="desk-context" aria-label="Workspace">
					<div class="desk-group-head">
						<Show when={contextual()} fallback={<h2 class="desk-group-title">Projects</h2>}>
							<fieldset class="desk-context-choice">
								<legend class="sr-only">Navigation list</legend>
								<button
									type="button"
									class="focus-ring"
									aria-pressed={showingContext() ? "true" : "false"}
									onClick={() => setProjectsIn(null)}
								>
									{section()}
								</button>
								<button
									type="button"
									class="focus-ring"
									aria-pressed={showingContext() ? "false" : "true"}
									onClick={() => setProjectsIn(section())}
								>
									Projects
								</button>
							</fieldset>
						</Show>
						<Show when={showingContext() && props.back}>
							<IconButton
								variant="bare"
								size="sm"
								label="Back to app"
								onClick={() => props.back?.()}
							>
								<BackIcon />
							</IconButton>
						</Show>
						<Show
							when={showingContext() && shell.panelActions()}
							keyed
							fallback={
								<Show when={!showingContext() && canAdd() && workspace.projects().length > 0}>
									<IconButton
										variant="bare"
										size="sm"
										label="Open a folder as a project"
										onClick={() => workspace.setAddProjectOpen(true)}
									>
										<PlusIcon />
									</IconButton>
								</Show>
							}
						>
							{/* Bind to this route’s slot. Its accessor is invalid as soon as the next
							    route clears the old actions during a soft navigation. */}
							{(actions) => <div class="desk-panel-actions">{actions()}</div>}
						</Show>
					</div>
					<div class="desk-local-list">
						<Show
							when={showingContext()}
							fallback={
								<Loading
									fallback={
										<ScreenState kind="loading" variant="compact" title="Loading projects…" />
									}
								>
									<ProjectTree />
								</Loading>
							}
						>
							<Errored
								fallback={() => (
									<ScreenState
										kind="error"
										variant="compact"
										title={`Could not load the ${section()} list`}
										action={
											<button
												type="button"
												class="desk-recover focus-ring"
												onClick={() => setProjectsIn(section())}
											>
												Show projects
											</button>
										}
									/>
								)}
							>
								<Loading
									fallback={
										<ScreenState kind="loading" variant="compact" title={`Loading ${section()}…`} />
									}
								>
									{props.settings ? props.settings() : shell.panel()?.()}
								</Loading>
							</Errored>
						</Show>
					</div>
				</nav>

				<nav class="desk-destinations" aria-label="Destinations">
					<h2 class="desk-group-title">Workspace</h2>
					<For each={fast()}>
						{(view) => (
							<a
								class="desk-command focus-ring"
								href={workspaceHref(view.href(workspace.currentSlug()))}
								aria-label={
									view.match === "/inbox" && inboxStore.unread() > 0
										? `Inbox, ${inboxStore.unread()} unread`
										: view.label
								}
								aria-current={
									current(view.match) && !(view.match === "/home" && current("/home/more"))
										? "page"
										: undefined
								}
							>
								{view.icon()}
								<span>{view.label}</span>
								<Show when={view.match === "/inbox" && inboxStore.unread() > 0}>
									<span class="desk-count" aria-hidden="true">
										{inboxStore.unread()}
									</span>
								</Show>
							</a>
						)}
					</For>
					<Menu
						label="More"
						width="md:w-56"
						placement="bottom-start"
						triggerClass={`desk-command desk-more focus-ring ${current("/home/more") || extra().some((view) => current(view.match)) ? "desk-more-current" : ""}`}
						trigger={
							<>
								<MoreIcon />
								<span>More tools</span>
							</>
						}
						groups={[
							{
								items: [
									{
										id: "all",
										label: "All tools",
										icon: <MoreIcon />,
										trailing: current("/home/more") ? <CheckIcon /> : undefined,
									},
								],
							},
							{
								label: "Project and workspace tools",
								items: extra().map((view) => ({
									id: view.match,
									label: view.label,
									icon: view.icon(),
									trailing: current(view.match) ? <CheckIcon /> : undefined,
								})),
							},
						]}
						onSelect={(id) => {
							if (id === "all") {
								navigate("/home/more");
								return;
							}
							const view = extra().find((choice) => choice.match === id);
							if (view) navigate(view.href(workspace.currentSlug()));
						}}
					/>
				</nav>
			</div>
			<footer class="desk-workbench-foot">
				<UsageRings />
				<div class="desk-account">
					<AccountMenu showShortcuts />
					<a
						class="desk-settings focus-ring"
						href={workspaceHref("/settings")}
						aria-label="Settings"
						title="Settings"
					>
						<SettingsIcon />
					</a>
				</div>
				<Show when={terminals()}>
					<MachineBadge />
				</Show>
			</footer>
		</div>
	);
}

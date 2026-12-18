import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Errored, Loading, Show } from "solid-js";

import { BellIcon, Count, EditIcon, IconButton, JOINED_BUTTON, Row, Text } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { inboxStore } from "@/modules/inbox";
import { useWorkspace } from "@/modules/projects";

import { useShell } from "../context/shell-context";

import { PhoneSymbol } from "./phone-symbols";
import { PROJECT_PAGE, ProjectSwitcher } from "./project-switcher";
import { sectionTitle } from "./sidebar";

/**
 * Where you are, as the Figma top bar's breadcrumb: the section in the muted ink, then — on a
 * project's page (board, files, pull requests, notes) — the project, which switches to another
 * project's same page.
 */
export function Breadcrumb(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	// A step after the section: the project of a project's page, or the screen's own (a view).
	const projectPage = () => PROJECT_PAGE.test(location.pathname) || shell.crumb() !== null;

	return (
		<Row gap={1.5} class="min-w-0">
			<Text
				as="span"
				tone={projectPage() ? "default" : "strong"}
				weight={projectPage() ? "regular" : "medium"}
				truncate
				class="shrink-0"
			>
				{sectionTitle(location.pathname)}
			</Text>
			<Show when={shell.crumb()}>
				{(crumb) => (
					<>
						<Text as="span" tone="subtle" aria-hidden="true">
							/
						</Text>
						<strong aria-current="page" class="min-w-0 truncate font-medium text-body text-fg">
							{crumb()()}
						</strong>
					</>
				)}
			</Show>
			<Show when={!shell.crumb() && PROJECT_PAGE.test(location.pathname)}>
				<Text as="span" tone="subtle" aria-hidden="true">
					/
				</Text>
				<Loading fallback={<span />}>
					<Row gap={2} class="min-w-0">
						<span class="min-w-0">
							<ProjectSwitcher />
						</span>
						{/* The count is optional. A slow or failed Board request must not hide the
							project switcher or prevent the Board from offering its own retry. */}
						<Errored fallback={() => null}>
							<Loading fallback={null}>
								<Show when={workspace.activeSlug()}>
									<Text
										as="span"
										size="caption"
										tone="subtle"
										tabular
										class="hidden shrink-0 whitespace-nowrap sm:inline"
									>
										{workspace.tasks().length} task{workspace.tasks().length === 1 ? "" : "s"}
									</Text>
								</Show>
							</Loading>
						</Errored>
					</Row>
				</Loading>
			</Show>
		</Row>
	);
}

/**
 * A new thread, in this project if one is open: the phone header's action, in thumb reach and the
 * same on every screen. On its own a round button; `joined`, the last segment of a screen's pill
 * (a thread puts its context and details beside it). A screen's other actions sit in its pane.
 */
export function NewThreadButton(props: { joined?: boolean }): JSX.Element {
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const open = () => {
		const slug = workspace.currentSlug();
		navigate(slug ? `/chat/${slug}` : "/chat");
	};
	return (
		<Show
			when={props.joined}
			fallback={
				<IconButton label="New thread" variant="secondary" shape="round" size="lg" onClick={open}>
					<EditIcon />
				</IconButton>
			}
		>
			<button type="button" aria-label="New thread" class={JOINED_BUTTON} onClick={open}>
				<EditIcon />
			</button>
		</Show>
	);
}

/** The desktop top bar (52px, the Figma Top bar): the screen's tabs, or the breadcrumb. */
export function TitleBar(): JSX.Element {
	const shell = useShell();
	const workspace = useWorkspace();
	const location = useLocation();
	const projectName = () => workspace.currentProject()?.name;
	const belongsToProject = () =>
		PROJECT_PAGE.test(location.pathname) || /^\/chat\/[^/]+/.test(location.pathname);

	return (
		<header
			data-desk-header
			class="rule-fade-b flex h-13 shrink-0 select-none items-center gap-2 pr-3 pl-5"
		>
			{/* This is navigation, not another document heading. When a view doesn't provide
			    its own h1 (the Board's lanes, for example), make its location the accessible
			    fallback without cloning controls or moving focus. */}
			<h1 class="desk-fallback-title sr-only">
				{sectionTitle(location.pathname)}
				{belongsToProject() && projectName() ? `: ${projectName()}` : ""}
			</h1>
			<div class="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]">
				<Show
					when={shell.tabs()}
					fallback={
						<nav class="min-w-0" aria-label="Breadcrumb">
							<Breadcrumb />
						</nav>
					}
				>
					{(tabs) => (
						<>
							<Show when={belongsToProject() && projectName()}>
								{(name) => (
									<span class="desk-project-context" title={name()}>
										<span class="sr-only">Project: </span>
										<span>{name()}</span>
										<i aria-hidden="true">/</i>
									</span>
								)}
							</Show>
							{tabs()()}
						</>
					)}
				</Show>
			</div>
			<Show when={shell.actions()}>
				{(actions) => <div class="flex shrink-0 items-center gap-2">{actions()()}</div>}
			</Show>
		</header>
	);
}

/**
 * The phone header (the Figma mobile header): a round button for the drawer, where you are in
 * the middle, and a round button for a new thread — 44px each, 16px from the edges.
 */
export function TopBar(): JSX.Element {
	const shell = useShell();
	const location = useLocation();

	return (
		<header class="phone-top z-30 shrink-0 pt-safe">
			<Row gap={2} class="phone-top-row h-16 px-4">
				<Show
					when={shell.leading()}
					fallback={
						<IconButton
							label="Open navigation"
							aria-expanded={shell.drawerOpen() ? "true" : "false"}
							class="phone-menu-trigger"
							aria-haspopup="dialog"
							variant="secondary"
							shape="round"
							size="lg"
							onClick={() => shell.setDrawerOpen(true)}
						>
							<PhoneSymbol name="menu" />
						</IconButton>
					}
				>
					{(leading) => <>{leading()()}</>}
				</Show>
				<div class="flex min-w-0 flex-1 items-center justify-center-safe overflow-x-auto [scrollbar-width:none]">
					<Show when={!shell.heading()} fallback={<>{shell.heading()?.()}</>}>
						<Show
							when={shell.tabs()}
							fallback={
								<Show
									when={PROJECT_PAGE.test(location.pathname)}
									fallback={
										<div class="flex w-full min-w-0 flex-col items-center">
											<Text
												as="h1"
												tone="strong"
												weight="medium"
												size="body-lg"
												class="max-w-full"
												truncate
											>
												{sectionTitle(location.pathname)}
											</Text>
											<Show when={shell.subtitle()}>
												{(subtitle) => (
													<Text size="caption" tone="subtle" class="max-w-full" truncate>
														{subtitle()()}
													</Text>
												)}
											</Show>
										</div>
									}
								>
									<Loading fallback={<span />}>
										<h1 class="min-w-0 max-w-full">
											<ProjectSwitcher />
										</h1>
									</Loading>
								</Show>
							}
						>
							{(tabs) => (
								<div class="flex w-full min-w-0 flex-col items-center">
									{tabs()()}
									<Show when={shell.subtitle()}>
										{(subtitle) => (
											<Text size="caption" tone="subtle" class="max-w-full" truncate>
												{subtitle()()}
											</Text>
										)}
									</Show>
								</div>
							)}
						</Show>
					</Show>
				</div>
				<Show when={inboxStore.unread() > 0 && location.pathname !== "/inbox"}>
					<a
						class="phone-tool relative"
						href={workspaceHref("/inbox")}
						aria-label={`Inbox, ${inboxStore.unread()} unread`}
					>
						<BellIcon size="lg" />
						<span class="absolute -right-1 -top-1">
							<Count>{inboxStore.unread() > 99 ? "99+" : inboxStore.unread()}</Count>
						</span>
					</a>
				</Show>
				<Show when={shell.trailing()} fallback={<NewThreadButton />}>
					{(trailing) => <>{trailing()()}</>}
				</Show>
			</Row>
		</header>
	);
}

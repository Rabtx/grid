import { useMatch, useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";

import {
	AgentLogo,
	Avatar,
	Button,
	IconButton,
	Menu,
	MoreIcon,
	iconButton,
	PullGroupLabel,
	PullListRow,
	PullPanelRow,
	RestoreIcon,
	SearchInput,
	SearchIcon,
	Segmented,
	SparklesIcon,
	Text,
	TextLink,
} from "@/kit";
import "@/kit/delivery-mobile.css";
import "@/kit/delivery-desktop.css";
import "./pull-workbench.css";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { agentName } from "@/modules/chat/stores/providers";
import { placementsStore } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { ShellSlot, useShell } from "@/modules/shell";

import { agentOf, madeBy, pullLine, pullTone } from "../lib/pull-look";
import { pullsService } from "../services/pulls.service";
import type { PullState, PullSummary } from "../types/github.types";

import { PullChanges } from "./pull-changes";
import { PullDocument } from "./pull-document";
import { ReviewsDialog } from "./reviews-dialog";

const NEEDS_GITHUB = /connect github/i;
const NEEDS_FOLDER = /choose this project's folder/i;

const STATES = [
	{ value: "open", label: "Open" },
	{ value: "merged", label: "Merged" },
	{ value: "closed", label: "Closed" },
] as const satisfies readonly { value: PullState; label: string }[];

function message(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

/**
 * A project's pull requests on GitHub (Figma 18 · Pull requests): those waiting on your review and
 * the rest open, in the panel; the open one as a document, or its changes to review. Each has its
 * own address (`/pulls/grid/142`, `/pulls/grid/142/changes`); phones list them first, with Open,
 * Merged and Closed.
 */
export function PullsScreen(): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const shell = useShell();
	const navigate = useNavigate();
	const match = useMatch(() => "/pulls/:slug/:number?/:view?");
	const [search, setSearch] = useSearchParams<{ pr?: string; state?: string; q?: string }>();
	const slug = () => match()?.params.slug ?? "";
	const number = () => {
		const value = Number(match()?.params.number);
		return Number.isInteger(value) && value > 0 ? value : null;
	};
	const reviewing = () => match()?.params.view === "changes";
	/** The project's review agent's settings and latest reviews are open. */
	const [reviewAgent, setReviewAgent] = createSignal(false);
	const state = (): PullState =>
		STATES.some((option) => option.value === search.state) ? (search.state as PullState) : "open";
	const scope = () => placementsStore.scopeOf(slug());
	const query = () => search.q ?? "";
	const setQuery = (q: string) =>
		setSearch({ q: q || undefined }, { replace: true, scroll: false });
	const lens = () => {
		const params = new URLSearchParams();
		if (state() !== "open") params.set("state", state());
		if (query()) params.set("q", query());
		return params.size ? `?${params}` : "";
	};
	const href = (pull: number, view?: "changes") =>
		workspaceHref(`/pulls/${slug()}/${pull}${view ? `/${view}` : ""}${lens()}`);

	// Links from before each pull request had its own address (`?pr=12`) land on it.
	createEffect(
		() => [search.pr, slug()] as const,
		([pr, project]) => {
			if (pr && project) navigate(`/pulls/${project}/${pr}${untrack(lens)}`, { replace: true });
		},
	);

	const [open, setOpen] = createSignal<PullSummary[] | null>(null);
	const [waiting, setWaiting] = createSignal<Set<number>>(new Set());
	const [reviewQueueUnavailable, setReviewQueueUnavailable] = createSignal(false);
	const [others, setOthers] = createSignal<PullSummary[] | null>(null);
	const [openError, setOpenError] = createSignal<string | null>(null);
	const [otherError, setOtherError] = createSignal<string | null>(null);
	const error = () => (state() === "open" ? openError() : otherError());
	let openScope = "",
		otherScope = "",
		openRequest = 0,
		otherRequest = 0;
	const [revision, setRevision] = createSignal(0);
	const [openLimit, setOpenLimit] = createSignal(100);
	const [othersLimit, setOthersLimit] = createSignal(100);

	createEffect(
		() => slug(),
		() => {
			setOpenLimit(100);
			setOthersLimit(100);
		},
	);

	createEffect(
		() => [auth.token(), slug(), workspace.folders()[slug()], revision(), openLimit()] as const,
		([token, project, folder, _rev, limit]) => {
			const request = ++openRequest;
			const key = JSON.stringify([token, project, folder]);
			if (openScope !== key) {
				setOpen(null);
				setWaiting(new Set<number>());
				setReviewQueueUnavailable(false);
				openScope = key;
			}
			setOpenError(null);
			if (!token || !project) return;
			if (!folder) {
				setOpenError("Choose this project's folder");
				return;
			}
			void Promise.all([
				pullsService.list(token, project, "open", "open", limit),
				pullsService.list(token, project, "review", "open", limit).catch(() => null),
			]).then(
				([all, review]) => {
					if (request !== openRequest || project !== untrack(slug)) return;
					setReviewQueueUnavailable(review === null);
					setWaiting(new Set((review ?? []).map((pull) => pull.number)));
					setOpen(all ?? []);
				},
				(cause) => {
					if (request === openRequest && project === untrack(slug))
						setOpenError(message(cause, "Could not read the pull requests"));
				},
			);
		},
	);

	// Merged and closed are read when asked for.
	createEffect(
		() =>
			[
				auth.token(),
				slug(),
				workspace.folders()[slug()],
				state(),
				revision(),
				othersLimit(),
			] as const,
		([token, project, folder, wanted, _rev, limit]) => {
			const request = ++otherRequest;
			const key = JSON.stringify([token, project, folder, wanted]);
			if (otherScope !== key) {
				setOthers(null);
				otherScope = key;
			}
			setOtherError(null);
			if (!token || !project || wanted === "open") return;
			if (!folder) {
				setOtherError("Choose this project's folder");
				return;
			}
			void pullsService.list(token, project, "open", wanted, limit).then(
				(list) => {
					if (request === otherRequest && project === untrack(slug) && wanted === untrack(state))
						setOthers(list);
				},
				(cause) => {
					if (request === otherRequest && project === untrack(slug) && wanted === untrack(state))
						setOtherError(message(cause, "Could not read the pull requests"));
				},
			);
		},
	);

	const matches = (pull: PullSummary) => {
		const terms = query().trim().toLowerCase().split(/\s+/);
		const haystack = [`#${pull.number}`, pull.title, pull.author, madeBy(pull), pull.branch]
			.join(" ")
			.toLowerCase();
		return terms.every((term) => haystack.includes(term));
	};
	const filteredOpen = createMemo(() => (open() ?? []).filter(matches));
	const filteredOthers = createMemo(() => (others() ?? []).filter(matches));
	const needsYou = createMemo(() => filteredOpen().filter((pull) => waiting().has(pull.number)));
	const rest = createMemo(() => filteredOpen().filter((pull) => !waiting().has(pull.number)));
	const who = (pull: PullSummary) => {
		const agent = agentOf(pull);
		return agent ? (
			<AgentLogo id={agent} name={agentName(agent, scope())} />
		) : (
			<Avatar name={pull.author} size="xs" />
		);
	};
	const panelRows = (list: readonly PullSummary[], waitingOnYou: boolean, closed?: string) => (
		<For each={list} keyed={(pull) => pull.number}>
			{(pull) => (
				<PullPanelRow
					href={href(pull().number)}
					title={pull().title}
					time={relativeTime(pull().updatedAt)}
					line={pullLine(pull())}
					tone={pullTone(pull(), waitingOnYou, closed)}
					who={who(pull())}
					current={number() === pull().number}
				/>
			)}
		</For>
	);
	const listRows = (list: readonly PullSummary[], waitingOnYou: boolean, closed?: string) => (
		<div class="project-pull-list">
			<For each={list} keyed={(pull) => pull.number}>
				{(pull) => (
					<PullListRow
						href={href(pull().number)}
						title={pull().title}
						line={`#${pull().number} · ${madeBy(pull())} · ${relativeTime(pull().updatedAt)}`}
						identity={`#${pull().number}`}
						owner={madeBy(pull())}
						updated={relativeTime(pull().updatedAt)}
						tone={pullTone(pull(), waitingOnYou, closed)}
						who={who(pull())}
						checks={pull().checks}
					/>
				)}
			</For>
		</div>
	);

	/** Why there is nothing to list: GitHub to connect, a folder to choose, or something else. */
	const problem = () => (
		<Show when={error()}>
			{(reason) => (
				<Show
					when={NEEDS_GITHUB.test(reason())}
					fallback={
						<Show
							when={NEEDS_FOLDER.test(reason())}
							fallback={
								<ScreenState
									kind="error"
									title="Could not load pull requests"
									description={reason()}
									action={
										<Button size="sm" onClick={() => setRevision((n) => n + 1)}>
											Try again
										</Button>
									}
								/>
							}
						>
							<ScreenState
								kind="empty"
								title="Choose this project's folder"
								description="Grid needs the project folder on its runner to find this repository."
								action={
									<div class="flex flex-wrap gap-2">
										<Button size="sm" onClick={() => workspace.chooseFolderFor(slug())}>
											Choose folder
										</Button>
										<Button size="sm" variant="ghost" onClick={workspace.refreshFolders}>
											Retry connection
										</Button>
									</div>
								}
							/>
						</Show>
					}
				>
					<ScreenState
						kind="empty"
						title="Connect GitHub"
						description="Review, merge and comment on pull requests from Grid."
						action={
							<TextLink tone="accent" href={workspaceHref("/settings/connectors")}>
								Open Connectors
							</TextLink>
						}
					/>
				</Show>
			)}
		</Show>
	);

	const reviewQueueStatus = () => (
		<Show when={state() === "open" && !error() && reviewQueueUnavailable()}>
			<ScreenState
				kind="error"
				variant="compact"
				title="Review assignments unavailable"
				description="All open pull requests are listed below."
				action={
					<Button size="sm" onClick={() => setRevision((n) => n + 1)}>
						Retry assignments
					</Button>
				}
			/>
		</Show>
	);

	const loading = () => <ScreenState kind="loading" title="Loading pull requests" />;

	const queueOpen = () => shell.desktop() && number() === null;
	const projectName = () =>
		workspace.projects().find((item) => item.slug === slug())?.name || slug();
	const openCount = () => open()?.length ?? 0;
	const selector = () => (
		<Segmented<PullState>
			block
			label="Which pull requests"
			value={state()}
			onChange={(value) => setSearch({ state: value === "open" ? undefined : value })}
			options={STATES.map((option) => ({
				...option,
				count: option.value === "open" && open() ? openCount() || undefined : undefined,
				countTone: "quiet" as const,
			}))}
		/>
	);
	const queueSearch = () => (
		<SearchInput
			icon={<SearchIcon size="sm" />}
			aria-label="Filter loaded pull requests"
			placeholder="Filter loaded pull requests…"
			value={query()}
			onInput={(e) => setQuery(e.currentTarget.value)}
		/>
	);
	const noMatches = () => (
		<ScreenState
			kind="empty"
			title="No matching pull requests"
			description="No loaded pull requests match this filter."
			action={
				<Button size="sm" onClick={() => setQuery("")}>
					Clear filter
				</Button>
			}
		/>
	);

	return (
		<div class="flex min-h-0 flex-1 flex-col">
			<ReviewsDialog open={reviewAgent()} project={slug()} onClose={() => setReviewAgent(false)} />
			<Show when={!queueOpen()}>
				<ShellSlot name="panelActions">
					<IconButton label="Review agent" size="sm" onClick={() => setReviewAgent(true)}>
						<SparklesIcon size="sm" />
					</IconButton>
					<IconButton label="Refresh" size="sm" onClick={() => setRevision((n) => n + 1)}>
						<RestoreIcon size="sm" />
					</IconButton>
				</ShellSlot>

				{/* The panel: what waits on your review, then the rest open. */}
				<ShellSlot name="panel">
					<div class="px-2 pt-1 pb-2">{selector()}</div>
					{problem()}
					{reviewQueueStatus()}
					<Show
						when={state() === "open"}
						fallback={
							<Show when={others()} fallback={<Show when={!error()}>{loading()}</Show>}>
								{(list) => (
									<Show when={!error()}>
										<Show
											when={list().length}
											fallback={
												<Text size="caption" tone="subtle" class="px-2 py-2">
													{state() === "merged"
														? "No merged pull requests."
														: "No closed pull requests."}
												</Text>
											}
										>
											<PullGroupLabel>{state() === "merged" ? "Merged" : "Closed"}</PullGroupLabel>
											<Show when={filteredOthers().length} fallback={noMatches()}>
												{panelRows(
													filteredOthers(),
													false,
													state() === "merged" ? "MERGED" : "CLOSED",
												)}
											</Show>
											<Show when={list().length >= othersLimit()}>
												<div class="flex flex-col gap-1 p-2">
													<Text size="caption" tone="subtle">
														Showing latest {list().length} pull requests. More exist on GitHub.
													</Text>
													<Button
														size="sm"
														variant="ghost"
														onClick={() => setOthersLimit((n) => n + 100)}
													>
														Load more
													</Button>
												</div>
											</Show>
										</Show>
									</Show>
								)}
							</Show>
						}
					>
						<Show when={open()} fallback={<Show when={!error()}>{loading()}</Show>}>
							<Show when={needsYou().length}>
								<PullGroupLabel>Needs your review</PullGroupLabel>
								{panelRows(needsYou(), true)}
							</Show>
							<Show when={rest().length}>
								<PullGroupLabel>Open</PullGroupLabel>
								{panelRows(rest(), false)}
							</Show>
							<Show when={!error() && query().trim() && openCount() > 0 && !filteredOpen().length}>
								{noMatches()}
							</Show>
							<Show when={!error() && openCount() === 0}>
								<Text size="caption" tone="subtle" class="px-2 py-2">
									No open pull requests.
								</Text>
							</Show>
							<Show when={open() && open()!.length >= openLimit()}>
								<div class="flex flex-col gap-1 p-2">
									<Text size="caption" tone="subtle">
										Showing latest {open()!.length} pull requests. More exist on GitHub.
									</Text>
									<Button size="sm" variant="ghost" onClick={() => setOpenLimit((n) => n + 100)}>
										Load more
									</Button>
								</div>
							</Show>
						</Show>
					</Show>
				</ShellSlot>
			</Show>

			<Show
				when={number()}
				keyed
				fallback={
					<div class="project-pulls project-record min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter pt-2 pb-6">
						<header class="delivery-page-title delivery-pulls-title">
							<div>
								<span class="delivery-context hidden lg:block">{projectName()}</span>
								<h1>Pull requests</h1>
								<Show when={state() === "open" ? open() : others()}>
									{(items) => (
										<p>
											{state() === "open" && needsYou().length
												? `${needsYou().length} to review · `
												: ""}
											{items().length} {state()}
											{query().trim()
												? ` · ${state() === "open" ? filteredOpen().length : filteredOthers().length} matching`
												: ""}
										</p>
									)}
								</Show>
							</div>
							<Menu
								label="Pull request options"
								title="Pull request options"
								trigger={<MoreIcon />}
								triggerClass={iconButton({ size: "lg", shape: "round" })}
								groups={[
									{
										items: [
											{ id: "review", label: "Review agent" },
											{ id: "refresh", label: "Refresh" },
										],
									},
								]}
								onSelect={(id) =>
									id === "review" ? setReviewAgent(true) : setRevision((n) => n + 1)
								}
							/>
						</header>
						<Show
							when={shell.desktop()}
							fallback={
								<>
									{selector()}
									<Show when={query()}>{queueSearch()}</Show>
								</>
							}
						>
							<div class="delivery-queue-toolbar">
								{selector()}
								{queueSearch()}
							</div>
						</Show>
						{problem()}
						{reviewQueueStatus()}
						<Show
							when={state() === "open"}
							fallback={
								<Show when={others()} fallback={<Show when={!error()}>{loading()}</Show>}>
									{(list) => (
										<Show when={!error()}>
											<Show
												when={list().length}
												fallback={
													<ScreenState
														kind="empty"
														title={state() === "merged" ? "Nothing merged yet" : "Nothing closed"}
													/>
												}
											>
												<div class="flex flex-col pt-2">
													<Show when={filteredOthers().length} fallback={noMatches()}>
														{listRows(
															filteredOthers(),
															false,
															state() === "merged" ? "MERGED" : "CLOSED",
														)}
													</Show>
												</div>
												<Show when={list().length >= othersLimit()}>
													<div class="flex flex-col items-center gap-1 pt-4 pb-2">
														<Text size="caption" tone="subtle">
															Showing latest {list().length} pull requests. More exist on GitHub.
														</Text>
														<Button
															size="sm"
															variant="secondary"
															onClick={() => setOthersLimit((n) => n + 100)}
														>
															Load more
														</Button>
													</div>
												</Show>
											</Show>
										</Show>
									)}
								</Show>
							}
						>
							<Show when={open()} fallback={<Show when={!error()}>{loading()}</Show>}>
								<Show when={needsYou().length}>
									<PullGroupLabel phone>Needs your review</PullGroupLabel>
									{listRows(needsYou(), true)}
								</Show>
								<Show when={rest().length}>
									<PullGroupLabel phone>Open</PullGroupLabel>
									{listRows(rest(), false)}
								</Show>
								<Show
									when={!error() && query().trim() && openCount() > 0 && !filteredOpen().length}
								>
									{noMatches()}
								</Show>
								<Show when={!error() && openCount() === 0}>
									<ScreenState kind="empty" title="No open pull requests" />
								</Show>
								<Show when={open() && open()!.length >= openLimit()}>
									<div class="flex flex-col items-center gap-1 pt-4 pb-2">
										<Text size="caption" tone="subtle">
											Showing latest {open()!.length} pull requests. More exist on GitHub.
										</Text>
										<Button
											size="sm"
											variant="secondary"
											onClick={() => setOpenLimit((n) => n + 100)}
										>
											Load more
										</Button>
									</div>
								</Show>
							</Show>
						</Show>
					</div>
				}
			>
				{(pull) => (
					<Show
						when={reviewing()}
						fallback={
							<PullDocument
								project={slug()}
								number={pull}
								changesHref={href(pull, "changes")}
								queueHref={workspaceHref(`/pulls/${slug()}${lens()}`)}
								onBack={() => navigate(`/pulls/${slug()}${lens()}`)}
								onChanged={() => setRevision((n) => n + 1)}
							/>
						}
					>
						<PullChanges
							documentHref={href(pull)}
							project={slug()}
							number={pull}
							onBack={() => navigate(href(pull))}
							onChanged={() => setRevision((n) => n + 1)}
						/>
					</Show>
				)}
			</Show>
		</div>
	);
}

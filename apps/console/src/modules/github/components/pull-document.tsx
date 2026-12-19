import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createUniqueId, Show, untrack } from "solid-js";

import {
	AgentLogo,
	Avatar,
	BackIcon,
	Button,
	button,
	Dialog,
	EntryIcon,
	ExternalIcon,
	EyeIcon,
	type HistoryRow,
	IconButton,
	iconButton,
	LinkButton,
	Menu,
	type MenuGroup,
	MoreIcon,
	notify,
	Prose,
	PullBranch,
	PullColumn,
	PullFacts,
	type PullFactItem,
	PullFileRow,
	PullHistoryGraph,
	PullMergeBar,
	PullReviewRow,
	PullSection,
	PullStat,
	SidebarIcon,
	Text,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { useAuth } from "@/modules/auth";
import { renderMarkdown } from "@/modules/chat/lib/markdown";
import { agentName } from "@/modules/chat/stores/providers";
import { placementsStore } from "@/modules/environments";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { workspaceHref } from "@/lib/active-workspace";
import { ShellSlot, useShell } from "@/modules/shell";

import {
	aheadBehind,
	agentOf,
	checksFact,
	conflictsFact,
	madeBy,
	mergeLine,
	reviewFact,
	reviewSummary,
} from "../lib/pull-look";
import { mergeBlocker } from "../lib/pulls";
import { pullsService } from "../services/pulls.service";
import { reviewsService } from "../services/reviews.service";
import type {
	MergeMethod,
	PullCommit,
	PullDetail,
	PullHistory,
	PullReview,
} from "../types/github.types";

import { FixWithAgentSheet } from "./fix-with-agent-sheet";

const MERGE_VERB: Record<MergeMethod, string> = {
	squash: "Squash and merge",
	merge: "Merge",
	rebase: "Rebase and merge",
};

function message(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

/**
 * A pull request as a document (Figma 18 · Pull request): its title, where it goes and who made
 * it, the facts (checks, review, conflicts), what changed, its files, its history on the base,
 * the review so far, and the merge bar.
 */
export function PullDocument(props: {
	project: string;
	number: number;
	changesHref: string;
	queueHref: string;
	onBack: () => void;
	/** Something changed on GitHub: the list reads again. */
	onChanged: () => void;
}): JSX.Element {
	const auth = useAuth(),
		shell = useShell(),
		detailsId = createUniqueId();
	const [properties, setProperties] = createSignal(true);
	const scope = () => placementsStore.scopeOf(props.project);
	const nameOf = (agent: string) => agentName(agent, scope());
	const [pull, setPull] = createSignal<PullDetail | null>(null);
	const [history, setHistory] = createSignal<PullHistory | null>(null);
	const [review, setReview] = createSignal<PullReview | null>(null);
	const [error, setError] = createSignal<string | null>(null);
	const [historyError, setHistoryError] = createSignal(false);
	const [reviewError, setReviewError] = createSignal(false);
	let request = 0;
	const [busy, setBusy] = createSignal(false);
	const [merging, setMerging] = createSignal<MergeMethod | null>(null);
	const [fixing, setFixing] = createSignal(false);

	function load(): void {
		const token = auth.token();
		const { project, number } = props;
		if (!token) return;
		const generation = ++request;
		const still = () =>
			generation === request &&
			token === untrack(auth.token) &&
			project === untrack(() => props.project) &&
			number === untrack(() => props.number);
		setHistoryError(false);
		setReviewError(false);
		pullsService.view(token, project, number).then(
			(next) => {
				if (!still()) return;
				setPull(next);
				setError(null);
			},
			(cause) => {
				if (still()) setError(message(cause, "Could not open this pull request"));
			},
		);
		// The history and the review fill in after: the document reads without them.
		pullsService.history(token, project, number).then(
			(next) => {
				if (still()) setHistory(next);
			},
			() => {
				if (still()) setHistoryError(true);
			},
		);
		pullsService.review(token, project, number).then(
			(next) => {
				if (still()) setReview(next);
			},
			() => {
				if (still()) setReviewError(true);
			},
		);
	}

	createEffect(
		() => [auth.token(), props.project, props.number] as const,
		() => {
			setPull(null);
			setHistory(null);
			setReview(null);
			setError(null);
			untrack(load);
		},
	);

	/** Do something on GitHub, then read the pull request (and the list) again. */
	async function act(work: (token: string) => Promise<void>, done: string): Promise<boolean> {
		const token = auth.token();
		if (!token || busy()) return false;
		setBusy(true);
		try {
			await work(token);
			notify({ title: done, tone: "success" });
			load();
			props.onChanged();
			return true;
		} catch (cause) {
			notify({ title: message(cause, "GitHub did not do that"), tone: "danger" });
			return false;
		} finally {
			setBusy(false);
		}
	}

	const facts = createMemo((): PullFactItem[] => {
		const current = pull();
		if (!current) return [];
		const said = reviewFact(current, review(), nameOf);
		return [
			checksFact(current.checkList),
			said && {
				...said,
				lead: said.agent ? <AgentLogo id={said.agent} name={nameOf(said.agent)} /> : undefined,
			},
			conflictsFact(current),
		].filter((fact): fact is PullFactItem => Boolean(fact));
	});

	const commitRow = (
		commit: PullCommit,
		lane: HistoryRow["lane"],
		extra: Partial<HistoryRow> = {},
	): HistoryRow => ({
		key: commit.sha,
		subject: commit.subject,
		lane,
		who: commit.agent ? (
			<AgentLogo id={commit.agent} name={nameOf(commit.agent)} />
		) : (
			<Avatar name={commit.author} size="xs" />
		),
		when: commit.at ? relativeTime(commit.at) : "",
		...(commit.tags[0] ? { ref: { name: commit.tags[0], tone: "base" as const } } : {}),
		...extra,
	});
	/** The history as the graph draws it: the base's tip, the branch's commits, where it left. */
	const rows = createMemo((): HistoryRow[] => {
		const shown = history();
		const current = pull();
		if (!shown || !current) return [];
		return [
			...(shown.baseTip
				? [commitRow(shown.baseTip, "base", { ref: { name: shown.base, tone: "base" } })]
				: []),
			...shown.commits.map((commit, index) =>
				commitRow(
					commit,
					"branch",
					index === 0 ? { head: true, ref: { name: current.branch, tone: "branch" } } : {},
				),
			),
			...(shown.mergeBase ? [commitRow(shown.mergeBase, "fork")] : []),
		];
	});

	const summary = () => {
		const shown = review();
		const current = pull();
		return shown && current ? reviewSummary(shown, current.author, nameOf) : null;
	};

	const menuGroups = (phone = false): MenuGroup[] => {
		const current = pull();
		if (!current) return [];
		const external: MenuGroup[] = phone
			? [{ items: [{ id: "github", label: "Open on GitHub", icon: <ExternalIcon size="sm" /> }] }]
			: [];
		if (current.state !== "OPEN") return external;
		return [
			{
				items: [
					{ id: "fix", label: "Fix with an agent" },
					{ id: "review", label: "Review with the agent" },
					current.draft
						? { id: "ready", label: "Ready for review" }
						: { id: "draft", label: "Back to draft" },
				],
			},
			{
				items: [
					{ id: "merge", label: "Merge with a merge commit" },
					{ id: "rebase", label: "Rebase and merge" },
				],
			},
			...external,
			{ items: [{ id: "close", label: "Close pull request", danger: true }] },
		];
	};
	const onMenu = (id: string) => {
		if (id === "github") {
			const url = pull()?.url;
			if (url) window.open(url, "_blank", "noopener,noreferrer");
		} else if (id === "fix") setFixing(true);
		else if (id === "review")
			void act(
				(token) => reviewsService.run(token, props.project, props.number).then(() => undefined),
				"Reviewing: the agent's review is posted here when it is done",
			);
		else if (id === "ready" || id === "draft" || id === "close")
			void act(
				(token) => pullsService.act(token, props.project, props.number, id),
				id === "ready"
					? "Ready for review"
					: id === "draft"
						? "Back to draft"
						: "Pull request closed",
			);
		else if (id === "merge" || id === "rebase") setMerging(id);
	};
	const menu = (phone: boolean) => (
		<Show when={menuGroups(phone).length}>
			<Menu
				label="Pull request"
				title={phone ? "Pull request" : undefined}
				trigger={<MoreIcon />}
				triggerClass={
					phone
						? iconButton({ size: "lg", shape: "round", variant: "secondary" })
						: iconButton({ size: "sm" })
				}
				placement="bottom-end"
				groups={menuGroups(phone)}
				onSelect={onMenu}
			/>
		</Show>
	);

	const blocker = () => {
		const current = pull();
		if (!current) return null;
		return mergeBlocker(current) ?? (current.checks === "failing" ? "Checks are failing" : null);
	};

	return (
		<div class="delivery-pull-document project-record flex min-h-0 flex-1 flex-col">
			<ShellSlot name="crumb">#{props.number}</ShellSlot>
			<ShellSlot name="actions">
				<Show when={pull()}>
					{(current) => (
						<a
							href={current().url}
							target="_blank"
							rel="noopener noreferrer"
							class={button({ size: "sm", variant: "ghost" })}
						>
							<ExternalIcon size="sm" />
							Open on GitHub
						</a>
					)}
				</Show>
				{menu(false)}
			</ShellSlot>
			<ShellSlot name="heading">
				<div class="flex min-w-0 flex-col items-center">
					<Text as="span" tone="strong" weight="medium" size="body-lg" truncate>
						Pull request
					</Text>
					<Text size="caption" tone="subtle" truncate>
						{props.project}
					</Text>
				</div>
			</ShellSlot>
			<ShellSlot name="leading">
				<IconButton
					label="All pull requests"
					variant="secondary"
					shape="round"
					size="lg"
					onClick={props.onBack}
				>
					<BackIcon />
				</IconButton>
			</ShellSlot>
			<ShellSlot name="trailing">{menu(true)}</ShellSlot>

			<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
				<Show when={error()}>
					{(reason) => (
						<div class="mx-auto flex max-w-170 flex-col gap-2 p-4">
							<ScreenState
								kind="error"
								variant="detail"
								title="Could not open this pull request"
								description={reason()}
								action={
									<Button size="sm" onClick={load}>
										Try again
									</Button>
								}
							/>
						</div>
					)}
				</Show>
				<Show
					when={pull()}
					fallback={
						<Show when={!error()}>
							<PullColumn>
								<ScreenState kind="loading" title="Loading pull request" variant="detail" />
							</PullColumn>
						</Show>
					}
				>
					{(current) => (
						<PullColumn
							inspector={
								<Show when={shell.desktop() && properties()}>
									<aside
										id={detailsId}
										class="delivery-pr-inspector"
										aria-label="Pull request properties"
									>
										<h2>Properties</h2>
										<dl>
											<div>
												<dt>Author</dt>
												<dd>{madeBy(current())}</dd>
											</div>
											<div>
												<dt>Branch</dt>
												<dd>
													<code>{current().branch}</code>
												</dd>
											</div>
											<div>
												<dt>Target</dt>
												<dd>
													<code>{current().base}</code>
												</dd>
											</div>
											<Show when={current().createdAt}>
												{(stamp) => (
													<div>
														<dt>Opened</dt>
														<dd>
															<time datetime={stamp()} title={stamp()}>
																{relativeTime(stamp())}
															</time>
														</dd>
													</div>
												)}
											</Show>
											<div>
												<dt>Updated</dt>
												<dd>
													<time datetime={current().updatedAt} title={current().updatedAt}>
														{relativeTime(current().updatedAt)}
													</time>
												</dd>
											</div>
										</dl>
										<Show when={facts().length}>
											<h2>Review status</h2>
											<PullFacts facts={facts()} />
										</Show>
										<Show when={current().thread}>
											{(t) => (
												<a
													class="delivery-source focus-ring"
													href={workspaceHref(`/chat/${props.project}/${t().id}`)}
												>
													<span>Source thread</span>
													{t().title}
												</a>
											)}
										</Show>
									</aside>
								</Show>
							}
						>
							<header class="flex flex-col gap-3">
								<p class="delivery-record-label max-md:flex md:hidden lg:flex">
									<a class="delivery-context focus-ring hidden lg:inline" href={props.queueHref}>
										{props.project} / Pull requests
									</a>
									<span aria-hidden="true" class="hidden lg:inline">
										·
									</span>
									<span>
										{current().state === "MERGED"
											? "Merged"
											: current().state === "CLOSED"
												? "Closed"
												: current().draft
													? "Draft"
													: "Open"}
									</span>
									<span aria-hidden="true">·</span>
									<span>#{current().number}</span>
								</p>
								<Text as="h1" size="headline" tone="strong" weight="medium">
									{current().title}
								</Text>
								<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-fg-subtle lg:hidden [&_img]:size-3.5 [&_svg]:size-3.5">
									<span class="max-md:hidden lg:hidden">#{current().number}</span>
									<PullBranch from={current().branch} to={current().base} />
									<span aria-hidden="true">·</span>
									<Show
										when={agentOf(current())}
										fallback={<Avatar name={current().author} size="xs" />}
									>
										{(agent) => <AgentLogo id={agent()} name={nameOf(agent())} />}
									</Show>
									<span class="text-fg-muted">
										{madeBy(current())} · {relativeTime(current().createdAt ?? current().updatedAt)}
									</span>
								</div>
								<Show when={!shell.desktop()}>
									<PullFacts facts={facts()} />
								</Show>
								<div class="delivery-document-tools contents">
									<Show when={current().files.length > 0}>
										<a
											class="delivery-view-diff focus-ring md:hidden lg:inline-flex"
											href={props.changesHref}
										>
											<EyeIcon size="sm" />
											View changes <span>({current().files.length})</span>
										</a>
									</Show>
									<Show when={shell.desktop()}>
										<button
											type="button"
											class="delivery-panel-toggle focus-ring"
											aria-controls={properties() ? detailsId : undefined}
											aria-expanded={properties() ? "true" : "false"}
											onClick={() => setProperties((p) => !p)}
										>
											<SidebarIcon size="sm" /> Properties
										</button>
									</Show>
								</div>
							</header>

							<Show when={current().body.trim()}>
								<PullSection
									label="What changed"
									lead={
										agentOf(current()) ? (
											<AgentLogo
												id={agentOf(current()) ?? ""}
												name={nameOf(agentOf(current()) ?? "")}
											/>
										) : undefined
									}
								>
									<Prose html={renderMarkdown(current().body, { allowHtml: true })} />
								</PullSection>
							</Show>

							<PullSection
								label="Changes"
								aside={<PullStat added={current().additions} removed={current().deletions} />}
							>
								<div class="flex flex-col">
									{current().files.map((file) => (
										<PullFileRow
											icon={
												<EntryIcon name={file.path.split("/").pop() ?? file.path} folder={false} />
											}
											path={file.path}
											added={file.additions}
											removed={file.deletions}
											href={props.changesHref}
										/>
									))}
								</div>
							</PullSection>

							<PullSection
								label="History"
								aside={
									<Show when={history()}>
										{(shown) => (
											<>
												{current().state === "OPEN"
													? aheadBehind(shown())
													: `${shown().commits.length} commit${shown().commits.length === 1 ? "" : "s"}`}
											</>
										)}
									</Show>
								}
							>
								<Show
									when={history()}
									fallback={
										<ScreenState
											kind={historyError() ? "error" : "loading"}
											variant="compact"
											title={historyError() ? "History unavailable" : "Loading history"}
											action={
												historyError() ? (
													<Button size="sm" onClick={load}>
														Retry history
													</Button>
												) : undefined
											}
										/>
									}
								>
									{(shown) => (
										<PullHistoryGraph
											rows={rows()}
											foot={
												shown().behind && current().state === "OPEN" && !current().fork ? (
													<>
														{shown().base} moved on by {shown().behind} commit
														{shown().behind === 1 ? "" : "s"}.{" "}
														<LinkButton
															tone="accent"
															disabled={busy()}
															onClick={() =>
																void act(
																	(token) =>
																		pullsService.rebase(token, props.project, props.number),
																	`Rebased ${current().branch}`,
																)
															}
														>
															Rebase {current().branch}
														</LinkButton>
													</>
												) : undefined
											}
										/>
									)}
								</Show>
							</PullSection>

							<Show when={reviewError()}>
								<ScreenState
									kind="error"
									variant="compact"
									title="Review unavailable"
									description="The pull request is still available."
									action={
										<Button size="sm" onClick={load}>
											Retry review
										</Button>
									}
								/>
							</Show>
							<Show when={summary()}>
								{(said) => (
									<PullReviewRow
										mark={
											said().agent ? (
												<AgentLogo id={said().agent ?? ""} name={nameOf(said().agent ?? "")} />
											) : (
												<EyeIcon class="text-fg-subtle" />
											)
										}
										title={said().title}
										detail={said().detail || undefined}
										action={
											<a href={props.changesHref} class={button({ size: "sm" })}>
												<EyeIcon size="sm" />
												Review changes
											</a>
										}
									/>
								)}
							</Show>

							<Show
								when={current().state === "OPEN"}
								fallback={
									<PullMergeBar
										ready
										title={current().state === "MERGED" ? "Merged" : "Closed"}
										detail={
											current().state === "MERGED"
												? `Into ${current().base}`
												: "Closed without merging"
										}
										actions={null}
									/>
								}
							>
								<PullMergeBar
									ready={!blocker()}
									title={blocker() ?? "Ready to merge"}
									detail={mergeLine(current(), history()?.ahead ?? null)}
									actions={
										<>
											{/* GitHub does not let authors review their own pull requests. */}
											<Show when={review() && review()?.viewer !== current().author}>
												<a href={props.changesHref} class={button({ size: "md" })}>
													Request changes
												</a>
											</Show>
											<Button
												size="md"
												variant="primary"
												disabled={busy() || Boolean(mergeBlocker(current()))}
												onClick={() => setMerging("squash")}
											>
												Squash and merge
											</Button>
										</>
									}
								/>
							</Show>
						</PullColumn>
					)}
				</Show>
			</div>

			<Dialog
				open={merging() !== null}
				onClose={() => setMerging(null)}
				title={MERGE_VERB[merging() ?? "squash"]}
				description={
					merging() === "squash" && pull() && !pull()?.fork
						? `#${props.number} into ${pull()?.base}, then its branch ${pull()?.branch} is deleted. This cannot be undone from Grid.`
						: `#${props.number} into ${pull()?.base ?? "its base"}. This cannot be undone from Grid.`
				}
				footer={
					<>
						<Button onClick={() => setMerging(null)}>Cancel</Button>
						<Button
							variant="primary"
							disabled={busy()}
							onClick={() => {
								const method = merging();
								if (!method) return;
								const remove = method === "squash" && !pull()?.fork;
								void act(
									(token) => pullsService.merge(token, props.project, props.number, method, remove),
									"Pull request merged",
								).then(() => setMerging(null));
							}}
						>
							{MERGE_VERB[merging() ?? "squash"]}
						</Button>
					</>
				}
			>
				<Text tone="subtle">{pull()?.title}</Text>
			</Dialog>
			<FixWithAgentSheet
				open={fixing()}
				project={props.project}
				number={props.number}
				onClose={() => setFixing(false)}
				onStarted={() => props.onChanged()}
			/>
		</div>
	);
}

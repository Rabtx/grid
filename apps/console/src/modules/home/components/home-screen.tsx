import { useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import {
	AgentLogo,
	Alert,
	Avatar,
	Button,
	CardRow,
	DotLine,
	MainAside,
	SectionCard,
	Text,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { now as clockNow } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import {
	type Automation,
	automationsService,
} from "@/modules/automations/services/automations.service";
import { INBOX_KINDS, type InboxItem, inboxStore } from "@/modules/inbox";
import { projectsService, statusName, useWorkspace, workflowOf } from "@/modules/projects";
import { projectHomePath } from "@/modules/projects/lib/project-home";
import { ShellSlot, useShell } from "@/modules/shell";

import {
	dayLabel,
	greeting,
	LIMITS,
	movingTasks,
	needsYou,
	ownerLabel,
	type ProjectTask,
	recentlyDone,
	summary,
	upcoming,
} from "../lib/today";
import { FigmaPhoneHome } from "./figma-phone-home";
import { HomeNav } from "./home-nav";

/**
 * Every project's tasks, read together. A project that does not answer is named with its reason,
 * not fatal: the rest of the work in flight still shows.
 */
// Group the top six priority-sorted items without excluding work from any project.
function workGroups(entries: readonly ProjectTask[]): { name: string; entries: ProjectTask[] }[] {
	const groups = new Map<string, { name: string; entries: ProjectTask[] }>();
	for (const entry of entries) {
		const group = groups.get(entry.project.slug);
		if (group) group.entries.push(entry);
		else groups.set(entry.project.slug, { name: entry.project.name, entries: [entry] });
	}
	return [...groups.values()];
}
type MovingView = { entries: ProjectTask[]; failed: { name: string; reason: string }[] };

/** The next automations to run, or why they could not be read. */
type UpNextView = { items: Automation[]; failed: string | null };

/**
 * A read that waits for sign-in: never settles, so the part keeps showing its placeholder. The
 * memo runs again once there is a token, and that run is the one that answers.
 */
const untilSignedIn = <T,>(): Promise<T> => new Promise<T>(() => {});

const reasonOf = (cause: unknown, fallback: string) =>
	cause instanceof Error && cause.message ? cause.message : fallback;

/**
 * The first screen of the day: what needs you (the newest unread inbox items), the work in
 * flight across every project and who has it, and the automations that run next. Each row opens
 * the thing itself; each part links to its full list.
 */
export function HomeScreen(): JSX.Element {
	const shell = useShell();
	return (
		<Show when={shell.desktop()} fallback={<FigmaPhoneHome />}>
			<TodayScreen />
		</Show>
	);
}

export function TodayScreen(): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const shell = useShell();
	// Read inside the UI, so the greeting and the date turn over with the shared clock.
	const today = () => new Date(clockNow());
	const [boardRevision, retryBoards] = createSignal(0);
	const [scheduleRevision, retrySchedule] = createSignal(0);

	createEffect(
		() => auth.token(),
		(token) => {
			if (token) void inboxStore.load(token);
		},
	);

	const moving = createMemo(async (): Promise<MovingView> => {
		boardRevision();
		const token = auth.token();
		const projects = workspace.projects();
		// Until sign-in is restored there is nothing to ask yet: stay loading rather than say "no work".
		if (!token) return untilSignedIn();
		if (projects.length === 0) return { entries: [], failed: [] };
		const answers = await Promise.all(
			projects.map((project) =>
				projectsService.listTasks(token, project.slug).then(
					(tasks) => ({ entries: tasks.map((task) => ({ project, task })), failure: null }),
					(cause: unknown) => {
						console.warn(`[home] ${project.slug}'s board did not answer`, cause);
						const reason = reasonOf(cause, "The board did not answer");
						return { entries: [], failure: { name: project.name, reason } };
					},
				),
			),
		);
		const failed = answers.flatMap((answer) => (answer.failure ? [answer.failure] : []));
		// Every project failing is an error to show and retry; some failing is a note under the list.
		if (failed.length === projects.length) {
			throw new Error(`The boards did not answer: ${failed[0]?.reason ?? ""}`);
		}
		return { entries: movingTasks(answers.flatMap((answer) => answer.entries)), failed };
	});

	const automations = createMemo(async (): Promise<UpNextView> => {
		scheduleRevision();
		const token = auth.token();
		if (!token) return untilSignedIn();
		return automationsService.list(token).then(
			(items) => ({ items: upcoming(items), failed: null }),
			// The runner not answering only hides this part; the rest of Today still works. Its
			// messages are written to be shown ("The runner is not reachable…").
			(cause: unknown) => {
				console.warn("[home] automations did not answer", cause);
				return { items: [], failed: reasonOf(cause, "Automations did not answer") };
			},
		);
	});

	const [query] = useSearchParams<{ view?: string }>();
	const recent = () => shell.desktop() && query.view === "recent";
	const waiting = createMemo(() => needsYou(inboxStore.items()));
	const review = createMemo(() =>
		shell.desktop() && inboxStore.loaded() && !inboxStore.error()
			? waiting().find((item) => item.kind === "pull_review")
			: undefined,
	);
	const away = createMemo(() => recentlyDone(inboxStore.items(), clockNow()));
	const needCount = () => (inboxStore.loaded() && !inboxStore.error() ? inboxStore.unread() : null);

	function openItem(item: InboxItem): void {
		const token = auth.token();
		if (token) void inboxStore.open(token, item);
		navigate(item.url);
	}

	const openTask = (entry: ProjectTask) =>
		navigate(`/board/${entry.project.slug}/tasks/${entry.task.number}`);

	const taskRow = (entry: ProjectTask) => (
		<CardRow
			icon={
				<Show
					when={entry.task.owner?.kind === "agent"}
					fallback={<Avatar name={ownerLabel(entry.task)} />}
				>
					<AgentLogo id={agentId(entry.task.owner?.name)} name={ownerLabel(entry.task)} />
				</Show>
			}
			title={entry.task.title}
			meta={`${entry.task.key} · ${entry.project.name} · ${ownerLabel(entry.task)} · ${statusName(workflowOf(workspace.projects().find((project) => project.slug === entry.project.slug)), entry.task.status)}`}
			onClick={() => openTask(entry)}
			action={
				<Button
					size="sm"
					variant="ghost"
					aria-label={`Open ${entry.task.title}`}
					onClick={() => openTask(entry)}
				>
					Open
				</Button>
			}
		/>
	);

	return (
		<div class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
			<ShellSlot name="crumb">Today</ShellSlot>

			<div class="desk-today phone-workday phone-today flex w-full flex-col gap-4 px-gutter pt-3 pb-8 md:pt-5 lg:gap-6 max-lg:[&_.surface-card]:phone-card max-lg:[&_section_header_button]:min-h-11">
				<HomeNav
					current="today"
					recent={recent()}
					today={needCount() === null ? undefined : summary(needCount(), 0)}
					waiting={(needCount() ?? 0) > 0}
				/>
				<Show when={recent()}>
					<SectionCard
						title="Recent activity"
						action={
							<Button variant="ghost" size="sm" onClick={() => navigate("/inbox")}>
								Inbox
							</Button>
						}
					>
						<Show when={inboxStore.loaded()} fallback={<RowsSkeleton label="Loading activity…" />}>
							<Show
								when={!inboxStore.error()}
								fallback={
									<Alert
										tone="danger"
										title="Activity unavailable"
										action={
											<Button
												size="sm"
												onClick={() => {
													const token = auth.token();
													if (token) void inboxStore.load(token);
												}}
											>
												Retry
											</Button>
										}
									/>
								}
							>
								<For
									each={inboxStore
										.items()
										.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
										.slice(0, 12)}
									fallback={<Quiet>No recent activity.</Quiet>}
								>
									{(item) => (
										<button
											type="button"
											class="workbench-record focus-ring"
											onClick={() => openItem(item)}
										>
											{INBOX_KINDS[item.kind].icon()}
											<span>{item.title}</span>
											<small>{item.project}</small>
											<time datetime={item.createdAt}>
												{new Date(item.createdAt).toLocaleDateString(undefined, {
													month: "short",
													day: "numeric",
												})}
											</time>
										</button>
									)}
								</For>
							</Show>
						</Show>
					</SectionCard>
					<SectionCard title="Projects" count={workspace.projects().length}>
						<For each={workspace.projects()} fallback={<Quiet>No projects yet.</Quiet>}>
							{(project) => (
								<button
									type="button"
									class="workbench-record focus-ring"
									onClick={() => navigate(projectHomePath(project.slug))}
								>
									<span>Project</span>
									<span>{project.name}</span>
								</button>
							)}
						</For>
					</SectionCard>
				</Show>
				<div hidden={recent()} class="workbench-overview">
					<Show when={review()}>
						{(item) => (
							<header class="workbench-review">
								<span>{INBOX_KINDS.pull_review.icon()} Awaiting your review</span>
								<h1>{item().title}</h1>
								<small>{item().project}</small>
								<p>{item().body}</p>
								<div class="flex gap-2">
									<Button size="sm" onClick={() => openItem(item())}>
										Open code review
									</Button>
									<Button
										variant="ghost"
										size="sm"
										onClick={() => shell.setPaletteOpen(true, "ask")}
									>
										Ask Grid
									</Button>
								</div>
							</header>
						)}
					</Show>
					<header
						hidden={!!review()}
						class="phone-home-greeting flex min-w-0 flex-wrap items-center justify-between gap-3 lg:items-end lg:gap-4"
					>
						<div class="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
							<Text as="h1" size="headline" tone="strong" weight="medium">
								{auth.user() ? `${greeting(today())}, ${auth.user()?.username}` : greeting(today())}
							</Text>
							<Loading fallback={<Text size="body-lg">{dayLabel(today())}</Text>}>
								<Errored fallback={() => <Text size="body-lg">{dayLabel(today())}</Text>}>
									<Text size="body-lg">
										{[dayLabel(today()), summary(needCount(), moving().entries.length)]
											.filter(Boolean)
											.join(" · ")}
									</Text>
								</Errored>
							</Loading>
						</div>
						<Button
							size="sm"
							class="max-lg:min-h-11 max-lg:phone-pill max-lg:px-4"
							onClick={() => shell.setPaletteOpen(true, "ask")}
						>
							Ask Grid
						</Button>
					</header>

					<MainAside
						main={
							<>
								<SectionCard
									title="Needs you"
									count={needCount() ?? undefined}
									action={
										<Button size="sm" variant="ghost" onClick={() => navigate("/inbox")}>
											Inbox
										</Button>
									}
								>
									<Show
										when={inboxStore.loaded()}
										fallback={<RowsSkeleton label="Loading updates…" />}
									>
										<Show when={inboxStore.error()}>
											{(reason) => (
												<div class="p-4">
													<Alert
														tone="danger"
														title={reason()}
														action={
															<Button
																size="sm"
																onClick={() => {
																	const token = auth.token();
																	if (token) void inboxStore.load(token, true);
																}}
															>
																Try again
															</Button>
														}
													/>
												</div>
											)}
										</Show>
										<Show
											when={waiting().some((item) => item.id !== review()?.id)}
											fallback={
												<Show when={!inboxStore.error()}>
													<Quiet>
														{review()
															? "No other requests."
															: needCount()
																? "Open Inbox to see your unread items."
																: "Nothing is waiting on you."}
													</Quiet>
												</Show>
											}
										>
											<For each={waiting().filter((item) => item.id !== review()?.id)}>
												{(item) => (
													<CardRow
														tone={INBOX_KINDS[item.kind].tone}
														icon={INBOX_KINDS[item.kind].icon()}
														title={item.title}
														meta={`${item.project} · ${item.body}`}
														onClick={() => openItem(item)}
														action={
															<Button
																size="sm"
																variant={item.kind === "pull_review" ? "primary" : "secondary"}
																aria-label={`${ACTION[item.kind]}: ${item.title}`}
																onClick={() => openItem(item)}
															>
																{ACTION[item.kind]}
															</Button>
														}
													/>
												)}
											</For>
										</Show>
									</Show>
								</SectionCard>

								<SectionCard
									title="Work in progress"
									action={
										<Button size="sm" variant="ghost" onClick={() => navigate("/board")}>
											Board
										</Button>
									}
								>
									<Loading fallback={<RowsSkeleton label="Loading active work…" />}>
										<Errored
											fallback={(error, reset) => (
												<div class="p-4">
													<Alert
														tone="danger"
														title={reasonOf(error(), "The boards did not answer")}
														action={
															<Button size="sm" onClick={reset}>
																Try again
															</Button>
														}
													/>
												</div>
											)}
										>
											<Show
												when={moving().entries.length > 0}
												fallback={
													<Show when={moving().failed.length === 0}>
														<Quiet>
															No work in flight. Tasks you or an agent start show up here.
														</Quiet>
													</Show>
												}
											>
												<Show
													when={shell.desktop()}
													fallback={
														<For each={moving().entries.slice(0, LIMITS.moving)}>
															{(entry) => taskRow(entry)}
														</For>
													}
												>
													<For each={workGroups(moving().entries.slice(0, LIMITS.moving))}>
														{(group) => (
															<details open class="desk-project-work">
																<summary class="focus-ring">
																	<span>{group.name}</span>
																	<span class="desk-work-count">
																		{group.entries.length}
																		<span class="sr-only"> active tasks</span>
																	</span>
																</summary>
																<For each={group.entries}>{(entry) => taskRow(entry)}</For>
															</details>
														)}
													</For>
												</Show>
											</Show>
											<Show when={moving().failed.length > 0}>
												<Quiet>
													{moving().failed.length === 1
														? `${moving().failed[0]?.name}'s board did not answer: ${moving().failed[0]?.reason}`
														: `${moving().failed.length} projects' boards did not answer.`}
													<button
														class="focus-ring ms-2 underline"
														onClick={() => retryBoards((n) => n + 1)}
														type="button"
													>
														Retry boards
													</button>
												</Quiet>
											</Show>
										</Errored>
									</Loading>
								</SectionCard>
							</>
						}
						aside={
							<>
								<SectionCard title="While you were away">
									<Show
										when={inboxStore.loaded()}
										fallback={<RowsSkeleton label="Loading updates…" />}
									>
										<Show
											when={away().length > 0}
											fallback={
												<Quiet>
													{inboxStore.error()
														? "Recent activity is unavailable until Inbox reconnects."
														: "Nothing happened since yesterday."}
												</Quiet>
											}
										>
											<div class="flex flex-col py-1">
												<For each={away()}>
													{(item) => (
														<DotLine
															tone={INBOX_KINDS[item.kind].tone}
															onClick={() => openItem(item)}
														>
															{item.title}
														</DotLine>
													)}
												</For>
											</div>
										</Show>
									</Show>
								</SectionCard>

								<SectionCard
									title="Scheduled"
									action={
										<Button size="sm" variant="ghost" onClick={() => navigate("/automations")}>
											Automations
										</Button>
									}
								>
									<Loading fallback={<RowsSkeleton label="Loading updates…" />}>
										<Errored fallback={() => <Quiet>Automations did not load.</Quiet>}>
											<Show
												when={automations().failed === null}
												fallback={
													<Quiet>
														{`Automations did not answer: ${automations().failed}`}{" "}
														<button
															class="focus-ring ms-2 underline"
															onClick={() => retrySchedule((n) => n + 1)}
															type="button"
														>
															Retry schedule
														</button>
													</Quiet>
												}
											>
												<Show
													when={automations().items.length > 0}
													fallback={
														<Quiet>Nothing scheduled. Automations show their next run here.</Quiet>
													}
												>
													<For each={automations().items}>
														{(item) => (
															<CardRow
																lead={item.nextRunAt ? timeOf(item.nextRunAt) : undefined}
																title={item.name}
																meta={
																	workspace
																		.projects()
																		.find((project) => project.slug === item.project)?.name ??
																	item.project
																}
																onClick={() => navigate("/automations")}
															/>
														)}
													</For>
												</Show>
											</Show>
										</Errored>
									</Loading>
								</SectionCard>
							</>
						}
					/>
				</div>
			</div>
		</div>
	);
}

/** The button on a waiting item, by what it waits for (Figma: Review, Answer, Open). */
const ACTION: Record<InboxItem["kind"], string> = {
	incident_open: "Open",
	incident_resolved: "Open",
	approval: "Answer",
	pull_review: "Review",
	pull_checks: "Open",
	turn_done: "Open",
	turn_error: "Open",
	budget: "Open",
	teammate: "Review",
};

/** Which agent's logo a task owner's name is, as far as Grid knows its agents. */
function agentId(name: string | null | undefined): string {
	const lower = (name ?? "").toLowerCase();
	for (const id of ["claude", "codex", "opencode", "antigravity"])
		if (lower.includes(id)) return id;
	return lower;
}

/** A run's time today as "11:00", or its day when it is later. */
function timeOf(iso: string): string {
	const at = new Date(iso);
	const now = new Date(clockNow());
	const tomorrow = new Date(now);
	tomorrow.setDate(now.getDate() + 1);
	if (at.toDateString() === now.toDateString()) {
		return at.toLocaleTimeString(undefined, {
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
	}
	if (at.toDateString() === tomorrow.toDateString()) return "Tmrw";
	return at.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A part with nothing to show says so in one quiet line. */
function Quiet(props: { children: JSX.Element }): JSX.Element {
	return (
		<Text tone="subtle" class="block px-4.5 pt-1 pb-4">
			{props.children}
		</Text>
	);
}

function RowsSkeleton(props: { label: string }): JSX.Element {
	return (
		<div class="phone-home-state px-4.5 pb-3">
			<ScreenState kind="loading" title={props.label} variant="compact" />
		</div>
	);
}

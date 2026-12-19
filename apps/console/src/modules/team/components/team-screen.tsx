import "./team-workspace.css";
import { ScreenState } from "@/kit/screen-state";
import { Ideas } from "./ideas";
import { ProfileDetails, Portrait } from "./team-profile";
import { planning, type ProfileCard } from "../lib/planning";
import { useNavigate, useParams, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";

import { workspaceHref } from "@/lib/active-workspace";
import {
	ChatIcon,
	IdeaIcon,
	AgentLogo,
	Avatar,
	Button,
	ButtonLink,
	ChevronRightIcon,
	CloseIcon,
	DescriptionList,
	EditIcon,
	IconButton,
	Input,
	SearchIcon,
	SearchInput,
	NavLink,
	notify,
	PlusIcon,
	Segmented,
	StatusDot,
	Text,
} from "@/kit";
import { useAuth } from "@/modules/auth";
import { describeRole } from "@/modules/chat/components/roles";
import { rememberRole } from "@/modules/chat/lib/chosen-role";
import { providersStore } from "@/modules/chat/stores/providers";
import { rolesStore } from "@/modules/chat/stores/roles";
import type { Role, RoleDraft } from "@/modules/chat/types/chat.types";
import { ShellSlot, useShell } from "@/modules/shell";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo, roleName } from "@/modules/workspaces/lib/members";
import { workspacesService } from "@/modules/workspaces/services/workspaces.service";
import type { Member } from "@/modules/workspaces/types/workspace.types";

import { duration, isOpen, RUN_STATE, waitsOnYou } from "../lib/run-state";
import { teamService } from "../services/team.service";
import type { TeammateLesson, TeammateRun, TeammateStats } from "../types/team.types";

import { TeamChat } from "./team-chat";
import { TeammateDialog } from "./teammate-dialog";

/** How often an open Team screen reads its teammates' work again: they work on their own. */
const REFRESH_MS = 15_000;

type Step = (run: TeammateRun, action: "approve" | "stop" | "retry", done: string) => Promise<void>;

function message(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

function since(at: string): string {
	const minutes = (Date.now() - Date.parse(at)) / 60_000;
	return minutes < 1 ? "just now" : `${duration(minutes)} ago`;
}

const plural = (count: number, one: string, many = `${one}s`) =>
	`${count} ${count === 1 ? one : many}`;

/** Mirrors the existing viewer and permission checks at the runner/API boundary. */
function useTeamAccess() {
	const spaces = useWorkspaces();
	const write = () => !!spaces.current() && spaces.current()?.role !== "viewer";
	const allowed = (permission: "startAgents" | "invite") => {
		const ws = spaces.current();
		return !!ws && mayDo(permission, ws.role, ws.customRole, ws.settings);
	};
	return {
		write,
		start: () => write() && allowed("startAgents"),
		chat: () => allowed("startAgents"),
		invite: () => allowed("invite"),
		memberRole: (member: Member) => roleName(member, spaces.current()?.settings),
	};
}

/** Where a run's card is on the board, and its thread. */
const cardHref = (run: TeammateRun) =>
	workspaceHref(`/board/${run.project}/tasks/${run.taskNumber}`);
const threadHref = (run: TeammateRun) =>
	run.sessionId ? workspaceHref(`/chat/${run.project}/${run.sessionId}`) : null;

/** What a teammate is doing now, in a few words; null when it is free. */
function nowLine(runs: readonly TeammateRun[]): string | null {
	const open = runs.filter(isOpen);
	const lead =
		open.find((run) => run.state === "working" || run.state === "planning") ??
		runs.find(waitsOnYou) ??
		open[0];
	if (!lead) return null;
	const more = open.length > 1 ? ` · +${open.length - 1}` : "";
	return `${RUN_STATE[lead.state].label} ${lead.taskKey}${more}`;
}

/** A quiet group heading over a list. */
function Heading(props: { children: JSX.Element; trailing?: JSX.Element }): JSX.Element {
	return (
		<div class="team-section-heading flex min-h-8 items-center justify-between gap-3 md:px-1">
			<Text as="h2" size="caption" tone="subtle">
				{props.children}
			</Text>
			{props.trailing}
		</div>
	);
}

/** Rows in one quiet frame, divided by hairlines. */
function Rows(props: { children: JSX.Element }): JSX.Element {
	// The same grouped plate as Inbox on phones; the existing desktop frame beyond the shell breakpoint.
	return (
		<div class="team-group flex min-w-0 flex-col divide-y divide-line lg:surface-card">
			{props.children}
		</div>
	);
}

/**
 * The team (Team): the workspace's teammates and its people, in one list. What waits on you leads
 * (plans to approve, stuck cards, lessons to keep); each teammate says what it is doing now. A
 * teammate's own page holds its work, its scorecard, its memory and its setup. Read again every
 * few seconds while open, as teammates work on their own.
 */
export function TeamScreen(): JSX.Element {
	const auth = useAuth();
	const workspaces = useWorkspaces();
	const navigate = useNavigate();
	const params = useParams<{ id?: string }>();
	const openId = () => params.id ?? null;
	const [routeQuery] = useSearchParams<{ machine?: string }>();

	const [profileError, setProfileError] = createSignal("");
	const [memberError, setMemberError] = createSignal("");
	const [statsReady, setStatsReady] = createSignal(false);
	const [profiles, setProfiles] = createSignal<ProfileCard[]>([]);
	const card = (id: string) => profiles().find((c) => c.id === id);
	async function reloadProfiles() {
		const token = auth.token(),
			slug = workspaces.current()?.slug;
		if (!token) return;
		try {
			const result = await planning.profiles(token);
			if (slug === workspaces.current()?.slug) {
				setProfiles(result);
				setProfileError("");
			}
		} catch (e) {
			if (slug === workspaces.current()?.slug)
				setProfileError(message(e, "Profile details unavailable"));
		}
	}
	const [stats, setStats] = createSignal<TeammateStats[]>([]);
	const [runs, setRuns] = createSignal<TeammateRun[]>([]);
	const [proposed, setProposed] = createSignal<TeammateLesson[]>([]);
	const [members, setMembers] = createSignal<Member[] | null>(null);
	const [error, setError] = createSignal<string | null>(null);
	const [editing, setEditing] = createSignal<{ role: Role | null } | null>(null);

	const team = () => rolesStore.roles("");
	const agents = () => providersStore.providers("").filter((item) => item.available);

	async function loadMembers(): Promise<void> {
		const token = untrack(auth.token);
		const slug = workspaces.current()?.slug;
		if (!token || !slug) return;
		try {
			const list = await workspacesService.members(token, slug);
			if (workspaces.current()?.slug === slug) {
				setMembers(list);
				setMemberError("");
			}
		} catch (cause) {
			if (workspaces.current()?.slug === slug)
				setMemberError(message(cause, "The people directory is unavailable."));
		}
	}
	async function refresh(): Promise<void> {
		const slug = workspaces.current()?.slug;
		const token = untrack(auth.token);
		if (!token) return;
		try {
			const [nextStats, nextRuns, nextProposed] = await Promise.all([
				teamService.stats(token),
				teamService.runs(token),
				teamService.proposed(token),
			]);
			if (workspaces.current()?.slug !== slug) return;
			setStatsReady(true);
			setStats(nextStats);
			setRuns(nextRuns);
			setProposed(nextProposed);
			setError(null);
		} catch (cause) {
			if (workspaces.current()?.slug === slug)
				setError(message(cause, "Could not read what the team is doing"));
		}
	}

	createEffect(
		() => [auth.token() !== null, workspaces.current()?.slug] as const,
		([signedIn, slug]) => {
			const token = untrack(auth.token);
			if (!signedIn || !token) return;
			setProfiles([]);
			setMembers(null);
			setProfileError("");
			setMemberError("");
			setError(null);
			setStatsReady(false);
			setStats([]);
			setRuns([]);
			setProposed([]);
			void reloadProfiles();
			void rolesStore.reload(token);
			void providersStore.load(token);
			void refresh();
			if (slug) void loadMembers();
		},
	);
	const timer = setInterval(() => void refresh(), REFRESH_MS);
	onCleanup(() => clearInterval(timer));

	const statsOf = (id: string) => stats().find((item) => item.teammateId === id) ?? null;
	const runsOf = (id: string) => runs().filter((run) => run.teammateId === id);
	const nameOf = (id: string) => team().find((item) => item.id === id)?.name ?? "A teammate";
	const waiting = createMemo(() => runs().filter(waitsOnYou));
	const opened = () => team().find((item) => item.id === openId()) ?? null;

	async function save(draft: RoleDraft): Promise<void> {
		const token = auth.token();
		if (!token) return;
		const target = editing()?.role;
		const saved = target
			? await rolesStore.update(token, target.id, draft)
			: await rolesStore.create(token, draft);
		if (!target) {
			notify({ title: `${saved.name} joined the team` });
			navigate(`/team/${saved.id}`);
		}
	}

	const step: Step = async (run, action, done) => {
		const token = auth.token();
		if (!token) return;
		try {
			await teamService[action](token, run.id);
			notify({ title: done });
			await refresh();
		} catch (cause) {
			notify({ title: message(cause, "That did not work"), tone: "danger" });
		}
	};

	async function lesson(item: TeammateLesson, keep: boolean): Promise<void> {
		const token = auth.token();
		if (!token) return;
		try {
			if (keep) await teamService.keep(token, item.id);
			else await teamService.forget(token, item.id);
			notify({ title: keep ? `${nameOf(item.teammateId)} will remember that` : "Dropped" });
			await refresh();
		} catch (cause) {
			notify({ title: message(cause, "That did not work"), tone: "danger" });
		}
	}

	function chatWith(role: Role): void {
		rememberRole(role.id);
		navigate("/chat");
	}

	const rosterError = () => rolesStore.error("");
	const rosterFailure = () => (
		<ScreenState
			kind="error"
			title="Teammates unavailable"
			description={rosterError()}
			action={
				<Button
					size="sm"
					onClick={() => {
						const token = auth.token();
						if (token) void rolesStore.reload(token);
					}}
				>
					Retry teammates
				</Button>
			}
		/>
	);
	const activityFeedback = () => (
		<>
			<Show when={error()}>
				{(reason) => (
					<ScreenState
						kind="error"
						variant="compact"
						title="Team activity unavailable"
						description={reason()}
						action={
							<Button size="sm" onClick={() => void refresh()}>
								Retry activity
							</Button>
						}
					/>
				)}
			</Show>
			<Show when={profileError()}>
				{(reason) => (
					<ScreenState
						kind="error"
						variant="compact"
						title="Profile notes unavailable"
						description={reason()}
						action={
							<Button size="sm" onClick={() => void reloadProfiles()}>
								Retry profiles
							</Button>
						}
					/>
				)}
			</Show>
		</>
	);
	const access = useTeamAccess();
	const newTeammate = () => {
		if (access.write()) setEditing({ role: null });
	};

	return (
		<div class="flex min-h-0 flex-1 flex-col">
			<ShellSlot name="panelActions">
				<Show when={access.write()}>
					<IconButton label="New teammate" size="sm" onClick={newTeammate}>
						<PlusIcon size="sm" />
					</IconButton>
				</Show>
			</ShellSlot>
			<ShellSlot name="panel">
				<NavLink
					href={workspaceHref("/team/chat")}
					label="Team chat"
					icon={<ChatIcon size="sm" />}
					current={openId() === "chat"}
				/>
				<NavLink
					href={workspaceHref("/team/ideas")}
					label="Ideas"
					icon={<IdeaIcon size="sm" />}
					current={openId() === "ideas"}
				/>
				<NavLink
					href={workspaceHref("/team")}
					label="Everyone"
					current={openId() === null}
					trailing={
						waiting().length + proposed().length > 0 ? (
							<StatusDot status="waiting" label="Waiting on you" />
						) : undefined
					}
				/>
				<For each={team()}>
					{(role) => (
						<NavLink
							href={workspaceHref(`/team/${role.id}`)}
							icon={<Portrait role={role} size="sm" card={card("agent:" + role.id)} />}
							label={role.name}
							current={openId() === role.id}
							trailing={<TeammateDot runs={runsOf(role.id)} />}
						/>
					)}
				</For>
			</ShellSlot>
			{/* The shell still reads a departing slot during navigation; capture the name,
			    not the profile's Show accessor, which is no longer valid at that point. */}
			<Show when={opened()?.name} keyed>
				{(name) => (
					<ShellSlot name="crumb">
						<Text tone="strong">{name}</Text>
					</ShellSlot>
				)}
			</Show>
			<ShellSlot name="trailing">
				<Show when={access.write()}>
					<IconButton
						label="New teammate"
						variant="secondary"
						shape="round"
						size="lg"
						onClick={newTeammate}
					>
						<PlusIcon />
					</IconButton>
				</Show>
			</ShellSlot>

			<Show
				when={openId() !== "ideas"}
				fallback={
					<Show
						when={
							workspaces.current()?.slug &&
							JSON.stringify([workspaces.current()?.slug, routeQuery.machine ?? ""])
						}
						keyed
					>
						{(_identity) => <Ideas members={members() ?? []} />}
					</Show>
				}
			>
				<Show
					when={openId() !== "chat"}
					fallback={<TeamChat profiles={profiles()} members={members() ?? []} />}
				>
					<div class="team-content-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
						<div
							data-view={openId() ? "profile" : "everyone"}
							class="team-directory flex w-full max-w-4xl flex-col gap-6 px-gutter pt-3 pb-8 md:pt-5"
						>
							<Show
								when={openId()}
								fallback={
									<Everyone
										card={card}
										feedback={activityFeedback()}
										reloadProfiles={() => void reloadProfiles()}
										team={team()}
										agents={agents()}
										loaded={rolesStore.loaded("")}
										rosterFailure={rosterError() ? rosterFailure() : undefined}
										members={members()}
										memberError={memberError()}
										retryMembers={() => void loadMembers()}
										activityLoading={!statsReady() && !error()}
										waiting={waiting()}
										proposed={proposed()}
										runs={runsOf}
										nameOf={nameOf}
										me={auth.user()?.id ?? null}
										onNew={newTeammate}
										onStep={step}
										onLesson={lesson}
									/>
								}
							>
								<Show
									when={opened()}
									fallback={
										<Show
											when={rolesStore.loaded("")}
											fallback={
												<ScreenState kind="loading" title="Loading teammate" variant="detail" />
											}
										>
											<Show when={!rosterError()} fallback={rosterFailure()}>
												<ScreenState
													kind="empty"
													title="Teammate not found"
													description="This profile is no longer in this workspace."
													action={
														<ButtonLink size="sm" href={workspaceHref("/team")}>
															Back to the team
														</ButtonLink>
													}
												/>
											</Show>
										</Show>
									}
								>
									{(role) => (
										<TeammatePage
											card={card("agent:" + role().id)}
											feedback={activityFeedback()}
											workReady={statsReady()}
											workError={!!error()}
											reloadProfiles={() => void reloadProfiles()}
											role={role()}
											agents={agents()}
											stats={statsOf(role().id)}
											runs={runsOf(role().id)}
											team={team()}
											onEdit={() => setEditing({ role: role() })}
											onChat={() => chatWith(role())}
											onStep={step}
											onLessonsChanged={() => void refresh()}
										/>
									)}
								</Show>
							</Show>
						</div>
					</div>
				</Show>
			</Show>
			<TeammateDialog
				open={access.write() && editing() !== null}
				target={editing()?.role ?? null}
				agents={agents()}
				team={team()}
				onClose={() => setEditing(null)}
				onSave={save}
				onDelete={async () => {
					const token = auth.token();
					const target = editing()?.role;
					if (!token || !target) return;
					await rolesStore.remove(token, target.id);
					notify({ title: `${target.name} left the team` });
					navigate("/team");
				}}
			/>
		</div>
	);
}

/** A dot only when it means something: waiting on you, or at work. */
function TeammateDot(props: { runs: readonly TeammateRun[] }): JSX.Element {
	const waiting = () => props.runs.some(waitsOnYou);
	const working = () =>
		props.runs.some((run) => run.state === "planning" || run.state === "working");
	return (
		<Show when={waiting() || working()}>
			<StatusDot
				status={waiting() ? "waiting" : "running"}
				label={waiting() ? "Waiting on you" : "At work"}
			/>
		</Show>
	);
}

/** The overview: what waits on you, then the teammates, then the people. */
function Everyone(props: {
	feedback: JSX.Element;
	card: (id: string) => ProfileCard | undefined;
	reloadProfiles: () => void;
	team: readonly Role[];
	agents: ReturnType<typeof providersStore.providers>;
	loaded: boolean;
	rosterFailure?: JSX.Element;
	members: readonly Member[] | null;
	memberError: string;
	retryMembers: () => void;
	activityLoading: boolean;
	waiting: readonly TeammateRun[];
	proposed: readonly TeammateLesson[];
	runs: (id: string) => TeammateRun[];
	nameOf: (id: string) => string;
	me: string | null;
	onNew: () => void;
	onStep: Step;
	onLesson: (lesson: TeammateLesson, keep: boolean) => Promise<void>;
}): JSX.Element {
	const access = useTeamAccess();
	const shell = useShell();
	const [directory, setDirectory] = useSearchParams<{ q?: string; kind?: string }>();
	const kind = () =>
		directory.kind === "people" || directory.kind === "agents" ? directory.kind : "everyone";
	const query = () => directory.q ?? "";
	const setQuery = (value: string) =>
		setDirectory({ q: value || undefined }, { replace: true, scroll: false });
	const term = () => (shell.desktop() ? query().trim().toLocaleLowerCase() : "");
	const matches = (...fields: (string | undefined | null)[]) =>
		!term() || fields.some((field) => field?.toLocaleLowerCase().includes(term()));
	const teammates = createMemo(() =>
		props.team.filter((role) =>
			matches(role.name, role.specialty, props.card("agent:" + role.id)?.specialty),
		),
	);
	const people = createMemo(() =>
		(props.members ?? []).filter((member) =>
			matches(
				member.displayName,
				member.username,
				access.memberRole(member),
				props.card("human:" + member.userId)?.specialty,
			),
		),
	);
	const waitingLabel = () =>
		shell.desktop() && !access.start() ? "Awaiting review" : "Waiting on you";
	let searchField: HTMLInputElement | undefined;
	const clear = () => {
		setQuery("");
		searchField?.focus();
	};
	return (
		<>
			<header class="team-page-heading flex flex-col gap-3 lg:flex-row lg:items-center">
				<div class="flex min-w-0 flex-1 flex-col">
					<Text as="h1" size="headline" tone="strong" weight="medium">
						Team
					</Text>
					<Text size="caption" tone="subtle">
						{[
							props.members ? plural(props.members.length, "person", "people") : "",
							props.loaded ? plural(props.team.length, "teammate") : "",
						]
							.filter(Boolean)
							.join(" · ")}
					</Text>
				</div>
				<div class="team-entry-points grid min-w-0 grid-cols-2 gap-2 lg:flex lg:items-center">
					<ButtonLink size="sm" href={workspaceHref("/team/ideas")}>
						<IdeaIcon size="sm" /> Ideas
					</ButtonLink>
					<ButtonLink size="sm" variant="primary" href={workspaceHref("/team/chat")}>
						<ChatIcon size="sm" /> Team chat
					</ButtonLink>
					<Show when={access.write()}>
						<div class="hidden lg:block">
							<Button size="sm" icon={<PlusIcon />} onClick={props.onNew}>
								New teammate
							</Button>
						</div>
					</Show>
				</div>
			</header>

			<Show when={!access.write()}>
				<p class="team-access-note">
					Read-only access. You can follow the people, teammates and work in this workspace.
				</p>
			</Show>
			{props.feedback}
			<Show when={props.activityLoading}>
				<ScreenState kind="loading" title="Checking team activity" variant="compact" />
			</Show>
			<Show when={props.waiting.length + props.proposed.length > 0}>
				<section aria-label={waitingLabel()} class="flex flex-col gap-1">
					<Heading>{waitingLabel()}</Heading>
					<Rows>
						<For each={props.waiting}>
							{(run) => (
								<div class="team-action-row flex min-h-14 items-center gap-3 py-2.5 md:px-4">
									<StatusDot
										status={run.state === "plan_ready" ? "waiting" : "error"}
										label={RUN_STATE[run.state].label}
									/>
									<div class="flex min-w-0 flex-1 flex-col">
										<a
											href={cardHref(run)}
											class="focus-ring truncate text-body text-fg hover:underline"
										>
											{run.taskKey} {run.taskTitle}
										</a>
										<Text size="caption" tone="subtle" truncate>
											{props.nameOf(run.teammateId)} ·{" "}
											{run.state === "plan_ready" ? "plan ready" : (run.error ?? "stuck")}
										</Text>
									</div>
									<Show when={threadHref(run)}>
										{(href) => (
											<ButtonLink href={href()} size="sm" variant="ghost" class="shrink-0">
												{run.state === "plan_ready" ? "Read" : "Open"}
											</ButtonLink>
										)}
									</Show>
									<Show when={access.start()}>
										<Button
											size="sm"
											onClick={() =>
												void props.onStep(
													run,
													run.state === "plan_ready" ? "approve" : "retry",
													run.state === "plan_ready"
														? `${props.nameOf(run.teammateId)} is on it`
														: "Trying again",
												)
											}
										>
											{run.state === "plan_ready" ? "Approve" : "Retry"}
										</Button>
									</Show>
								</div>
							)}
						</For>
						<For each={props.proposed}>
							{(lesson) => (
								<div class="team-action-row flex min-h-14 items-center gap-3 py-2.5 md:px-4">
									<StatusDot status="waiting" label="A lesson to keep" />
									<div class="flex min-w-0 flex-1 flex-col">
										<Text truncate>{lesson.text}</Text>
										<Text size="caption" tone="subtle" truncate>
											{props.nameOf(lesson.teammateId)} wants to remember this
										</Text>
									</div>
									<Show when={access.write()}>
										<Button
											size="sm"
											variant="ghost"
											onClick={() => void props.onLesson(lesson, false)}
										>
											Drop
										</Button>
										<Button size="sm" onClick={() => void props.onLesson(lesson, true)}>
											Keep
										</Button>
									</Show>
								</div>
							)}
						</For>
					</Rows>
				</section>
			</Show>

			<div class="team-directory-controls">
				<fieldset class="grid-view-tabs flex gap-1" aria-label="Directory views">
					<For each={["everyone", "people", "agents"]}>
						{(choice) => (
							<button
								type="button"
								class="focus-ring"
								aria-pressed={kind() === choice ? "true" : "false"}
								onClick={() =>
									setDirectory(
										{ kind: choice === "everyone" ? undefined : choice },
										{ replace: true, scroll: false },
									)
								}
							>
								{choice.charAt(0).toUpperCase() + choice.slice(1)}
							</button>
						)}
					</For>
				</fieldset>
				<Show when={shell.desktop()}>
					<div class="team-directory-filter">
						<SearchInput
							aria-label="Filter team directory"
							placeholder="Find a person or teammate…"
							icon={<SearchIcon size="sm" />}
							ref={(node) => {
								searchField = node;
							}}
							value={query()}
							onInput={(e) => setQuery(e.currentTarget.value)}
							onKeyDown={(e) => {
								if (e.key === "Escape" && query()) {
									e.preventDefault();
									clear();
								}
							}}
						/>
						<Show when={term()}>
							<output>
								{plural(
									(kind() === "people" ? 0 : teammates().length) +
										(kind() === "agents" ? 0 : people().length),
									"match",
									"matches",
								)}
							</output>
						</Show>
					</div>
				</Show>
			</div>
			<Show when={kind() !== "people"}>
				<section aria-label="Teammates" class="flex flex-col gap-1">
					<Heading>Teammates</Heading>
					<Show
						when={props.loaded}
						fallback={<ScreenState kind="loading" title="Loading teammates" />}
					>
						<Rows>
							<Show when={props.rosterFailure}>{props.rosterFailure}</Show>
							<For each={teammates()}>
								{(role) => (
									<a
										href={workspaceHref(`/team/${role.id}`)}
										class="team-directory-link focus-ring flex min-h-14 items-center gap-3 py-2.5 md:px-4 transition-colors duration-fast hover:bg-fill"
									>
										<Portrait role={role} card={props.card("agent:" + role.id)} />
										<div class="flex min-w-0 flex-1 flex-col">
											<Text truncate>{role.name}</Text>
											<Text size="caption" tone="subtle" truncate>
												{[role.specialty, describeRole(role, props.agents).agent]
													.filter(Boolean)
													.join(" · ")}
											</Text>
										</div>
										<Show
											when={nowLine(props.runs(role.id))}
											fallback={
												<Text size="caption" tone="faint" class="hidden sm:block">
													Free
												</Text>
											}
										>
											{(line) => (
												<span class="flex shrink-0 items-center gap-2 text-caption text-fg-subtle">
													<TeammateDot runs={props.runs(role.id)} />
													<span class="team-work-state">{line()}</span>
												</span>
											)}
										</Show>
										<ChevronRightIcon size="xs" class="shrink-0 text-fg-faint" />
									</a>
								)}
							</For>
							<Show
								when={term() && props.team.length && !teammates().length && !props.rosterFailure}
							>
								<p class="team-no-match">No teammates match this filter.</p>
							</Show>
							<Show when={props.team.length === 0 && !props.rosterFailure}>
								<ScreenState
									kind="empty"
									title="No teammates yet"
									description="Give a specialist its own brief, skills and memory."
									action={
										access.write() && (
											<Button size="sm" onClick={props.onNew}>
												Add one
											</Button>
										)
									}
								/>
							</Show>
						</Rows>
					</Show>
				</section>
			</Show>

			<Show when={kind() !== "agents"}>
				<section aria-label="People" class="flex flex-col gap-1">
					<Heading
						trailing={
							access.invite() && (
								<a
									href={workspaceHref("/settings/members")}
									class="focus-ring text-caption text-fg-subtle hover:text-fg"
								>
									Invite
								</a>
							)
						}
					>
						People
					</Heading>
					<Show when={props.memberError}>
						{(reason) => (
							<ScreenState
								kind="error"
								title="People unavailable"
								description={reason()}
								action={
									<Button size="sm" onClick={props.retryMembers}>
										Retry people
									</Button>
								}
							/>
						)}
					</Show>
					<Show
						when={props.members}
						fallback={
							<Show when={!props.memberError}>
								<ScreenState kind="loading" title="Loading people" />
							</Show>
						}
					>
						{(allPeople) => (
							<Rows>
								<For
									each={people()}
									fallback={
										<Show
											when={term() && allPeople().length}
											fallback={
												<ScreenState kind="empty" title="No people to show" variant="compact" />
											}
										>
											<p class="team-no-match">No people match this filter.</p>
										</Show>
									}
								>
									{(person) => (
										<div class="team-person flex min-h-14 items-center gap-3 py-2.5 md:px-4">
											<Avatar
												name={person.displayName || person.username}
												src={person.avatarUrl}
												size="lg"
											/>
											<div class="flex min-w-0 flex-1 flex-col">
												<Text truncate>
													{person.displayName || person.username}
													{person.userId === props.me ? " (you)" : ""}
												</Text>
												<Text size="caption" tone="subtle" truncate>
													{[
														props.card("human:" + person.userId)?.specialty,
														access.memberRole(person),
													]
														.filter(Boolean)
														.join(" · ")}
												</Text>
												<ProfileDetails
													id={"human:" + person.userId}
													name={person.displayName || person.username}
													card={props.card("human:" + person.userId)}
													onSaved={props.reloadProfiles}
												/>
											</div>
										</div>
									)}
								</For>
							</Rows>
						)}
					</Show>
				</section>
			</Show>
		</>
	);
}

type Tab = "work" | "memory" | "setup";

/** One teammate: who it is and what it runs, then its work, its memory and its setup. */
function TeammatePage(props: {
	feedback: JSX.Element;
	workReady: boolean;
	workError: boolean;
	card?: ProfileCard;
	reloadProfiles: () => void;
	role: Role;
	agents: ReturnType<typeof providersStore.providers>;
	stats: TeammateStats | null;
	runs: readonly TeammateRun[];
	team: readonly Role[];
	onEdit: () => void;
	onChat: () => void;
	onStep: Step;
	onLessonsChanged: () => void;
}): JSX.Element {
	const shell = useShell();
	const access = useTeamAccess();
	const [params, setParams] = useSearchParams<{ tab?: string }>();
	const tab = (): Tab => (params.tab === "setup" || params.tab === "memory" ? params.tab : "work");
	const setTab = (next: Tab) => setParams({ tab: next === "work" ? undefined : next });
	const about = () => describeRole(props.role, props.agents);
	const open = () => props.runs.filter(isOpen);
	const past = () => props.runs.filter((run) => !isOpen(run));
	/** The scorecard as one line: only what there is to say. */
	const score = () => {
		const stats = props.stats;
		if (!stats || stats.finished + stats.stuck === 0) return "No review or needs-you runs yet";
		return [
			`${stats.finished} of ${stats.finished + stats.stuck} review or needs-you runs reached review`,
			plural(stats.stuck, "run") + " needed help",
			stats.medianMinutes !== null ? `usually ${duration(stats.medianMinutes)}` : null,
			stats.costUsd > 0 ? `$${stats.costUsd.toFixed(2)}` : "Cost unavailable",
		]
			.filter(Boolean)
			.join(" · ");
	};
	return (
		<>
			{/* Phones: who it is, wrapped rather than cut, then its two actions side by side at full
			    width. From md the actions sit at the end of the same line. */}
			<header class="team-profile-heading team-page-heading flex flex-col gap-4 md:flex-row md:items-center md:gap-3">
				<div class="flex min-w-0 items-center gap-3 md:flex-1">
					<Portrait role={props.role} card={props.card} size="lg" />
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<Text as="h1" size="headline" tone="strong" weight="medium" truncate>
							{props.role.name}
						</Text>
						<Show when={props.role.specialty}>
							<Text size="caption" tone="subtle">
								{props.role.specialty}
							</Text>
						</Show>
						<span class="flex min-w-0 items-center gap-1.5 text-caption text-fg-subtle">
							<AgentLogo id={props.role.provider} name={about().agent} class="size-3.5" />
							<span class="min-w-0 break-words">
								{[about().agent, about().model].filter(Boolean).join(" · ")}
							</span>
						</span>
					</div>
				</div>
				<div class="flex gap-2 [&>*]:flex-1 md:[&>*]:flex-none">
					<Show when={access.chat()}>
						<Button variant="primary" icon={<ChatIcon />} onClick={props.onChat}>
							Chat
						</Button>
					</Show>
					<Show when={access.write()}>
						<Button icon={<EditIcon />} onClick={props.onEdit}>
							Edit
						</Button>
					</Show>
				</div>
			</header>

			<Show when={!access.write()}>
				<p class="team-access-note">Read-only access</p>
			</Show>
			{props.feedback}
			<ProfileDetails
				id={"agent:" + props.role.id}
				name={props.role.name}
				card={props.card}
				onSaved={props.reloadProfiles}
			/>
			<Segmented<Tab>
				label="Show"
				value={tab()}
				onChange={setTab}
				block={!shell.desktop()}
				options={[
					{ value: "work", label: "Work", count: open().length || undefined, countTone: "quiet" },
					{ value: "memory", label: "Memory" },
					{ value: "setup", label: "Setup" },
				]}
			/>

			<Show when={tab() === "work"}>
				<Show
					when={props.workReady}
					fallback={
						<Show when={!props.workError}>
							<ScreenState kind="loading" title="Loading work" />
						</Show>
					}
				>
					<Text size="caption" tone="subtle" class="md:px-1">
						{score()}
					</Text>
					<RunList
						title="Now"
						runs={open()}
						empty="Free. Assign it a card on the board."
						onStep={props.onStep}
						name={props.role.name}
					/>
					<Show when={past().length > 0}>
						<RunList
							title="Earlier"
							runs={past()}
							empty=""
							onStep={props.onStep}
							name={props.role.name}
						/>
					</Show>
				</Show>
			</Show>
			<Show when={tab() === "memory"}>
				<Memory role={props.role} onChanged={props.onLessonsChanged} />
			</Show>

			<Show when={tab() === "setup"}>
				<Setup role={props.role} team={props.team} />
			</Show>
		</>
	);
}

/** Cards a teammate has on, or had: each a row with where it stands and the one thing to do. */
function RunList(props: {
	title: string;
	runs: readonly TeammateRun[];
	empty: string;
	name: string;
	onStep: Step;
}): JSX.Element {
	const access = useTeamAccess();
	return (
		<section aria-label={props.title} class="flex flex-col gap-1">
			<Heading>{props.title}</Heading>
			<Show
				when={props.runs.length > 0}
				fallback={
					<Text tone="subtle" class="md:px-1">
						{props.empty}
					</Text>
				}
			>
				<Rows>
					<For each={props.runs}>
						{(run) => (
							<div class="team-action-row flex min-h-14 items-center gap-3 py-2.5 md:px-4">
								<StatusDot status={RUN_STATE[run.state].dot} label={RUN_STATE[run.state].label} />
								<div class="flex min-w-0 flex-1 flex-col">
									<a
										href={cardHref(run)}
										class="focus-ring truncate text-body text-fg hover:underline"
									>
										{run.taskKey} {run.taskTitle}
									</a>
									<Text
										size="caption"
										tone={run.state === "needs_you" ? "danger" : "subtle"}
										truncate
									>
										{run.state === "needs_you" && run.error
											? run.error
											: `${RUN_STATE[run.state].label} · ${since(run.updatedAt)}${run.fromRun ? " · handed on" : ""}`}
									</Text>
								</div>
								<Show when={threadHref(run)}>
									{(href) => (
										<ButtonLink href={href()} size="sm" variant="ghost" class="shrink-0">
											Thread
										</ButtonLink>
									)}
								</Show>
								<Show when={access.start() && run.state === "plan_ready"}>
									<Button
										size="sm"
										onClick={() => void props.onStep(run, "approve", `${props.name} is on it`)}
									>
										Approve
									</Button>
								</Show>
								<Show
									when={access.start() && (run.state === "needs_you" || run.state === "stopped")}
								>
									<Button size="sm" onClick={() => void props.onStep(run, "retry", "Trying again")}>
										Retry
									</Button>
								</Show>
								<Show when={access.start() && isOpen(run) && run.state !== "plan_ready"}>
									<IconButton
										label="Stop"
										size="sm"
										onClick={() => void props.onStep(run, "stop", "Stopped")}
									>
										<CloseIcon />
									</IconButton>
								</Show>
							</div>
						)}
					</For>
				</Rows>
			</Show>
		</section>
	);
}

/** What a teammate has learned: lessons waiting for approval, those it keeps, and a way to teach. */
function Memory(props: { role: Role; onChanged: () => void }): JSX.Element {
	const auth = useAuth();
	const access = useTeamAccess();
	const [loadError, setLoadError] = createSignal("");
	let generation = 0;
	const [lessons, setLessons] = createSignal<TeammateLesson[] | null>(null);
	const [text, setText] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const read = async () => {
		const [token, id] = untrack(() => [auth.token(), props.role.id] as const);
		if (!token) return;
		const ticket = ++generation;
		try {
			const items = await teamService.lessons(token, id);
			if (ticket === generation && props.role.id === id) {
				setLessons(items);
				setLoadError("");
			}
		} catch (cause) {
			if (ticket === generation && props.role.id === id)
				setLoadError(message(cause, "Could not read memory"));
		}
	};
	createEffect(
		() => props.role.id,
		() => {
			setLoadError("");
			setLessons(null);
			void read();
		},
	);
	const proposed = () => (lessons() ?? []).filter((item) => item.state === "proposed");
	const kept = () => (lessons() ?? []).filter((item) => item.state === "kept");

	async function act(run: (token: string) => Promise<unknown>, done: string): Promise<void> {
		const token = auth.token();
		if (!token || busy()) return;
		setBusy(true);
		try {
			await run(token);
			notify({ title: done });
			await read();
			props.onChanged();
		} catch (cause) {
			notify({ title: message(cause, "That did not work"), tone: "danger" });
		} finally {
			setBusy(false);
		}
	}

	return (
		<section aria-label="Memory" class="flex flex-col gap-6">
			<Show when={access.write()}>
				<form
					class="flex items-center gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						const lesson = text().trim();
						if (!lesson) return;
						void act(async (token) => {
							await teamService.teach(token, props.role.id, lesson);
							setText("");
						}, `${props.role.name} will remember that`);
					}}
				>
					<Input
						aria-label={`Teach ${props.role.name}`}
						placeholder={`Teach ${props.role.name} something`}
						value={text()}
						maxlength={300}
						onInput={(event) => setText(event.currentTarget.value)}
						class="min-w-0 flex-1"
					/>
					<Button type="submit" disabled={busy() || !text().trim()}>
						Teach
					</Button>
				</form>
			</Show>
			<Show when={loadError()}>
				{(reason) => (
					<ScreenState
						kind="error"
						title="Memory unavailable"
						description={reason()}
						action={
							<Button size="sm" onClick={() => void read()}>
								Retry memory
							</Button>
						}
					/>
				)}
			</Show>
			<Show
				when={lessons()}
				fallback={
					<Show when={!loadError()}>
						<ScreenState kind="loading" title="Loading memory" />
					</Show>
				}
			>
				<Show when={proposed().length > 0}>
					<div class="flex flex-col gap-1">
						<Heading>Wants to remember</Heading>
						<Rows>
							<For each={proposed()}>
								{(lesson) => (
									<div class="flex min-h-12 items-center gap-3 py-2 md:px-4">
										<Text class="min-w-0 flex-1">{lesson.text}</Text>
										<Show when={access.write()}>
											<Button
												size="sm"
												variant="ghost"
												onClick={() =>
													void act((token) => teamService.forget(token, lesson.id), "Dropped")
												}
											>
												Drop
											</Button>
											<Button
												size="sm"
												onClick={() =>
													void act(
														(token) => teamService.keep(token, lesson.id),
														`${props.role.name} will remember that`,
													)
												}
											>
												Keep
											</Button>
										</Show>
									</div>
								)}
							</For>
						</Rows>
					</div>
				</Show>
				<div class="flex flex-col gap-1">
					<Heading>Knows</Heading>
					<Show
						when={kept().length > 0}
						fallback={
							<Text tone="subtle" class="md:px-1">
								Nothing yet. Correct {props.role.name} in a thread and it proposes a lesson here.
							</Text>
						}
					>
						<Rows>
							<For each={kept()}>
								{(lesson) => (
									<div class="flex min-h-12 items-center gap-3 py-2 md:px-4">
										<Text class="min-w-0 flex-1">{lesson.text}</Text>
										<Show when={access.write()}>
											<IconButton
												label="Forget this"
												size="sm"
												onClick={() =>
													void act((token) => teamService.forget(token, lesson.id), "Forgotten")
												}
											>
												<CloseIcon />
											</IconButton>
										</Show>
									</div>
								)}
							</For>
						</Rows>
					</Show>
				</div>
			</Show>
		</section>
	);
}

/** How a teammate is set up, in words, with the way to change it. */
function Setup(props: { role: Role; team: readonly Role[] }): JSX.Element {
	const next = () => props.team.find((item) => item.id === props.role.handoffTo)?.name ?? null;
	return (
		<section aria-label="Setup" class="flex flex-col gap-4">
			<Rows>
				<DescriptionList
					items={[
						{ label: "How it works", value: props.role.brief || "No brief yet." },
						{
							label: "Cards",
							value: [
								props.role.autoStart ? "Starts by itself" : "Waits for Start",
								props.role.planFirst ? "plans first" : "no plan",
								props.role.parallel === 1 ? "one at a time" : `${props.role.parallel} at once`,
							].join(", "),
						},
						{ label: "When done", value: next() ? `Hands to ${next()}` : "To review" },
						{
							label: "Skills",
							value: props.role.skills.length
								? plural(props.role.skills.length, "skill")
								: "The team's",
						},
						{
							label: "Tools",
							value:
								props.role.connectors === null
									? "Every connector"
									: plural(props.role.connectors.length, "connector"),
						},
					]}
				/>
			</Rows>
		</section>
	);
}

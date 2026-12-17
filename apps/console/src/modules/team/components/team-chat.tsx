import { Portrait } from "./team-profile";
import { planning, type ProfileCard } from "../lib/planning";
import { useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show } from "solid-js";

import {
	Alert,
	Avatar,
	Badge,
	notify,
	Button,
	ChatIcon,
	CloseIcon,
	EmptyState,
	IconButton,
	Menu,
	MoreIcon,
	iconButton,
	Select,
	Skeleton,
	Text,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { RunnerError } from "@/lib/runner-client";
import { useAuth } from "@/modules/auth";
import { threadsStore } from "@/modules/chat/stores/threads";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo } from "@/modules/workspaces/lib/members";
import type { Member } from "@/modules/workspaces/types/workspace.types";

import { teamService } from "../services/team.service";
import type { ChatAuthor, TeamMessage, Participation, TrackedWork } from "../types/team.types";
import { TeamComposer } from "./team-composer";
import { TrackWork } from "./track-work";
import { WorkCard } from "./work-card";

export function TeamChat(props: { members: Member[]; profiles: ProfileCard[] }): JSX.Element {
	const [params] = useSearchParams<{ machine?: string }>();
	const [machine, setMachine] = createSignal(params.machine ?? "");
	const machines = () => ["", ...new Set(Object.values(placementsStore.placements()))];
	return (
		<section
			aria-label="Team chat"
			class="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col px-gutter"
		>
			<header class="flex items-center justify-between gap-2 border-b border-line py-3">
				<div class="min-w-0">
					<Text as="h1" size="headline" tone="strong" weight="medium">
						Team chat
					</Text>
					<Text size="caption" tone="subtle">
						Visible to everyone in this workspace
					</Text>
				</div>
				<Show when={machines().length > 1}>
					<div class="w-1/2 max-w-52">
						<Select
							label="Chat on machine"
							value={machine()}
							onChange={setMachine}
							groups={[
								{
									options: machines().map((value) => ({
										value,
										label: placementsStore.labelOf(value),
									})),
								},
							]}
						/>
					</div>
				</Show>
			</header>
			<Show when={scopeFor(machine()) || "local"} keyed>
				{(scope) => (
					<Room
						machine={machine()}
						profiles={props.profiles}
						scope={scope === "local" ? "" : scope}
						members={props.members}
					/>
				)}
			</Show>
		</section>
	);
}

function Room(props: {
	scope: string;
	members: Member[];
	machine: string;
	profiles: ProfileCard[];
}): JSX.Element {
	const [remote, setRemote] = createSignal<ProfileCard[]>([]);
	const profile = (id: string) =>
		(props.scope ? remote() : props.profiles).find((p) => p.id === "agent:" + id);
	const ideas = (query: string) =>
		"/team/ideas?" + query + (props.machine ? "&machine=" + encodeURIComponent(props.machine) : "");
	const auth = useAuth();
	const navigate = useNavigate();
	const spaces = useWorkspaces();
	const projects = useWorkspace();
	const [rows, setRows] = createSignal<TeamMessage[]>([]);
	const [tracking, setTracking] = createSignal<TeamMessage | null>(null);
	const [cards, setCards] = createSignal<Record<number, TrackedWork>>({});
	const [workError, setWorkError] = createSignal("");
	const [supported, setSupported] = createSignal(true);
	const [ready, setReady] = createSignal(false);
	const [error, setError] = createSignal("");
	const [older, setOlder] = createSignal(false);
	const [fetching, setFetching] = createSignal(false);
	const [selection, select] = createSignal<{ row: TeamMessage; start: boolean } | null>(null);
	const [unread, setUnread] = createSignal(false);
	const canStart = () => {
		const w = spaces.current();
		return !!w && mayDo("startAgents", w.role, w.customRole, w.settings);
	};
	const [participation, setParticipation] = createSignal<Participation | null>(null);
	const [saving, setSaving] = createSignal(false);
	const [modeError, setModeError] = createSignal("");
	const admin = () => ["owner", "admin"].includes(spaces.current()?.role ?? "");
	const viewer = () => spaces.current()?.role === "viewer";
	let list!: HTMLDivElement;
	let busy = false;
	let disposed = false;
	let newest = 0;
	let follow = true;
	const person = (id: string) => props.members.find((item) => item.userId === id);
	const name = (author: ChatAuthor) => {
		if ("agent" in author) return author.agent.name;
		if ("system" in author) return "Grid";
		const member = person(author.userId);
		return (
			member?.displayName ||
			member?.username ||
			(author.userId === auth.user()?.id ? "You" : "Team member")
		);
	};
	// Poll one local projection for the loaded window, never one GitHub request per card.
	let workSequence = 0;
	let workReadAt = 0;
	function saved(card: TrackedWork) {
		if (disposed) return;
		workSequence++;
		setTracking(null);
		setCards((old) => ({ ...old, [card.message]: card }));
		if (follow) bottom();
	}

	async function readWork(token: string, messages: TeamMessage[], force = false) {
		if (!messages.length || !supported() || (!force && Date.now() - workReadAt < 9000)) return;
		const attempt = ++workSequence;
		workReadAt = Date.now();
		try {
			const items = await teamService.tracked(
				token,
				props.scope,
				messages[0].id,
				messages[messages.length - 1].id,
			);
			if (disposed || attempt !== workSequence) return;
			const added = items.some((item) => !cards()[item.message]);
			setCards(Object.fromEntries(items.map((item) => [item.message, item])));
			setWorkError("");
			if (added && follow) bottom();
		} catch (cause) {
			if (disposed || attempt !== workSequence) return;
			if (cause instanceof RunnerError && cause.status === 404) setSupported(false);
			else setWorkError("Work cards may be out of date. Retrying…");
		}
	}
	// A teammate can create a thread after the console has cached the project list.
	async function openThread(event: MouseEvent, link: NonNullable<TeamMessage["thread"]>) {
		if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
			return;
		event.preventDefault();
		const token = auth.token();
		if (!token) return;
		const found = await threadsStore.ensure(token, link.project, link.id);
		if (disposed) return;
		if (found) navigate("/chat/" + link.project + "/" + link.id);
		else notify({ title: "That thread is unavailable on this machine", tone: "danger" });
	}

	function bottom() {
		follow = true;
		setUnread(false);
		requestAnimationFrame(() => {
			if (!disposed) list.scrollTop = list.scrollHeight;
		});
	}

	let sequence = 0;
	async function participationStatus(change?: { mode: string } | { checkIn: true }) {
		const token = auth.token();
		if (!token || disposed || saving()) return;
		const attempt = ++sequence;
		if (change && "mode" in change) setSaving(true);
		try {
			const result = await teamService.participation(token, props.scope, change);
			if (!disposed && attempt === sequence) {
				setParticipation(result);
				setModeError("");
			}
		} catch {
			if (change && "mode" in change) setModeError("Could not change agent replies.");
		} finally {
			if (attempt === sequence) setSaving(false);
		}
	}

	async function refresh() {
		const token = auth.token();
		if (!token || busy || disposed) return;
		busy = true;
		try {
			const page = await teamService.messages(
				token,
				props.scope,
				newest ? { after: newest } : undefined,
			);
			if (disposed) return;
			if (!newest) setOlder(page.length === 50);
			void readWork(token, [...rows(), ...page], page.length > 0);
			if (page.length) {
				newest = page[page.length - 1].id;
				setRows((old) => [...old, ...page]);
				if (follow) bottom();
				else setUnread(true);
			}
			setReady(true);
			setError("");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not load team chat");
		} finally {
			busy = false;
		}
	}

	async function earlier() {
		const token = auth.token();
		if (!token || fetching() || !rows().length) return;
		setFetching(true);
		try {
			const page = await teamService.messages(token, props.scope, { before: rows()[0].id });
			if (disposed) return;
			const height = list.scrollHeight,
				top = list.scrollTop;
			void readWork(token, [...page, ...rows()], true);
			setRows((old) => [...page, ...old]);
			setOlder(page.length === 50);
			requestAnimationFrame(() => {
				if (!disposed) list.scrollTop = top + list.scrollHeight - height;
			});
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not load earlier messages");
		} finally {
			setFetching(false);
		}
	}

	onSettled(() => {
		const token = auth.token();
		if (token && props.scope)
			void planning.profiles(token, props.scope).then(
				(result) => setRemote(result),
				() => setError("Could not load profiles"),
			);
		void refresh();
		let joined = false;
		const status = () => {
			if (document.hidden) return;
			const checkIn = !joined && !!spaces.current() && !viewer() && canStart();
			if (checkIn) joined = true;
			void participationStatus(checkIn ? { checkIn: true } : undefined);
		};
		status();
		const update = () => {
			if (!document.hidden) {
				void refresh();
				status();
			}
		};
		const timer = setInterval(update, 3000);
		document.addEventListener("visibilitychange", update);
		return () => {
			disposed = true;
			clearInterval(timer);
			document.removeEventListener("visibilitychange", update);
		};
	});

	return (
		<>
			<Show when={participation()}>
				{(state) => (
					<div class="flex shrink-0 items-center gap-2 border-b border-line py-2 text-caption text-fg-muted">
						<output class="min-w-0 flex-1">
							{state().typing ? state().typing + " is typing…" : "Agent replies"}
						</output>
						<Show
							when={admin()}
							fallback={
								<span>
									{{ automatic: "Automatic", direct: "When asked", quiet: "Off" }[state().mode]}
								</span>
							}
						>
							<div class="w-36 max-w-1/2">
								<Select
									label="Agent replies"
									disabled={saving()}
									value={state().mode}
									onChange={(mode) => void participationStatus({ mode })}
									groups={[
										{
											label: "For everyone on this machine",
											options: [
												{
													value: "automatic",
													label: "Automatic",
													description:
														"Agents can join in and open a quiet room once a day. Uses model credits.",
												},
												{
													value: "direct",
													label: "When asked",
													description:
														"Only reply to a mention, selection or direct reply. Uses model credits.",
												},
												{
													value: "quiet",
													label: "Off",
													description: "Agents only work in explicit threads.",
												},
											],
										},
									]}
								/>
							</div>
						</Show>
					</div>
				)}
			</Show>
			<Show when={tracking()} keyed>
				{(row) => (
					<TrackWork
						message={row}
						scope={props.scope}
						machine={props.machine}
						onSave={saved}
						onClose={() => setTracking(null)}
					/>
				)}
			</Show>
			<Show when={workError()}>
				<output class="py-1 text-caption text-fg-muted">{workError()}</output>
			</Show>
			<Show when={modeError()}>
				<Alert tone="danger" title={modeError()} />
			</Show>
			<Show when={error()}>
				<Alert tone="danger" title={error()}>
					<Button size="sm" onClick={() => void refresh()}>
						Retry
					</Button>
				</Alert>
			</Show>
			<div
				class="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]"
				ref={(el) => {
					list = el;
				}}
				onScroll={() => {
					follow = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
					if (follow) setUnread(false);
				}}
			>
				<Show when={!ready() && !error()}>
					<Skeleton class="my-4 h-20" />
				</Show>
				<Show when={ready() && !rows().length}>
					<EmptyState
						icon={<ChatIcon />}
						title="Start the conversation"
						description="Share an update or ask a question. Start a thread when someone’s ready to work."
					/>
				</Show>
				<Show when={older()}>
					<div class="flex justify-center py-2">
						<Button size="sm" disabled={fetching()} onClick={() => void earlier()}>
							Load earlier messages
						</Button>
					</div>
				</Show>
				<div role="log" aria-label="Team messages" aria-live="polite" class="py-2">
					<For each={rows()}>
						{(row) => {
							const author = row.author;
							const date = new Date(row.createdAt);
							return (
								<article class="flex gap-3 py-3">
									{"agent" in author ? (
										<Portrait role={author.agent} card={profile(author.agent.id)} />
									) : (
										<Avatar
											size="lg"
											name={name(author)}
											src={"userId" in author ? person(author.userId)?.avatarUrl : null}
										/>
									)}
									<div class="min-w-0 flex-1">
										<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
											<Text weight="medium" tone="strong" truncate>
												{name(author)}
											</Text>
											<Show when={"agent" in author}>
												<Badge>Agent</Badge>
											</Show>
											<time
												datetime={row.createdAt}
												title={date.toLocaleString()}
												class="text-caption text-fg-subtle"
											>
												{date.toLocaleString(undefined, {
													month: "short",
													day: "numeric",
													hour: "numeric",
													minute: "2-digit",
												})}
											</time>
											<Show when={!viewer()}>
												<div class="ml-auto -my-1">
													<Menu
														trigger={<MoreIcon size="sm" />}
														triggerClass={iconButton({ size: "sm" })}
														label="Message actions"
														placement="bottom-end"
														groups={[
															{
																items: [
																	{ id: "reply", label: "Reply" },
																	...(supported() && !cards()[row.id]
																		? [
																				{
																					id: "track",
																					label: "Track work",
																					description:
																						"Link a board task without starting an agent",
																				},
																			]
																		: []),
																	...(!row.idea ? [{ id: "idea", label: "Propose idea" }] : []),
																	...(canStart()
																		? [
																				{
																					id: "thread",
																					label: "Start thread",
																					description: "Give a teammate work in a project",
																				},
																			]
																		: []),
																],
															},
														]}
														onSelect={(id) => {
															if (id === "track") setTracking(row);
															else if (id === "idea") navigate(ideas("from=" + row.id));
															else select({ row, start: id === "thread" });
														}}
													/>
												</div>
											</Show>
										</div>
										<Show when={row.replyTo}>
											{(quote) => (
												<blockquote class="my-1 max-h-36 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] border-l-2 border-line pl-2 text-caption text-fg-muted">
													{name(quote().author)} · {quote().text}
												</blockquote>
											)}
										</Show>
										<p class="mt-1 text-body whitespace-pre-wrap text-fg [overflow-wrap:anywhere]">
											<Show when={row.target}>
												{(target) => <span class="font-medium text-accent">@{target().name} </span>}
											</Show>
											{row.text}
										</p>
										<Show when={cards()[row.id]}>
											{(card) => (
												<WorkCard
													work={card()}
													scope={props.scope}
													source={row.text}
													reviewer={(userId) => name({ userId })}
													onSave={saved}
												/>
											)}
										</Show>
										<div class="flex flex-wrap items-center gap-x-4 text-caption">
											<Show when={(!row.replyTo || row.target) && row.thread}>
												{(link) => (
													<a
														class="focus-ring inline-flex min-h-11 max-w-full items-center gap-1 text-accent hover:underline md:min-h-7"
														onClick={(event) => void openThread(event, link())}
														href={workspaceHref("/chat/" + link().project + "/" + link().id)}
													>
														<ChatIcon size="sm" />
														<span class="truncate">
															{threadsStore.isWaiting(link().id)
																? "Needs input"
																: threadsStore.isRunning(link().id)
																	? "Working"
																	: "Open thread"}{" "}
															·{" "}
															{projects.projects().find((p) => p.slug === link().project)?.name ??
																link().project}
														</span>
													</a>
												)}
											</Show>
											<Show when={row.idea}>
												<a
													class="focus-ring inline-flex min-h-11 items-center text-accent hover:underline md:min-h-7"
													href={workspaceHref(ideas("idea=" + row.idea))}
												>
													View idea
												</a>
											</Show>
										</div>
									</div>
								</article>
							);
						}}
					</For>
				</div>
			</div>
			<Show when={unread()}>
				<Button class="self-center" onClick={bottom}>
					New messages ↓
				</Button>
			</Show>
			<Show
				when={!viewer()}
				fallback={<p class="py-4 text-body text-fg-muted">You have read-only access.</p>}
			>
				<Show when={selection()}>
					{(context) => (
						<div class="flex items-center gap-2 bg-fill px-3 py-2">
							<p class="min-w-0 flex-1 max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-fg-muted">
								{context().start ? "Thread from" : "Reply to"} {name(context().row.author)} ·{" "}
								{context().row.text}
							</p>
							<IconButton label="Cancel reply" onClick={() => select(null)}>
								<CloseIcon />
							</IconButton>
						</div>
					)}
				</Show>
				<TeamComposer
					canStart={canStart()}
					scope={props.scope}
					selection={selection()}
					onSent={() => {
						select(null);
						bottom();
						void refresh();
					}}
				/>
			</Show>
		</>
	);
}

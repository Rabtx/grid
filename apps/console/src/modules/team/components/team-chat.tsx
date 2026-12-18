import { ScreenState } from "@/kit/screen-state";
import { Portrait } from "./team-profile";
import { planning, type ProfileCard } from "../lib/planning";
import { useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, createUniqueId, For, onSettled, Show } from "solid-js";

import {
	Alert,
	Avatar,
	Badge,
	notify,
	Button,
	ChatIcon,
	CloseIcon,
	IconButton,
	Menu,
	MoreIcon,
	iconButton,
	Select,
	SettingsIcon,
	Text,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { threadsStore } from "@/modules/chat/stores/threads";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo } from "@/modules/workspaces/lib/members";
import type { Member } from "@/modules/workspaces/types/workspace.types";

import { teamService } from "../services/team.service";
import type { ChatAuthor, TeamMessage, Participation } from "../types/team.types";
import { TeamComposer } from "./team-composer";

export function TeamChat(props: { members: Member[]; profiles: ProfileCard[] }): JSX.Element {
	const [params, setParams] = useSearchParams<{ machine?: string }>();
	const machine = () => params.machine ?? "";
	const [showOptions, setShowOptions] = createSignal(false);
	const participationId = createUniqueId();
	const machineId = createUniqueId();
	const machines = () => ["", ...new Set(Object.values(placementsStore.placements()))];
	return (
		<section
			aria-label="Team chat"
			class="team-room mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col px-4 lg:px-gutter"
		>
			<header class="team-room-heading flex shrink-0 flex-wrap items-center justify-between gap-2 py-2 lg:flex-nowrap lg:border-b lg:border-line lg:py-3">
				<div class="min-w-0">
					<Text as="h1" size="headline" tone="strong" weight="medium">
						Team chat
					</Text>
					<Text size="caption" tone="subtle">
						Visible to everyone in this workspace
					</Text>
				</div>
				<button
					type="button"
					class="team-room-settings phone-tool lg:hidden"
					aria-label="Room settings"
					aria-expanded={showOptions() ? "true" : "false"}
					aria-controls={
						machines().length > 1 ? machineId + " " + participationId : participationId
					}
					onClick={() => setShowOptions(!showOptions())}
				>
					<SettingsIcon />
				</button>
				<Show when={machines().length > 1}>
					<div
						id={machineId}
						class={[
							"min-w-0 max-lg:w-full lg:w-1/2 lg:max-w-52",
							{ "max-lg:hidden": !showOptions() },
						]}
					>
						<Select
							label="Chat on machine"
							value={machine()}
							onChange={(value) => setParams({ machine: value || undefined })}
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
						optionsOpen={showOptions()}
						participationId={participationId}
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
	optionsOpen: boolean;
	participationId: string;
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
			if (!disposed && attempt === sequence)
				setModeError(
					change && "mode" in change
						? "Could not change agent replies."
						: "Could not read agent reply settings.",
				);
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
			<div
				id={props.participationId}
				class={["team-room-preferences shrink-0", { "max-lg:hidden": !props.optionsOpen }]}
			>
				<Show
					when={participation()}
					fallback={
						<Show when={!modeError()}>
							<div class="lg:hidden">
								<ScreenState kind="loading" title="Loading room settings" variant="compact" />
							</div>
						</Show>
					}
				>
					{(state) => (
						<div class="flex shrink-0 items-center gap-2 py-2 text-caption text-fg-muted lg:border-b lg:border-line">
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
				<Show when={modeError()}>
					<Alert tone="danger" title={modeError()}>
						<Button size="sm" onClick={() => void participationStatus()}>
							Refresh settings
						</Button>
					</Alert>
				</Show>
			</div>
			<Show when={!props.optionsOpen && participation()?.typing}>
				<output class="shrink-0 px-1 py-1 text-caption text-fg-muted lg:hidden">
					{participation()?.typing} is typing…
				</output>
			</Show>
			<Show when={error()}>
				<ScreenState
					kind="error"
					title="Team messages unavailable"
					description={error()}
					action={
						<Button size="sm" onClick={() => void refresh()}>
							Retry
						</Button>
					}
				/>
			</Show>
			<div
				class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [overflow-anchor:none]"
				ref={(el) => {
					list = el;
				}}
				onScroll={() => {
					follow = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
					if (follow) setUnread(false);
				}}
			>
				<Show when={!ready() && !error()}>
					<ScreenState kind="loading" title="Loading team messages" />
				</Show>
				<Show when={ready() && !error() && !rows().length}>
					<div class="max-lg:my-auto">
						<ScreenState
							kind="empty"
							variant="detail"
							title="Start the conversation"
							description="Share an update or ask a question. Start a thread when someone’s ready to work."
						/>
					</div>
				</Show>
				<Show when={older()}>
					<div class="flex justify-center py-2">
						<Button size="sm" disabled={fetching()} onClick={() => void earlier()}>
							Load earlier messages
						</Button>
					</div>
				</Show>
				<div
					role="log"
					aria-label="Team messages"
					aria-live="polite"
					class="team-room-messages shrink-0 py-2"
				>
					<For each={rows()}>
						{(row, index) => {
							const author = row.author;
							const date = new Date(row.createdAt);
							const startOfDay = () => {
								const previous = rows()[index() - 1];
								return (
									!previous || new Date(previous.createdAt).toDateString() !== date.toDateString()
								);
							};
							const mine = () => "userId" in author && author.userId === auth.user()?.id;
							return (
								<>
									<Show when={startOfDay()}>
										<div class="team-room-day lg:hidden">
											<time datetime={row.createdAt}>
												{date.toLocaleDateString(undefined, {
													month: "short",
													day: "numeric",
													year: "numeric",
												})}
											</time>
										</div>
									</Show>
									<article
										class="team-room-message flex gap-2.5 py-2 lg:gap-3 lg:py-3"
										data-mine={mine() ? "" : undefined}
									>
										<div class={["shrink-0", { "max-lg:hidden": mine() }]}>
											{"agent" in author ? (
												<Portrait role={author.agent} card={profile(author.agent.id)} />
											) : (
												<Avatar
													size="lg"
													name={name(author)}
													src={"userId" in author ? person(author.userId)?.avatarUrl : null}
												/>
											)}
										</div>
										<div class={["min-w-0 flex-1", { "max-lg:ml-8": mine() }]}>
											<div
												class={[
													"team-room-sender flex flex-wrap items-center gap-x-2 gap-y-1",
													{ "max-lg:justify-end": mine() },
												]}
											>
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
													<span class="lg:hidden">
														{date.toLocaleTimeString(undefined, {
															hour: "numeric",
															minute: "2-digit",
														})}
													</span>
													<span class="max-lg:hidden">
														{date.toLocaleString(undefined, {
															month: "short",
															day: "numeric",
															hour: "numeric",
															minute: "2-digit",
														})}
													</span>
												</time>
												<Show when={!viewer()}>
													<div
														class={[
															"team-room-more -my-1",
															{ "ml-auto": !mine(), "lg:ml-auto": mine() },
														]}
													>
														<Menu
															trigger={<MoreIcon size="sm" />}
															triggerClass={iconButton({ size: "sm" })}
															label="Message actions"
															placement="bottom-end"
															groups={[
																{
																	items: [
																		{ id: "reply", label: "Reply" },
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
																if (id === "idea") navigate(ideas("from=" + row.id));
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
											<p
												class={[
													"team-room-body mt-1 select-text whitespace-pre-wrap text-fg [overflow-wrap:anywhere] max-lg:text-ui-input lg:text-body",
													{
														"max-lg:phone-card max-lg:ml-auto max-lg:w-fit max-lg:max-w-full max-lg:px-3.5 max-lg:py-2":
															mine(),
													},
												]}
											>
												<Show when={row.target}>
													{(target) => (
														<span class="font-medium text-accent">@{target().name} </span>
													)}
												</Show>
												{row.text}
											</p>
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
								</>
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
				fallback={
					<p class="team-read-only py-4 text-body text-fg-muted">You have read-only access.</p>
				}
			>
				<Show when={selection()}>
					{(context) => (
						<div class="team-reply-preview flex shrink-0 items-center gap-2 bg-fill px-3 py-2">
							<p class="min-w-0 flex-1 max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-fg-muted">
								<strong>
									{context().start ? "Thread from" : "Reply to"} {name(context().row.author)}
								</strong>{" "}
								<span>{context().row.text}</span>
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

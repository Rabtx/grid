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
	Select,
	Skeleton,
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
import type { ChatAuthor, TeamMessage } from "../types/team.types";
import { TeamComposer } from "./team-composer";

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
		workspaceHref(
			"/team/ideas?" +
				query +
				(props.machine ? "&machine=" + encodeURIComponent(props.machine) : ""),
		);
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
		const update = () => {
			if (!document.hidden) void refresh();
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
						description="Share a project update, plan the roadmap or ask a teammate to start work in a thread."
					/>
				</Show>
				<Show when={older()}>
					<div class="flex justify-center py-2">
						<Button size="sm" disabled={fetching()} onClick={() => void earlier()}>
							Load earlier messages
						</Button>
					</div>
				</Show>
				<div role="log" aria-label="Team messages" aria-live="polite" class="divide-y divide-line">
					<For each={rows()}>
						{(row) => {
							const author = row.author;
							const date = new Date(row.createdAt);
							return (
								<article class="flex gap-3 py-4">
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
										</div>
										<Show when={row.replyTo}>
											{(quote) => (
												<blockquote class="my-1 truncate border-l-2 border-line pl-2 text-caption text-fg-muted">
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
										<div class="mt-1 flex flex-wrap items-center gap-x-4 text-caption">
											<Show when={row.thread}>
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
											<Show
												when={row.idea}
												fallback={
													<Show when={!viewer()}>
														<a
															class="focus-ring inline-flex min-h-11 items-center text-fg-muted hover:text-fg md:min-h-7"
															href={ideas("from=" + row.id)}
														>
															Propose idea
														</a>
													</Show>
												}
											>
												<a
													class="focus-ring inline-flex min-h-11 items-center text-accent hover:underline md:min-h-7"
													href={ideas("idea=" + row.idea)}
												>
													View idea
												</a>
											</Show>
											<Show when={!viewer()}>
												<button
													type="button"
													class="focus-ring min-h-11 text-fg-muted hover:text-fg md:min-h-7"
													onClick={() => select({ row, start: false })}
												>
													Reply
												</button>
												<Show when={canStart()}>
													<button
														type="button"
														class="focus-ring min-h-11 text-fg-muted hover:text-fg md:min-h-7"
														onClick={() => select({ row, start: true })}
													>
														Start thread
													</button>
												</Show>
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
							<p class="min-w-0 flex-1 truncate text-caption text-fg-muted">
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

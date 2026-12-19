import type { JSX } from "@solidjs/web";
import { createMemo, For, Match, onSettled, Show, Switch } from "solid-js";

import { Button } from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { ShellSlot } from "@/modules/shell";

import { snoozed, snoozeLabel } from "../lib/snooze";
import { threadsStore } from "../stores/threads";
import type { ChatSession } from "../types/chat.types";
import { ThreadGlyph } from "./thread-glyph";
import "./grid2-phone-threads.css";

/** A scoped list has its own URL; an older project-chat link still opens the composer. */
export function projectThreadsPath(project: string | null): string {
	return "/chat" + (project ? "/" + encodeURIComponent(project) : "") + "?view=threads";
}

export function PhoneThreadList(props: {
	project: string | null;
	projectName: string;
}): JSX.Element {
	const auth = useAuth();
	const project = () => props.project ?? "";
	// On phones a closed drawer is not mounted and cannot keep the priority group up to date.
	onSettled(() => threadsStore.watchRunning(() => auth.token()));
	const newHref = () =>
		workspaceHref("/chat" + (project() ? "/" + encodeURIComponent(project()) + "/new" : ""));
	const groups = createMemo(() => {
		const waiting: ChatSession[] = [];
		const recent: ChatSession[] = [];
		for (const thread of threadsStore.threads(project())) {
			(threadsStore.isWaiting(thread.id) && !snoozed(thread) ? waiting : recent).push(thread);
		}
		return { waiting, recent };
	});
	const empty = () => groups().waiting.length === 0 && groups().recent.length === 0;
	const retry = () => {
		const authToken = auth.token();
		const slug = project();
		if (authToken && slug) void threadsStore.reload(authToken, slug);
	};
	const loadMore = () => {
		const authToken = auth.token();
		const slug = project();
		if (authToken && slug) void threadsStore.loadMore(authToken, slug);
	};

	return (
		<>
			<ShellSlot name="heading">
				<p class="grid2-phone-project-title" title={props.projectName}>
					{props.projectName || "Projects"}
				</p>
			</ShellSlot>
			<ShellSlot name="trailing">
				<a href={newHref()} class="grid2-phone-thread-new focus-ring" aria-label="New thread">
					<span>New</span>
				</a>
			</ShellSlot>
			<section class="grid2-phone-thread-list" aria-label="Project threads">
				<div class="grid2-phone-list-intro">
					<h1>Threads</h1>
					<p>Project discussions and agent handoffs</p>
				</div>
				<Switch>
					<Match when={!project()}>
						<ScreenState
							kind="empty"
							title="Choose a project"
							description="Project discussions appear here."
						/>
					</Match>
					<Match when={threadsStore.error(project())}>
						<ScreenState
							kind="error"
							title="Could not load project threads"
							action={<Button onClick={retry}>Retry</Button>}
						/>
					</Match>
					<Match when={empty() && !threadsStore.loaded(project())}>
						<ScreenState kind="loading" title="Loading project threads" />
					</Match>
					<Match when={empty()}>
						<ScreenState
							kind="empty"
							title="No threads yet"
							description="Start a thread to discuss work in this project."
						/>
					</Match>
				</Switch>
				<Show when={groups().waiting.length > 0}>
					<section class="grid2-phone-thread-group" aria-label="Waiting on you">
						<h2>Waiting on you</h2>
						<ul>
							<For each={groups().waiting}>
								{(thread) => <ThreadResult thread={thread} waiting />}
							</For>
						</ul>
					</section>
				</Show>
				<Show when={groups().recent.length > 0}>
					<section class="grid2-phone-thread-group" aria-label="Recent threads">
						<h2>Recent threads</h2>
						<ul>
							<For each={groups().recent}>{(thread) => <ThreadResult thread={thread} />}</For>
						</ul>
					</section>
				</Show>
				<Show when={threadsStore.hasMore(project())}>
					<Button variant="ghost" disabled={threadsStore.loadingMore(project())} onClick={loadMore}>
						{threadsStore.loadingMore(project()) ? "Loading older threads…" : "Load older threads"}
					</Button>
				</Show>
			</section>
		</>
	);
}

function ThreadResult(props: { thread: ChatSession; waiting?: boolean }): JSX.Element {
	const detail = () => {
		const item = props.thread;
		const status =
			snoozed(item) && item.snoozedUntil
				? snoozeLabel(item.snoozedUntil)
				: props.waiting
					? "Waiting on you"
					: threadsStore.isRunning(item.id)
						? "Working"
						: threadsStore.isUnseen(item.id)
							? "New activity"
							: null;
		return [item.role?.name, status].filter(Boolean).join(" · ");
	};
	const href = () =>
		workspaceHref(
			"/chat/" +
				encodeURIComponent(props.thread.project) +
				"/" +
				encodeURIComponent(props.thread.id),
		);

	return (
		<li>
			<a class="grid2-phone-thread-result focus-ring" href={href()}>
				<span class="grid2-phone-thread-result-title">{props.thread.title}</span>
				<time datetime={props.thread.updatedAt}>{relativeTime(props.thread.updatedAt)}</time>
				<Show when={detail()}>
					<span class="grid2-phone-thread-result-meta">
						<Show when={props.waiting}>
							<ThreadGlyph name="phone-waiting" />
						</Show>
						<span>{detail()}</span>
					</span>
				</Show>
			</a>
		</li>
	);
}

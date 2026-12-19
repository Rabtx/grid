import type { JSX } from "@solidjs/web";
import { For, onSettled, Show } from "solid-js";
import {
	ChatIcon,
	ChevronDownIcon,
	FileIcon,
	FolderIcon,
	LaptopIcon,
	MenuList,
	menuTrigger,
	Popover,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { threadsStore } from "../stores/threads";
import type { ChatSession } from "../types/chat.types";

export function DeskThreadHeading(props: {
	project: string;
	machine: string;
	folder?: string;
}): JSX.Element {
	return (
		<header class="desk-thread-heading">
			<div class="desk-thread-context">
				<span title={props.folder}>
					<FolderIcon />
					{props.project}
				</span>
				<span aria-hidden="true">/</span>
				<span>
					<LaptopIcon />
					{props.machine}
				</span>
			</div>
			<h1>New thread</h1>
		</header>
	);
}

export function DeskRecentThreads(props: {
	project: string;
	sessions: readonly ChatSession[];
}): JSX.Element {
	const recent = () => props.sessions.filter((s) => s.project === props.project).slice(0, 3);
	return (
		<Show when={recent().length}>
			<section class="desk-recent-threads" aria-label="Recent threads">
				<h2>Recent threads</h2>
				<ul>
					<For each={recent()}>
						{(session) => (
							<li>
								<a
									class="focus-ring"
									href={workspaceHref(
										`/chat/${encodeURIComponent(props.project)}/${encodeURIComponent(session.id)}`,
									)}
								>
									<ChatIcon />
									<span class="desk-recent-title">{session.title}</span>
									<Show when={threadsStore.isRunning(session.id)}>
										<span class="desk-recent-status">
											{threadsStore.isWaiting(session.id) ? "Needs input" : "Running"}
										</span>
									</Show>
									<time datetime={session.updatedAt}>{relativeTime(session.updatedAt)}</time>
								</a>
							</li>
						)}
					</For>
				</ul>
			</section>
		</Show>
	);
}

/** The recorded edits belong to the thread; the live file belongs to the project. */
export function DeskChangedFiles(props: {
	files: readonly { path: string }[];
	onOpen: (path: string) => void;
}): JSX.Element {
	let pending: string | undefined;
	let host: HTMLDivElement | undefined;
	onSettled(() => {
		const panel = host?.querySelector<HTMLElement>("[popover]");
		if (!panel) return;
		let frame: number | undefined;
		const cancel = () => {
			if (frame !== undefined) cancelAnimationFrame(frame);
			frame = undefined;
		};
		// A fast Escape → Enter can coalesce native toggle events and keep the same MenuList.
		// Focus on each actual opening, not merely on the first mount of that list.
		const opening = (event: Event) => {
			cancel();
			if ((event as ToggleEvent).newState !== "open") return;
			let left = 4;
			const focusFirst = () => {
				frame = undefined;
				if (!panel.matches(":popover-open")) return;
				if (panel.contains(document.activeElement)) return;
				const first = panel.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)');
				if (first) {
					first.focus({ preventScroll: true });
					return;
				}
				if (--left > 0) frame = requestAnimationFrame(focusFirst);
			};
			frame = requestAnimationFrame(focusFirst);
		};
		panel.addEventListener("beforetoggle", opening);
		panel.addEventListener("toggle", opening);
		return () => {
			cancel();
			panel.removeEventListener("beforetoggle", opening);
			panel.removeEventListener("toggle", opening);
		};
	});
	return (
		<div
			class="contents"
			ref={(el) => {
				host = el;
			}}
		>
			<Popover
				label="Review changed files"
				placement="bottom-end"
				width="md:w-80"
				trigger={
					<>
						<FileIcon />
						<span>Changes</span>
						<span class="desk-change-count">{props.files.length}</span>
						<ChevronDownIcon />
					</>
				}
				triggerClass={menuTrigger({ class: "desk-change-trigger" })}
				onDismiss={() => {
					const path = pending;
					pending = undefined;
					if (path) props.onOpen(path);
				}}
			>
				{(close) => (
					<div class="desk-changed-files">
						<MenuList
							groups={[
								{
									label: "Changed in this thread",
									items: props.files.map((file) => ({
										id: file.path,
										label: file.path,
										icon: <FileIcon />,
									})),
								},
							]}
							onClose={close}
							onSelect={(path) => {
								pending = path;
								close();
							}}
						/>
					</div>
				)}
			</Popover>
		</div>
	);
}

import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import { tourStore } from "@/modules/tour/store";
import { SearchField } from "@/kit";
import { routerBase, workspaceHref } from "@/lib/active-workspace";
import { withoutBase } from "@/lib/workspace-history";
import { useWorkspace } from "@/modules/projects";
import { IssueGlyph, IssueStateMark } from "@/modules/projects/components/issue-glyph";
import { IssueReader } from "@/modules/projects/components/issue-reader";
import { workflowOf } from "@/modules/projects/lib/workflow";
import type { TaskHit } from "@/modules/search/services/search.service";

type SearchRow = {
	id: string;
	group: string;
	label: string;
	hint?: string;
	icon: () => JSX.Element;
	run: () => void;
};
const groups = [
	["All", ""],
	["Issues", "Tasks"],
	["Projects", "Projects"],
	["Documents", "Notes"],
] as const;
export function SearchIssueWorkspace(props: {
	query: string;
	onQuery: (v: string) => void;
	rows: SearchRow[];
	tasks: TaskHit[];
	active: string | null;
	onActive: (id: string) => void;
	onClose: () => void;
	onGo: (href: string) => void;
	onAsk: () => void;
	error: string;
	loading: boolean;
	retry: () => void;
}): JSX.Element {
	const workspace = useWorkspace();
	const open = (href: string) => props.onGo(withoutBase(href, routerBase()));
	const [group, setGroup] = createSignal("");
	const rows = createMemo(() => props.rows.filter((r) => !group() || r.group === group()));
	const selected = () => rows().find((r) => r.id === props.active);
	const hit = () => props.tasks.find((t) => `task:${t.project}:${t.number}` === selected()?.id);
	const href = (t: TaskHit) =>
		workspaceHref(`/board/${encodeURIComponent(t.project)}/tasks/${t.number}`);
	const select = (row: SearchRow) => {
		props.onActive(row.id);
		if (row.group !== "Tasks") row.run();
	};
	function browse(e: KeyboardEvent) {
		if (e.isComposing) return;
		const list = rows(),
			index = list.findIndex((r) => r.id === props.active);
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			props.onClose();
		} else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			props.onAsk();
		} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (!list.length) return;
			const next =
				e.key === "ArrowDown"
					? (index + 1) % list.length
					: index <= 0
						? list.length - 1
						: index - 1;
			props.onActive(list[next]!.id);
		} else if (e.key === "Enter") {
			e.preventDefault();
			const t = hit(),
				r = selected();
			if (t) open(href(t));
			else r?.run();
		}
	}
	return (
		<div data-g2-issue-search class="g2-issue-search">
			<div class="g2-search-left">
				<SearchField
					leadingIcon={<IssueGlyph name="search" />}
					clearGlyph={<IssueGlyph name="close" />}
					hideKeyHint
					label="Search your workspace"
					placeholder="Search your workspace…"
					value={props.query}
					asking={false}
					onInput={props.onQuery}
					onClear={() => props.onQuery("")}
					onKeyDown={browse}
				/>
				<div class="g2-search-tabs">
					<For each={groups}>
						{([label, value]) => (
							<button
								type="button"
								class="focus-ring"
								aria-pressed={group() === value ? "true" : "false"}
								onClick={() => setGroup(value)}
							>
								{label}
							</button>
						)}
					</For>
					<button type="button" class="focus-ring g2-search-ask" onClick={props.onAsk}>
						Ask Grid
					</button>
				</div>
				<Show when={props.error}>
					<output class="g2-search-notice">
						Couldn't search {props.error}.{" "}
						<button type="button" onClick={props.retry}>
							Retry search
						</button>
					</output>
				</Show>
				<Show when={props.loading}>
					<output class="g2-search-notice">Searching…</output>
				</Show>
				<div class="g2-search-results">
					<For each={rows()} fallback={<p class="g2-search-notice">No results</p>}>
						{(r) => (
							<button
								type="button"
								class="focus-ring g2-search-row"
								aria-current={props.active === r.id ? "true" : undefined}
								onClick={() => select(r)}
							>
								<small>
									{(
										{
											Tasks: "Issue",
											Projects: "Project",
											Notes: "Document",
											Threads: "Thread",
											Files: "File",
											Commands: "Command",
										} as Record<string, string>
									)[r.group] ?? r.group}
								</small>
								<span aria-hidden="true">
									{r.group === "Tasks" ? (
										<IssueStateMark
											status={
												props.tasks.find((t) => `task:${t.project}:${t.number}` === r.id)?.status ??
												""
											}
										/>
									) : (
										r.icon()
									)}
								</span>
								<span>{r.label}</span>
							</button>
						)}
					</For>
				</div>
				<button
					class="g2-release-card focus-ring"
					type="button"
					onClick={() => {
						props.onClose();
						tourStore.show();
					}}
				>
					<span>What’s new in Grid</span>
					<small>Plan work and build together</small>
				</button>
			</div>
			<div class="g2-search-record">
				<header>
					<span>{hit() ? `TASK-${hit()!.number}  ${hit()!.title}` : "Search"}</span>
					<Show when={hit()}>
						{(t) => (
							<a
								href={href(t())}
								class="g2-issue-pill focus-ring"
								onClick={(e) => {
									if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
									e.preventDefault();
									open(href(t()));
								}}
							>
								Go to issue
							</a>
						)}
					</Show>
					<button
						type="button"
						aria-label="Close search"
						class="focus-ring"
						onClick={props.onClose}
					>
						<IssueGlyph name="close" />
					</button>
				</header>
				<Show
					when={hit()}
					keyed
					fallback={<p class="g2-search-notice">Select an issue to preview it.</p>}
				>
					{(t) => (
						<IssueReader
							project={t.project}
							projectName={t.projectName}
							title={t.title}
							number={t.number}
							workflow={workflowOf(workspace.projects().find((p) => p.slug === t.project))}
							onFollow={open}
						/>
					)}
				</Show>
			</div>
		</div>
	);
}

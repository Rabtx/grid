import "./search-workspace.css";
import searchReleaseArt from "../assets/search-release-figma.svg";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import { tourStore } from "@/modules/tour/store";
import { SearchField, SettingsIcon } from "@/kit";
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
	placeholder: string;
	rows: SearchRow[];
	tasks: TaskHit[];
	active: string | null;
	onActive: (id: string) => void;
	onClose: () => void;
	onGo: (href: string) => void;
	onAsk: () => void;
	phone: boolean;
	preview: boolean;
	onPreview: () => void;
	navigation?: JSX.Element;
	error: string;
	loading: boolean;
	retry: () => void;
}): JSX.Element {
	const workspace = useWorkspace();
	const open = (href: string) => props.onGo(withoutBase(href, routerBase()));
	const [group, setGroup] = createSignal("");
	const [toolsOpen, setToolsOpen] = createSignal(false);
	const rows = createMemo(() =>
		props.rows.filter(
			(r) => (!props.phone || r.id !== "cmd:ask") && (!group() || r.group === group()),
		),
	);
	const selected = () => rows().find((r) => r.id === props.active);
	const selectedTask = () =>
		props.tasks.find((t) => `task:${t.project}:${t.number}` === selected()?.id);
	const hit = () => (props.preview ? selectedTask() : undefined);
	let queryInput: HTMLInputElement | undefined;
	const href = (t: TaskHit) =>
		workspaceHref(`/board/${encodeURIComponent(t.project)}/tasks/${t.number}`);
	const select = (row: SearchRow) => {
		props.onActive(row.id);
		if (row.group === "Tasks" && !props.phone) props.onPreview();
		else row.run();
	};
	function browse(e: KeyboardEvent) {
		if (e.isComposing) return;
		const list = rows(),
			index = list.findIndex((r) => r.id === props.active);
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (toolsOpen()) setToolsOpen(false);
			else props.onClose();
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
			const t = selectedTask(),
				r = selected();
			if (t) open(href(t));
			else r?.run();
		}
	}
	return (
		<div data-g2-issue-search data-search-preview={hit() ? "" : undefined} class="g2-issue-search">
			<div class="g2-search-left">
				<div class="g2-search-input-row">
					<SearchField
						leadingIcon={
							props.phone ? (
								<span aria-hidden="true" class="g2-search-figma-glyph g2-search-figma-query" />
							) : (
								<IssueGlyph name="search" />
							)
						}
						clearGlyph={
							props.phone ? (
								<span aria-hidden="true" class="g2-search-figma-glyph g2-search-figma-clear" />
							) : (
								<IssueGlyph name="close" />
							)
						}
						hideKeyHint
						label="Search"
						inputRef={(node) => {
							queryInput = node;
						}}
						placeholder={props.placeholder}
						value={props.query}
						asking={false}
						onInput={props.onQuery}
						onClear={() => {
							props.onQuery("");
							queryInput?.focus();
						}}
						onKeyDown={browse}
					/>
					<button
						type="button"
						class="focus-ring g2-search-options"
						aria-label="Search options"
						aria-expanded={toolsOpen() ? "true" : "false"}
						onClick={() => setToolsOpen(!toolsOpen())}
					>
						<Show when={props.phone} fallback={<SettingsIcon size="sm" />}>
							<span aria-hidden="true" class="g2-search-figma-glyph g2-search-figma-filter" />
						</Show>
					</button>
					<button
						type="button"
						class="focus-ring g2-search-close"
						aria-label="Close search"
						onClick={props.onClose}
					>
						<IssueGlyph name="close" />
					</button>
				</div>
				<Show when={toolsOpen()}>
					<div class="g2-search-tools">
						<Show when={props.phone}>
							<button type="button" class="focus-ring" onClick={props.onAsk}>
								Ask Grid
							</button>
						</Show>
						<button
							type="button"
							class="focus-ring"
							onClick={() => {
								setGroup("");
								setToolsOpen(false);
								queryInput?.focus();
							}}
						>
							Reset filters
						</button>
					</div>
				</Show>
				<fieldset class="g2-search-tabs">
					<legend class="sr-only">Result type</legend>
					<For each={groups}>
						{([label, value]) => (
							<button
								type="button"
								class="focus-ring"
								aria-pressed={group() === value ? "true" : "false"}
								onClick={() => {
									setGroup(value);
									const first = props.rows.find((row) => !value || row.group === value);
									if (first) props.onActive(first.id);
								}}
							>
								{label}
							</button>
						)}
					</For>
					<Show when={!props.phone}>
						<button type="button" class="focus-ring g2-search-ask" onClick={props.onAsk}>
							Ask Grid
						</button>
					</Show>
				</fieldset>
				<Show when={props.error}>
					<output class="g2-search-notice">
						Could not search {props.error}.{" "}
						<button type="button" onClick={props.retry}>
							Retry search
						</button>
					</output>
				</Show>
				<Show when={props.loading}>
					<output class="g2-search-notice">Searching…</output>
				</Show>
				<div class="g2-search-results">
					<For
						each={rows()}
						fallback={
							<Show when={!props.loading && props.query.trim().length >= 2}>
								<p class="g2-search-notice">No results</p>
							</Show>
						}
					>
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
								<span class="g2-search-label">{r.label}</span>
								<Show when={r.hint}>
									<span class="g2-search-hint">{r.hint}</span>
								</Show>
							</button>
						)}
					</For>
				</div>
				<button
					class="g2-release-card focus-ring"
					aria-label="What’s new in Grid"
					type="button"
					onClick={() => {
						props.onClose();
						tourStore.show();
					}}
				>
					<img src={searchReleaseArt} alt="" width={199} height={105} />
					<span class="g2-search-release-caption">
						<span>What’s new in Grid</span>
						<small>Plan work and build together</small>
					</span>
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
			<Show when={props.phone}>{props.navigation}</Show>
		</div>
	);
}

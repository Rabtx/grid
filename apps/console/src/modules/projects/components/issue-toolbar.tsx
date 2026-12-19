import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";

import { Menu, SearchIcon, SearchInput, Select } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";

import { IssueGlyph } from "./issue-glyph";
import type { BoardView } from "./board-screen";

/** Real destination chips and the same working query/owner/lane lenses as the legacy Board. */
export function IssueToolbar(props: {
	slug: string | null;
	activityOpen: boolean;
	query: string;
	owner: string;
	ownerFilters: { value: string; label: string }[];
	view: BoardView;
	onLayout: (view: BoardView) => void;
	onOwner: (owner: string) => void;
	onQuery: (query: string) => void;
	toggleActivity: () => void;
}): JSX.Element {
	const [filterOpen, setFilterOpen] = createSignal<boolean | null>(null);
	const filters = () => filterOpen() ?? Boolean(props.query || props.owner !== "all");
	const slug = () => encodeURIComponent(props.slug ?? "");
	return (
		<>
			<header data-g2-issue-bar class="g2-issue-toolbar">
				<h1 class="sr-only">Issues</h1>
				<a class="g2-issue-pill focus-ring" href={workspaceHref(`/home/projects/${slug()}`)}>
					Overview
				</a>
				<button
					type="button"
					class="g2-issue-pill focus-ring"
					aria-label="Project activity"
					aria-controls="board-project-activity"
					aria-expanded={props.activityOpen ? "true" : "false"}
					onClick={props.toggleActivity}
				>
					Activity
				</button>
				<span class="g2-issue-pill" aria-current="page">
					Issues
				</span>
				<IssueGlyph name="layers" />
				<span class="g2-grow" />
				<button
					type="button"
					data-issue-filter-toggle
					class="g2-issue-pill glyph-only focus-ring"
					aria-label="Filter issues"
					aria-controls="g2-issue-filters"
					aria-expanded={filters() ? "true" : "false"}
					onClick={() => setFilterOpen(!filters())}
				>
					<IssueGlyph name="filter" />
				</button>
				<Menu
					label="Issue display"
					trigger={<IssueGlyph name="display" />}
					triggerClass="g2-issue-pill glyph-only focus-ring"
					placement="bottom-end"
					groups={[
						{
							label: "Layout",
							items: (["list", "status", "owner"] as const).map((id) => ({
								id,
								label: { list: "List", status: "Board", owner: "By owner" }[id],
								trailing: props.view === id ? "✓" : undefined,
							})),
						},
					]}
					onSelect={(id) => {
						if (id === "list" || id === "status" || id === "owner") props.onLayout(id);
					}}
				/>
				<a
					class="g2-issue-pill glyph-only focus-ring"
					aria-label="Project documents"
					title="Project documents"
					href={workspaceHref(`/notes/${slug()}`)}
				>
					<IssueGlyph name="documents" />
				</a>
				<a
					class="g2-issue-pill focus-ring"
					href={workspaceHref(`/chat/${slug()}`)}
					aria-label="Open project agent"
				>
					<IssueGlyph name="agent" />
					Agent
				</a>
			</header>
			<Show when={filters()}>
				<div class="g2-filter-line" id="g2-issue-filters">
					<Select<string>
						label="Filter by owner"
						look="chip"
						value={props.owner}
						onChange={props.onOwner}
						groups={[{ label: "Show issues", options: props.ownerFilters }]}
					/>
					<SearchInput
						type="search"
						aria-label="Filter tasks"
						icon={<SearchIcon />}
						placeholder="Filter issues…"
						value={props.query}
						onInput={(event) => props.onQuery(event.currentTarget.value)}
					/>
				</div>
			</Show>
		</>
	);
}

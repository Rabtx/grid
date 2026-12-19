import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";

import {
	BackIcon,
	CheckIcon,
	ChevronRightIcon,
	Menu,
	Popover,
	SearchIcon,
	SearchInput,
	Select,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";

import type { WorkflowState } from "../types/project.types";
import { IssueGlyph, IssueStateMark } from "./issue-glyph";
import type { BoardView } from "./board-screen";

type FilterField = "" | "state" | "owner";
type IssueSort = "manual" | "updated" | "title";
type DisplayField = "id" | "assignee" | "project";
type ValueOption = { value: string; label: string };

type FilterProps = {
	query: string;
	owner: string;
	ownerFilters: ValueOption[];
	state: string;
	states: WorkflowState[];
	onState: (state: string) => void;
	onClear: () => void;
	onOwner: (owner: string) => void;
	onQuery: (query: string) => void;
};

const filterFields = [
	{ id: "state", label: "Status", icon: "filter-status" },
	{ id: "owner", label: "Assignee", icon: "filter-assignee" },
] as const;

function FilterBody(props: FilterProps & { close: () => void; desktop: boolean }): JSX.Element {
	const [field, setField] = createSignal<FilterField>("");
	const [term, setTerm] = createSignal("");
	let input: HTMLInputElement | undefined;
	return (
		<div class="g2-filter-popover">
			<SearchInput
				ref={(node) => {
					input = node as HTMLInputElement;
					if (props.desktop) queueMicrotask(() => input?.focus({ preventScroll: true }));
				}}
				type="search"
				enterkeyhint="search"
				aria-label={props.desktop ? "Filter tasks" : "Search issues"}
				icon={<SearchIcon />}
				placeholder={props.desktop ? "Add filter…" : "Search issues…"}
				value={props.query}
				onInput={(event) => {
					setTerm(event.currentTarget.value);
					props.onQuery(event.currentTarget.value);
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") props.close();
				}}
			/>
			<Show
				when={field()}
				fallback={
					<div class="g2-filter-rows">
						<For each={filterFields}>
							{(option) => (
								<button type="button" class="focus-ring" onClick={() => setField(option.id)}>
									<IssueGlyph name={option.icon} />
									<span>{option.label}</span>
									<ChevronRightIcon />
								</button>
							)}
						</For>
						<For
							each={
								[
									["Priority", "filter-priority"],
									["Labels", "filter-labels"],
									["Due date", "filter-dates"],
								] as const
							}
						>
							{([label, icon]) => (
								<button type="button" disabled title={label + " is not stored on Grid issues yet"}>
									<IssueGlyph name={icon} />
									<span>{label}</span>
									<ChevronRightIcon />
								</button>
							)}
						</For>
						<Show when={props.owner !== "all" || props.state || props.query}>
							<button
								type="button"
								class="focus-ring g2-clear-filters"
								onClick={() => {
									props.onClear();
									setTerm("");
									props.close();
								}}
							>
								Clear all
							</button>
						</Show>
					</div>
				}
			>
				{(active) => (
					<div class="g2-filter-rows">
						<button
							type="button"
							class="focus-ring"
							aria-label="Back to filter properties"
							onClick={() => setField("")}
						>
							<BackIcon />
							<span>{active() === "state" ? "Status" : "Assignee"}</span>
						</button>
						<For
							each={
								active() === "state"
									? [
											{ value: "", label: "All statuses" },
											...props.states.map((state) => ({ value: state.key, label: state.name })),
										]
									: props.ownerFilters
							}
						>
							{(option) => (
								<button
									type="button"
									class="focus-ring"
									aria-current={
										option.value === (active() === "state" ? props.state : props.owner)
											? "true"
											: undefined
									}
									onClick={() => {
										if (active() === "state") props.onState(option.value);
										else props.onOwner(option.value);
										props.close();
									}}
								>
									<Show when={active() === "state" && option.value}>
										<IssueStateMark
											status={option.value}
											category={props.states.find((s) => s.key === option.value)?.category}
										/>
									</Show>
									<span>{option.label}</span>
									<Show when={option.value === (active() === "state" ? props.state : props.owner)}>
										<CheckIcon />
									</Show>
								</button>
							)}
						</For>
					</div>
				)}
			</Show>
			<Show when={term().trim() && props.desktop}>
				<p class="g2-filter-live">
					Matching issue titles and keys. Press Enter to return to the{" "}
					{props.owner === "all" ? "queue" : "filtered queue"}.
				</p>
			</Show>
		</div>
	);
}

function FilterTrigger(props: FilterProps & { desktop: boolean }): JSX.Element {
	return (
		<Popover
			label="Filter issues"
			title="Filter issues"
			trigger={<IssueGlyph name={props.desktop ? "filter" : "phone-display"} />}
			triggerClass={
				props.desktop
					? "g2-issue-pill glyph-only focus-ring g2-filter-trigger"
					: "g2-issue-icon focus-ring"
			}
			placement="bottom-end"
			width="g2-issue-filter-width"
		>
			{(close) => <FilterBody {...props} close={close} />}
		</Popover>
	);
}

function IssueDisplay(props: {
	view: BoardView;
	group: "status" | "owner";
	sort: IssueSort;
	emptyGroups: boolean;
	hidden: DisplayField[];
	onLayout: (view: BoardView) => void;
	onGroup: (group: "status" | "owner") => void;
	onSort: (sort: IssueSort) => void;
	onEmptyGroups: (show: boolean) => void;
	onDisplayField: (field: DisplayField) => void;
}): JSX.Element {
	const groupOptions = [
		{ value: "status", label: "Status" },
		{ value: "owner", label: "Assignee" },
	] as const;
	return (
		<Popover
			label="Issue display"
			title="Display"
			trigger={<IssueGlyph name="display" />}
			triggerClass="g2-issue-pill glyph-only focus-ring"
			placement="bottom-end"
			width="g2-issue-display-width"
		>
			{() => (
				<div class="g2-display-popover">
					<div class="g2-layout-choices" aria-label="Issue layout">
						<button
							type="button"
							class="focus-ring"
							aria-pressed={props.view === "list" ? "true" : "false"}
							onClick={() => props.onLayout("list")}
						>
							List
						</button>
						<button
							type="button"
							class="focus-ring"
							aria-pressed={props.view !== "list" ? "true" : "false"}
							onClick={() => props.onLayout("status")}
						>
							Board
						</button>
					</div>
					<div class="g2-display-row">
						<span>{props.view === "list" ? "Grouping" : "Columns"}</span>
						<Select<"status" | "owner">
							label={props.view === "list" ? "Grouping" : "Columns"}
							look="pill"
							groups={[{ options: groupOptions }]}
							value={props.view === "list" ? props.group : props.view}
							onChange={(next) => {
								if (props.view === "list") props.onGroup(next);
								else props.onLayout(next);
							}}
						/>
					</div>
					<div class="g2-display-row">
						<span>Ordering</span>
						<Select<IssueSort>
							label="Ordering"
							look="pill"
							groups={[
								{
									options: [
										{ value: "manual", label: "Manual" },
										{ value: "updated", label: "Last updated" },
										{ value: "title", label: "Title" },
									],
								},
							]}
							value={props.sort}
							onChange={props.onSort}
						/>
					</div>
					<label class="g2-display-row">
						<span>Show empty groups</span>
						<input
							type="checkbox"
							checked={props.emptyGroups}
							onChange={(event) => props.onEmptyGroups(event.currentTarget.checked)}
						/>
					</label>
					<div class="g2-display-fields">
						<p>Display properties</p>
						<div>
							<For
								each={
									[
										["id", "ID"],
										["assignee", "Assignee"],
										["project", "Project"],
									] as const
								}
							>
								{([id, label]) => (
									<button
										type="button"
										class="focus-ring"
										aria-label={"Show " + label.toLowerCase()}
										aria-pressed={!props.hidden.includes(id) ? "true" : "false"}
										onClick={() => props.onDisplayField(id)}
									>
										{label}
									</button>
								)}
							</For>
						</div>
					</div>
				</div>
			)}
		</Popover>
	);
}

/** The same live Issue filters appear in the desktop toolbar and the compact phone header. */
export function IssueToolbar(
	props: FilterProps & {
		desktop: boolean;
		slug: string | null;
		projectName: string;
		count: number | undefined;
		activityOpen: boolean;
		canEdit: boolean;
		view: BoardView;
		group: "status" | "owner";
		sort: IssueSort;
		emptyGroups: boolean;
		hidden: DisplayField[];
		onLayout: (view: BoardView) => void;
		onGroup: (group: "status" | "owner") => void;
		onSort: (sort: IssueSort) => void;
		onEmptyGroups: (show: boolean) => void;
		onDisplayField: (field: DisplayField) => void;
		onNew: () => void;
		toggleActivity: () => void;
	},
): JSX.Element {
	const slug = () => encodeURIComponent(props.slug ?? "");
	return (
		<Show
			when={props.desktop}
			fallback={
				<div class="g2-phone-issues-bar" data-g2-phone-issues-bar>
					<header>
						<h1>Issues</h1>
						<div class="g2-phone-issue-actions">
							<FilterTrigger {...props} />
							<Menu
								label="Board options"
								title="Issue options"
								trigger={<IssueGlyph name="phone-overflow" />}
								triggerClass="g2-issue-icon focus-ring"
								placement="bottom-end"
								groups={[
									{
										label: "Layout",
										items: [
											{
												id: "list",
												label: "List",
												trailing: props.view === "list" ? <CheckIcon /> : undefined,
											},
											{
												id: "status",
												label: "Board",
												trailing: props.view === "status" ? <CheckIcon /> : undefined,
											},
											{
												id: "owner",
												label: "By owner",
												trailing: props.view === "owner" ? <CheckIcon /> : undefined,
											},
										],
									},
									{
										items: [
											{
												id: "activity",
												label: props.activityOpen ? "Close project activity" : "Project activity",
											},
											...(props.canEdit ? [{ id: "create", label: "Create issue" }] : []),
										],
									},
								]}
								onSelect={(id) => {
									if (id === "list" || id === "status" || id === "owner") props.onLayout(id);
									else if (id === "activity") props.toggleActivity();
									else if (id === "create") props.onNew();
								}}
							/>
						</div>
					</header>
					<div class="g2-phone-issue-scope">
						<a href={workspaceHref("/home/projects/" + slug())} class="g2-issue-pill focus-ring">
							<IssueGlyph name="phone-project" />
							<span>{props.projectName}</span>
						</a>
						<Show when={props.count !== undefined}>
							<small>
								{props.count} {props.count === 1 ? "issue" : "issues"}
							</small>
						</Show>
					</div>
				</div>
			}
		>
			<header data-g2-issue-bar class="g2-issue-toolbar">
				<h1 class="sr-only">Issues</h1>
				<a class="g2-issue-pill focus-ring" href={workspaceHref("/home/projects/" + slug())}>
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
				<FilterTrigger {...props} />
				<IssueDisplay {...props} />
				<a
					class="g2-issue-pill glyph-only focus-ring"
					aria-label="Project documents"
					title="Project documents"
					href={workspaceHref("/notes/" + slug())}
				>
					<IssueGlyph name="documents" />
				</a>
				<a
					class="g2-issue-pill focus-ring"
					href={workspaceHref("/chat/" + slug())}
					aria-label="Open project agent"
				>
					<IssueGlyph name="agent" />
					Agent
				</a>
			</header>
		</Show>
	);
}

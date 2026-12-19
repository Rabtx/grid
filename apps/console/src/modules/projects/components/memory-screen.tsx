import { useMatch, useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show, untrack } from "solid-js";

import {
	Badge,
	Button,
	ConfirmDialog,
	Dialog,
	EditIcon,
	Field,
	iconButton,
	Menu,
	MoreIcon,
	PlusIcon,
	SearchIcon,
	SearchInput,
	Segmented,
	Select,
	Stack,
	Textarea,
	TrashIcon,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { RunnerError } from "@/lib/runner-client";
import { useAuth } from "@/modules/auth";
import { useWorkspaces } from "@/modules/workspaces";
import { workspacesService } from "@/modules/workspaces/services/workspaces.service";
import type { Member } from "@/modules/workspaces/types/workspace.types";

import { useWorkspace } from "../context/workspace-context";
import { relativeTime } from "../lib/relative-time";
import {
	MEMORY_KINDS,
	type MemoryEntry,
	type MemoryKind,
	memoryService,
} from "../services/memory.service";
import { ProjectRecordHeading } from "./project-record-heading";

type Filter = MemoryKind | "all";
type Draft = { id: string | null; kind: MemoryKind; text: string };
type Issue = { text: string; restricted: boolean };
type Result = { project: string; query: string; entries: MemoryEntry[] };

const KIND_TONE: Record<MemoryKind, "accent" | "success" | "warning" | "neutral"> = {
	decision: "accent",
	convention: "success",
	fix: "warning",
	fact: "neutral",
};

function issue(cause: unknown, fallback: string): Issue {
	return {
		text: cause instanceof Error ? cause.message : fallback,
		restricted: cause instanceof RunnerError && (cause.status === 401 || cause.status === 403),
	};
}

/** A project's memory. Reading remains available to viewers; the runner still authorizes writes. */
export function MemoryScreen(): JSX.Element {
	const auth = useAuth();
	const workspaces = useWorkspaces();
	const workspace = useWorkspace();
	const navigate = useNavigate();
	const match = useMatch(() => "/memory/:slug");
	const slug = () => match()?.params.slug ?? "";
	const name = () => workspace.projects().find((item) => item.slug === slug())?.name ?? slug();
	const role = () => workspaces.current()?.role;
	const canEdit = () => Boolean(role() && role() !== "viewer");
	const canRemove = (entry: MemoryEntry) =>
		canEdit() &&
		(role() === "owner" ||
			role() === "admin" ||
			(entry.by.kind === "person" && auth.user()?.id === entry.by.id));
	const [result, setResult] = createSignal<Result | null>(null);
	const [waiting, setWaiting] = createSignal(true);
	const [members, setMembers] = createSignal<Member[]>([]);
	const [query, setQuery] = createSignal("");
	const [search, setSearch] = useSearchParams<{ kind?: string }>();
	const filter = (): Filter =>
		MEMORY_KINDS.find((kind) => kind.value === search.kind)?.value ?? "all";
	const setFilter = (next: Filter) => setSearch({ kind: next === "all" ? undefined : next });
	const [listError, setListError] = createSignal<Issue | null>(null);
	const [draftError, setDraftError] = createSignal<Issue | null>(null);
	const [removeError, setRemoveError] = createSignal<Issue | null>(null);
	const [draft, setDraft] = createSignal<Draft | null>(null);
	const [removing, setRemoving] = createSignal<MemoryEntry | null>(null);
	const [busy, setBusy] = createSignal(false);

	let asked = 0;
	async function load(token = auth.token(), project = slug(), words = query()): Promise<void> {
		if (!token || !project) return;
		const request = ++asked;
		const clean = words.trim();
		const current = () => request === asked && slug() === project && query().trim() === clean;
		setWaiting(true);
		setListError(null);
		try {
			const entries = await memoryService.list(token, project, clean);
			if (current()) setResult({ project, query: clean, entries });
		} catch (cause) {
			if (current()) setListError(issue(cause, "Could not read this project's memory"));
		} finally {
			if (current()) setWaiting(false);
		}
	}

	createEffect(
		() => [auth.token(), slug(), query().trim()] as const,
		([token, project, words]) => {
			if (token && project) void load(token, project, words);
			else asked++;
		},
	);
	createEffect(slug, () => {
		setDraft(null);
		setRemoving(null);
		setDraftError(null);
		setRemoveError(null);
		setBusy(false);
	});
	createEffect(
		() => [auth.token(), workspaces.current()?.slug] as const,
		([token, slug]) => {
			setMembers([]);
			if (!token || !slug) return;
			let current = true;
			void workspacesService.members(token, slug).then(
				(list) => {
					if (current) setMembers(list);
				},
				(cause: unknown) => console.warn("[memory] could not read the members:", cause),
			);
			return () => {
				current = false;
			};
		},
	);

	const whose = (entry: MemoryEntry) => {
		if (entry.by.kind === "agent") return entry.by.name;
		const member = members().find((item) => item.userId === entry.by.id);
		return member?.displayName || member?.username || entry.by.name;
	};
	const entries = () => {
		const value = result();
		return value?.project === slug() && value.query === query().trim() ? value.entries : null;
	};
	const shown = () =>
		(entries() ?? []).filter((entry) => filter() === "all" || entry.kind === filter());

	async function save(): Promise<void> {
		const token = auth.token();
		const current = draft();
		const project = slug();
		if (!token || !current?.text.trim() || busy() || !canEdit()) return;
		setDraftError(null);
		setBusy(true);
		try {
			const input = { kind: current.kind, text: current.text.trim() };
			if (current.id) await memoryService.edit(token, project, current.id, input);
			else await memoryService.add(token, project, input);
			if (slug() !== project) return;
			setDraft(null);
			await load();
		} catch (cause) {
			if (slug() === project) setDraftError(issue(cause, "Could not keep this memory"));
		} finally {
			if (slug() === project) setBusy(false);
		}
	}

	async function remove(): Promise<void> {
		const token = auth.token();
		const entry = removing();
		const project = slug();
		if (!token || !entry || busy() || !canRemove(entry)) return;
		setBusy(true);
		setRemoveError(null);
		try {
			await memoryService.remove(token, project, entry.id);
			if (slug() !== project) return;
			setRemoving(null);
			await load();
		} catch (cause) {
			if (slug() === project) {
				setRemoving(null);
				setRemoveError(issue(cause, "Could not remove this memory"));
			}
		} finally {
			if (slug() === project) setBusy(false);
		}
	}

	function openDraft(value: Draft): void {
		setDraftError(null);
		setDraft(value);
	}
	function beginRemove(entry: MemoryEntry): void {
		setRemoveError(null);
		setRemoving(entry);
	}
	function clearFilters(): void {
		setQuery("");
		setFilter("all");
	}
	const openThread = (id: string) => navigate(`/chat/${slug()}/${id}`);
	const add = () => (
		<Button
			size="sm"
			variant="primary"
			icon={<PlusIcon />}
			onClick={() => openDraft({ id: null, kind: "decision", text: "" })}
		>
			Add
		</Button>
	);

	return (
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain project-record">
			<div class="project-record-page project-memory">
				<ProjectRecordHeading
					title="Memory"
					project={slug()}
					context={name()}
					description="Decisions, conventions, fixes and facts that carry into related threads."
					actions={<Show when={canEdit()}>{add()}</Show>}
				/>
				<Show when={!canEdit()}>
					<p class="project-record-meta">
						You can read and search this project’s memory. Your role can’t change it.
					</p>
				</Show>
				<div class="project-tools project-record-tools">
					<SearchInput
						class="w-full"
						icon={<SearchIcon size="sm" />}
						type="search"
						aria-label="Search memory"
						placeholder="Search memory"
						value={query()}
						onInput={(event) => setQuery(event.currentTarget.value)}
					/>
					<Segmented<Filter>
						label="Which kind"
						size="sm"
						value={filter()}
						onChange={setFilter}
						options={[
							{ value: "all", label: "All" },
							...MEMORY_KINDS.map((kind) => ({
								value: kind.value,
								label: kind.value === "fix" ? "Fixes" : `${kind.label}s`,
							})),
						]}
					/>
				</div>
				<Show when={removeError()}>
					{(why) => (
						<ScreenState
							kind="error"
							variant="compact"
							title="Memory was not removed"
							description={why().text}
						/>
					)}
				</Show>
				<Show when={listError()}>
					{(why) => (
						<ScreenState
							kind="error"
							title={why().restricted ? "Memory is restricted" : "Could not load memory"}
							description={why().text}
							action={
								<Show when={!why().restricted}>
									<Button variant="secondary" onClick={() => void load()}>
										Try again
									</Button>
								</Show>
							}
						/>
					)}
				</Show>
				<Show when={waiting()}>
					<ScreenState
						kind="loading"
						variant={entries() ? "compact" : "rows"}
						title={query().trim() ? "Searching memory" : "Loading memory"}
					/>
				</Show>
				<Show when={entries() && !listError()?.restricted}>
					<Show
						when={shown().length}
						fallback={
							<Show when={!listError() && !waiting()}>
								<ScreenState
									kind="empty"
									title={
										query().trim() || filter() !== "all" ? "No matching memory" : "Nothing kept yet"
									}
									description={
										query().trim() || filter() !== "all"
											? "Try a different search or clear the filters."
											: "Keep the things the next person or agent should know."
									}
									action={
										<Show when={query().trim() || filter() !== "all"}>
											<Button variant="ghost" onClick={clearFilters}>
												Clear filters
											</Button>
										</Show>
									}
								/>
							</Show>
						}
					>
						<section class="project-record-group" aria-labelledby="project-memory-results">
							<h2 id="project-memory-results" class="project-record-subheading">
								{filter() === "all" && !query().trim() ? "Kept for later" : "Matches"}{" "}
								<span class="project-record-meta">· {shown().length}</span>
							</h2>
							<ul class="project-record-list">
								<For each={shown()}>
									{(entry) => (
										<li class="project-memory-entry">
											<div class="project-memory-summary">
												<p class="project-memory-body">{entry.text}</p>
												<div class="project-memory-caption">
													<Badge tone={KIND_TONE[entry.kind]}>
														{MEMORY_KINDS.find((kind) => kind.value === entry.kind)?.label ??
															entry.kind}
													</Badge>
													<p class="project-record-meta">
														{whose(entry)} · {relativeTime(entry.createdAt)}
														{entry.used
															? ` · started ${entry.used} thread${entry.used === 1 ? "" : "s"}`
															: ""}
													</p>
												</div>
											</div>
											<div class="md:hidden">
												<Show when={entry.sessionId || canEdit()}>
													<Menu
														label="Memory actions"
														title="Memory actions"
														trigger={<MoreIcon />}
														triggerClass={iconButton({
															variant: "ghost",
															size: "lg",
															class: "project-record-touch",
														})}
														groups={[
															{
																items: [
																	...(entry.sessionId
																		? [{ id: "thread", label: "Open thread" }]
																		: []),
																	...(canEdit()
																		? [{ id: "edit", label: "Edit", icon: <EditIcon /> }]
																		: []),
																	...(canRemove(entry)
																		? [
																				{
																					id: "remove",
																					label: "Remove",
																					icon: <TrashIcon />,
																					danger: true,
																				},
																			]
																		: []),
																],
															},
														]}
														onSelect={(id) => {
															if (id === "thread" && entry.sessionId) openThread(entry.sessionId);
															else if (id === "edit")
																openDraft({ id: entry.id, kind: entry.kind, text: entry.text });
															else if (id === "remove") beginRemove(entry);
														}}
													/>
												</Show>
											</div>
											<div class="hidden shrink-0 items-center gap-1 md:flex">
												<Show when={entry.sessionId}>
													{(id) => (
														<Button size="sm" variant="ghost" onClick={() => openThread(id())}>
															Thread
														</Button>
													)}
												</Show>
												<Show when={canEdit()}>
													<Button
														size="sm"
														variant="ghost"
														onClick={() =>
															openDraft({ id: entry.id, kind: entry.kind, text: entry.text })
														}
													>
														Edit
													</Button>
												</Show>
												<Show when={canRemove(entry)}>
													<Button size="sm" variant="ghost" onClick={() => beginRemove(entry)}>
														Remove
													</Button>
												</Show>
											</div>
										</li>
									)}
								</For>
							</ul>
						</section>
					</Show>
				</Show>
			</div>
			<Dialog
				open={draft() !== null}
				onClose={() => {
					if (!untrack(busy)) setDraft(null);
				}}
				title={draft()?.id ? "Edit memory" : "Add to memory"}
				description={`Kept in ${name()}. Related threads can use this as context.`}
				width="30rem"
				footer={
					<>
						<Button variant="ghost" disabled={busy()} onClick={() => setDraft(null)}>
							Cancel
						</Button>
						<Button
							type="submit"
							form="project-memory-form"
							variant="primary"
							disabled={busy() || !draft()?.text.trim()}
						>
							{busy() ? "Saving…" : draft()?.id ? "Save" : "Add"}
						</Button>
					</>
				}
			>
				<Show when={draft()}>
					{(form) => (
						<form
							id="project-memory-form"
							class="project-sheet"
							onSubmit={(event) => {
								event.preventDefault();
								void save();
							}}
						>
							<Stack gap={3}>
								<Show when={draftError()}>
									{(why) => (
										<ScreenState
											kind="error"
											variant="compact"
											title="Memory was not saved"
											description={why().text}
										/>
									)}
								</Show>
								<Field
									label="Kind"
									hint={MEMORY_KINDS.find((kind) => kind.value === form().kind)?.hint}
								>
									{() => (
										<Select<MemoryKind>
											label="Kind"
											look="field"
											value={form().kind}
											onChange={(kind) => setDraft({ ...form(), kind })}
											groups={[
												{ options: MEMORY_KINDS.map(({ value, label }) => ({ value, label })) },
											]}
										/>
									)}
								</Field>
								<Field label="What to remember" hint={`${form().text.length} / 1,000 characters`}>
									{(id) => (
										<Textarea
											id={id}
											rows={4}
											maxlength={1000}
											placeholder="Write one thing to remember."
											value={form().text}
											onInput={(event) => setDraft({ ...form(), text: event.currentTarget.value })}
										/>
									)}
								</Field>
							</Stack>
						</form>
					)}
				</Show>
			</Dialog>
			<ConfirmDialog
				open={removing() !== null}
				onClose={() => setRemoving(null)}
				onConfirm={() => void remove()}
				title="Remove this memory?"
				description="Future threads won’t use it. This does not change existing threads."
				confirm="Remove"
				danger
				stayOpen
				pending={busy()}
			/>
		</div>
	);
}

import { useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { Button, MenuList, NoteBlocks, NoteSearchField, notify, Popover } from "@/kit";
import { initials } from "@/kit/avatar";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { ShellSlot } from "@/modules/shell";
import { joinNote, noteSummary, parseNote, splitNote, toggleTask } from "../lib/note-doc";
import {
	getDocumentRequirement,
	listRequirementRevisions,
	documentRequirementHref,
	requirementLabel,
	type RequirementVersionSummary,
	type RequirementDocumentRevision,
} from "../services/requirement-revisions";
import { notesStore } from "../stores/notes";
import type { Note, NotePatch } from "../types/project.types";
import { ProjectResources } from "./project-record-heading";
import "./documents-desktop.css";

// Original glyphs exported by Figma. They are painted at their native geometry inside the control.
const glyphs = {
	paper: "983265efe4ee7c2c",
	record: "2ebbff0d8a8596f7",
	"reader-record": "d0ed822230785ba6",
	filter: "d5dc367b574cddf7",
	settings: "a3a6c84c3d29a025",
	plus: "64ed7932b12badd0",
	"toolbar-plus": ["4871517a18b51da3", "3dd17d49ae3f38f7"],
	lock: "e4a0d6937c4d869b",
	"row-lock": ["53873a6930b38f8d", "712dda9696bd46bc"],
	share: "7cea449d2c84539b",
	more: "8e6fdcd8219f2429",
	pin: "7c28a3eb2ca8cc77",
	link: "0363ea0cac5f7d86",
	bell: "bc3d51325e9f91de",
	agent: "c10b63f2a952566a",
	down: "4d1f49b052ff87bf",
} as const;
function Glyph(props: { name: keyof typeof glyphs }) {
	const layers = () => {
		const art = glyphs[props.name];
		return typeof art === "string" ? [art] : art;
	};
	return (
		<span aria-hidden="true" class="g2-doc-glyph" data-glyph={props.name}>
			<For each={layers()}>{(asset) => <img alt="" src={`/grid2-documents/${asset}.svg`} />}</For>
		</span>
	);
}
type Props = {
	slug: string;
	projectName: string;
	selected: string;
	notes: Note[];
	writable: boolean;
	href: (id: string) => string;
	onRetry: () => void;
	onChange: (note: Note, patch: NotePatch) => Promise<void>;
	onAct: (note: Note, id: string) => void;
	onAsk: (text: string) => void;
};
type Read<T> =
	| { state: "loading" }
	| { state: "ready"; value: T }
	| { state: "error"; message: string };
function pending(): { state: "loading" } {
	return { state: "loading" };
}
function text(error: unknown) {
	return error instanceof Error ? error.message : "The request did not complete.";
}
async function copyLink(href: string) {
	try {
		await navigator.clipboard.writeText(new URL(href, location.origin).href);
		notify({ title: "Document link copied" });
	} catch {
		notify({ title: "Couldn't copy the document link", tone: "danger" });
	}
}

/** Figma 82:4211 and 82:4582. It is a desktop read projection over the original project Notes. */
export function DesktopDocuments(props: Props): JSX.Element {
	const navigate = useNavigate();
	const auth = useAuth(),
		[params, setParams] = useSearchParams(),
		[tick, setTick] = createSignal(0),
		[searching, showSearch] = createSignal(false),
		[query, setQuery] = createSignal(""),
		[expanded, setExpanded] = createSignal(true);
	const [list, setList] = createSignal<Read<RequirementVersionSummary[]>>(pending());
	const [detail, setDetail] = createSignal<Read<RequirementDocumentRevision>>(pending());
	let listGeneration = 0,
		detailGeneration = 0;
	onCleanup(() => {
		listGeneration++;
		detailGeneration++;
	});
	createEffect(
		() => [props.slug, auth.token(), tick()] as const,
		([slug, token]) => {
			const generation = ++listGeneration;
			setList(pending());
			if (!slug || !token) return;
			void listRequirementRevisions(token, slug).then(
				(value) => {
					if (generation === listGeneration) setList({ state: "ready", value });
				},
				(e) => {
					if (generation === listGeneration) setList({ state: "error", message: text(e) });
				},
			);
		},
	);
	const rows = (): RequirementVersionSummary[] => {
		const s = list();
		return s.state === "ready" ? s.value : [];
	};
	const latest = (id: string) =>
		rows().find((row) => row.sourceKind === "document" && row.sourceId === id && row.isLatest);
	const raw = () =>
		typeof params.revision === "string"
			? params.revision
			: params.revision === undefined
				? null
				: "";
	const explicit = () => {
		const v = raw();
		return v !== null && /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : null;
	};
	const selectedVersion = () =>
		raw() !== null ? explicit() : (latest(props.selected)?.revision ?? null);
	createEffect(
		() => [props.slug, props.selected, selectedVersion(), auth.token(), tick()] as const,
		([slug, id, rev, token]) => {
			const generation = ++detailGeneration;
			setDetail(pending());
			if (!slug || !id || !rev || !token) return;
			void getDocumentRequirement(token, slug, id, rev).then(
				(value) => {
					if (generation === detailGeneration) setDetail({ state: "ready", value });
				},
				(e) => {
					if (generation === detailGeneration) setDetail({ state: "error", message: text(e) });
				},
			);
		},
	);
	const note = () => props.notes.find((n) => n.id === props.selected);
	const signed = () => {
		const d = detail();
		return d.state === "ready" &&
			d.value?.sourceId === props.selected &&
			d.value.revision === selectedVersion()
			? d.value
			: null;
	};
	const title = (n: Note) => noteSummary(n.body).title;
	const isRecent = () => params.view === "recent";
	const filtered = () =>
		props.notes.filter(
			(n) => !query().trim() || n.body.toLowerCase().includes(query().trim().toLowerCase()),
		);
	const ordered = () => {
		const recent = isRecent();
		return filtered().sort(
			(a, b) =>
				(recent ? 0 : Number(b.pinned) - Number(a.pinned)) ||
				b.updatedAt.localeCompare(a.updatedAt),
		);
	};
	const featured = () => props.notes.find((n) => n.pinned);
	const home = () => workspaceHref(`/notes/${encodeURIComponent(props.slug)}`);
	const revisionSummary = (n: Note) => {
		const row = latest(n.id);
		return row
			? `v${row.revision} · ${requirementLabel(row)}`
			: list().state === "ready"
				? "Not versioned"
				: list().state === "error"
					? "Unknown"
					: "Checking…";
	};
	const reload = () => {
		props.onRetry();
		setTick((v) => v + 1);
	};
	const error = (title: string, description: string) => (
		<ScreenState
			kind="error"
			title={title}
			description={description}
			action={
				<Button variant="secondary" size="sm" onClick={reload}>
					Retry
				</Button>
			}
		/>
	);

	const realReadError = () => notesStore.error(props.slug);
	const canAsk = () =>
		!!signed() || (raw() === null && selectedVersion() === null && list().state === "ready");
	function ask(n: Note) {
		if (!canAsk()) return;
		const rev = signed();
		const body = rev
			? `${rev.key} v${rev.revision}\n\nScope: ${rev.scope}\nAcceptance scenarios:\n${rev.scenarios.join("\n")}\nExclusions:\n${rev.exclusions.join("\n")}`
			: n.body;
		props.onAsk(`About this document:\n\n${body.slice(0, 4000)}\n\n`);
	}
	function actions(n: Note) {
		return (
			<Popover
				label="Document actions"
				trigger={<Glyph name="more" />}
				triggerClass="g2-doc-round"
				placement="bottom-end"
			>
				{(close) => (
					<>
						<MenuList
							onClose={close}
							groups={[
								{
									items: [
										{
											id: "tools",
											label:
												selectedVersion() !== null
													? "Open current source and document tools"
													: props.writable
														? "Open editor and document tools"
														: "Open document tools",
										},
										{ id: "copy", label: "Copy current Markdown" },
										{ id: "download", label: "Download current Markdown" },
									],
								},
								...(props.writable
									? [
											{
												items: [
													{ id: "pin", label: n.pinned ? "Unpin document" : "Pin document" },
													{ id: "delete", label: "Delete document", danger: true },
												],
											},
										]
									: []),
							]}
							onSelect={(id) => {
								close();
								if (id === "tools")
									navigate(
										`/notes/${encodeURIComponent(props.slug)}/${encodeURIComponent(n.id)}?tools=1`,
									);
								else props.onAct(n, id);
							}}
						/>
						<ProjectResources project={props.slug} popover onFollow={close} />
					</>
				)}
			</Popover>
		);
	}
	const detailTitle = () => signed()?.title || (note() ? title(note()!) : "Document");
	const showFile = (path: string, line: number | null) =>
		workspaceHref(
			`/files/${encodeURIComponent(props.slug)}?file=${encodeURIComponent(path.replace(/^\.?\//, ""))}${line ? `#L${line}` : ""}`,
		);
	const currentCopy = () => {
		const revision = selectedVersion();
		// A cold deep link knows its target before the live note has loaded.
		return revision === null
			? props.href(props.selected)
			: documentRequirementHref(props.slug, { sourceId: props.selected, revision });
	};
	const meta = (rev: RequirementDocumentRevision) => {
		const status = requirementLabel(rev);
		return status === "Approved" ? `Scope approved by ${rev.decision?.actorName}` : status;
	};
	function area(heading: string, values: string[]) {
		return (
			<section>
				<h2>{heading}</h2>
				<Show when={values.length} fallback={<p>None recorded.</p>}>
					<ul>
						<For each={values}>{(value) => <li>{value}</li>}</For>
					</ul>
				</Show>
			</section>
		);
	}
	function documentBody(n: Note) {
		const parts = createMemo(() => splitNote(n.body));
		return (
			<div class="g2-doc-detail">
				<div class="g2-doc-agent">
					<button
						disabled={!canAsk()}
						title={
							!canAsk()
								? "The exact document revision must be verified before sharing it with the composer."
								: undefined
						}
						onClick={() => ask(n)}
					>
						<Glyph name="agent" />
						Agent
					</button>
				</div>
				<article class="g2-doc-prose">
					<h1>{detailTitle()}</h1>
					<p class="g2-doc-meta">
						<span class="g2-doc-author" aria-hidden="true">
							{initials(n.author?.name ?? props.projectName)}
						</span>
						{props.projectName}
						<span>·</span>
						<Show
							when={signed()}
							fallback={
								<span>
									{raw() !== null || selectedVersion()
										? "Requirement revision"
										: revisionSummary(n)}
								</span>
							}
						>
							{(rev) => (
								<>
									<span>
										{rev().key} v{rev().revision}
									</span>
									<span>·</span>
									<span>{meta(rev())}</span>
								</>
							)}
						</Show>
					</p>
					<Show
						when={raw() === null || explicit() !== null}
						fallback={
							<ScreenState
								kind="error"
								title="Invalid revision"
								description="This link does not name a valid requirement version. The current document has not been substituted."
							/>
						}
					>
						<Show
							when={selectedVersion() !== null}
							fallback={
								<>
									<Show when={list().state === "error"}>
										{error(
											"Revision status unavailable",
											"Grid could not verify whether this document has a governed revision. Below is the current editable source.",
										)}
									</Show>
									<Show
										when={list().state !== "loading"}
										fallback={<output>Checking document revision…</output>}
									>
										<div class="g2-doc-markdown">
											<NoteBlocks
												blocks={parseNote(parts().rest)}
												fileHref={showFile}
												onTask={
													props.writable
														? (at, done) =>
																void props.onChange(n, {
																	body: joinNote(
																		n.body,
																		parts().title,
																		toggleTask(parts().rest, at, done),
																	),
																})
														: undefined
												}
											/>
										</div>
										<Show when={n.threadId}>
											{(id) => (
												<p class="g2-doc-related">
													<a
														href={workspaceHref(
															`/chat/${encodeURIComponent(props.slug)}/${encodeURIComponent(id())}`,
														)}
													>
														Open source conversation
													</a>
												</p>
											)}
										</Show>
									</Show>
								</>
							}
						>
							<Show
								when={signed()}
								fallback={
									<>
										{detail().state === "error" ? (
											error(
												"Requirement revision unavailable",
												"This exact snapshot could not be loaded. No other version has been substituted.",
											)
										) : (
											<output>Loading requirement revision…</output>
										)}
									</>
								}
							>
								{(rev) => (
									<>
										<section>
											<h2>Scope</h2>
											<p>{rev().scope}</p>
										</section>
										{area("Acceptance scenarios", rev().scenarios)}
										{area("Exclusions", rev().exclusions)}
										<Show when={rev().linkedIssues.length}>
											<p class="g2-doc-related">
												<For each={rev().linkedIssues}>
													{(issue) => (
														<a
															href={workspaceHref(
																`/board/${encodeURIComponent(props.slug)}/tasks/${issue.number}`,
															)}
														>
															{issue.key}
														</a>
													)}
												</For>
											</p>
										</Show>
									</>
								)}
							</Show>
						</Show>
					</Show>
				</article>
			</div>
		);
	}
	return (
		<div class="g2-doc-page" data-grid2-documents>
			<Show
				when={props.selected}
				fallback={
					<>
						<ShellSlot name="sectionActions">
							<Popover
								label="Project resources"
								trigger={<Glyph name="more" />}
								triggerClass="g2-doc-round"
								width="md:w-44"
							>
								{(close) => <ProjectResources project={props.slug} popover onFollow={close} />}
							</Popover>
						</ShellSlot>
						<ShellSlot name="actions">
							<Show when={props.writable}>
								<a class="g2-doc-new" href={props.href("new")}>
									<Glyph name="toolbar-plus" />
									New document
								</a>
							</Show>
						</ShellSlot>
						<h1 class="sr-only">Documents</h1>
						<div class="g2-doc-tabs">
							<div class="g2-doc-views" aria-label="Document views">
								<button
									aria-pressed={isRecent() ? "true" : "false"}
									title="Documents by last edit"
									onClick={() => setParams({ view: "recent" })}
								>
									Recent
								</button>
								<button
									aria-pressed={!isRecent() ? "true" : "false"}
									onClick={() => setParams({ view: undefined })}
								>
									Project documents
								</button>
								<button
									disabled
									title="Direct sharing with people is not available for project documents."
								>
									Shared with me
								</button>
							</div>
							<div class="g2-doc-views">
								<button
									class="g2-doc-round"
									aria-label="Filter documents"
									aria-expanded={searching() ? "true" : "false"}
									onClick={() => {
										if (searching()) setQuery("");
										showSearch(!searching());
									}}
								>
									<Glyph name="filter" />
								</button>
								<button
									disabled
									class="g2-doc-round"
									aria-label="Document view settings unavailable"
									title="Document view settings are not available."
								>
									<Glyph name="settings" />
								</button>
							</div>
						</div>
						<Show when={searching()}>
							<div class="g2-doc-filter">
								<NoteSearchField
									compact
									autofocus
									label="Filter documents"
									placeholder="Filter documents"
									value={query()}
									onInput={setQuery}
								/>
							</div>
						</Show>
						<Show when={realReadError()}>
							{(why) => error("Documents could not refresh", why())}
						</Show>
						<Show when={list().state === "error"}>
							{error(
								"Revision status unavailable",
								"Existing documents remain available. Retry to verify revision information.",
							)}
						</Show>
						<Show
							when={notesStore.loaded(props.slug)}
							fallback={<output class="g2-doc-status">Loading documents…</output>}
						>
							<Show when={!query() && featured()}>
								{(n) => (
									<div class="g2-doc-feature">
										<div class="g2-doc-feature-inner">
											<Glyph name="paper" />
											<strong>{title(n())}</strong>
											<p>
												Pinned {latest(n().id) ? "requirement" : "document"} <span>·</span>{" "}
												{props.projectName} <span>·</span>{" "}
												{latest(n().id) && requirementLabel(latest(n().id)!) === "Approved"
													? `Approved scope v${latest(n().id)!.revision}`
													: revisionSummary(n())}
											</p>
											<a href={props.href(n().id)}>Open document</a>
										</div>
									</div>
								)}
							</Show>
							<table class="g2-doc-table" aria-label="Project documents">
								<thead>
									<tr class="g2-doc-columns">
										<th scope="col">Name</th>
										<th scope="col">Access</th>
										<th scope="col">Revision</th>
									</tr>
								</thead>
								<tbody>
									<tr class="g2-doc-group">
										<td colspan={3} aria-label={props.projectName}>
											<div>
												<button
													aria-label={`${expanded() ? "Collapse" : "Expand"} ${props.projectName} documents`}
													aria-expanded={expanded() ? "true" : "false"}
													onClick={() => setExpanded(!expanded())}
												>
													<Glyph name="down" />
													<Glyph name="lock" />
													{props.projectName}
													<span>{ordered().length}</span>
												</button>
												<Show when={props.writable}>
													<a
														aria-label={`New document in ${props.projectName}`}
														href={props.href("new")}
													>
														<Glyph name="plus" />
													</a>
												</Show>
											</div>
										</td>
									</tr>
									<Show when={expanded()}>
										<For each={ordered()}>
											{(n) => (
												<tr class="g2-doc-row">
													<td>
														<a href={props.href(n.id)}>
															<Glyph name="record" />
															<span class="g2-doc-row-title">{title(n)}</span>
														</a>
													</td>
													<td>
														<Glyph name="row-lock" />
														Workspace members
													</td>
													<td>{revisionSummary(n)}</td>
												</tr>
											)}
										</For>
									</Show>
								</tbody>
							</table>
							<Show when={!ordered().length && !realReadError()}>
								<p class="g2-doc-status">
									{query() ? "No matching documents." : "No project documents yet."}
								</p>
							</Show>
						</Show>
					</>
				}
			>
				<ShellSlot name="crumb">
					<span class="g2-doc-crumb">
						<Glyph name="reader-record" />
						<span class="g2-doc-crumb-title" title={detailTitle()}>
							{detailTitle()}
						</span>
						<Show when={note()}>
							{(n) => (
								<>
									<Show when={props.writable}>
										<button
											class="g2-doc-round"
											aria-label={n().pinned ? "Unpin document" : "Pin document"}
											aria-pressed={n().pinned ? "true" : "false"}
											onClick={() => props.onAct(n(), "pin")}
										>
											<Glyph name="pin" />
										</button>
									</Show>
									{actions(n())}
								</>
							)}
						</Show>
					</span>
				</ShellSlot>
				<ShellSlot name="actions">
					<div class="g2-doc-actions">
						<button
							disabled
							title="Access is inherited from workspace membership. Direct people-sharing is not available."
						>
							<Glyph name="share" />
							Share
						</button>
						<button
							disabled={raw() !== null && explicit() === null}
							aria-label="Copy document link"
							onClick={() => void copyLink(currentCopy())}
						>
							<Glyph name="link" />
						</button>
						<button
							disabled
							aria-label="Document notifications unavailable"
							title="Document notification settings are not available."
						>
							<Glyph name="bell" />
						</button>
					</div>
				</ShellSlot>
				<Show
					when={notesStore.loaded(props.slug)}
					fallback={<output class="g2-doc-status">Loading document…</output>}
				>
					<Show when={realReadError()}>{(why) => error("Documents could not refresh", why())}</Show>
					<Show
						when={note()}
						keyed
						fallback={
							<Show when={!realReadError()}>
								<ScreenState
									kind="error"
									title="Document not found"
									description="This project does not contain that document."
									action={
										<a class="g2-doc-new" href={home()}>
											Back to documents
										</a>
									}
								/>
							</Show>
						}
					>
						{(n) => documentBody(n)}
					</Show>
				</Show>
			</Show>
		</div>
	);
}

import "./inbox-workspace.css";
import { ScreenState } from "@/kit/screen-state";
import { useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";

import {
	BellIcon,
	Button,
	ChatIcon,
	CheckIcon,
	ExternalIcon,
	FeedGroup,
	FeedRow,
	IconButton,
	Kbd,
	MoreIcon,
	notify,
	NavLink,
	NavSection,
	FolderIcon,
	RestoreIcon,
	Segmented,
	Select,
	SpinnerIcon,
	Text,
	ToneTile,
	TrashIcon,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { now as clockNow } from "@/lib/clock";
import { useCommand } from "@/lib/keybindings";
import { useAuth } from "@/modules/auth";
import { relativeTime } from "@/modules/projects/lib/relative-time";
import { ShellSlot, useShell } from "@/modules/shell";

import { inboxStore } from "../stores/inbox";
import { KINDS } from "../lib/kinds";
import type { InboxItem } from "../types/inbox.types";

type View = "needs" | "all" | "done";

const VIEWS: { value: View; label: string; icon: () => JSX.Element }[] = [
	{ value: "needs", label: "Needs you", icon: () => <BellIcon /> },
	{ value: "all", label: "All activity", icon: () => <ChatIcon /> },
	{ value: "done", label: "Done", icon: () => <CheckIcon /> },
];

function inView(item: InboxItem, view: View): boolean {
	if (view === "needs") return item.readAt === null;
	if (view === "done") return item.readAt !== null;
	return true;
}

/** "Today", "Yesterday" or "Earlier", by the device's calendar (daylight saving included). */
export function dayGroup(iso: string, now = clockNow()): string {
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const yesterday = new Date(today);
	yesterday.setDate(today.getDate() - 1);
	const at = Date.parse(iso);
	if (Number.isNaN(at)) return "Earlier";
	if (at >= today.getTime()) return "Today";
	if (at >= yesterday.getTime()) return "Yesterday";
	return "Earlier";
}

const GROUPS = ["Today", "Yesterday", "Earlier"] as const;

function needLabel(unread: number): string {
	return unread === 0 ? "Nothing waiting" : `${unread} need${unread === 1 ? "s" : ""} you`;
}

/**
 * The Inbox (the Figma Inbox frames): everything waiting on you across every project — an agent
 * asking for approval, a turn that finished or failed while nobody was looking, and, with GitHub
 * connected, pull requests wanting a review or failing checks. The panel picks a view (Needs you,
 * All activity, Done) or a project; desktop lists the items beside the one you are looking at,
 * phones list them and open each where it lives.
 */
export function InboxScreen(): JSX.Element {
	const auth = useAuth();
	const shell = useShell();
	const navigate = useNavigate();
	const [search, setSearch] = useSearchParams<{ view?: string; project?: string; item?: string }>();
	const [revision, setRevision] = createSignal(0);
	const selectItem = (id: string) => setSearch({ item: id }, { replace: true, scroll: false });
	const [deleting, setDeleting] = createSignal(false);
	// Picking items to delete many at once.
	const [selecting, setSelecting] = createSignal(false);
	const [phoneControls, setPhoneControls] = createSignal<boolean>();
	const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set<string>());
	const pick = (id: string) => {
		const next = new Set(picked());
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setPicked(next);
	};
	const stopSelecting = () => {
		setSelecting(false);
		setPicked(new Set<string>());
	};
	async function remove(ids: readonly string[]): Promise<void> {
		const token = auth.token();
		const visible = new Set(shown().map((row) => row.id));
		const scoped = ids.filter((id) => visible.has(id));
		if (!token || !scoped.length || deleting()) return;
		setDeleting(true);
		try {
			await inboxStore.remove(token, scoped);
			notify({ title: scoped.length === 1 ? "Deleted" : `Deleted ${scoped.length}` });
			stopSelecting();
		} catch {
			notify({
				title: "Could not delete every selected item. Refresh and try again.",
				tone: "danger",
			});
		} finally {
			setDeleting(false);
		}
	}

	const view = (): View =>
		search.view === "all" || search.view === "done" ? search.view : "needs";
	const project = () => search.project ?? null;
	// The sidebar is another entry into the same filters. Changing it must never carry
	// a bulk selection into a different queue or project.
	createEffect(
		() => [view(), project()] as const,
		() => stopSelecting(),
	);

	// Arriving reads the inbox; only the page's own Refresh asks GitHub again.
	createEffect(
		() => [auth.token(), revision()] as const,
		([token]) => {
			if (token) void inboxStore.load(token);
		},
	);

	const shown = createMemo(() =>
		inboxStore
			.items()
			.filter((item) => inView(item, view()) && (!project() || item.project === project())),
	);
	const singleRead = () => shown().length === 1 && shown()[0]?.readAt !== null;
	const phoneControlsOpen = () =>
		phoneControls() ?? !(view() === "all" && !project() && singleRead());
	const countIn = (v: View) =>
		inboxStore
			.items()
			.filter((item) => inView(item, v) && (!project() || item.project === project())).length;
	const unreadHere = () => (project() ? countIn("needs") : inboxStore.unread());
	const canMark = () => (project() ? shown().some((row) => row.readAt === null) : unreadHere() > 0);
	// Workspace-wide operations stay available in All projects. Under a project lens only
	// touch the concrete rows from that project, never a global read or delete.
	function readScope(): void {
		const token = auth.token();
		if (!token) return;
		if (!project()) {
			void inboxStore.readAll(token);
			return;
		}
		for (const row of shown().filter((row) => row.readAt === null)) {
			void inboxStore.readItem(token, row.id);
		}
	}
	async function clearScope(): Promise<void> {
		const token = auth.token();
		if (!token) return;
		if (!project()) {
			try {
				await inboxStore.clearDone(token);
			} catch {
				notify({
					title: "Could not clear every completed item. Refresh and try again.",
					tone: "danger",
				});
			}
			return;
		}
		const done = shown()
			.filter((row) => row.readAt !== null)
			.map((row) => row.id);
		if (done.length) await remove(done);
	}
	const projects = createMemo(() => {
		const counts = new Map<string, number>();
		for (const item of inboxStore.items()) {
			if (item.readAt === null) counts.set(item.project, (counts.get(item.project) ?? 0) + 1);
			else if (!counts.has(item.project)) counts.set(item.project, 0);
		}
		return [...counts.entries()].map(([slug, unread]) => ({ slug, unread }));
	});
	// The one on show beside the list: the one picked, or the first, while it is still listed.
	const selected = createMemo(
		() => shown().find((item) => item.id === search.item) ?? shown()[0] ?? null,
	);

	function refresh(): void {
		const token = auth.token();
		if (token) void inboxStore.load(token, true);
		else setRevision((n) => n + 1);
	}

	function open(item: InboxItem): void {
		const token = auth.token();
		if (token) void inboxStore.open(token, item);
		navigate(item.url);
	}

	// Each day's rows, by label, so a change re-renders the rows that changed, not every group.
	const byDay = createMemo(() => {
		const days = new Map<string, InboxItem[]>();
		for (const item of shown()) {
			const label = dayGroup(item.createdAt);
			days.set(label, [...(days.get(label) ?? []), item]);
		}
		return days;
	});
	const days = createMemo(() => GROUPS.filter((label) => byDay().has(label)));

	async function markDone(item: InboxItem): Promise<void> {
		const token = auth.token();
		if (!token || item.readAt !== null) return;
		const wasView = view(),
			wasProject = project(),
			wasId = search.item;
		const list = shown(),
			at = list.findIndex((row) => row.id === item.id),
			next = list[at + 1] ?? list[at - 1];
		const confirmed = await inboxStore.readItem(token, item.id);
		if (
			confirmed &&
			next &&
			wasView === "needs" &&
			view() === wasView &&
			project() === wasProject &&
			search.item === wasId
		)
			selectItem(next.id);
	}

	function step(by: number, focusRow = true): void {
		const list = shown();
		const at = list.findIndex((item) => item.id === selected()?.id);
		const next = list[Math.min(list.length - 1, Math.max(0, at + by))];
		if (!next) return;
		selectItem(next.id);
		const row = document.querySelector<HTMLElement>(`[data-feed-id="${CSS.escape(next.id)}"]`);
		if (focusRow) row?.focus();
		row?.scrollIntoView({ block: "nearest" });
	}

	// The list's keys act only on the Inbox in view: not under the palette or the drawer.
	const inspectorOpen = () => view() !== "all" || !!search.item || !!project();
	const keysLive = () =>
		shell.desktop() && !selecting() && !shell.paletteOpen() && !shell.drawerOpen();

	// Desktop keys, as the Figma list's footer shows them: E done, J and K next and previous.
	useCommand("list.next", () => keysLive() && step(1));
	useCommand("list.previous", () => keysLive() && step(-1));
	useCommand("list.done", () => {
		const item = selected();
		if (!keysLive() || !item || item.readAt !== null) return false;
		markDone(item);
	});

	const viewLink = (next: View, active = project()) => {
		const params = new URLSearchParams();
		if (next !== "needs") params.set("view", next);
		if (active) params.set("project", active);
		return workspaceHref(`/inbox${params.size ? `?${params.toString()}` : ""}`);
	};

	return (
		<div class="flex min-h-0 flex-1 flex-col">
			<ShellSlot name="crumb">
				{project() ? project() : VIEWS.find((v) => v.value === view())?.label}
			</ShellSlot>
			<ShellSlot name="subtitle">
				{inboxStore.loaded() && !inboxStore.error()
					? project()
						? `${project()} · ${needLabel(unreadHere())}`
						: needLabel(unreadHere())
					: (project() ?? "Workspace activity")}
			</ShellSlot>
			<ShellSlot name="actions">
				<Show when={!selecting() && shown().length > 0}>
					<Button size="sm" variant="ghost" onClick={() => setSelecting(true)}>
						Select
					</Button>
				</Show>
				<Show when={view() === "done" && shown().length > 0 && !selecting()}>
					<Button size="sm" variant="ghost" onClick={clearScope}>
						{project() ? "Clear shown" : "Clear done"}
					</Button>
				</Show>
				<IconButton label="Refresh" size="sm" disabled={inboxStore.loading()} onClick={refresh}>
					<Show when={inboxStore.loading()} fallback={<RestoreIcon />}>
						<SpinnerIcon />
					</Show>
				</IconButton>
				<Show when={canMark()}>
					<Button size="sm" icon={<CheckIcon size="sm" />} onClick={readScope}>
						{project() ? "Mark shown done" : "Mark all done"}
					</Button>
				</Show>
			</ShellSlot>
			<ShellSlot name="panel">
				<section aria-label="Inbox views" class="flex flex-col gap-0.5">
					<For each={VIEWS}>
						{(item) => (
							<NavLink
								href={viewLink(item.value)}
								icon={item.icon()}
								label={item.label}
								current={view() === item.value}
								trailing={
									<Text as="span" size="caption" tone="subtle" tabular>
										{countIn(item.value) || ""}
									</Text>
								}
							/>
						)}
					</For>
				</section>
				<Show when={projects().length > 0 || project()}>
					<div class="pt-2">
						<NavSection label="Projects">
							<Show when={project()}>
								<NavLink href={viewLink(view(), null)} icon={<FolderIcon />} label="All projects" />
							</Show>
							<For each={projects()}>
								{(entry) => (
									<NavLink
										href={workspaceHref(
											`/inbox?view=all&project=${encodeURIComponent(entry.slug)}`,
										)}
										icon={<FolderIcon />}
										label={entry.slug}
										current={project() === entry.slug}
										trailing={
											<Text as="span" size="caption" tone="subtle" tabular>
												{entry.unread || ""}
											</Text>
										}
									/>
								)}
							</For>
						</NavSection>
					</div>
				</Show>
			</ShellSlot>

			<div
				class="inbox-workbench flex min-h-0 flex-1"
				data-inbox-index={!inspectorOpen() ? "" : undefined}
				data-single-read={singleRead() ? "" : undefined}
			>
				<div class="inbox-activity flex min-h-0 w-full flex-col overflow-y-auto overscroll-contain p-2 lg:w-100 lg:shrink-0 lg:border-line lg:border-r">
					<header class="inbox-queue-heading hidden lg:block">
						<h1>{VIEWS.find((entry) => entry.value === view())?.label}</h1>
						<p>
							{project() ?? "All projects"}
							<Show when={inboxStore.loaded() && !inboxStore.error()}>
								{" "}
								· {shown().length} {shown().length === 1 ? "item" : "items"}
							</Show>
						</p>
					</header>
					<div
						class={`phone-inbox-toolbar flex flex-col gap-2 px-1 pt-1 pb-2 ${shell.collapsed() ? "" : "lg:hidden"}`}
					>
						<header class="inbox-mobile-heading lg:hidden">
							<div>
								<h1>Inbox</h1>
								<Show when={project()}>
									<p>{project()}</p>
								</Show>
							</div>
							<button
								type="button"
								class="inbox-phone-more focus-ring"
								aria-label="Inbox options"
								aria-expanded={phoneControlsOpen() ? "true" : "false"}
								onClick={() => setPhoneControls(!phoneControlsOpen())}
							>
								<MoreIcon />
							</button>
						</header>
						<div
							class="inbox-view-options"
							data-mobile-expanded={phoneControlsOpen() ? "" : undefined}
						>
							<Segmented
								label="Show"
								block
								value={view()}
								onChange={(next) => {
									stopSelecting();
									setSearch({ view: next === "needs" ? undefined : next, item: undefined });
								}}
								options={VIEWS.map((v) => ({
									value: v.value,
									label: v.value === "all" ? "All" : v.label,
									count: v.value === "needs" ? unreadHere() : undefined,
									countTone: "quiet" as const,
								}))}
							/>
							{/* Phones: the bar has no room for the page's actions, so they sit over the list. */}
							<div class="inbox-scope-actions flex min-w-0 flex-wrap items-center gap-2 lg:hidden">
								<Show when={projects().length > 0 || project()}>
									<Select
										label="Filter inbox by project"
										look="pill"
										value={project() ?? ""}
										groups={[
											{
												options: [
													{ value: "", label: "All projects", icon: <FolderIcon /> },
													...projects().map((entry) => ({ value: entry.slug, label: entry.slug })),
												],
											},
										]}
										onChange={(slug) => {
											stopSelecting();
											setSearch({ project: slug || undefined, item: undefined });
										}}
									/>
								</Show>
								<span class="flex-1" />
								<IconButton
									label="Refresh"
									size="sm"
									disabled={inboxStore.loading()}
									onClick={refresh}
								>
									<Show when={inboxStore.loading()} fallback={<RestoreIcon />}>
										<SpinnerIcon />
									</Show>
								</IconButton>
								<Show when={!selecting() && shown().length > 0}>
									<Button size="sm" variant="ghost" onClick={() => setSelecting(true)}>
										Select
									</Button>
								</Show>
								<Show when={canMark()}>
									<Button size="sm" variant="ghost" onClick={readScope}>
										{project() ? "Mark shown done" : "Mark all done"}
									</Button>
								</Show>
								<Show when={view() === "done" && shown().length > 0 && !selecting()}>
									<Button size="sm" variant="ghost" onClick={clearScope}>
										{project() ? "Clear shown" : "Clear done"}
									</Button>
								</Show>
							</div>
						</div>
					</div>

					{/* Picking many: how many, all of them, delete, or stop. */}
					<Show when={selecting()}>
						<div class="inbox-batch sticky top-0 z-10 flex items-center gap-2 bg-canvas px-2 py-2">
							<Text size="caption" tone="subtle" class="min-w-0 flex-1">
								{picked().size ? `${picked().size} selected` : "Tap items to select them"}
							</Text>
							<Button
								size="sm"
								variant="ghost"
								onClick={() =>
									setPicked(
										picked().size === shown().length
											? new Set<string>()
											: new Set(shown().map((item) => item.id)),
									)
								}
							>
								{picked().size === shown().length ? "None" : "All"}
							</Button>
							<Button
								size="sm"
								variant="danger"
								icon={<TrashIcon size="sm" />}
								disabled={picked().size === 0 || deleting()}
								onClick={() => remove([...picked()])}
							>
								Delete
							</Button>
							<Button size="sm" variant="ghost" onClick={stopSelecting}>
								Cancel
							</Button>
						</div>
					</Show>

					<Show when={inboxStore.actionError()}>
						{(reason) => (
							<ScreenState
								kind="error"
								variant="compact"
								title="Inbox change not saved"
								description={reason()}
								action={
									<Button size="sm" onClick={refresh}>
										Refresh activity
									</Button>
								}
							/>
						)}
					</Show>
					<Show when={inboxStore.error()}>
						{(reason) => (
							<ScreenState
								kind="error"
								title="Inbox unavailable"
								description={reason()}
								action={
									<Button size="sm" onClick={refresh}>
										Try again
									</Button>
								}
							/>
						)}
					</Show>

					<Show
						when={inboxStore.loaded()}
						fallback={<ScreenState kind="loading" title="Loading activity" />}
					>
						<Show
							when={shown().length > 0}
							fallback={
								<Show when={!inboxStore.error()}>
									<Show
										when={view() === "needs"}
										fallback={
											<ScreenState
												kind="empty"
												title={view() === "done" ? "No completed activity" : "Nothing here yet"}
												description={
													view() === "done"
														? "Items you mark done appear here."
														: "Reviews, finished work and requests for approval appear here."
												}
											/>
										}
									>
										<ScreenState
											kind="empty"
											title="You're all caught up"
											description="Nothing is waiting on you. New requests will appear here."
											action={
												<Show when={inboxStore.items().length > 0}>
													<Button size="sm" onClick={() => setSearch({ view: "all" })}>
														See what agents did today
													</Button>
												</Show>
											}
										/>
									</Show>
								</Show>
							}
						>
							<For each={days()}>
								{(label, index) => (
									<section
										aria-label={label}
										class="phone-inbox-day flex flex-col gap-0.5 max-lg:mb-3 max-lg:pb-1"
									>
										<FeedGroup first={index() === 0}>{label}</FeedGroup>
										<For each={byDay().get(label) ?? []}>
											{(item) => (
												<FeedRow
													tone={KINDS[item.kind].tone}
													icon={KINDS[item.kind].icon()}
													title={item.title}
													meta={item.project}
													body={item.body}
													time={relativeTime(item.createdAt)}
													unread={item.readAt === null}
													id={item.id}
													current={
														!selecting() &&
														shell.desktop() &&
														inspectorOpen() &&
														selected()?.id === item.id
													}
													selecting={selecting()}
													selected={picked().has(item.id)}
													onClick={() =>
														selecting()
															? pick(item.id)
															: shell.desktop()
																? selectItem(item.id)
																: open(item)
													}
													onLongPress={() => {
														if (selecting()) return;
														setSelecting(true);
														setPicked(new Set([item.id]));
													}}
													action={
														<IconButton
															label="Delete"
															size="sm"
															onClick={(event) => {
																event.stopPropagation();
																remove([item.id]);
															}}
														>
															<TrashIcon size="sm" />
														</IconButton>
													}
												/>
											)}
										</For>
									</section>
								)}
							</For>
							<div class="hidden items-center gap-3 px-3 pt-4 pb-2 text-caption text-fg-subtle lg:flex">
								<span class="flex items-center gap-1">
									<Kbd>E</Kbd> Done
								</span>
								<span class="flex items-center gap-1">
									<Kbd>J</Kbd> Next
								</span>
								<span class="flex items-center gap-1">
									<Kbd>K</Kbd> Previous
								</span>
							</div>
						</Show>
					</Show>

					<Show when={inboxStore.loaded() && !inboxStore.error() && !inboxStore.github()}>
						<Text tone="faint" class="block px-3 pt-3">
							Connect GitHub to see the review requests and failing checks on your pull requests.
						</Text>
					</Show>
				</div>

				<div class="inbox-inspector hidden min-w-0 flex-1 overflow-y-auto lg:block">
					<Show when={inspectorOpen() && selected()}>
						{(item) => (
							<InboxDetail
								item={item()}
								project={item().project}
								position={shown().findIndex((row) => row.id === item().id) + 1}
								total={shown().length}
								browse={(by) => step(by, false)}
								onOpen={() => open(item())}
								onDone={() => markDone(item())}
								onDelete={() => remove([item().id])}
							/>
						)}
					</Show>
				</div>
			</div>
		</div>
	);
}

/** The item you are looking at, beside the list (the Figma Inbox detail). */
function InboxDetail(props: {
	item: InboxItem;
	project: string;
	position: number;
	total: number;
	browse: (by: number) => void;
	onOpen: () => void;
	onDone: () => void;
	onDelete: () => void;
}): JSX.Element {
	const kind = () => KINDS[props.item.kind];
	return (
		<article class="inbox-document">
			<fieldset class="inbox-browse">
				<legend class="sr-only">Browse this queue</legend>
				<span>
					{props.position} of {props.total}
				</span>
				<Button
					size="sm"
					variant="ghost"
					disabled={props.position <= 1}
					onClick={() => props.browse(-1)}
				>
					Previous item
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={props.position >= props.total}
					onClick={() => props.browse(1)}
				>
					Next item
				</Button>
			</fieldset>
			<div class="inbox-document-meta">
				<ToneTile tone={kind().tone}>{kind().icon()}</ToneTile>
				<div>
					<Text size="caption" tone="strong" weight="medium">
						{kind().state}
					</Text>
					<Text size="caption" tone="subtle">
						{props.project}
					</Text>
				</div>
			</div>
			<header>
				<Text as="h2" size="headline" tone="strong" weight="medium">
					{props.item.title}
				</Text>
				<Text size="caption" tone="subtle">
					{props.item.readAt === null ? "Waiting" : "Done"} · {relativeTime(props.item.createdAt)}
				</Text>
			</header>
			<Text size="body-lg" lines>
				{props.item.body}
			</Text>
			<fieldset class="inbox-document-actions">
				<legend class="sr-only">Item actions</legend>
				<Button
					variant="primary"
					size="sm"
					icon={<ExternalIcon size="sm" />}
					onClick={props.onOpen}
				>
					{kind().open}
				</Button>
				<Show when={props.item.readAt === null}>
					<Button size="sm" variant="ghost" icon={<CheckIcon size="sm" />} onClick={props.onDone}>
						Mark done
					</Button>
				</Show>
				<IconButton label="Delete" size="sm" onClick={props.onDelete}>
					<TrashIcon />
				</IconButton>
			</fieldset>
		</article>
	);
}

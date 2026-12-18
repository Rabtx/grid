import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";

import {
	ArrowUpIcon,
	Badge,
	BranchIcon,
	Button,
	ButtonLink,
	Checkbox,
	ChevronDownIcon,
	ChevronRightIcon,
	DiffCard,
	DiffStat,
	EntryIcon,
	GitMark,
	IconButton,
	Input,
	notify,
	RestoreIcon,
	SparklesIcon,
	Spinner,
	Switch,
	Text,
	Textarea,
	TextLink,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { RunnerError } from "@/lib/runner-client";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { diffRows } from "@/modules/chat/lib/diff";

import { relativeTime } from "../lib/relative-time";
import { type SourceDiff, sourceService, type SourceStatus } from "../services/files.service";

import { ProjectRecordHeading } from "./project-record-heading";

type Busy = "load" | "init" | "commit" | "message" | "push" | "pull" | "github" | null;

function said(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

/** "github.com/acme/web" from a remote's URL, however it is written. */
export function remoteLabel(url: string): string {
	return url
		.replace(/^[a-z+]+:\/\//, "")
		.replace(/^[^@/]+@/, "")
		.replace(/:(?!\d)/, "/")
		.replace(/\.git$/, "");
}

/**
 * A project's source control (Files → Source control): whether it is in git, and if not a way to
 * start; the branch and where it pushes; the changed files to choose from, each with its diff; a
 * commit message written by hand or by an agent; committing, and pushing what is not pushed yet.
 */
export function SourceControl(props: {
	slug: string;
	name: string;
	writable?: boolean;
	filesHref?: string;
	/** Where a file opens in the editor. */
	fileHref: (path: string) => string;
	/** Something was committed or started: the rest of the screen reads git again. */
	onChanged: () => void;
}): JSX.Element {
	const auth = useAuth();
	const [status, setStatus] = createSignal<SourceStatus | null>(null);
	const [error, setError] = createSignal<{ text: string; restricted: boolean } | null>(null);
	const [busy, setBusy] = createSignal<Busy>("load");
	const [message, setMessage] = createSignal("");
	/** Files left out of the commit; anything newly changed starts chosen. */
	const [left, setLeft] = createSignal<ReadonlySet<string>>(new Set());
	const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set());
	const [diffs, setDiffs] = createSignal<ReadonlyMap<string, SourceDiff | string>>(new Map());

	const writable = () => props.writable !== false;
	const changes = () => status()?.changes ?? [];
	let statusRequest = 0;
	let diffGeneration = 0;
	const diffLoading = new Set<string>();
	function clearDiffs(): void {
		diffGeneration++;
		diffLoading.clear();
		setOpen(new Set<string>());
		setDiffs(new Map());
	}
	function report(cause: unknown, fallback: string): void {
		setError({
			text: said(cause, fallback),
			restricted: cause instanceof RunnerError && cause.status === 403,
		});
	}
	const chosen = createMemo(() => changes().filter((change) => !left().has(change.path)));
	const all = () => changes().length > 0 && chosen().length === changes().length;

	async function act<T>(kind: Exclude<Busy, null>, run: (token: string) => Promise<T>) {
		const token = auth.token();
		if (!token || busy() || !writable()) return null;
		statusRequest++;
		setBusy(kind);
		setError(null);
		try {
			return await run(token);
		} catch (cause) {
			report(cause, "Something went wrong");
			return null;
		} finally {
			setBusy(null);
		}
	}

	/** Read where the project stands; `fetch` asks the remote first (a second or two). */
	async function load(token: string, slug: string, fetch = false): Promise<boolean> {
		const request = ++statusRequest;
		const current = () => request === statusRequest && slug === props.slug;
		setBusy("load");
		setError(null);
		try {
			const next = await sourceService.status(token, slug, fetch);
			if (!current()) return false;
			setStatus(next);
			clearDiffs();
			return true;
		} catch (cause) {
			if (current()) report(cause, "Could not read this project's git");
			return false;
		} finally {
			if (current()) setBusy(null);
		}
	}
	/** On arrival, ask the remote quietly; an older response must not replace a commit or refresh. */
	async function check(token: string, slug: string): Promise<void> {
		const request = statusRequest;
		const next = await sourceService.status(token, slug, true).catch(() => null);
		if (next && request === statusRequest && slug === props.slug && busy() === null)
			setStatus(next);
	}
	const reload = () => {
		const token = auth.token();
		if (token && busy() === null) void load(token, props.slug, true);
	};

	const signer = () => {
		const user = auth.user();
		return user ? { name: user.username, email: user.email } : undefined;
	};
	createEffect(
		() => [auth.token() !== null, props.slug] as const,
		([signedIn, slug]) => {
			setStatus(null);
			setLeft(new Set<string>());
			clearDiffs();
			setMessage("");
			const token = auth.token();
			if (signedIn && token)
				void load(token, slug).then((loaded) =>
					loaded && status()?.remote ? check(token, slug) : undefined,
				);
		},
	);

	function loadDiff(path: string, retry = false): void {
		const token = auth.token();
		if (!token || diffLoading.has(path) || (!retry && diffs().has(path))) return;
		const generation = diffGeneration;
		const slug = props.slug;
		diffLoading.add(path);
		if (retry)
			setDiffs((previous) => {
				const next = new Map(previous);
				next.delete(path);
				return next;
			});
		const store = (result: SourceDiff | string) => {
			if (generation !== diffGeneration || slug !== props.slug) return;
			diffLoading.delete(path);
			setDiffs((previous) => new Map(previous).set(path, result));
		};
		void sourceService
			.diff(token, slug, path)
			.then(store, (cause: unknown) => store(said(cause, "Could not load this change")));
	}

	function toggleDiff(path: string): void {
		const next = new Set(open());
		if (next.delete(path)) {
			setOpen(next);
			return;
		}
		next.add(path);
		setOpen(next);
		loadDiff(path);
	}

	function choose(path: string, on: boolean): void {
		const next = new Set(left());
		if (on) next.delete(path);
		else next.add(path);
		setLeft(next);
	}

	const start = () =>
		void act("init", async (token) => {
			setStatus(await sourceService.init(token, props.slug));
			notify({ title: `${props.name} is in git now` });
			props.onChanged();
		});

	const write = () =>
		void act("message", async (token) => {
			const written = await sourceService.message(
				token,
				props.slug,
				chosen().map((change) => change.path),
			);
			setMessage(written.message);
		});

	const readyToCommit = () =>
		writable() && busy() === null && chosen().length > 0 && message().trim() !== "";
	const commit = () => {
		if (!readyToCommit()) return;
		void act("commit", async (token) => {
			const author = signer();
			const done = await sourceService.commit(token, props.slug, {
				paths: chosen().map((change) => change.path),
				message: message(),
				...(author ? { author } : {}),
			});
			setStatus(done.status);
			setMessage("");
			setLeft(new Set<string>());
			clearDiffs();
			notify({ title: `Committed ${done.commit.sha}`, description: done.commit.subject });
			props.onChanged();
		});
	};

	const push = () =>
		void act("push", async (token) => {
			setStatus(await sourceService.push(token, props.slug));
			notify({ title: "Pushed", description: status()?.upstream ?? undefined });
		});

	const pull = () =>
		void act("pull", async (token) => {
			const before = status()?.behind ?? 0;
			setStatus(await sourceService.pull(token, props.slug, signer()));
			clearDiffs();
			notify({
				title: before > 0 ? `Pulled ${before} commit${before === 1 ? "" : "s"}` : "Up to date",
			});
			props.onChanged();
		});

	const [repoName, setRepoName] = createSignal("");
	const [repoPrivate, setRepoPrivate] = createSignal(true);
	const createRepo = () =>
		void act("github", async (token) => {
			const made = await sourceService.github(token, props.slug, {
				name: repoName().trim() || props.slug,
				private: repoPrivate(),
			});
			setStatus(made.status);
			notify({
				title: made.pushed ? "On GitHub and pushed" : "On GitHub",
				description: made.url,
			});
		});

	return (
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
			<div class="project-record project-record-page">
				<ProjectRecordHeading
					title="Source control"
					context={
						<>
							<Show when={props.filesHref} fallback={<span>{props.name}</span>}>
								{(href) => (
									<ButtonLink
										size="sm"
										class="project-record-touch"
										variant="ghost"
										href={href()}
										icon={<ChevronRightIcon class="rotate-180" />}
									>
										{props.name} files
									</ButtonLink>
								)}
							</Show>
							<Show when={status()?.repo}>
								<span class="flex min-w-0 items-center gap-1">
									<BranchIcon size="xs" /> {status()?.branch ?? "No branch"}
								</span>
							</Show>
						</>
					}
					description={
						status()?.repo
							? status()?.remote
								? remoteLabel(status()?.remote?.url ?? "")
								: "No remote. Commits stay on this machine."
							: "Review and publish changes to the project’s files."
					}
					actions={
						<>
							<Show when={writable() && status()?.upstream}>
								<Button
									size="sm"
									variant="secondary"
									icon={busy() === "pull" ? <Spinner /> : <ArrowUpIcon class="rotate-180" />}
									disabled={busy() !== null}
									onClick={pull}
								>
									{busy() === "pull"
										? "Pulling…"
										: (status()?.behind ?? 0) > 0
											? `Pull ${status()?.behind}`
											: "Pull"}
								</Button>
							</Show>
							<IconButton label="Refresh" size="sm" onClick={reload} disabled={busy() !== null}>
								<RestoreIcon />
							</IconButton>
						</>
					}
				/>
				<Show when={!writable()}>
					<p class="project-record-meta">
						Read only. Your role can inspect changes and commit history.
					</p>
				</Show>
				<Show when={error()}>
					{(why) => (
						<ScreenState
							kind="error"
							title={
								why().restricted
									? "Permission denied"
									: status()
										? "Source control action failed"
										: "Could not load source control"
							}
							description={why().text}
							action={
								<Show when={!why().restricted && !status()}>
									<Button onClick={reload}>Try again</Button>
								</Show>
							}
						/>
					)}
				</Show>
				<Show
					when={status()}
					fallback={
						<Show when={!error()}>
							<ScreenState kind="loading" title="Loading source control" />
						</Show>
					}
				>
					{(current) => (
						<Show
							when={current().repo}
							fallback={
								<ScreenState
									kind="empty"
									title="Not in git yet"
									description={
										writable()
											? "Start a repository in this project folder to track changes."
											: "A project member can start a repository in this folder."
									}
									action={
										<Show when={writable()}>
											<Button
												variant="primary"
												icon={busy() === "init" ? <Spinner /> : <BranchIcon />}
												disabled={busy() !== null}
												onClick={start}
											>
												{busy() === "init" ? "Starting…" : "Start git here"}
											</Button>
										</Show>
									}
								/>
							}
						>
							<Show when={busy() === "load"}>
								<ScreenState kind="loading" variant="compact" title="Refreshing source control" />
							</Show>
							<div class="project-record-source-layout">
								<div class="project-record-group">
									<section aria-labelledby="project-source-changes" class="project-record-group">
										<h2 id="project-source-changes" class="project-record-subheading">
											Changes <span class="project-record-meta">· {changes().length}</span>
										</h2>
										<Show
											when={changes().length > 0}
											fallback={
												<ScreenState
													kind="empty"
													variant="compact"
													title="Nothing to commit"
													description="Every change in this project is committed."
												/>
											}
										>
											<Show when={writable()}>
												<label class="flex min-h-11 items-center gap-3">
													<Checkbox
														label="Choose every file"
														checked={all()}
														indeterminate={!all() && chosen().length > 0}
														onChange={(on) =>
															setLeft(
																on
																	? new Set<string>()
																	: new Set(changes().map((change) => change.path)),
															)
														}
													/>
													<span class="project-record-meta">
														{chosen().length} selected for this commit
													</span>
												</label>
											</Show>
											<For each={changes()}>
												{(change) => (
													<div class="project-record-source-change border-line border-b last:border-b-0">
														<div class="flex min-h-11 items-center gap-2">
															<Show when={writable()}>
																<label class="project-record-touch flex items-center justify-start">
																	<Checkbox
																		label={`Commit ${change.path}`}
																		checked={!left().has(change.path)}
																		onChange={(on) => choose(change.path, on)}
																	/>
																	<span class="sr-only">Commit {change.path}</span>
																</label>
															</Show>
															<button
																type="button"
																class="focus-ring flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 text-left"
																aria-expanded={open().has(change.path) ? "true" : "false"}
																onClick={() => toggleDiff(change.path)}
															>
																<Show
																	when={open().has(change.path)}
																	fallback={
																		<ChevronRightIcon size="xs" class="shrink-0 text-fg-faint" />
																	}
																>
																	<ChevronDownIcon size="xs" class="shrink-0 text-fg-faint" />
																</Show>
																<EntryIcon name={change.path} folder={false} />
																<span
																	class="min-w-0 flex-1 break-words text-body text-fg"
																	title={change.path}
																>
																	{change.from ? `${change.from} → ` : ""}
																	{change.path}
																</span>
																<Show when={change.added !== null}>
																	<DiffStat
																		added={change.added ?? 0}
																		removed={change.removed ?? 0}
																	/>
																</Show>
															</button>
															<GitMark status={change.status} />
														</div>
														<Show when={open().has(change.path)}>
															<div class="pb-3">
																<ChangeDiff
																	path={change.path}
																	diff={diffs().get(change.path)}
																	href={
																		change.status === "deleted" ? null : props.fileHref(change.path)
																	}
																	onRetry={() => loadDiff(change.path, true)}
																/>
															</div>
														</Show>
													</div>
												)}
											</For>
										</Show>
									</section>
								</div>
								<Show when={writable() || current().remote}>
									<div class="project-record-source-commit flex min-w-0 flex-col gap-4">
										<Show when={writable() && changes().length > 0}>
											<section
												aria-labelledby="project-source-commit"
												class="project-record-source-section project-record-group"
											>
												<h2 id="project-source-commit" class="project-record-subheading">
													Commit
												</h2>
												<p class="project-record-meta">
													Only the selected files go in this commit.
												</p>
												<Textarea
													aria-label="Commit message"
													placeholder="Describe what changed"
													value={message()}
													onInput={(event) => setMessage(event.currentTarget.value)}
													rows={3}
													onKeyDown={(event) => {
														if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
															event.preventDefault();
															commit();
														}
													}}
												/>
												<div class="project-record-tools">
													<Button
														variant="ghost"
														icon={busy() === "message" ? <Spinner /> : <SparklesIcon />}
														disabled={busy() !== null || chosen().length === 0}
														onClick={write}
													>
														{busy() === "message" ? "Writing…" : "Write message"}
													</Button>
													<Button
														variant="primary"
														icon={busy() === "commit" ? <Spinner /> : undefined}
														disabled={!readyToCommit()}
														onClick={commit}
													>
														{busy() === "commit"
															? "Committing…"
															: `Commit ${chosen().length} file${chosen().length === 1 ? "" : "s"}`}
													</Button>
												</div>
												<Show when={!current().identity.email && auth.user()}>
													{(user) => (
														<p class="project-record-meta">
															Signed as {user().username} &lt;{user().email}&gt;. Git has no
															identity set on this machine.
														</p>
													)}
												</Show>
											</section>
										</Show>
										<Show when={current().remote}>
											<section
												class="project-record-source-section project-record-group"
												aria-label="Remote repository"
											>
												<h2 class="project-record-subheading">Remote</h2>
												<Show when={current().upstream}>
													<p class="project-record-meta">{current().upstream}</p>
												</Show>
												<Show when={current().behind > 0}>
													<div>
														<Badge tone="warning">{current().behind} to pull</Badge>
													</div>
												</Show>
												<Show when={current().ahead > 0}>
													<p class="project-record-meta">
														{current().ahead} commit{current().ahead === 1 ? "" : "s"} not pushed
														yet.
													</p>
													<Show when={writable()}>
														<div class="project-record-tools">
															<Button
																variant={changes().length ? "secondary" : "primary"}
																icon={busy() === "push" ? <Spinner /> : <ArrowUpIcon />}
																disabled={busy() !== null}
																onClick={push}
															>
																{busy() === "push" ? "Pushing…" : "Push"}
															</Button>
														</div>
													</Show>
												</Show>
											</section>
										</Show>
										<Show when={writable() && !current().remote && current().top}>
											<section
												aria-label="Put it on GitHub"
												class="project-record-source-section project-record-group"
											>
												<h2 class="project-record-subheading">Not on GitHub yet</h2>
												<p class="project-record-meta">
													Create a repository and push existing commits. Uses your sign-in under{" "}
													<TextLink href={workspaceHref("/settings/connectors")} tone="accent">
														Settings → Connectors
													</TextLink>
													.
												</p>
												<Input
													aria-label="Repository name"
													placeholder={props.slug}
													value={repoName()}
													onInput={(event) => setRepoName(event.currentTarget.value)}
													class="w-full min-w-0"
												/>
												<div class="project-record-tools">
													<Switch
														label="Private"
														checked={repoPrivate()}
														onChange={setRepoPrivate}
													/>
													<Text aria-hidden="true">Private</Text>
													<Button
														variant={changes().length ? "secondary" : "primary"}
														icon={busy() === "github" ? <Spinner /> : <ArrowUpIcon />}
														disabled={busy() !== null}
														onClick={createRepo}
													>
														{busy() === "github" ? "Creating…" : "Create on GitHub"}
													</Button>
												</div>
											</section>
										</Show>
									</div>
								</Show>
								<Show when={current().recent.length > 0}>
									<section
										aria-labelledby="project-source-history"
										class="project-record-source-section project-record-source-history project-record-group"
									>
										<h2 id="project-source-history" class="project-record-subheading">
											Recent commits
										</h2>
										<ul class="project-record-list">
											<For each={current().recent}>
												{(commit) => (
													<li class="flex items-start gap-2 py-2">
														<span class="shrink-0 font-mono text-caption text-fg-muted">
															{commit.sha.slice(0, 7)}
														</span>
														<div class="min-w-0 flex-1">
															<p class="break-words text-body text-fg">{commit.subject}</p>
															<p class="project-record-meta">
																{commit.author} · {relativeTime(commit.at)}
															</p>
														</div>
													</li>
												)}
											</For>
										</ul>
									</section>
								</Show>
							</div>
						</Show>
					)}
				</Show>
			</div>
		</div>
	);
}

/** One file's diff, once read: the lines, or why there are none, with a way to open the file. */
function ChangeDiff(props: {
	path: string;
	diff: SourceDiff | string | undefined;
	href: string | null;
	onRetry: () => void;
}): JSX.Element {
	const shown = () => (typeof props.diff === "object" ? props.diff : null);
	const lines = createMemo(() => {
		const diff = shown()?.diff;
		return diff ? diffRows({ path: props.path, patch: diff, added: 0, removed: 0 }) : [];
	});
	return (
		<div class="flex min-w-0 flex-col gap-2">
			<Show
				when={props.diff !== undefined}
				fallback={<ScreenState kind="loading" variant="compact" title="Loading changes" />}
			>
				<Show
					when={typeof props.diff !== "string"}
					fallback={
						<ScreenState
							kind="error"
							variant="compact"
							title="Could not load this diff"
							description={typeof props.diff === "string" ? props.diff : undefined}
							action={
								<Button size="sm" onClick={props.onRetry}>
									Try again
								</Button>
							}
						/>
					}
				>
					<Show
						when={lines().length > 0}
						fallback={
							<ScreenState
								kind="empty"
								variant="compact"
								title={
									shown()?.binary
										? "Binary file"
										: shown()?.tooLarge
											? "Diff too large to display"
											: "No lines changed"
								}
							/>
						}
					>
						<DiffCard path={props.path} lines={lines()} />
					</Show>
				</Show>
			</Show>
			<Show when={props.href}>
				{(href) => (
					<ButtonLink
						size="sm"
						class="project-record-touch self-start"
						variant="ghost"
						href={href()}
					>
						Open file
					</ButtonLink>
				)}
			</Show>
		</div>
	);
}

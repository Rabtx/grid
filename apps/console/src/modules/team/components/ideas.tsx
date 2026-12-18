import { ScreenState } from "@/kit/screen-state";
import { useSearchParams } from "@solidjs/router";
import { createSignal, createMemo, For, onSettled, Show } from "solid-js";
import {
	Alert,
	Badge,
	Button,
	ButtonLink,
	Input,
	PlusIcon,
	Select,
	Switch,
	Tabs,
	Text,
} from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { rolesStore } from "@/modules/chat/stores/roles";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo } from "@/modules/workspaces/lib/members";
import type { Member } from "@/modules/workspaces/types/workspace.types";
import { planning, requestId, type Choice, type Plans, type Idea } from "../lib/planning";
import { teamService } from "../services/team.service";
import type { TeamMessage } from "../types/team.types";
import { IdeaForm } from "./idea-form";

export function Ideas(props: { members: Member[] }) {
	const auth = useAuth(),
		spaces = useWorkspaces(),
		projects = useWorkspace();
	const [params, setParams] = useSearchParams<{
		idea?: string;
		from?: string;
		machine?: string;
		tab?: string;
	}>();
	const machine = params.machine ?? "";
	const scope = scopeFor(machine);
	const me = () => "human:" + auth.user()?.id;
	const ws = () => spaces.current();
	const admin = () => ["admin", "owner"].includes(ws()?.role ?? "");
	const viewer = () => ws()?.role === "viewer";
	const canAsk = () => {
		const w = ws();
		return !!w && mayDo("startAgents", w.role, w.customRole, w.settings);
	};
	const [data, setData] = createSignal<Plans | null>(null);
	const [draft, setDraft] = createSignal<{ source?: TeamMessage; original?: Idea } | null>(null);
	const [error, setError] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const tab = (): "open" | "published" | "closed" =>
		params.tab === "published" || params.tab === "closed" ? params.tab : "open";
	const setTab = (next: "open" | "published" | "closed") =>
		setParams({ tab: next === "open" ? undefined : next });
	const [note, setNote] = createSignal("");
	const [project, setProject] = createSignal("");
	const [asked, setAsked] = createSignal<string[]>([]);
	const choices = createMemo<Choice[]>(() => [
		...props.members
			.filter((m) => m.role !== "viewer")
			.map((m) => ({
				value: "human:" + m.userId,
				label: (m.displayName || m.username) + (m.userId === auth.user()?.id ? " (you)" : ""),
				description:
					data()?.profiles.find((p) => p.id === "human:" + m.userId)?.specialty || m.role,
			})),
		...rolesStore.roles(scope).map((r) => ({
			value: "agent:" + r.id,
			label: r.name + " · Agent",
			description: r.specialty,
		})),
	]);
	const destinations = () =>
		projects
			.projects()
			.filter(
				(p) => p.status === "active" && scopeFor(placementsStore.environmentOf(p.slug)) === scope,
			)
			.map((p) => ({ label: p.name, value: p.slug }));
	const name = (id: string) => choices().find((c) => c.value === id)?.label ?? "Former teammate";
	const all = () => data()?.ideas ?? [];
	const inTab = (state: string) =>
		all().filter(
			(item) => item.state === state || (state === "open" && item.state === "publishing"),
		);
	const selected = () => all().find((i) => i.id === params.idea);
	const chatLink = () =>
		workspaceHref("/team/chat" + (machine ? "?machine=" + encodeURIComponent(machine) : ""));
	const message = (e: unknown) => setError(e instanceof Error ? e.message : "Could not read ideas");
	let generation = 0;
	async function refresh() {
		const token = auth.token(),
			next = ++generation;
		if (!token) return;
		try {
			const result = await planning.read(token, scope);
			if (next !== generation) return;
			if (
				result.ideas.some(
					(i) =>
						i.state === "published" &&
						!all().some((old) => old.id === i.id && old.state === "published"),
				)
			)
				projects.refreshProjects();
			setData(result);
		} catch (e) {
			if (next === generation) message(e);
		}
	}
	onSettled(() => {
		const token = auth.token();
		if (token) {
			void rolesStore.load(token, scope);
			if (params.from && !viewer())
				void teamService.messages(token, scope, { message: Number(params.from) }).then((rows) => {
					if (rows[0]) setDraft({ source: rows[0] });
					else setError("The original message is unavailable.");
				}, message);
		}
		void refresh();
		const timer = setInterval(() => {
			if (!document.hidden && !busy() && !draft()) void refresh();
		}, 5000);
		return () => {
			generation++;
			clearInterval(timer);
		};
	});
	function open(id?: string) {
		setDraft(null);
		setNote("");
		setError("");
		setAsked([]);
		setProject("");
		setParams({ idea: id ?? null, from: null });
	}
	async function act(body: unknown) {
		const token = auth.token();
		if (!token || busy()) return;
		setBusy(true);
		setError("");
		try {
			const result = await planning.act(token, body, scope);
			if (result !== true) {
				open(result.id);
				setTab(result.state === "publishing" ? "open" : result.state);
			}
		} catch (e) {
			message(e);
		} finally {
			await refresh();
			setBusy(false);
		}
	}
	const reviewProject = () =>
		project() || (selected()?.existing ? selected()?.slug : "") || destinations()[0]?.value;
	async function ask(item: Idea, reviewer: string) {
		const token = auth.token();
		if (!token || busy()) return;
		setBusy(true);
		setError("");
		try {
			await teamService.post(token, scope, {
				requestId: requestId(),
				project: reviewProject(),
				startThread: true,
				target: reviewer.slice(6),
				text:
					"Review the proposal “" +
					item.title +
					"”. Use team_plan with action list and id " +
					item.id +
					" to read it. Check scope and risks, then use team_plan to vote with your own decision and a short note. Explain your decision here.",
			});
			setAsked((list) => [...list, reviewer]);
		} catch (e) {
			message(e);
		} finally {
			setBusy(false);
		}
	}
	return (
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
			<div class="team-ideas mx-auto flex w-full max-w-3xl flex-col gap-5 px-gutter pt-4 pb-12 text-body text-fg-muted [overflow-wrap:anywhere]">
				<header class="team-page-heading flex flex-wrap items-center justify-between gap-2">
					<div>
						<Text as="h1" size="headline" tone="strong" weight="medium">
							{draft()
								? draft()?.original
									? "Revise idea"
									: "New idea"
								: (selected()?.title ?? "Ideas")}
						</Text>
						<p class="text-caption text-fg-subtle">
							{machine ? placementsStore.labelOf(machine) + " · " : ""}
							{draft()
								? "Outline the goal, the work and who needs to agree."
								: selected()
									? "Team idea"
									: "Decide together what to build next."}
						</p>
					</div>
					<Show
						when={draft() || params.idea}
						fallback={
							<Show when={!viewer()}>
								<Button variant="primary" icon={<PlusIcon />} onClick={() => setDraft({})}>
									New idea
								</Button>
							</Show>
						}
					>
						<Button size="sm" onClick={() => open()}>
							All ideas
						</Button>
					</Show>
				</header>
				<Show when={error()}>
					<ScreenState
						kind="error"
						variant="compact"
						title="Ideas need attention"
						description={error()}
						action={
							<Button
								size="sm"
								class="self-start"
								onClick={() => {
									setError("");
									void refresh();
								}}
							>
								Refresh
							</Button>
						}
					/>
				</Show>
				<Show
					when={data()}
					fallback={
						<Show when={!error()}>
							<ScreenState kind="loading" title="Loading ideas" />
						</Show>
					}
				>
					<Show when={draft()} keyed>
						{(initial) => (
							<IdeaForm
								me={me()}
								choices={choices()}
								projects={destinations()}
								source={initial.source}
								original={initial.original}
								busy={busy()}
								onCancel={() => open()}
								onSubmit={(body) => void act(body)}
							/>
						)}
					</Show>
					<Show when={!draft() && !params.idea}>
						<Tabs
							label="Ideas"
							value={tab()}
							onChange={setTab}
							options={[
								{
									value: "open",
									label: "In review",
									count: inTab("open").length,
									countTone: "quiet",
								},
								{ value: "published", label: "Roadmaps" },
								{ value: "closed", label: "Closed" },
							]}
						/>
						<Show
							when={inTab(tab()).length}
							fallback={
								<ScreenState
									kind="empty"
									title={
										tab() === "open"
											? "No ideas in review"
											: tab() === "published"
												? "No roadmaps yet"
												: "No closed ideas"
									}
									description={
										tab() === "open"
											? "Share an idea here or turn a Team chat message into a proposal."
											: "Decisions from your team will appear here."
									}
								/>
							}
						>
							<div class="team-idea-list divide-y divide-line">
								<For each={inTab(tab())} keyed={(item) => item.id}>
									{(item) => (
										<button
											type="button"
											onClick={() => open(item().id)}
											class="focus-ring flex w-full flex-col gap-1 py-4 text-left hover:bg-fill"
										>
											<span class="flex w-full flex-wrap items-center gap-2">
												<span class="min-w-0 flex-1 font-medium text-fg">{item().title}</span>
												<Show
													when={
														item().state === "open" &&
														item().reviewers.includes(me()) &&
														!item().votes[me()]
													}
												>
													<Badge>Your vote</Badge>
												</Show>
											</span>
											<span class="team-idea-summary">{item().summary}</span>
											<span class="text-caption text-fg-subtle">
												{name(item().author)} · {item().steps.length} steps ·{" "}
												{item().reviewers.filter((r) => item().votes[r]?.yes).length}/
												{item().reviewers.length} agreed
											</span>
										</button>
									)}
								</For>
							</div>
						</Show>
						<Show when={admin()}>
							<div class="team-policy flex items-center gap-4 border-t border-line py-4">
								<div class="min-w-0 flex-1">
									<h2 class="font-medium text-fg">Agent-only decisions</h2>
									<p class="text-caption">
										Allow two or more agents on this machine to approve a project and create cards
										without a human vote. Agents can hand off work in their project through team
										chat.
									</p>
								</div>
								<Switch
									label="Agent-only decisions"
									checked={!!data()?.autonomous}
									disabled={busy()}
									onChange={(enabled) => void act({ action: "policy", enabled })}
								/>
							</div>
						</Show>
					</Show>
					<Show when={!draft() && params.idea}>
						<Show
							when={selected()}
							fallback={
								<ScreenState
									kind="empty"
									title="This idea is unavailable on this machine."
									description="Return to All ideas to choose an available proposal."
								/>
							}
						>
							{(item) => (
								<>
									<div class="team-idea-brief flex flex-col gap-1">
										<span class="text-caption text-fg-subtle">
											{name(item().author)} · {item().existing ? "Existing project" : "New project"}{" "}
											· {item().slug}
										</span>

										<p class="whitespace-pre-wrap">{item().summary}</p>
									</div>
									<section class="flex flex-col gap-2">
										<h3 class="text-heading font-medium text-fg">Roadmap</h3>
										<ol class="divide-y divide-line md:surface-card">
											<For each={item().steps} keyed={false}>
												{(step, i) => (
													<li class="flex items-start gap-3 py-3 md:px-4">
														<span class="grid size-6 shrink-0 place-items-center text-fg-subtle text-caption tabular-nums">
															{i + 1}
														</span>
														<div class="min-w-0 flex-1">
															<p class="text-fg">{step().title}</p>
															<p class="text-caption">
																{step().kind} · {name(step().owner)}
															</p>
														</div>
														<Show when={item().numbers?.[i]}>
															{(n) => (
																<a
																	class="focus-ring text-accent"
																	href={workspaceHref("/board/" + item().slug + "/tasks/" + n())}
																>
																	TASK-{n()}
																</a>
															)}
														</Show>
													</li>
												)}
											</For>
										</ol>
									</section>
									<section class="flex flex-col gap-2">
										<h3 class="text-heading font-medium text-fg">Decision</h3>
										<For each={item().reviewers}>
											{(r) => (
												<div class="flex flex-wrap items-center gap-2 border-b border-line py-2">
													<div class="min-w-0 flex-1">
														<p class="text-fg">{name(r)}</p>
														<p class="text-caption">{item().votes[r]?.note}</p>
													</div>
													<span class={item().votes[r]?.yes ? "text-success" : "text-fg-muted"}>
														{item().votes[r]?.yes
															? "Agreed"
															: item().votes[r]
																? "Changes requested"
																: "Waiting"}
													</span>
													<Show
														when={
															item().state === "open" &&
															r.startsWith("agent:") &&
															canAsk() &&
															!item().votes[r] &&
															reviewProject()
														}
													>
														<Button
															size="sm"
															disabled={busy() || asked().includes(r)}
															onClick={() => void ask(item(), r)}
														>
															{asked().includes(r) ? "Asked" : "Ask to review"}
														</Button>
													</Show>
												</div>
											)}
										</For>
										<Show
											when={
												item().state === "open" &&
												item().reviewers.some((r) => r.startsWith("agent:")) &&
												canAsk()
											}
										>
											<Show
												when={destinations().length}
												fallback={<p>Connect a project folder to start a review thread.</p>}
											>
												<span class="text-caption">Run agent reviews in</span>
												<Select
													label="Review project"
													groups={[{ options: destinations() }]}
													value={reviewProject() ?? ""}
													onChange={setProject}
												/>
											</Show>
										</Show>
									</section>
									<Show
										when={item().state === "open" && !viewer() && item().reviewers.includes(me())}
									>
										<div class="team-review-panel flex flex-col gap-3 lg:surface-card lg:p-4">
											<p>
												Everyone must agree. If you cast the last vote, Grid publishes the roadmap
												and can start the first auto-start agent on a connected project.
											</p>
											<Input
												aria-label="Review note"
												maxlength={300}
												placeholder="Add a note to your vote"
												value={note()}
												onInput={(e) => setNote(e.currentTarget.value)}
											/>
											<div class="flex flex-wrap justify-end gap-2">
												<Button
													disabled={busy()}
													onClick={() =>
														void act({ action: "vote", id: item().id, yes: false, note: note() })
													}
												>
													Request changes
												</Button>
												<Button
													variant="primary"
													disabled={busy()}
													onClick={() =>
														void act({ action: "vote", id: item().id, yes: true, note: note() })
													}
												>
													Agree
												</Button>
											</div>
										</div>
									</Show>
									<Show when={item().state === "open" && item().issue}>
										<Alert title={item().issue ?? ""} tone="danger" />
									</Show>
									<Show when={item().state === "publishing"}>
										<p>{item().issue ?? "Publishing the roadmap…"}</p>
										<Show when={item().reviewers.includes(me())}>
											<Button
												disabled={busy()}
												onClick={() => void act({ action: "retry", id: item().id })}
											>
												Retry publication
											</Button>
										</Show>
									</Show>
									<Show when={item().state === "published"}>
										<div class="flex flex-col items-start gap-2">
											<Text tone="strong" weight="medium">
												Roadmap published
											</Text>
											<Show when={!item().existing}>
												<p>Connect the new project to a folder before starting its agent work.</p>
											</Show>
											<ButtonLink variant="primary" href={workspaceHref("/board/" + item().slug)}>
												Open board
											</ButtonLink>
										</div>
									</Show>
									<Show when={item().state === "closed"}>
										<p>Closed without publishing.</p>
									</Show>
									<div class="flex flex-wrap gap-2">
										<ButtonLink size="sm" href={chatLink()}>
											Team chat
										</ButtonLink>
										<Show when={!viewer() && item().state !== "published"}>
											<Button size="sm" onClick={() => setDraft({ original: item() })}>
												Revise as new idea
											</Button>
										</Show>
										<Show when={item().state === "open" && (admin() || item().author === me())}>
											<Button
												size="sm"
												disabled={busy()}
												onClick={() => void act({ action: "close", id: item().id })}
											>
												Close idea
											</Button>
										</Show>
									</div>
								</>
							)}
						</Show>
					</Show>
				</Show>
			</div>
		</div>
	);
}

import { useMatch, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";

import {
	AgentLogo,
	Badge,
	Button,
	ButtonLink,
	CardRow,
	LaptopIcon,
	NavLink,
	NavSection,
	Page,
	PageHeader,
	ProgressBar,
	Section,
	SectionCard,
	Select,
	TerminalIcon,
	Text,
	notify,
} from "@/kit";
import { ScreenState } from "@/kit/screen-state";
import { OperationsSnapshot, MachineSnapshot } from "./operations-snapshot";
import "./operations.css";
import { workspaceHref } from "@/lib/active-workspace";
import { machinePlacement } from "@/lib/machine-scope";
import { now } from "@/lib/clock";
import { useAuth } from "@/modules/auth";
import { agentName, offeredProviders, providersStore } from "@/modules/chat/stores/providers";
import { useWorkspace } from "@/modules/projects";
import { ShellSlot } from "@/modules/shell";
import { terminalsService } from "@/modules/terminal/services/terminals.service";
import type { TerminalInfo } from "@/modules/terminal/types/terminal.types";
import { useWorkspaces } from "@/modules/workspaces";
import { mayDo } from "@/modules/workspaces/lib/members";
import { useTerminalAccess } from "@/modules/workspaces";

import { activityService, type RunHere } from "../services/activity.service";
import { machineService, type MachineStatus } from "../services/machine.service";
import { environmentsStore } from "../stores/environments";
import { machinesStore } from "../stores/machines";
import { placementsStore, scopeFor } from "../stores/placements";

// The router preserves encoded route segments. Decode once before interpreting the
// machine:<id> placement namespace; do not send it to the paired-environment endpoint.
const routeValue = (value: string | undefined) => {
	if (!value) return null;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};
const errorOf = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The runner did not answer";
const gb = (bytes: number) => `${Math.round(bytes / 1024 ** 3)} GB`;
const duration = (start: string | null, end: string | null) => {
	if (!start) return "—";
	const seconds = Math.max(
		0,
		Math.round(((end ? Date.parse(end) : now()) - Date.parse(start)) / 1000),
	);
	return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

/** The operational Machines and Agents views; settings remain the place to configure them. */
export function MachinesOverview(): JSX.Element {
	return <OperationsScreen kind="machines" />;
}
export function AgentsOverview(): JSX.Element {
	return <OperationsScreen kind="agents" />;
}

function OperationsScreen(props: { kind: "machines" | "agents" }): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const workspaces = useWorkspaces();
	const terminalAccess = useTerminalAccess();
	const navigate = useNavigate();
	const route = useMatch(() => "/machines/:id?");
	const agentsRoute = useMatch(() => "/agents/:provider?");
	const machineId = () => routeValue(route()?.params.id);
	const scope = () => scopeFor(machineId());
	const title = () => (props.kind === "machines" ? "Machines" : "Agents");
	const [machine, setMachine] = createSignal<MachineStatus | null>(null);
	const [runs, setRuns] = createSignal<RunHere[]>([]);
	const [terminals, setTerminals] = createSignal<TerminalInfo[]>([]);
	const [loading, setLoading] = createSignal(true);
	const [errors, setErrors] = createSignal<string[]>([]);
	const [runsComplete, setRunsComplete] = createSignal(true);
	const [terminalComplete, setTerminalComplete] = createSignal(true);
	let refresh: (() => Promise<void>) | undefined;
	const [stopping, setStopping] = createSignal<string | null>(null);
	const allowed = () => {
		const current = workspaces.current();
		return current
			? mayDo("startAgents", current.role, current.customRole, current.settings)
			: false;
	};
	createEffect(
		() => [auth.token(), scope()] as const,
		([token, where]) => {
			if (token) {
				untrack(() => void environmentsStore.load(token));
				untrack(() => void machinesStore.load(token));
				void placementsStore.load(token);
				void providersStore.load(token, where);
			}
		},
	);
	createEffect(
		() => ({
			token: auth.token(),
			scope: scope(),
			kind: props.kind,
			environment: machineId(),
			projects: workspace.projects().map((project) => ({
				slug: project.slug,
				scope: scopeFor(placementsStore.environmentOf(project.slug)),
			})),
		}),
		(input) => {
			if (!input.token) return;
			let active = true;
			let busy = false;
			const token = input.token;
			setLoading(true);
			setMachine(null);
			setRuns([]);
			setTerminals([]);
			setErrors([]);
			setRunsComplete(true);
			setTerminalComplete(true);
			const read = async () => {
				if (!active || busy || document.visibilityState !== "visible") return;
				busy = true;
				try {
					const selected =
						input.kind === "machines"
							? input.projects.filter((project) => project.scope === input.scope)
							: input.projects;
					const results = await Promise.allSettled([
						input.kind === "machines"
							? machineService.status(token, input.scope).then((status) => {
									// Legacy/disconnected runners occasionally acknowledge a read without
									// resource counters. One malformed response must not crash the page.
									const info = status?.info;
									if (
										!info ||
										!info.memory ||
										!info.disk ||
										![
											info.cpuPercent,
											info.cores,
											info.memory.totalBytes,
											info.memory.usedBytes,
											info.disk.totalBytes,
											info.disk.freeBytes,
										].every(Number.isFinite)
									)
										throw new Error("The runner did not return its resource counters.");
									return status;
								})
							: Promise.resolve(null),
						// The runner refuses terminals to roles without them: not asked for at all.
						input.kind === "machines" && untrack(terminalAccess)
							? terminalsService.list(token, input.environment ?? undefined, true)
							: Promise.resolve([]),
						...selected.map(async (project) =>
							(await activityService.list(token, project.slug, project.scope)).map((run) => ({
								...run,
								scope: project.scope,
							})),
						),
					]);
					if (!active) return;
					setMachine(
						results[0].status === "fulfilled" ? (results[0].value as MachineStatus | null) : null,
					);
					setTerminalComplete(results[1].status === "fulfilled");
					setRunsComplete(results.slice(2).every((r) => r.status === "fulfilled"));
					if (results[1].status === "fulfilled") setTerminals(results[1].value as TerminalInfo[]);
					setRuns(
						results
							.slice(2)
							.flatMap((result) =>
								result.status === "fulfilled" ? (result.value as RunHere[]) : [],
							),
					);
					setErrors(
						results.flatMap((result, index) =>
							result.status === "rejected"
								? [
										`${index === 0 ? "Machine status" : index === 1 ? "Terminals" : (selected[index - 2]?.slug ?? "Project activity")}: ${errorOf(result.reason)}`,
									]
								: [],
						),
					);
					setLoading(false);
				} finally {
					busy = false;
				}
			};
			refresh = read;
			void read();
			const timer = setInterval(() => void read(), 5_000);
			const visible = () => void read();
			document.addEventListener("visibilitychange", visible);
			return () => {
				active = false;
				if (refresh === read) refresh = undefined;
				clearInterval(timer);
				document.removeEventListener("visibilitychange", visible);
			};
		},
	);
	const provider = () => routeValue(agentsRoute()?.params.provider);
	const filtered = () => runs().filter((run) => !provider() || run.provider === provider());
	const live = () => filtered().filter((run) => run.running || run.waiting);
	const recent = createMemo(() =>
		filtered()
			.filter((run) => !run.running && run.result)
			.sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""))
			.slice(0, 20),
	);
	const completed = () => recent().filter((run) => run.result !== "cancelled");
	const passed = () =>
		completed().length
			? `${Math.round((100 * completed().filter((run) => run.result === "done").length) / completed().length)}%`
			: "—";
	const openRun = (run: RunHere) =>
		navigate(`/chat/${encodeURIComponent(run.project)}/${encodeURIComponent(run.id)}`);
	async function stop(run: RunHere): Promise<void> {
		const token = auth.token();
		if (!token || stopping()) return;
		setStopping(run.id);
		try {
			await activityService.stop(token, run.id, run.scope);
			setRuns((list) =>
				list.map((row) => (row.id === run.id ? { ...row, running: false, waiting: false } : row)),
			);
		} catch (cause) {
			notify({ title: errorOf(cause), tone: "danger" });
		} finally {
			setStopping(null);
		}
	}
	const providerIds = () => [
		...new Set([
			...offeredProviders(providersStore.providers()).map((provider) => provider.id),
			...runs().map((run) => run.provider),
		]),
	];
	const runCount = (count: number) =>
		runsComplete() ? String(count) : count > 0 ? `≥${count}` : "—";
	return (
		<>
			<ShellSlot name="heading">
				<div class="flex min-w-0 flex-col items-center">
					<Text weight="medium">{title()}</Text>
					<Text size="caption" tone="subtle" truncate>
						{workspaces.current()?.name ?? "Workspace"}
					</Text>
				</div>
			</ShellSlot>
			<ShellSlot name="panel">
				<Show
					when={props.kind === "machines"}
					fallback={
						<NavSection label="Agents">
							<NavLink
								label="All agents"
								href={workspaceHref("/agents")}
								current={!routeValue(agentsRoute()?.params.provider)}
							/>
							<For each={providerIds()}>
								{(id) => (
									<NavLink
										label={agentName(id)}
										icon={<AgentLogo id={id} name={agentName(id)} />}
										href={workspaceHref(`/agents/${encodeURIComponent(id)}`)}
										current={routeValue(agentsRoute()?.params.provider) === id}
									/>
								)}
							</For>
							<NavLink label="Add an agent" href={workspaceHref("/settings/agents")} />
						</NavSection>
					}
				>
					<NavSection label="Your machines">
						<NavLink
							label={machineId() ? "This machine" : (machine()?.info.hostname ?? "This machine")}
							icon={<LaptopIcon />}
							href={workspaceHref("/machines")}
							current={!machineId()}
						/>
						<For each={environmentsStore.environments()}>
							{(environment) => (
								<NavLink
									label={environment.label}
									icon={<LaptopIcon />}
									href={workspaceHref(`/machines/${environment.id}`)}
									current={machineId() === environment.id}
								/>
							)}
						</For>
						<For each={machinesStore.machines()}>
							{(machine) => (
								<NavLink
									label={machine.name}
									icon={<LaptopIcon />}
									href={workspaceHref(
										`/machines/${encodeURIComponent(machinePlacement(machine.id))}`,
									)}
									current={machineId() === machinePlacement(machine.id)}
								/>
							)}
						</For>
						<NavLink label="Connect a machine" href={workspaceHref("/settings/machines")} />
					</NavSection>
				</Show>
			</ShellSlot>
			<OperationsPage>
				<PageHeader
					title={
						props.kind === "machines"
							? (machine()?.info.hostname ??
								(machineId() ? placementsStore.labelOf(machineId()) : title()))
							: provider()
								? agentName(provider()!)
								: "Agent activity"
					}
					description={
						props.kind === "machines"
							? machine()
								? `${machine()?.info.system} · ${machine()?.info.cores} cores · ${gb(machine()?.info.memory.totalBytes ?? 0)} · Runner ${machine()?.info.runnerVersion}`
								: "Computers where your agents work"
							: provider()
								? "Current work and recent results for this agent."
								: "See what is running and which threads need an answer."
					}
					actions={
						<ButtonLink
							size="sm"
							href={workspaceHref(
								props.kind === "machines" ? "/settings/machines" : "/settings/agents",
							)}
						>
							{props.kind === "machines" ? "Manage machines" : "Add agent"}
						</ButtonLink>
					}
				/>
				<div class="lg:hidden">
					<Select
						label={props.kind === "machines" ? "Choose machine" : "Filter by agent"}
						look="pill"
						value={
							props.kind === "machines"
								? (machineId() ?? "")
								: (routeValue(agentsRoute()?.params.provider) ?? "")
						}
						onChange={(id) => navigate(`/${props.kind}${id ? "/" + encodeURIComponent(id) : ""}`)}
						groups={[
							{
								options:
									props.kind === "machines"
										? [
												{ value: "", label: "This machine", icon: <LaptopIcon /> },
												...environmentsStore.environments().map((env) => ({
													value: env.id,
													label: env.label,
													icon: <LaptopIcon />,
												})),
												...machinesStore.machines().map((machine) => ({
													value: machinePlacement(machine.id),
													label: machine.name,
													icon: <LaptopIcon />,
												})),
											]
										: [
												{ value: "", label: "All agents" },
												...providerIds().map((id) => ({
													value: id,
													label: agentName(id),
													icon: <AgentLogo id={id} name={agentName(id)} />,
												})),
											],
							},
						]}
					/>
				</div>
				<Show when={providersStore.error(scope())}>
					{(message) => (
						<ScreenState
							kind="error"
							variant="compact"
							title="Agent catalog unavailable"
							description={message()}
							action={
								<Button
									size="sm"
									onClick={() => {
										const token = auth.token();
										if (token) void providersStore.reload(token, scope());
									}}
								>
									Reload agents
								</Button>
							}
						/>
					)}
				</Show>
				<Show when={errors().length > 0}>
					<ScreenState
						kind="error"
						title="Some activity is unavailable"
						description={[...new Set(errors())].join(" · ")}
						variant="compact"
						action={
							<Button size="sm" onClick={() => void refresh?.()}>
								Try again
							</Button>
						}
					/>
				</Show>
				<Show
					when={!loading()}
					fallback={
						<ScreenState
							kind="loading"
							title={
								props.kind === "machines" ? "Reading machine activity…" : "Reading agent activity…"
							}
							description="Checking the current workspace."
						/>
					}
				>
					<Show
						when={
							props.kind === "agents" &&
							provider() &&
							providersStore.loaded(scope()) &&
							!providersStore.error(scope()) &&
							!providerIds().includes(provider()!) &&
							runsComplete()
						}
					>
						<ScreenState
							kind="empty"
							variant="compact"
							title="No matching agent in this workspace"
							description="The link names an agent with no installed provider or recent activity here."
							action={<ButtonLink href={workspaceHref("/agents")}>All agents</ButtonLink>}
						/>
					</Show>
					<Show
						when={props.kind === "agents"}
						fallback={
							<Show when={machine()}>{(current) => <MachineSnapshot machine={current()} />}</Show>
						}
					>
						<OperationsSnapshot
							rows={[
								{
									label: "Working now",
									value: runCount(live().filter((run) => !run.waiting).length),
								},
								{
									label: "Waiting on you",
									value: runCount(live().filter((run) => run.waiting).length),
								},
								{ label: "Latest runs", value: runCount(recent().length) },
								{
									label: "Passed",
									value: runsComplete() ? passed() : "—",
									hint: "Completed recent runs, excluding cancellations.",
								},
							]}
						/>
					</Show>
					<Section title={props.kind === "machines" ? "Running here" : "Live now"}>
						<Show
							when={live().length}
							fallback={
								<ScreenState
									kind="empty"
									variant="compact"
									title={
										runsComplete()
											? "No agents working right now"
											: "Live work could not be confirmed"
									}
									description={
										runsComplete()
											? "Start a thread to see its progress here."
											: "Some projects did not report. Retry above."
									}
								/>
							}
						>
							<div class="grid gap-3 md:grid-cols-2">
								<For each={live()}>
									{(run) => (
										<section class="runtime-run flex min-w-0 flex-col gap-2 p-4">
											<div class="flex min-w-0 items-center gap-2">
												<h3 class="runtime-run-title">{run.title}</h3>
												<Badge tone={run.waiting ? "warning" : "accent"} dot>
													{run.waiting ? "Needs you" : "Working"}
												</Badge>
											</div>
											<p class="runtime-meta">
												<AgentLogo id={run.provider} name={agentName(run.provider)} />
												{agentName(run.provider)} · {run.project} · {duration(run.startedAt, null)}
											</p>
											<Show when={run.tool}>
												<Text size="caption" mono>
													{run.tool}
												</Text>
											</Show>
											<Show when={run.steps && run.steps.total > 0 ? run.steps : null}>
												{(steps) => (
													<>
														<ProgressBar
															value={steps().done / steps().total}
															label="Steps completed"
														/>
														<Text size="caption" tone="subtle">
															{steps().done} of {steps().total} steps
														</Text>
													</>
												)}
											</Show>
											<div class="flex flex-wrap gap-2">
												<Button
													size="sm"
													variant={run.waiting ? "primary" : "secondary"}
													onClick={() => openRun(run)}
												>
													{run.waiting ? "Answer" : "Open thread"}
												</Button>
												<Show when={allowed()}>
													<Button
														size="sm"
														disabled={stopping() !== null}
														onClick={() => void stop(run)}
													>
														Stop
													</Button>
												</Show>
											</div>
										</section>
									)}
								</For>
							</div>
						</Show>
					</Section>
					<Show
						when={props.kind === "machines"}
						fallback={
							<SectionCard title="Recent runs" note="Latest turn per thread">
								<Show
									when={recent().length}
									fallback={
										<ScreenState
											kind="empty"
											variant="compact"
											title={
												runsComplete() ? "No runs yet" : "Recent results could not be confirmed"
											}
										/>
									}
								>
									<For each={recent()}>
										{(run) => (
											<CardRow
												icon={<AgentLogo id={run.provider} name={agentName(run.provider)} />}
												title={run.title}
												meta={`${agentName(run.provider)} · ${run.project} · ${duration(run.startedAt, run.endedAt)}`}
												action={
													<Badge
														tone={
															run.result === "error"
																? "danger"
																: run.result === "done"
																	? "success"
																	: "neutral"
														}
													>
														{run.result === "error"
															? "Failed"
															: run.result === "done"
																? "Passed"
																: "Cancelled"}
													</Badge>
												}
												onClick={() => openRun(run)}
											/>
										)}
									</For>
								</Show>
							</SectionCard>
						}
					>
						<Show when={terminalAccess()}>
							<SectionCard
								title="Terminals"
								action={
									<ButtonLink size="sm" href={workspaceHref("/terminal")}>
										Open terminals
									</ButtonLink>
								}
							>
								<Show
									when={terminals().length}
									fallback={
										<ScreenState
											kind="empty"
											variant="compact"
											title={terminalComplete() ? "No terminals open" : "Terminal status unknown"}
										/>
									}
								>
									<For each={terminals()}>
										{(terminal) => (
											<CardRow
												icon={<TerminalIcon />}
												title={terminal.status?.command ?? terminal.title}
												meta={terminal.status?.cwd ?? terminal.cwd}
												action={
													<ButtonLink size="sm" href={workspaceHref(`/terminal/${terminal.id}`)}>
														Open
													</ButtonLink>
												}
											/>
										)}
									</For>
								</Show>
							</SectionCard>
						</Show>
						<SectionCard title="Runner">
							<CardRow
								title={
									machine()?.info.runnerVersion
										? `Grid runner ${machine()?.info.runnerVersion}`
										: "Runner version unavailable"
								}
								meta={machine()?.projectsDir}
								action={
									<ButtonLink size="sm" href={workspaceHref("/settings/machines")}>
										Manage
									</ButtonLink>
								}
							/>
							<CardRow
								title="Agents allowed here"
								meta={
									providersStore.error(scope())
										? "Installed agents could not be read"
										: !providersStore.loaded(scope())
											? "Reading installed agents…"
											: offeredProviders(providersStore.providers(scope()))
													.filter((provider) => provider.available)
													.map((provider) => provider.name)
													.join(", ") || "No agents installed"
								}
								action={
									<ButtonLink size="sm" href={workspaceHref("/settings/agents")}>
										Manage
									</ButtonLink>
								}
							/>
						</SectionCard>
					</Show>
				</Show>
			</OperationsPage>
		</>
	);
}

function OperationsPage(props: { children: JSX.Element }): JSX.Element {
	return (
		<div class="runtime-screen phone-operations flex min-h-0 min-w-0 flex-1 flex-col max-lg:[&_.surface-card]:phone-card">
			<Page width="lg">{props.children}</Page>
		</div>
	);
}

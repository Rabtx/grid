import { useLocation, useParams, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { ScreenState } from "@/kit/screen-state";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { useShell } from "@/modules/shell";
import { useWorkspaces } from "@/modules/workspaces";
import { asset, views, type View } from "./blueprint-data";
import { fetchProjectAttemptFacts, type ProjectHistory } from "@/lib/project-attempt-facts";
import { GraphPanel, PulsePanel, type PanelProps } from "./blueprint-panels";
import { MobileBlueprintRun } from "./mobile-blueprint-run";
import "./blueprint-workspace.css";

export function BlueprintScreen(): JSX.Element {
	const params = useParams<{ slug: string }>(),
		shell = useShell(),
		auth = useAuth(),
		workspace = useWorkspace(),
		workspaces = useWorkspaces();
	const location = useLocation();
	const [query, setQuery] = useSearchParams<{ preview?: string; attempt?: string }>();
	const project = () => params.slug || "";
	const name = () => workspace.projects().find((p) => p.slug === project())?.name ?? project();
	const scope = () => scopeFor(placementsStore.environmentOf(project()));
	const workspaceId = () => workspaces.current()?.id;
	const sample = () => query.preview === "schoolos",
		selected = () => query.attempt;
	const view = () => (location.pathname.replace(/\/+$/, "").endsWith("/pulse") ? "pulse" : "graph");
	const [reload, setReload] = createSignal(0);
	const key = () =>
		JSON.stringify([
			auth.token(),
			workspaceId(),
			scope(),
			project(),
			sample(),
			selected(),
			view(),
			shell.desktop(),
			reload(),
		]);
	type Load =
		| { key: string; status: "ready"; value: ProjectHistory }
		| { key: string; status: "error"; message: string };
	const [loaded, setLoaded] = createSignal<Load | null>(null);
	let serial = 0;
	createEffect(key, () => {
		const id = ++serial,
			stamp = key(),
			token = auth.token(),
			boundWorkspace = workspaceId();
		if (!token || sample() || !project() || (shell.desktop() && view() !== "pulse")) return;
		if (!boundWorkspace) {
			setLoaded({ key: stamp, status: "error", message: "No readable workspace is active." });
			return;
		}
		void fetchProjectAttemptFacts(token, scope(), project(), selected())
			.then((result) => {
				if (id !== serial || key() !== stamp) return;
				if (!result || result.project !== project() || !Array.isArray(result.attempts))
					throw new Error("The runner did not return this project's history.");
				setLoaded({
					key: stamp,
					status: "ready",
					value: {
						...result,
						attempts: result.attempts.filter(
							(r) =>
								r?.project === result.project &&
								r.workspaceId === boundWorkspace &&
								Number.isSafeInteger(r.taskNumber) &&
								r.taskNumber > 0 &&
								typeof r.attemptId === "string" &&
								typeof r.taskKey === "string" &&
								typeof r.taskTitle === "string",
						),
					},
				});
			})
			.catch((cause) => {
				if (id === serial && key() === stamp)
					setLoaded({
						key: stamp,
						status: "error",
						message: cause instanceof Error ? cause.message : "Could not load attempt history.",
					});
			});
	});
	onCleanup(() => {
		serial++;
	});
	const valid = () => {
		const r = loaded();
		return r?.key === key() ? r : null;
	};
	const model = () => {
		const r = valid();
		return r?.status === "ready" ? r.value : null;
	};
	const run = () => {
		const attempts = model()?.attempts ?? [],
			id = selected();
		// A bookmark names an exact record. An older runner returning a project list for
		// that bookmark must never substitute the latest run or its evidence.
		return (
			(id !== undefined ? attempts.find((attempt) => attempt.attemptId === id) : attempts[0]) ??
			null
		);
	};
	const href = (target: View, changes: Record<string, string | undefined> = {}) => {
		const q = new URLSearchParams(location.search);
		for (const [k, v] of Object.entries(changes)) {
			if (v === undefined) q.delete(k);
			else q.set(k, v);
		}
		return workspaceHref(
			"/home/blueprints/" + encodeURIComponent(project()) + "/" + target + (q.size ? "?" + q : ""),
		);
	};
	const modeHref = () =>
		href(view(), { preview: sample() ? undefined : "schoolos", attempt: undefined });
	const readError = () => {
		const current = valid();
		return current?.status === "error" ? current.message : undefined;
	};
	const retry = () => setReload((n) => n + 1);
	const p: PanelProps = {
		get sample() {
			return sample();
		},
		get project() {
			return project();
		},
		get projectName() {
			return name();
		},
		get model() {
			return model();
		},
		get run() {
			return run();
		},
		get older() {
			return sample() && selected() === "01";
		},
		select: (id) => {
			if (id) setQuery({ attempt: id });
		},
		href,
	};
	return (
		<Show
			when={shell.desktop()}
			fallback={
				<MobileBlueprintRun
					project={project()}
					projectName={name()}
					run={run()}
					sample={sample()}
					older={p.older}
					loading={!model() && !readError()}
					error={readError()}
					retry={retry}
					modeHref={modeHref()}
				/>
			}
		>
			<div class="bp-workspace" data-blueprint-view={view()} aria-label="Blueprint workspace">
				<Show when={view() === "graph"}>
					<nav class="bp-tabs" aria-label="Blueprint views">
						<a href={href("graph")} aria-current={view() === "graph" ? "page" : undefined}>
							Graph
						</a>
						<a
							class="bp-icon-link"
							href={href("pulse")}
							aria-current={view() === "pulse" ? "page" : undefined}
							aria-label="Project pulse"
						>
							<img src={asset("EditableContour3")} alt="" />
						</a>
						<span class="bp-grow" />
						<Show
							when={!sample()}
							fallback={<span class="bp-sample-badge">SchoolOS · Design example</span>}
						>
							<a
								class="bp-icon-link"
								href={workspaceHref("/notes/" + encodeURIComponent(project()))}
								aria-label="Open project documents"
							>
								<img src={asset("CaptureGlyphNote")} alt="" />
							</a>
							<a href={workspaceHref("/chat/" + encodeURIComponent(project()))}>
								<img src={asset("CaptureGlyphMousePointer2")} alt="" />
								Agent
							</a>
						</Show>
					</nav>
				</Show>
				<div class="bp-content">
					<Show
						when={views.includes(view() as View)}
						fallback={
							<ScreenState
								kind="empty"
								title="Blueprint view not found"
								action={<a href={href("graph")}>Open graph</a>}
							/>
						}
					>
						<Show
							when={sample() || view() === "graph" || model()}
							fallback={
								<Show
									when={valid()?.status === "error"}
									fallback={
										<ScreenState
											kind="loading"
											title="Loading project history"
											description="Reading recorded teammate attempts. Nothing will run."
										/>
									}
								>
									<ScreenState
										kind="error"
										title="Project history unavailable"
										description={
											valid()?.status === "error"
												? (valid() as Extract<Load, { status: "error" }>).message
												: ""
										}
										action={
											<button class="bp-link" type="button" onClick={retry}>
												Retry read
											</button>
										}
									/>
								</Show>
							}
						>
							<Show when={view() === "graph"}>
								<GraphPanel {...p} />
							</Show>
							<Show when={view() === "pulse"}>
								<PulsePanel {...p} />
							</Show>
						</Show>
					</Show>
					<footer class="bp-mode">
						<Show
							when={sample()}
							fallback={
								<a
									href={href(views.includes(view() as View) ? (view() as View) : "graph", {
										preview: "schoolos",
										attempt: undefined,
									})}
								>
									View the SchoolOS design example
								</a>
							}
						>
							SchoolOS design example · No live execution or approval.{" "}
							<a
								href={href(views.includes(view() as View) ? (view() as View) : "graph", {
									preview: undefined,
									attempt: undefined,
								})}
							>
								Return to project data
							</a>
						</Show>
					</footer>
				</div>
			</div>
		</Show>
	);
}

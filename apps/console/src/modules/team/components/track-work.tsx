import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";

import { Alert, Button, ButtonLink, Dialog, Select, Skeleton, Text } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { useAuth } from "@/modules/auth";
import { placementsStore, scopeFor } from "@/modules/environments";
import { projectsService, type Task, useWorkspace } from "@/modules/projects";

import { teamService } from "../services/team.service";
import type { TeamMessage, TrackedWork } from "../types/team.types";

/** An explicit link, never an assignment, new thread or agent invocation. */
export function TrackWork(props: {
	message: TeamMessage;
	scope: string;
	machine: string;
	onSave: (work: TrackedWork) => void;
	onClose: () => void;
}): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const projects = () =>
		workspace
			.projects()
			.filter(
				(item) =>
					workspace.folders()[item.slug] &&
					scopeFor(placementsStore.environmentOf(item.slug)) === props.scope,
			);
	const [project, setProject] = createSignal(props.message.thread?.project ?? "");
	const slug = () =>
		projects().find((item) => item.slug === (project() || workspace.currentSlug()))?.slug ??
		projects()[0]?.slug;
	const [tasks, setTasks] = createSignal<Task[] | null>(null);
	const [selection, select] = createSignal("");
	const task = () => tasks()?.find((item) => String(item.number) === selection());
	const [error, setError] = createSignal("");
	const [saving, setSaving] = createSignal(false);
	const [attempt, reload] = createSignal(0);

	createEffect(
		() => [auth.token(), slug(), attempt()] as const,
		([token, slug]) => {
			setTasks(null);
			select("");
			setError("");
			if (!token || !slug) return;
			let disposed = false;
			void projectsService.listTasks(token, slug).then(
				(tasks) => {
					if (!disposed) setTasks(tasks);
				},
				() => {
					if (!disposed) setError("Could not read this board.");
				},
			);
			return () => {
				disposed = true;
			};
		},
	);

	async function save() {
		const token = auth.token(),
			current = task(),
			project = slug();
		if (!token || !project || !current || saving()) return;
		setSaving(true);
		setError("");
		try {
			props.onSave(
				await teamService.attach(token, props.scope, {
					message: props.message.id,
					project,
					number: current.number,
					createdAt: current.createdAt,
				}),
			);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not track this task.");
		} finally {
			setSaving(false);
		}
	}

	return (
		<Dialog
			open
			title="Track work"
			description="Link a board task to this message. No agent will start."
			onClose={props.onClose}
			footer={
				<>
					<Button variant="ghost" onClick={props.onClose}>
						Cancel
					</Button>
					<Button variant="primary" disabled={!task() || saving()} onClick={() => void save()}>
						{saving() ? "Linking…" : "Link task"}
					</Button>
				</>
			}
		>
			<div class="flex min-w-0 flex-col gap-3">
				<blockquote class="max-h-24 overflow-y-auto wrap-anywhere border-l-2 border-line pl-3 text-body text-fg-muted">
					{props.message.text}
				</blockquote>
				<Text size="caption" tone="subtle">
					Machine · {placementsStore.labelOf(props.machine)}
				</Text>
				<Show when={slug()} fallback={<Text>Link a project folder on this machine first.</Text>}>
					{(current) => (
						<>
							<Select
								label="Project"
								value={current()}
								onChange={setProject}
								disabled={saving()}
								groups={[{ options: projects().map((p) => ({ value: p.slug, label: p.name })) }]}
							/>
							<Show when={tasks()} fallback={!error() && <Skeleton class="h-11" />}>
								{(items) => (
									<Show
										when={items().length}
										fallback={<Text>No tasks yet. Add one on the board, then link it here.</Text>}
									>
										<Select
											label="Choose board task"
											value={selection()}
											onChange={select}
											disabled={saving()}
											groups={[
												{
													options: items().map((t) => ({
														value: String(t.number),
														label: `${t.key} · ${t.title}`,
														description: t.owner?.name ?? "Unassigned",
													})),
												},
											]}
										/>
										<Show when={task()}>
											{(item) => (
												<p class="wrap-anywhere text-body text-fg-muted">
													{item().title} · {item().owner?.name ?? "Unassigned"}
												</p>
											)}
										</Show>
									</Show>
								)}
							</Show>
							<ButtonLink
								class="self-start"
								variant="ghost"
								href={workspaceHref("/board/" + current())}
							>
								Open board
							</ButtonLink>
						</>
					)}
				</Show>
				<Show when={error()}>
					<Alert title={error()} tone="danger">
						<Button size="sm" onClick={() => reload((n) => n + 1)}>
							Reload tasks
						</Button>
					</Alert>
				</Show>
			</div>
		</Dialog>
	);
}

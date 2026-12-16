import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";

import { Alert, Button, RoleMark, Select } from "@/kit";
import { useAuth } from "@/modules/auth";
import { rolesStore } from "@/modules/chat/stores/roles";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";

import { requestId } from "../lib/planning";
import { teamService } from "../services/team.service";
import type { TeamMessage } from "../types/team.types";

export function TeamComposer(props: {
	scope: string;
	canStart: boolean;
	selection: { row: TeamMessage; start: boolean } | null;
	onSent: () => void;
}): JSX.Element {
	const auth = useAuth();
	const workspace = useWorkspace();
	const projects = () =>
		workspace
			.projects()
			.filter((item) => scopeFor(placementsStore.environmentOf(item.slug)) === props.scope);
	const team = () => rolesStore.roles(props.scope);
	const [text, setText] = createSignal("");
	const [target, setTarget] = createSignal("");
	const [project, setProject] = createSignal("");
	const [sending, setSending] = createSignal(false);
	const [error, setError] = createSignal("");
	const starting = () => props.canStart && props.selection?.start;
	const slug = () =>
		projects().find((p) => p.slug === (project() || workspace.currentSlug()))?.slug ??
		projects()[0]?.slug;
	const allowed = () =>
		!sending() &&
		!!text().trim() &&
		(!starting() || (!!slug() && team().some((role) => role.id === target())));
	let editor!: HTMLTextAreaElement;
	let attempt: { payload: string; id: string } | undefined;

	createEffect(
		() => [auth.token(), props.scope] as const,
		([token, scope]) => {
			if (token) void rolesStore.load(token, scope);
		},
	);
	createEffect(
		() => props.selection,
		(selection) => {
			setTarget("");
			setProject(selection?.row.thread?.project ?? "");
			setError("");
			if (selection) editor.focus();
		},
	);

	async function send() {
		const token = auth.token();
		if (!token || !allowed()) return;
		const body = {
			text: text().trim(),
			replyTo: props.selection?.row.id,
			...(target() ? { target: target() } : {}),
			...(starting() ? { startThread: true, project: slug() } : {}),
		};
		const payload = JSON.stringify(body);
		if (attempt?.payload !== payload) attempt = { payload, id: requestId() };
		setSending(true);
		setError("");
		try {
			await teamService.post(token, props.scope, { ...body, requestId: attempt.id });
			attempt = undefined;
			setText("");
			setTarget("");
			props.onSent();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not send your message");
		} finally {
			setSending(false);
		}
	}

	return (
		<div class="flex shrink-0 flex-col gap-2 pt-2 pb-4">
			<Show when={error()}>
				<Alert title={error()} tone="danger" />
			</Show>
			<Show when={starting()}>
				<p class="text-caption text-fg-muted">
					{!team().length
						? "Add a teammate from Team to start a thread."
						: !slug()
							? "Create a project on this machine first."
							: "Starts an agent in this project. Its first reply will be shared here."}
				</p>
			</Show>
			<div class="surface-card flex flex-col gap-2 p-2 focus-within:ring-1 focus-within:ring-accent">
				<textarea
					ref={(el) => {
						editor = el;
					}}
					value={text()}
					rows={2}
					maxlength={8000}
					readonly={sending()}
					aria-label="Team message"
					placeholder={starting() ? "What should the agent work on?" : "Message the team…"}
					class="max-h-40 min-h-12 w-full resize-y bg-transparent pl-2 pr-14 xl:pr-2 pt-1 text-field text-fg outline-none placeholder:text-fg-subtle md:text-body"
					onInput={(event) => setText(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (
							event.key === "Enter" &&
							!event.shiftKey &&
							!event.isComposing &&
							!window.matchMedia("(pointer: coarse)").matches
						) {
							event.preventDefault();
							void send();
						}
					}}
				/>
				<div class="flex flex-wrap items-center gap-2 pr-14 xl:pr-0">
					<Show when={props.canStart && team().length}>
						<div class="min-w-0 flex-1 basis-32 md:max-w-52">
							<Select
								label="Choose teammate"
								value={target()}
								onChange={setTarget}
								disabled={sending()}
								groups={[
									{ options: props.selection?.start ? [] : [{ value: "", label: "Everyone" }] },
									{
										label: starting() ? "Start a thread with" : "Ask in team chat",
										options: team().map((role) => ({
											value: role.id,
											label: role.name,
											description: role.specialty,
											icon: <RoleMark icon={role.icon} size="sm" />,
										})),
									},
								]}
							/>
						</div>
						<Show when={starting() && slug()}>
							<div class="min-w-0 flex-1 basis-28 md:max-w-48">
								<Select
									label="Project"
									value={slug() ?? ""}
									onChange={setProject}
									disabled={sending()}
									groups={[{ options: projects().map((p) => ({ value: p.slug, label: p.name })) }]}
								/>
							</div>
						</Show>
					</Show>
					<Button
						variant="primary"
						class="ml-auto min-h-11 md:min-h-8"
						disabled={!allowed()}
						onClick={() => void send()}
					>
						{sending() ? "Sending…" : starting() ? "Start thread" : "Send"}
					</Button>
				</div>
			</div>
		</div>
	);
}

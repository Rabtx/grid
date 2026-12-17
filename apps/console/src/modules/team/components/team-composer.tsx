import "./team-room.css";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, createUniqueId, onSettled, Show } from "solid-js";

import { Alert, AtIcon, Button, ChatIcon, RoleMark, Select, SendIcon } from "@/kit";
import { useAuth } from "@/modules/auth";
import { rolesStore } from "@/modules/chat/stores/roles";
import { placementsStore, scopeFor } from "@/modules/environments";
import { useWorkspace } from "@/modules/projects";
import { useShell } from "@/modules/shell";
import { dictation, insertIntoField, MicButton, registerDictationTarget } from "@/modules/voice";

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
	const shell = useShell();
	const voiceOwner = {};
	const recipientHint = createUniqueId();
	const speaking = () => dictation.owner() === voiceOwner;
	const projects = () =>
		workspace
			.projects()
			.filter((item) => scopeFor(placementsStore.environmentOf(item.slug)) === props.scope);
	const team = () => rolesStore.roles(props.scope);
	const [text, setText] = createSignal("");
	const [writing, setWriting] = createSignal(false);
	const [pointerEntry, setPointerEntry] = createSignal(false);
	const [target, setTarget] = createSignal("");
	const [project, setProject] = createSignal("");
	const [sending, setSending] = createSignal(false);
	const [error, setError] = createSignal("");
	const starting = () => props.selection?.start === true;
	const slug = () =>
		projects().find((p) => p.slug === (project() || workspace.currentSlug()))?.slug ??
		projects()[0]?.slug;
	const allowed = () =>
		!sending() &&
		!speaking() &&
		!!text().trim() &&
		(!target() || (props.canStart && team().some((role) => role.id === target()))) &&
		(!starting() || (props.canStart && !!slug() && !!target()));
	let editor!: HTMLTextAreaElement;
	let attempt: { payload: string; id: string } | undefined;
	// On phones the existing Grid dictation control is part of the pill, not a floating
	// button covering Send. Desktop keeps the ordinary focused-field voice control.
	const voiceTarget = {
		label: "Team message",
		owner: voiceOwner,
		floatingMic: false,
		insert: (words: string) => {
			if (editor.isConnected && !editor.readOnly) insertIntoField(editor, words);
		},
		focus: () => editor.focus(),
	};
	onSettled(() => {
		const keyboardEntry = (event: KeyboardEvent) => {
			if (event.key === "Tab") setPointerEntry(false);
		};
		document.addEventListener("keydown", keyboardEntry, true);
		const unregister = registerDictationTarget(editor, {
			...voiceTarget,
			get floatingMic() {
				return shell.desktop();
			},
			get owner() {
				return shell.desktop() ? undefined : voiceOwner;
			},
		});
		return () => {
			unregister();
			document.removeEventListener("keydown", keyboardEntry, true);
			if (speaking()) dictation.cancel();
		};
	});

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
		<div class="team-room-writing-area flex shrink-0 flex-col gap-2 pt-2 pb-2 lg:pb-4">
			<Show when={error()}>
				<Alert title={error()} tone="danger" />
			</Show>
			<Show when={starting()}>
				<p class="text-caption text-fg-muted">
					{!props.canStart
						? "You do not have permission to start a thread."
						: !team().length
							? "Add a teammate from Team to start a thread."
							: !slug()
								? "Create a project on this machine first."
								: "Starts an agent in this project. Its first reply will be shared here."}
				</p>
			</Show>
			<form
				aria-label="Post to team chat"
				data-writing={writing() ? "" : undefined}
				data-pointer-entry={pointerEntry() ? "" : undefined}
				onFocusOut={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setWriting(false);
				}}
				data-compact={!text() && !target() && !props.selection && !speaking() ? "" : undefined}
				class="team-room-compose surface-card max-lg:phone-card flex min-w-0 flex-col gap-2 p-2 lg:focus-within:ring-1 lg:focus-within:ring-accent"
				onSubmit={(event) => {
					event.preventDefault();
					void send();
				}}
			>
				<Show when={speaking()}>
					<output
						aria-live="polite"
						class="max-h-12 overflow-y-auto px-2 text-caption text-fg-muted"
					>
						{dictation.status() === "transcribing"
							? "Transcribing…"
							: dictation.interim() || "Listening…"}
					</output>
				</Show>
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
					aria-describedby={target() ? recipientHint : undefined}
					class="min-w-0 max-h-40 min-h-11 w-full resize-none bg-transparent px-2 pt-1 text-field text-fg outline-none placeholder:text-fg-subtle lg:min-h-12 lg:resize-y lg:pr-14 lg:text-body xl:pr-2"
					onPointerDown={() => setPointerEntry(true)}
					onFocus={() => setWriting(true)}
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
				<Show when={target()}>
					<span id={recipientHint} class="sr-only">
						To {team().find((item) => item.id === target())?.name ?? target()}
					</span>
				</Show>
				<div class="team-room-tools flex min-w-0 flex-wrap items-center gap-2 lg:pr-14 xl:pr-0">
					<Show when={!(props.canStart && team().length)}>
						<span aria-hidden="true" class="team-room-no-recipient hidden">
							<ChatIcon />
						</span>
					</Show>
					<Show when={props.canStart && team().length}>
						<div class="team-room-target min-w-0 flex-1 basis-28 lg:max-w-52">
							<span
								aria-hidden="true"
								class="team-room-at pointer-events-none absolute inset-0 hidden place-items-center"
							>
								<AtIcon class="size-5" />
							</span>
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
							<div class="min-w-0 flex-1 basis-24 lg:max-w-48">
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
					<div class="team-room-end ml-auto flex shrink-0 items-center gap-1">
						<Show when={!sending()}>
							<span class={{ "lg:hidden": !speaking() }}>
								<MicButton
									class="team-room-mic phone-pill phone-glyph focus-ring grid size-11 place-items-center text-fg aria-pressed:text-danger"
									target={() => voiceTarget}
								/>
							</span>
						</Show>
						<Button
							type="submit"
							variant="primary"
							aria-label={sending() ? "Sending…" : starting() ? "Start thread" : "Send"}
							data-hidden-on-phone={!text() && !starting() && !sending() ? "" : undefined}
							data-with-text={starting() || sending() ? "" : undefined}
							class={`team-room-send min-h-11 max-lg:phone-pill max-lg:min-w-11 max-lg:px-3 lg:min-h-8 ${!text() && !starting() && !sending() ? "max-lg:hidden" : ""}`}
							disabled={!allowed()}
						>
							<Show when={!starting() && !sending()}>
								<span class="lg:hidden">
									<SendIcon />
								</span>
							</Show>
							<span class={{ "max-lg:sr-only": !starting() && !sending() }}>
								{sending() ? "Sending…" : starting() ? "Start thread" : "Send"}
							</span>
						</Button>
					</div>
				</div>
			</form>
		</div>
	);
}

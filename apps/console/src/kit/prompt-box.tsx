import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import "./prompt-mobile.css";

import { ICON_SIZE } from "./button";
import { ComposerBanners } from "./composer-banner";
import { ComposerLoader } from "./composer-loader";
import { attachEdgeFade } from "./edge-fade";
import { CheckIcon, CloseIcon, SpinnerIcon } from "./icons";
import { PopoverAnchor } from "./popover";

/**
 * Where you write to an agent: one raised, lit card with the text on top and a toolbar under it —
 * tools on the left, the model, the mic and send on the right, every control one size. Under the
 * card, a quiet shelf of what would crowd the toolbar (the branch, the role, the mode, the context
 * and usage, the queue). On desktop it glows while you type; on phones the same field opens into
 * a neutral two-row writing surface, with the shelf behind an explicit action. Chat owns the text and sending;
 * this is its shape.
 */
export function PromptBox(props: {
	field: JSX.Element;
	/** Empty, unfocused first prompt: the phone input contracts into one row. */
	compact?: boolean;
	/** A draft or attachment occupies the phone action slot with send instead of dictation. */
	hasMessage?: boolean;
	attachments?: JSX.Element;
	onDragOver?: (event: DragEvent) => void;
	onDrop?: (event: DragEvent) => void;
	/** Left of the toolbar: attach, mode, project. */
	tools?: JSX.Element;
	/** Right of the toolbar, before send: the model, the mic. */
	options?: JSX.Element;
	send: JSX.Element;
	/** In the toolbar after the tools: where the agent works, the branch. */
	tray?: JSX.Element;
	/**
	 * Under the card: the composer's shelf for what does not belong in the toolbar — the branch,
	 * the role, the mode, the context and usage, the queue.
	 */
	dock?: JSX.Element;
	/**
	 * Attached above the card, tucked under it (after T3 Code): the goal, a limit wait, the
	 * subagents at work, the queue, and what the agent asks — rows of `ComposerBanners`.
	 */
	banners?: JSX.Element;
	/** Floats inside the card over the text: the @-mention list. */
	overlay?: JSX.Element;
	/**
	 * The agent is at work: the card lights up (`ComposerLoader`), an iridescent band travelling
	 * around its edge with a soft bloom inside it, fading in and out with the work.
	 */
	working?: boolean;
	/** The card is a form: Enter-to-send and the send button submit it. */
	onSubmit?: (event: SubmitEvent) => void;
	/** The form element, for voice dictation to find its field. */
	formRef?: (form: HTMLFormElement) => void;
	/**
	 * While dictating: the recording bar, in place of the field and toolbar. They stay in the
	 * page, hidden, so the words land in the field when it ends.
	 */
	voice?: JSX.Element;
	class?: string;
}): JSX.Element {
	let tools: HTMLDivElement | undefined;
	let card: HTMLFormElement | undefined;
	onSettled(() => (tools ? attachEdgeFade(tools) : undefined));
	// Each read of a JSX prop builds it anew: read these once.
	const voice = createMemo(() => props.voice);
	const attachments = createMemo(() => props.attachments);
	const dock = createMemo(() => props.dock);
	const banners = createMemo(() => props.banners);
	return (
		<PopoverAnchor value={() => card}>
			<div
				data-compact={props.compact ? "" : undefined}
				data-has-message={props.hasMessage ? "" : undefined}
				class={`relative flex flex-col ${props.class ?? ""}`}
			>
				<Show when={banners()}>
					<ComposerBanners>{banners()}</ComposerBanners>
				</Show>
				{/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- file drop supplements the keyboard-accessible picker */}
				<form
					ref={(el) => {
						card = el;
						props.formRef?.(el);
					}}
					onDragOver={(event) => props.onDragOver?.(event)}
					onDrop={(event) => props.onDrop?.(event)}
					onSubmit={(event) => {
						event.preventDefault();
						props.onSubmit?.(event);
					}}
					data-working={props.working ? "" : undefined}
					class="surface-card relative z-10 flex flex-col rounded-kit-2xl transition-shadow duration-base ease-out-grid focus-within:shadow-focus"
				>
					<ComposerLoader active={props.working} />
					<Show when={voice()}>{voice()}</Show>
					<div class={voice() ? "hidden" : "contents"}>
						{props.overlay}
						{/* What goes with the message sits above its text, as the Figma composer draws it. */}
						<Show when={attachments()}>
							<div class="writing-attachments flex flex-wrap gap-2 px-3 pt-3">{attachments()}</div>
						</Show>
						{props.field}
						<div class="prompt-toolbar flex items-center gap-1.5 px-2.5 pb-2.5">
							<div
								ref={(el) => {
									tools = el;
								}}
								class="prompt-tools edge-fade flex min-w-8 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] pointer-coarse:min-w-10"
							>
								{props.tools}
								<Show when={props.tray}>
									<span class="flex min-w-0 shrink-0 items-center gap-1.5 text-body text-fg-muted">
										{props.tray}
									</span>
								</Show>
							</div>
							{/* The model and the mic give way before + does: a long model name scrolls here. */}
							<div class="prompt-options flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
								{props.options}
							</div>
							{props.send}
						</div>
					</div>
				</form>
				<Show when={dock()}>
					<div class="prompt-dock flex flex-col gap-1.5 px-1 pt-1.5">{dock()}</div>
				</Show>
			</div>
		</PopoverAnchor>
	);
}

/**
 * The composer's text field: no chrome of its own. Its `rows` set the height it starts at; the
 * composer grows it with the text to five lines, then it scrolls (the cap here is a backstop).
 */
export const PROMPT_FIELD =
	"relative block max-h-40 w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3.5 pb-2 text-fg text-field outline-none [scrollbar-width:thin] placeholder:text-fg-subtle";

/** A run of the field's text, and whether it is a file mention or a command. */
export type PromptHighlight = { text: string; kind: "plain" | "mention" | "command" };

/**
 * The tint behind mentions and commands in the composer: a copy of the field's text, laid out as
 * the field lays it out, under the field, invisible but for a soft chip behind each marked run.
 * The field keeps its own text, caret and selection; hand `scroller` the field's scroll to follow.
 * Put it before the field (both inside one `relative` box).
 */
export function PromptHighlights(props: {
	parts: readonly PromptHighlight[];
	scroller?: (follow: (top: number) => void) => void;
}): JSX.Element {
	let layer: HTMLDivElement | undefined;
	props.scroller?.((top) => {
		if (layer) layer.scrollTop = top;
	});
	return (
		<Show when={props.parts.some((part) => part.kind !== "plain")}>
			<div
				ref={(el) => {
					layer = el;
				}}
				aria-hidden="true"
				class="pointer-events-none absolute inset-0 overflow-hidden px-4 pt-3.5 pb-2 text-field break-words whitespace-pre-wrap text-transparent select-none"
			>
				<For each={props.parts}>
					{(part) =>
						part.kind === "plain" ? (
							part.text
						) : (
							<span
								class={`-mx-0.5 rounded-kit-xs px-0.5 box-decoration-clone ${part.kind === "command" ? "bg-accent/30" : "bg-accent/20"}`}
							>
								{part.text}
							</span>
						)
					}
				</For>
				{/* The field keeps a last empty line's height; so does the copy. */}
				{"\u200b"}
			</div>
		</Show>
	);
}

/**
 * Every control on the composer's toolbar is one size and one corner: 32px on desktop (40px on
 * touch) and the kit's tile corner (8px, circles and capsules when Appearance → Corners is pill).
 * As in T3 Code's composer, the tools are quiet: muted words and icons with no fill until hovered
 * or open, so the only solid thing on the toolbar is send, a round ink button.
 */
const TOOL = "h-8 shrink-0 rounded-tile pointer-coarse:h-10";
const SQUARE = "size-8 shrink-0 rounded-tile pointer-coarse:size-10";

/** A tool chip on the composer's toolbar: the model, a mode, a project. */
export const PROMPT_CHIP = `focus-ring inline-flex ${TOOL} items-center gap-1.5 px-2 text-body text-fg-muted transition-colors duration-fast hover:bg-fill-strong hover:text-fg aria-expanded:bg-fill-strong aria-expanded:text-fg`;

/**
 * A quiet chip on the shelf under the composer (the branch, the role, crew, the mode, the
 * context): text until hovered or open, so the shelf stays calmer than the toolbar above it.
 */
export const DOCK_CHIP =
	"focus-ring inline-flex h-7 min-w-0 shrink-0 items-center gap-1.5 rounded-tile px-2 text-caption text-fg-muted transition-colors duration-fast hover:bg-fill-strong hover:text-fg aria-expanded:bg-fill-strong aria-expanded:text-fg pointer-coarse:h-9 [&_svg]:size-3.5";

/** A quiet square on the toolbar, the size of everything beside it: filled only when hovered or open. */
const TOOL_FILL =
	"text-fg-muted transition-colors duration-fast hover:bg-fill-strong hover:text-fg aria-expanded:bg-fill-strong aria-expanded:text-fg";

/**
 * The round button at the start of the toolbar (add files, context, tools, a crew): filled like
 * send, in a quiet fill instead of ink, so the toolbar's two ends match and + is easy to find.
 */
export const PROMPT_ADD = `focus-ring grid size-8 shrink-0 place-items-center rounded-tile bg-fill-strong text-fg transition-[background-color,scale] duration-base ease-out-grid hover:scale-105 active:scale-95 aria-expanded:bg-inverse aria-expanded:text-inverse-fg pointer-coarse:size-10 ${ICON_SIZE.md}`;

/**
 * The send button, after T3 Code's: round (a pill, so it follows Appearance → Corners), in ink
 * like every primary button (or the accent, when one is chosen), lifting a little under the
 * pointer, and greyed until there is something to send.
 */
export const SEND_BUTTON = `focus-ring relative grid size-8 shrink-0 place-items-center rounded-tile bg-inverse text-inverse-fg surface-primary transition-[background-color,color,box-shadow,scale] duration-base ease-out-grid enabled:hover:scale-105 hover:bg-inverse/90 active:scale-95 disabled:bg-fill-strong disabled:bg-none disabled:text-fg-faint disabled:shadow-none pointer-coarse:size-10 ${ICON_SIZE.md}`;

/** Beside stop while the agent works: send the message into the turn going on. */
export const STEER_BUTTON = `focus-ring relative inline-flex ${TOOL} items-center px-2.5 font-medium text-caption text-fg-muted transition-colors duration-fast hover:bg-fill-strong hover:text-fg disabled:text-fg-faint`;

/** Stop, in place of send while the agent works: a ring turns inside it until it is done. */
export const STOP_BUTTON = `focus-ring relative grid size-8 shrink-0 place-items-center rounded-tile bg-fill-strong text-fg transition-transform duration-fast active:scale-95 pointer-coarse:size-10 ${ICON_SIZE.md}`;

/** The ring turning inside the stop button while the agent works. */
export function WorkingRing(): JSX.Element {
	return (
		<span
			aria-hidden="true"
			class="pointer-events-none absolute inset-1 animate-spin rounded-full border-2 border-transparent border-t-accent [animation-duration:1.1s] motion-reduce:animate-none"
		/>
	);
}

/** The composer's mic: red while it listens. */
export const MIC_BUTTON = `focus-ring grid ${SQUARE} place-items-center ${TOOL_FILL} aria-pressed:bg-danger aria-pressed:text-white ${ICON_SIZE.md}`;

/** A round-cornered square icon button on the composer's toolbar: the mic, a tool. */
export const PROMPT_ICON = `focus-ring grid ${SQUARE} place-items-center ${TOOL_FILL} ${ICON_SIZE.md}`;

/**
 * Ways into a first message: chips that scroll sideways on phones (in thumb reach, above the
 * composer) and a quiet list on desktop (under it).
 */
export function Suggestions(props: {
	items: readonly { icon: JSX.Element; label: string }[];
	onPick: (label: string) => void;
	/** Layout only. */
	class?: string;
}): JSX.Element {
	let list: HTMLUListElement | undefined;
	onSettled(() => (list ? attachEdgeFade(list) : undefined));
	return (
		<ul
			ref={(el) => {
				list = el;
			}}
			class={`edge-fade flex gap-2 overflow-x-auto [scrollbar-width:none] md:flex-wrap md:overflow-visible ${props.class ?? ""}`}
		>
			<For each={props.items}>
				{(item) => (
					<li class="shrink-0">
						<button
							type="button"
							onClick={() => props.onPick(item.label)}
							class="surface-outline focus-ring flex h-8 items-center gap-2 whitespace-nowrap rounded-pill px-3 text-body text-fg transition-colors duration-fast hover:bg-fill pointer-coarse:h-9"
						>
							<span class="text-fg-muted [&_svg]:size-3.5">{item.icon}</span>
							{item.label}
						</button>
					</li>
				)}
			</For>
		</ul>
	);
}

/** Minutes and seconds since a moment: 0:07. */
function clock(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Dictating into the composer (Figma 10 · Composer, Voice): cancel on the left, a red dot and the
 * time, the microphone's level as a waveform (or the words heard so far, where the recogniser
 * streams them), and a round check that ends it and puts the words in. While the recording turns
 * into text, the check waits.
 */
export function VoiceBar(props: {
	/** When listening began. */
	startedAt: number;
	/** Loudness readings, 0 to 1, oldest first; empty when the engine has none. */
	levels: readonly number[];
	/** Words heard so far, where the engine streams them. */
	heard?: string | null;
	transcribing: boolean;
	onCancel: () => void;
	onDone: () => void;
}): JSX.Element {
	const [now, setNow] = createSignal(Date.now());
	let done: HTMLButtonElement | undefined;
	onSettled(() => {
		// The field it replaces had the focus; keep the keyboard in the bar.
		done?.focus({ preventScroll: true });
		const timer = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(timer);
	});
	return (
		<div class="writing-voice flex h-14 items-center gap-3 px-3 pointer-coarse:h-16">
			<button
				type="button"
				aria-label="Cancel voice input"
				onClick={() => props.onCancel()}
				class="focus-ring grid size-8 shrink-0 place-items-center rounded-tile text-fg-subtle transition-colors duration-fast hover:bg-fill hover:text-fg pointer-coarse:size-10"
			>
				<CloseIcon size="sm" />
			</button>
			<span class="flex shrink-0 items-center gap-2 text-body text-fg tabular-nums">
				<span
					aria-hidden="true"
					class={`size-2 rounded-full bg-danger ${props.transcribing ? "" : "motion-safe:animate-pulse"}`}
				/>
				{clock(now() - props.startedAt)}
			</span>
			<output
				aria-live="polite"
				class="flex h-8 min-w-0 flex-1 items-center justify-end overflow-hidden"
			>
				<Show
					when={!props.transcribing}
					fallback={
						<span class="flex items-center gap-2 text-body text-fg-subtle">
							<SpinnerIcon size="sm" class="animate-spin" />
							Transcribing…
						</span>
					}
				>
					<Show
						when={props.levels.length > 0}
						fallback={
							<span class="truncate text-body text-fg-muted">{props.heard || "Listening…"}</span>
						}
					>
						<span aria-hidden="true" class="flex h-full items-center gap-0.5">
							<For each={props.levels}>
								{(level) => (
									<span
										class="w-0.5 shrink-0 rounded-full bg-fg"
										style={{ height: `${Math.max(8, Math.round(level * 100))}%` }}
									/>
								)}
							</For>
						</span>
						<span class="sr-only">Listening</span>
					</Show>
				</Show>
			</output>
			<button
				ref={(el) => {
					done = el;
				}}
				type="button"
				aria-label="Done, insert the words"
				disabled={props.transcribing}
				onClick={() => props.onDone()}
				class={`focus-ring grid size-9 shrink-0 place-items-center rounded-tile bg-inverse text-inverse-fg surface-primary transition-transform duration-fast active:scale-95 disabled:opacity-60 ${ICON_SIZE.md}`}
			>
				<CheckIcon />
			</button>
		</div>
	);
}

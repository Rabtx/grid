import type { JSX } from "@solidjs/web";
import { createSignal, Match, Show, Switch } from "solid-js";

/** A steady hue per name, so a person or workspace keeps its colour without choosing one. */
export function hueOf(name: string): number {
	let hash = 0;
	for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
	return hash;
}

const SIZES = {
	xs: "size-4 text-micro",
	sm: "size-5 text-micro",
	md: "size-6 text-caption",
	lg: "size-8 text-body",
	xl: "size-12 text-body-lg",
};

/** Nobody yet: a dashed ring where an avatar would be, for unassigned work. */
export function NobodyMark(props: { size?: keyof typeof SIZES }): JSX.Element {
	return (
		<span
			aria-hidden="true"
			class={`shrink-0 rounded-full border border-line-strong border-dashed ${SIZES[props.size ?? "md"]}`}
		/>
	);
}

/** A person: their photo, or their initials on a soft tint of their colour. */
/** "Shabir Khan" → "SK", "ana" → "A": the first letters of the first two words. */
export function initials(name: string): string {
	const words = name
		.trim()
		.split(/[\s._-]+/)
		.filter(Boolean);
	return (
		words
			.slice(0, 2)
			.map((word) => word.slice(0, 1))
			.join("") || "?"
	);
}

export function Avatar(props: {
	name: string;
	size?: keyof typeof SIZES;
	/** Their photo, when they have one. */
	src?: string | null;
	/** A dotted ring around it, a little apart: the signed-in person's own avatar. */
	ring?: boolean;
}): JSX.Element {
	return (
		<Show when={props.ring} fallback={<Face {...props} />}>
			<span class="grid shrink-0 place-items-center rounded-full border border-fg-faint border-dotted p-0.5 transition-colors duration-fast group-hover:border-fg-subtle">
				<Face {...props} />
			</span>
		</Show>
	);
}

function Face(props: {
	name: string;
	size?: keyof typeof SIZES;
	src?: string | null;
}): JSX.Element {
	// A photo that will not load (moved, or its server is down) falls back to the initials.
	const [broken, setBroken] = createSignal<string | null>(null);
	return (
		<Show
			when={props.src && props.src !== broken() ? props.src : null}
			fallback={
				<span
					aria-hidden="true"
					class={`grid shrink-0 place-items-center rounded-full font-medium uppercase ${SIZES[props.size ?? "md"]}`}
					style={{
						background: `hsl(${hueOf(props.name)} 70% 92%)`,
						color: `hsl(${hueOf(props.name)} 45% 32%)`,
					}}
				>
					{props.size === "xs" || props.size === "sm"
						? initials(props.name).slice(0, 1)
						: initials(props.name)}
				</span>
			}
		>
			{(src) => (
				<img
					src={src()}
					alt=""
					onError={() => setBroken(src())}
					class={`shrink-0 rounded-full object-cover ${SIZES[props.size ?? "md"]}`}
				/>
			)}
		</Show>
	);
}

/** A workspace: its initial on its colour, square-ish, like an app icon. */
export function WorkspaceMark(props: {
	name: string;
	color?: string | null;
	/** Design-local neutral fallback; saved workspace colors still win. */
	fallbackColor?: string;
	size?: keyof typeof SIZES;
	/** Its uploaded logo, drawn instead of the letter. */
	src?: string | null;
}): JSX.Element {
	const corner = "rounded-[calc(28%*var(--kit-radius-scale))]";
	return (
		<Show
			when={props.src}
			fallback={
				<span
					aria-hidden="true"
					class={`grid shrink-0 place-items-center ${corner} font-semibold text-white uppercase ${SIZES[props.size ?? "sm"]}`}
					style={{
						background: props.color?.startsWith("#")
							? props.color
							: (props.fallbackColor ?? `hsl(${hueOf(props.name)} 62% 52%)`),
					}}
				>
					{props.name.trim().slice(0, 1) || "?"}
				</span>
			}
		>
			{(src) => (
				<img
					src={src()}
					alt=""
					class={`shrink-0 object-cover ${corner} ${SIZES[props.size ?? "sm"]}`}
				/>
			)}
		</Show>
	);
}

/** A few people at a glance: overlapping avatars and a count for the rest. */
export function AvatarGroup(props: { names: readonly string[]; max?: number }): JSX.Element {
	const shown = () => props.names.slice(0, props.max ?? 3);
	const rest = () => props.names.length - shown().length;
	return (
		<span class="flex items-center -space-x-1.5">
			{shown().map((name) => (
				<span class="rounded-full ring-2 ring-surface">
					<Avatar name={name} size="sm" />
				</span>
			))}
			{rest() > 0 ? (
				<span class="grid size-5 place-items-center rounded-full bg-fill-strong text-micro text-fg-subtle ring-2 ring-surface">
					+{rest()}
				</span>
			) : null}
		</span>
	);
}

const PROVIDER = {
	anthropic: "bg-provider-anthropic",
	openai: "bg-provider-openai",
	google: "bg-provider-google",
	other: "bg-provider-other",
} as const;

export type Provider = keyof typeof PROVIDER;

/** Which company's model: a dot in its colour, beside the model's name. */
export function ProviderMark(props: { provider: Provider }): JSX.Element {
	return (
		<span aria-hidden="true" class={`size-2 shrink-0 rounded-full ${PROVIDER[props.provider]}`} />
	);
}

/**
 * An agent (Claude Code, Codex…) or a lab as its initial in a small tile tinted its own colour,
 * lit along the top edge, so each reads apart at a glance. The tint follows the theme.
 */
export function AgentMark(props: { name: string; size?: "sm" | "md" | "lg" }): JSX.Element {
	const hue = () => hueOf(props.name.trim().toLowerCase());
	return (
		<span
			aria-hidden="true"
			class={`grid shrink-0 place-items-center font-semibold uppercase leading-none ${props.size === "lg" ? "size-6 rounded-kit-sm text-caption" : props.size === "md" ? "size-4 rounded-kit-xs text-micro" : "size-3.5 rounded-kit-xs text-micro"}`}
			style={{
				background: `color-mix(in srgb, hsl(${hue()} 70% 55%) 18%, transparent)`,
				color: `color-mix(in oklab, hsl(${hue()} 70% 55%) 70%, var(--ink))`,
				"box-shadow": `inset 0 1px 0 var(--kit-highlight), inset 0 0 0 1px color-mix(in srgb, hsl(${hue()} 70% 55%) 26%, transparent)`,
			}}
		>
			{props.name.trim().slice(0, 1)}
		</span>
	);
}

/** The agents Grid knows by their own logo (Figma 00 · Brand, Agent logos). */
const AGENT_LOGOS: Record<string, string> = {
	codex: "/agents/codex.svg",
	antigravity: "/agents/antigravity.svg",
};

/**
 * An agent by its own logo where Grid has it (Claude Code, Codex, opencode, Gemini,
 * Antigravity, and simple marks for Cursor and Grok), and by its initial otherwise. Claude Code, opencode and Gemini are drawn inline
 * so they follow the theme.
 */
export function AgentLogo(props: { id: string; name: string; class?: string }): JSX.Element {
	const size = () => props.class ?? "size-4";
	const file = () => AGENT_LOGOS[props.id];
	// The mark is chosen where it is drawn. Read once in the body it was settled on whichever
	// agent the component first mounted with, so changing agent in the picker left the old
	// agent's logo next to the new agent's name.
	return (
		<Switch
			fallback={
				<span class="font-medium text-caption text-fg-muted uppercase">
					{props.name.trim().slice(0, 2)}
				</span>
			}
		>
			<Match when={props.id === "claude"}>
				<svg viewBox="0 0 24 24" aria-hidden="true" class={`shrink-0 ${size()}`}>
					<path
						fill-rule="evenodd"
						d="M20.998 10.949H24V14.051H21V17.079H19.513V20H18V17.079H16.513V20H15V17.079H9V20H7.488V17.079H6V20H4.487V17.079H3V14.05H0V10.95H3V5H20.998V10.949ZM6 10.949H7.488V8.102H6V10.949ZM16.51 10.949H18V8.102H16.51V10.949Z"
						class="fill-provider-anthropic"
					/>
				</svg>
			</Match>
			<Match when={props.id === "gemini"}>
				{/* Gemini's four-pointed spark, in Google's blue. */}
				<svg viewBox="0 0 24 24" aria-hidden="true" class={`shrink-0 ${size()}`}>
					<path
						d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10Z"
						class="fill-provider-google"
					/>
				</svg>
			</Match>
			<Match when={props.id === "opencode"}>
				<svg viewBox="0 0 24 24" aria-hidden="true" class={`shrink-0 ${size()}`}>
					<path fill-rule="evenodd" d="M16 6H8V18H16V6ZM20 22H4V2H20V22Z" class="fill-fg" />
				</svg>
			</Match>
			<Match when={props.id === "cursor"}>
				{/* Cursor's cube, drawn in ink. */}
				<svg viewBox="0 0 24 24" aria-hidden="true" class={`shrink-0 ${size()}`}>
					<path
						d="M12 2 21 7v10l-9 5-9-5V7l9-5Zm0 2.3L5.1 8.1 12 12l6.9-3.9L12 4.3ZM5 9.8v6.1l6 3.4v-6.1L5 9.8Z"
						class="fill-fg"
					/>
				</svg>
			</Match>
			<Match when={props.id === "grok"}>
				{/* Grok's slashed ring, drawn in ink. */}
				<svg viewBox="0 0 24 24" aria-hidden="true" class={`shrink-0 ${size()}`}>
					<path
						d="M12 3a9 9 0 0 1 6.9 14.8l-1.5-1.3A7 7 0 0 0 7.1 6.9L5.6 5.5A9 9 0 0 1 12 3ZM4.4 7.2l1.5 1.3a7 7 0 0 0 10 9.4l1.4 1.5A9 9 0 0 1 4.4 7.2ZM19.3 3.3l1.4 1.4L4.7 20.7l-1.4-1.4L19.3 3.3Z"
						class="fill-fg"
					/>
				</svg>
			</Match>
			<Match when={file()}>
				{(src) => <img src={src()} alt="" aria-hidden="true" class={`shrink-0 ${size()}`} />}
			</Match>
		</Switch>
	);
}

import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";

import { Prose, Row, Segmented, Text, Textarea } from "@/kit";

type Mode = "write" | "preview";

type Renderer = {
	renderMarkdown: (text: string) => string;
	copyCodeFrom: (event: MouseEvent) => void;
};

// The renderer lives with chat and brings a Markdown parser and highlighter, so it loads on the
// first preview.
let renderer: Promise<Renderer> | null = null;
function loadRenderer(): Promise<Renderer> {
	renderer ??= import("@/modules/chat/lib/markdown");
	return renderer;
}

/**
 * A Markdown text box with a preview, for task descriptions. Write is a plain textarea;
 * Preview renders it the way it will read. Cmd/Ctrl+Enter is passed on for "submit".
 */
export function MarkdownField(props: {
	value: string;
	onInput: (value: string) => void;
	onSubmit?: () => void;
	onBlur?: () => void;
	label: string;
	placeholder?: string;
	rows?: number;
	compact?: boolean;
	preview?: boolean;
	editorRef?: (el: HTMLTextAreaElement) => void;
}): JSX.Element {
	const [localMode, setMode] = createSignal<Mode>("write");
	const mode = () =>
		props.preview === undefined ? localMode() : props.preview ? "preview" : "write";
	const [html, setHtml] = createSignal("");
	const [fault, setFault] = createSignal(false);
	let copy: ((event: MouseEvent) => void) | undefined;
	createEffect(
		() => (mode() === "preview" ? props.value : null),
		(value) => {
			if (value === null) return;
			let active = true;
			setFault(false);
			void loadRenderer()
				.then((markdown) => {
					if (!active) return;
					copy = markdown.copyCodeFrom;
					setHtml(markdown.renderMarkdown(value));
				})
				.catch(() => {
					if (active) setFault(true);
				});
			return () => {
				active = false;
			};
		},
	);
	return (
		<div class="board-markdown-field flex flex-col gap-2">
			<Show when={!props.compact}>
				<Row gap={2} justify="between">
					<Text as="span" tone="strong" weight="medium">
						{props.label}
					</Text>
					<Segmented<Mode>
						label={`${props.label} view`}
						options={[
							{ value: "write", label: "Write" },
							{ value: "preview", label: "Preview" },
						]}
						value={mode()}
						onChange={setMode}
					/>
				</Row>
			</Show>
			<Show
				when={mode() === "write"}
				fallback={
					<Show
						when={props.value.trim()}
						fallback={
							<Text tone="faint" class="min-h-24 px-1 py-2">
								Nothing to preview.
							</Text>
						}
					>
						<Show
							when={!fault()}
							fallback={
								<Text tone="faint">Could not render the preview. The draft is unchanged.</Text>
							}
						>
							<Prose framed html={html()} onClick={(event) => copy?.(event)} />
						</Show>
					</Show>
				}
			>
				<Textarea
					ref={(el) => props.editorRef?.(el)}
					value={props.value}
					aria-label={props.label}
					placeholder={props.placeholder ?? "Add details in Markdown…"}
					rows={props.rows ?? 5}
					onInput={(event) => props.onInput(event.currentTarget.value)}
					onBlur={() => props.onBlur?.()}
					onKeyDown={(event) => {
						if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
							event.preventDefault();
							props.onSubmit?.();
						}
					}}
				/>
			</Show>
		</div>
	);
}

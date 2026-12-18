import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { AlertIcon } from "./icons";
import "./screen-state.css";

/** State of one region, not a replacement for the surrounding page, filters, or history. */
export function ScreenState(props: {
	kind: "loading" | "empty" | "error";
	title: string;
	description?: string;
	/** A caller supplies a real, permitted recovery action rather than a decorative control. */
	action?: JSX.Element;
	/** Rows for lists, detail for reading, compact inside a labelled group. */
	variant?: "rows" | "detail" | "compact";
}): JSX.Element {
	return (
		<div class="screen-state" data-kind={props.kind} data-variant={props.variant ?? "rows"}>
			<div class="screen-state-copy" role={props.kind === "error" ? "alert" : "status"}>
				<Show when={props.kind === "error"}>
					<span class="screen-state-warning" aria-hidden="true">
						<AlertIcon />
					</span>
				</Show>
				<div class="min-w-0">
					<p class="screen-state-title">{props.title}</p>
					<Show when={props.description}>
						<p class="screen-state-description">{props.description}</p>
					</Show>
				</div>
			</div>
			<Show when={props.kind === "loading" && props.variant !== "compact"}>
				<div class="screen-state-shape" aria-hidden="true">
					<span />
					<span />
					<span />
				</div>
			</Show>
			<Show when={props.action}>
				<div class="screen-state-action">{props.action}</div>
			</Show>
		</div>
	);
}

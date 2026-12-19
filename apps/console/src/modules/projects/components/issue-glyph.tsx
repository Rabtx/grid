import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import type { WorkflowCategory } from "../types/project.types";
import { StatusIcon } from "./status-icon";

const assets = import.meta.glob<string>("./issue-art/*.svg", {
	eager: true,
	import: "default",
	query: "?url&no-inline",
});
const url = (name: string) => assets["./issue-art/" + name + ".svg"];

export function IssueGlyph(props: {
	name: string;
	phoneName?: string;
	fallback?: JSX.Element;
}): JSX.Element {
	const phone = () => (props.phoneName ? url(props.phoneName) : undefined);
	return (
		<span aria-hidden="true" class={"g2-issue-glyph g2-issue-glyph--" + props.name}>
			<Show when={url(props.name)} fallback={props.fallback}>
				{(src) => <img alt="" src={src()} class={phone() ? "g2-glyph-desktop" : undefined} />}
			</Show>
			<Show when={phone()}>{(src) => <img alt="" src={src()} class="g2-glyph-phone" />}</Show>
		</span>
	);
}
export function IssueStateMark(props: {
	status: string;
	category?: WorkflowCategory;
	responsive?: boolean;
}): JSX.Element {
	const glyph = () =>
		(
			({ backlog: "backlog", ready: "todo", in_progress: "started", done: "done" }) as Record<
				string,
				string
			>
		)[props.status];
	return (
		<Show when={glyph()} fallback={<StatusIcon status={props.status} category={props.category} />}>
			{(name) => (
				<IssueGlyph name={name()} phoneName={props.responsive ? "phone-" + name() : undefined} />
			)}
		</Show>
	);
}

import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import type { WorkflowCategory } from "../types/project.types";
import { StatusIcon } from "./status-icon";

const assets = import.meta.glob<string>("./issue-art/*.svg", {
	eager: true,
	import: "default",
	query: "?url&no-inline",
});
export function IssueGlyph(props: { name: string }): JSX.Element {
	return (
		<span aria-hidden="true" class={`g2-issue-glyph g2-issue-glyph--${props.name}`}>
			<img alt="" src={assets[`./issue-art/${props.name}.svg`]} />
		</span>
	);
}
export function IssueStateMark(props: {
	status: string;
	category?: WorkflowCategory;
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
			{(name) => <IssueGlyph name={name()} />}
		</Show>
	);
}

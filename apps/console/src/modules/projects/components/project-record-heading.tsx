import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import "./project-record.css";

/** Local project/tool context stays readable inside the workspace, regardless of shell layout. */
export function ProjectRecordHeading(props: {
	title: string;
	context?: JSX.Element;
	description?: JSX.Element;
	actions?: JSX.Element;
}): JSX.Element {
	return (
		<header class="project-record-heading">
			<div class="project-record-heading-copy">
				<Show when={props.context}>
					<div class="project-record-context">{props.context}</div>
				</Show>
				<h1>{props.title}</h1>
				<Show when={props.description}>
					<p class="project-record-description">{props.description}</p>
				</Show>
			</div>
			<Show when={props.actions}>
				<div class="project-record-actions">{props.actions}</div>
			</Show>
		</header>
	);
}

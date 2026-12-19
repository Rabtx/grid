import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { useLocation } from "@solidjs/router";
import { workspaceHref } from "@/lib/active-workspace";

import "./project-record.css";

/** Local project/tool context stays readable inside the workspace, regardless of shell layout. */
export function ProjectRecordHeading(props: {
	title: string;
	project?: string;
	context?: JSX.Element;
	description?: JSX.Element;
	actions?: JSX.Element;
}): JSX.Element {
	return (
		<>
			<Show when={props.project}>{(slug) => <ProjectResources project={slug()} />}</Show>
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
		</>
	);
}

const resources = [
	{ route: "files", label: "Files" },
	{ route: "notes", label: "Notes" },
	{ route: "memory", label: "Memory" },
] as const;
/** An already-open resource is a stable link to the same record, including an inner folder. */
export function ProjectResources(props: {
	project: string;
	/** The desktop Documents surface reuses these same links under its approved overflow. */
	popover?: boolean;
	onFollow?: () => void;
}): JSX.Element {
	const loc = useLocation();
	const current = (route: string) => loc.pathname.split("/")[1] === route;
	const href = (route: string) => {
		if (current(route)) return workspaceHref(loc.pathname + loc.search + loc.hash);
		const machine = new URLSearchParams(loc.search).get("machine");
		const query = machine ? "?" + new URLSearchParams({ machine }).toString() : "";
		return workspaceHref("/" + route + "/" + encodeURIComponent(props.project) + query);
	};
	return (
		<nav
			aria-label="Project resources"
			class={props.popover ? "g2-doc-resource-menu" : "project-resource-links"}
		>
			<For each={resources}>
				{(item) => (
					<a
						class="focus-ring"
						href={href(item.route)}
						onClick={props.onFollow}
						aria-current={current(item.route) ? "page" : undefined}
					>
						{props.popover && item.route === "notes" ? "Documents" : item.label}
					</a>
				)}
			</For>
		</nav>
	);
}

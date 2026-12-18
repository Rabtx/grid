import type { JSX } from "@solidjs/web";
import { Loading, Show } from "solid-js";

import { Button } from "@/kit";
import { ScreenState } from "@/kit/screen-state";

import { useWorkspace } from "../context/workspace-context";

/** A cold directory request can fail before any feature owns the page. Retry here without
 * changing the active URL; the requested tool opens as soon as the list is available. */
export function ProjectListNotice(): JSX.Element {
	const workspace = useWorkspace();
	return (
		<Loading fallback={null}>
			<Show when={workspace.projectProblem()}>
				{(problem) => (
					<section
						aria-label="Project list status"
						class="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line px-gutter py-1"
					>
						<ScreenState
							kind="error"
							variant="compact"
							title="Couldn’t load projects"
							description={problem()}
						/>
						<Button variant="secondary" onClick={workspace.refreshProjects}>
							Retry projects
						</Button>
					</section>
				)}
			</Show>
		</Loading>
	);
}

import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show } from "solid-js";

import { ChevronRightIcon } from "./icons";

/**
 * Long settings pages are lists first. This optional in-page index simply jumps to the same
 * group already on screen; it never folds away a control or introduces another route.
 */
export function SettingsJumps(props: { column: () => HTMLElement | undefined }): JSX.Element {
	const [groups, setGroups] = createSignal<HTMLElement[]>([]);
	onSettled(() => {
		const column = props.column();
		if (!column) return;
		const read = () => {
			const nodes = [
				...column.querySelectorAll<HTMLElement>(":scope > section h2, :scope > div > section h2"),
			].filter((node) => !node.closest("dialog") && Boolean(node.textContent?.trim()));
			setGroups((old) =>
				old.length === nodes.length && old.every((node, i) => node === nodes[i]) ? old : nodes,
			);
		};
		read();
		const observer = new MutationObserver(read);
		observer.observe(column, { childList: true, subtree: true });
		return () => observer.disconnect();
	});
	let disclosure: HTMLDetailsElement | undefined;
	const jump = (heading: HTMLElement) => {
		if (disclosure) disclosure.open = false;
		heading.tabIndex = -1;
		heading.focus({ preventScroll: true });
		heading.scrollIntoView({ block: "start" });
	};
	return (
		<Show when={groups().length > 3}>
			<details
				ref={(node) => {
					disclosure = node;
				}}
				class="settings-jumps"
			>
				<summary class="focus-ring">
					<span>Jump to a section</span>
					<ChevronRightIcon aria-hidden="true" />
				</summary>
				<nav aria-label="Sections on this page">
					<For each={groups()}>
						{(heading) => (
							<button type="button" class="focus-ring" onClick={() => jump(heading)}>
								{heading.textContent}
							</button>
						)}
					</For>
				</nav>
			</details>
		</Show>
	);
}

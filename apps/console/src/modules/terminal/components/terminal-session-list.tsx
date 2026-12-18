import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { ChevronRightIcon, type TerminalState } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import type { TerminalInfo } from "../types/terminal.types";
import { detailOf } from "../lib/terminal-look";

/** Human-readable session list. Output remains monospace, not the interactive labels. */
export function TerminalSessionGroup(props: {
	label: string;
	items: readonly TerminalInfo[];
	title: (t: TerminalInfo) => string;
	look: (t: TerminalInfo) => TerminalState;
	ended?: boolean;
}): JSX.Element {
	return (
		<section class="terminal-group" aria-label={props.label}>
			<h2>
				{props.label} <span>{props.items.length}</span>
			</h2>
			<For each={props.items} keyed={(t) => t.id}>
				{(t) => {
					const status = () =>
						props.ended
							? props.look(t()) === "failed"
								? "Failed"
								: "Ended"
							: props.look(t()) === "serving"
								? "Serving"
								: props.look(t()) === "running"
									? "Running"
									: "At prompt";
					return (
						<a
							class="terminal-session focus-ring"
							href={workspaceHref(`/terminal/${encodeURIComponent(t().id)}`)}
							aria-label={`${props.title(t())}, ${status()}, ${detailOf(t())}`}
						>
							<div class="terminal-session-title">
								<span>{props.title(t())}</span>
								<ChevronRightIcon size="sm" />
							</div>
							<p class="terminal-session-context">
								<span data-terminal-status={props.look(t())}>{status()}</span>
								<span aria-hidden="true">·</span>
								<span>{detailOf(t())}</span>
							</p>
							<div class="terminal-session-output" aria-label="Recent output">
								<Show
									when={t().status?.preview?.length}
									fallback={<span>Nothing printed yet</span>}
								>
									<For each={t().status?.preview}>{(line) => <span>{line}</span>}</For>
								</Show>
							</div>
						</a>
					);
				}}
			</For>
		</section>
	);
}

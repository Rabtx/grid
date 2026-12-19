import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { workspaceHref } from "@/lib/active-workspace";
import { ShellSlot, ThreadActionsButton } from "@/modules/shell";

import type { ChatSession } from "../types/chat.types";
import { projectThreadsPath } from "./phone-thread-list";
import { ThreadGlyph } from "./thread-glyph";

export function PhoneThreadHeader(props: {
	project: string | null;
	session: ChatSession | null;
	tools: (afterClose: (action: () => void) => void) => JSX.Element;
}): JSX.Element {
	return (
		<>
			<ShellSlot name="leading">
				<a
					class="grid2-phone-thread-round focus-ring"
					href={workspaceHref(projectThreadsPath(props.project))}
					aria-label="Back to project threads"
				>
					<span class="grid2-phone-layered-glyph">
						<ThreadGlyph name="phone-back" class="grid2-phone-back-layer" />
						<ThreadGlyph name="phone-back-capture" />
					</span>
				</a>
			</ShellSlot>
			<ShellSlot name="heading">
				<h1 class="grid2-phone-conversation-title" title={props.session?.title || "Thread"}>
					{props.session?.title || "Thread"}
				</h1>
			</ShellSlot>
			<ShellSlot name="trailing">
				<Show when={props.session}>
					{(session) => (
						<ThreadActionsButton
							session={session()}
							class="grid2-phone-thread-round focus-ring"
							icon={
								<span class="grid2-phone-layered-glyph">
									<ThreadGlyph name="phone-more" class="grid2-phone-more-layer" />
									<ThreadGlyph name="phone-more-capture" />
								</span>
							}
							tools={props.tools}
						/>
					)}
				</Show>
			</ShellSlot>
		</>
	);
}

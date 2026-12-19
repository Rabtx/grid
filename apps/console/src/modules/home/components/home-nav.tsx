import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { NavLink, Segmented, StatusDot } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";
import { ShellSlot, useShell } from "@/modules/shell";

/**
 * Today and Pulse: local view links on desktop and the familiar switch above the page on phones.
 */
export function HomeNav(props: {
	current: "today" | "pulse";
	recent?: boolean;
	today?: string;
	waiting?: boolean;
	pulse?: string;
}): JSX.Element {
	const shell = useShell();
	const navigate = useNavigate();
	return (
		<>
			<Show
				when={shell.desktop()}
				fallback={
					<ShellSlot name="panel">
						<NavLink
							href={workspaceHref("/home/today")}
							current={props.current === "today"}
							icon={
								<Show when={props.waiting} fallback={<StatusDot status="offline" size="sm" />}>
									<StatusDot status="unread" size="sm" />
								</Show>
							}
							label="Today"
							detail={props.today}
						/>
						<NavLink
							href={workspaceHref("/home/pulse")}
							current={props.current === "pulse"}
							icon={<StatusDot status="online" size="sm" />}
							label="Pulse"
							detail={props.pulse ?? "The company at a glance"}
						/>
					</ShellSlot>
				}
			>
				<ShellSlot name="tabs">
					<nav class="desk-home-tabs" aria-label="Home views">
						<a
							href={workspaceHref("/home")}
							class="focus-ring"
							aria-current={props.current === "today" && !props.recent ? "page" : undefined}
						>
							Today
						</a>
						<a
							href={workspaceHref("/home?view=recent")}
							class="focus-ring"
							aria-current={props.recent ? "page" : undefined}
						>
							Recent
						</a>
						<a
							href={workspaceHref("/home/pulse")}
							class="focus-ring"
							aria-current={props.current === "pulse" ? "page" : undefined}
						>
							Pulse
						</a>
					</nav>
				</ShellSlot>
			</Show>
			<Show when={!shell.desktop()}>
				<ShellSlot name="heading">
					<div class="phone-home-switch phone-pill bg-fill-strong [&_fieldset]:phone-pill [&_button]:min-h-11 [&_button]:phone-pill">
						<Segmented<"today" | "pulse">
							label="Home"
							value={props.current}
							onChange={(page) => navigate(page === "pulse" ? "/home/pulse" : "/home/today")}
							options={[
								{ value: "today", label: "Today" },
								{ value: "pulse", label: "Pulse" },
							]}
						/>
					</div>
				</ShellSlot>
			</Show>
		</>
	);
}

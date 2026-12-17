import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, For } from "solid-js";

import { workspaceHref } from "@/lib/active-workspace";
import { useWorkspace } from "@/modules/projects";
import { useTerminalAccess } from "@/modules/workspaces";

import { useShell } from "../context/shell-context";

import { LauncherSymbol, PhoneSymbol } from "./phone-symbols";
import { phoneTools } from "./phone-tools";
import "./phone-shell.css";

/** The permanent landmarks never move behind a preference. */
export const PHONE_LINKS = [
	{ label: "Home", path: "/home", icon: () => <PhoneSymbol name="home" /> },
	{ label: "Team", path: "/team", icon: () => <PhoneSymbol name="team" /> },
	{ label: "More", path: "/home/more", icon: () => <PhoneSymbol name="more" /> },
];

export function phoneSection(path: string): string {
	if (path === "/team" || path.startsWith("/team/")) return "/team";
	if (path === "/home" || path === "/home/pulse" || path === "/chat" || path.startsWith("/chat/"))
		return "/home";
	return "/home/more";
}

export function PhoneDock(): JSX.Element {
	const location = useLocation();
	const shell = useShell();
	const workspace = useWorkspace();
	const terminals = useTerminalAccess();
	// One direct shortcut, even at 320px: additional pins remain in More and the drawer.
	// Derive it from permissions on every workspace switch; never resurrect a restricted tool.
	const shortcut = createMemo(() => {
		const tools = phoneTools(terminals());
		for (const pin of shell.phonePins.items()) {
			const tool = tools.find((view) => view.match === pin);
			if (tool) return tool;
		}
		return undefined;
	});
	const links = createMemo(() => {
		const pin = shortcut();
		return pin
			? [
					PHONE_LINKS[0],
					PHONE_LINKS[1],
					{
						label: pin.label,
						path: pin.href(workspace.currentSlug()),
						icon: () => <LauncherSymbol path={pin.match} fallback={pin.icon} />,
					},
					PHONE_LINKS[2],
				]
			: PHONE_LINKS;
	});
	const current = (path: string): "page" | "location" | undefined => {
		const where = location.pathname;
		if (where === path) return "page";
		const pin = shortcut();
		if (pin && (where === pin.match || where.startsWith(`${pin.match}/`))) {
			return path === pin.href(workspace.currentSlug()) ? "location" : undefined;
		}
		return phoneSection(where) === path ? "location" : undefined;
	};

	return (
		<nav aria-label="Main" class="phone-dock shrink-0 pb-safe">
			<div
				class="phone-dock-row mx-auto flex h-14 items-center justify-around"
				data-has-shortcut={shortcut() ? "" : undefined}
			>
				<For each={links()}>
					{(item) => (
						<a
							href={workspaceHref(item.path)}
							aria-label={item.label}
							title={item.label}
							aria-current={current(item.path)}
							class="phone-dock-link phone-pill focus-ring grid place-items-center transition-colors duration-fast"
						>
							<span class="phone-dock-mark phone-pill grid place-items-center">{item.icon()}</span>
						</a>
					)}
				</For>
			</div>
		</nav>
	);
}

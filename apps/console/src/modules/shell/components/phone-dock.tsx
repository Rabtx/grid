import UserGroupIcon from "@hugeicons/core-free-icons/UserGroupIcon";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { AppsIcon, HomeIcon, Icon } from "@/kit";
import { workspaceHref } from "@/lib/active-workspace";

/** The same destinations and order on the dock and in Navigation. */
export const PHONE_LINKS = [
	{ label: "Home", path: "/home", icon: () => <HomeIcon class="size-6" /> },
	{ label: "Team", path: "/team", icon: () => <Icon icon={UserGroupIcon} class="size-6" /> },
	{ label: "More", path: "/home/more", icon: () => <AppsIcon class="size-6" /> },
];

/** Where the current screen belongs, even when it is deeper than the dock's link. */
export function phoneSection(path: string): string {
	if (path === "/team" || path.startsWith("/team/")) return "/team";
	if (path === "/home" || path === "/home/pulse" || path === "/chat" || path.startsWith("/chat/"))
		return "/home";
	return "/home/more";
}

export function PhoneDock(): JSX.Element {
	const location = useLocation();

	return (
		<nav aria-label="Main" class="phone-dock shrink-0 pb-safe">
			<div class="mx-auto flex h-14 max-w-64 items-center justify-around">
				<For each={PHONE_LINKS}>
					{(item) => (
						<a
							href={workspaceHref(item.path)}
							aria-label={item.label}
							aria-current={
								location.pathname === item.path
									? "page"
									: phoneSection(location.pathname) === item.path
										? "location"
										: undefined
							}
							class="phone-pill focus-ring grid h-11 w-16 place-items-center text-fg-muted transition-colors duration-fast hover:text-fg"
						>
							<span class="phone-pill grid h-10 w-15 place-items-center">{item.icon()}</span>
						</a>
					)}
				</For>
			</div>
		</nav>
	);
}

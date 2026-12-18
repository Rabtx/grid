import { createSignal } from "solid-js";

/**
 * The settings pages, grouped as the settings sidebar and the phone index list them (Figma 24 ·
 * Settings): you, the workspace, and the agents and machines that do the work.
 */
export const SETTINGS_SECTIONS = [
	{
		label: "You",
		pages: [
			{
				href: "/settings/profile",
				label: "Profile",
				description: "How teammates and agents see you",
			},
			{
				href: "/settings/notifications",
				label: "Notifications",
				description: "When and where Grid reaches you",
			},
			{
				href: "/settings/appearance",
				label: "Appearance",
				description: "Light or dark theme, text size and motion",
			},
			{
				href: "/settings/keybindings",
				label: "Keybindings",
				description: "The keys for every command",
			},
		],
	},
	{
		label: "Workspace",
		pages: [
			{
				href: "/settings/general",
				label: "General",
				description: "The workspace's name, defaults and data",
			},
			{
				href: "/settings/members",
				label: "Members",
				description: "Who is in this workspace, their roles and invites",
			},
			{
				href: "/settings/connectors",
				label: "Connectors",
				description: "GitHub and other services",
			},
			{
				href: "/settings/spending",
				label: "Spending",
				description: "What agents cost, and limits on it",
			},
			{
				href: "/settings/worktrees",
				label: "Worktrees",
				description: "Inspect and clean up project branches",
			},
			{
				href: "/settings/diagnostics",
				label: "Diagnostics",
				description: "Runner connections, errors and recent events",
			},
			{
				href: "/settings/audit",
				label: "Audit log",
				description: "What keys, guests, webhooks and automations did",
			},
		],
	},
	{
		label: "Agents",
		pages: [
			{
				href: "/settings/agents",
				label: "Agents & permissions",
				description: "Coding agents and what new threads start with",
			},
			{
				href: "/settings/agent-keys",
				label: "Agent keys",
				description: "Let agents outside Grid start and follow threads",
			},
			{
				href: "/settings/skills",
				label: "Skills",
				description: "Instructions available to every agent",
			},
			{
				href: "/settings/roles",
				label: "Roles",
				description: "What owners, admins, members and viewers can do",
			},
			{
				href: "/settings/machines",
				label: "Machines",
				description: "This machine, Codespaces and other Grids",
			},
		],
	},
] as const;

export type SettingsHref = (typeof SETTINGS_SECTIONS)[number]["pages"][number]["href"];

/** A nested detail (for example GitHub) still belongs to its parent destination. */
export function settingsPageForPath(path: string) {
	const normalized = path.replace(/\/+$/, "");
	for (const section of SETTINGS_SECTIONS) {
		const page = section.pages.find(
			(item) => normalized === item.href || normalized.startsWith(`${item.href}/`),
		);
		if (page) return { section: section.label, page };
	}
	return undefined;
}

/** Both device layouts search the same destinations by page name, purpose and section. */
export function filterSettingsSections(query: string, hideProfileAtRest = false) {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return SETTINGS_SECTIONS.map((section) => ({
		label: section.label,
		pages: section.pages.filter((page) => {
			if (hideProfileAtRest && !terms.length && page.href === "/settings/profile") return false;
			const text = `${section.label} ${page.label} ${page.description}`.toLowerCase();
			return terms.every((term) => text.includes(term));
		}),
	})).filter((section) => section.pages.length > 0);
}

// Where "Back to app" leads: the last screen outside settings, so leaving settings returns there.
const [appPath, setAppPath] = createSignal("/chat");

export const settingsReturn = {
	path: appPath,
	/** The shell records every screen outside settings as it is shown. */
	remember(path: string): void {
		if (!path.startsWith("/settings")) setAppPath(path);
	},
};

import { BotIcon, BrainIcon, LaptopIcon } from "@/kit";

import { type Destination, VIEWS } from "./rail";

// The rail is unchanged. On a phone, the launcher also brings the existing account shortcuts and
// project memory into reach; all destinations still use their existing route and access rules.
const TOOLS: readonly Destination[] = [
	...VIEWS.filter((view) => view.match !== "/home" && view.match !== "/team"),
	{
		label: "Memory",
		match: "/memory",
		icon: () => <BrainIcon />,
		href: (slug) => (slug ? `/memory/${slug}` : "/memory"),
	},
	{ label: "Agents", match: "/agents", icon: () => <BotIcon />, href: () => "/agents" },
	{ label: "Machines", match: "/machines", icon: () => <LaptopIcon />, href: () => "/machines" },
];

const ALIASES: Readonly<Record<string, string>> = {
	"/inbox": "notifications unread approvals attention",
	"/chat": "conversations chat sessions",
	"/board": "projects tasks cards kanban",
	"/files": "code source editor",
	"/notes": "documents writing",
	"/terminal": "console shell command line",
	"/pulls": "github pr review changes",
	"/ship": "build deploy releases",
	"/operate": "operations monitoring logs",
	"/automations": "scheduled jobs routines",
	"/memory": "project decisions conventions facts",
	"/agents": "ai models providers",
	"/machines": "runners environments",
};

/** Find by label or task vocabulary. Never reveal a hidden tool, including through an old pin. */
export function phoneTools(terminals: boolean, query = ""): Destination[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return TOOLS.filter((tool) => {
		if (tool.match === "/terminal" && !terminals) return false;
		const text = `${tool.label.toLowerCase()} ${ALIASES[tool.match] ?? ""}`;
		return words.every((word) => text.includes(word));
	});
}

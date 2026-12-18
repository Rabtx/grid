import { describe, expect, it } from "vitest";

import { filterSettingsSections, settingsPageForPath } from "./pages";

describe("Settings destinations", () => {
	it("uses the same cross-word purpose search in both layouts", () => {
		expect(
			filterSettingsSections("outside    THREADS").flatMap((group) =>
				group.pages.map((p) => p.href),
			),
		).toEqual(["/settings/agent-keys"]);
		expect(filterSettingsSections("absolutely nonexistent")).toEqual([]);
		expect(
			filterSettingsSections("").some((section) =>
				section.pages.some((p) => p.href === "/settings/profile"),
			),
		).toBe(true);
		expect(
			filterSettingsSections("", true).some((section) =>
				section.pages.some((p) => p.href === "/settings/profile"),
			),
		).toBe(false);
	});
	it("keeps nested connector pages in their owning settings category", () => {
		expect(settingsPageForPath("/settings/connectors/github/")?.page.href).toBe(
			"/settings/connectors",
		);
		expect(settingsPageForPath("/settings/connectors-other")).toBeUndefined();
		expect(settingsPageForPath("/settings/roles")?.section).toBe("Agents");
	});
});

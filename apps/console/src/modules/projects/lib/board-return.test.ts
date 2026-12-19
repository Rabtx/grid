import { afterEach, expect, it, vi } from "vitest";

import { desktopBoardHref, rememberDesktopBoard } from "./board-return";

const base = "/studio/board/release";
const viewport = (wide: boolean) =>
	vi.stubGlobal("window", { matchMedia: () => ({ matches: wide }) });
afterEach(() => vi.unstubAllGlobals());

it("restores only the same account and project’s explicit desktop destination", () => {
	viewport(true);
	rememberDesktopBoard(base, "?view=list&owner=me&q=release+notes&lane=todo&other=discard", "maya");
	expect(desktopBoardHref(base, "maya")).toBe(
		base + "?view=list&owner=me&q=release+notes&lane=todo",
	);
	for (const target of [
		base + "?q=manual",
		base + "#anchor",
		base + "/tasks/2",
		"/studio/board/other",
		"/another/board/release",
		"/studio/files/release",
		"/board/release",
	])
		expect(desktopBoardHref(target, "maya")).toBe(target);
	expect(desktopBoardHref(base, "kai")).toBe(base);
	expect(desktopBoardHref(base)).toBe(base);
});

it("keeps an existing lens for an unfiltered task link but clears it on a bare Board visit", () => {
	viewport(true);
	rememberDesktopBoard(base, "?q=target", "dev");
	rememberDesktopBoard(base + "/tasks/2", "", "dev");
	expect(desktopBoardHref(base + "/tasks/2", "dev")).toBe(base + "/tasks/2");
	expect(desktopBoardHref(base, "dev")).toBe(base + "?q=target");
	rememberDesktopBoard(base, "", "dev");
	expect(desktopBoardHref(base, "dev")).toBe(base);
});

it("neither reads nor updates desktop lens state below the desktop breakpoint", () => {
	viewport(true);
	rememberDesktopBoard(base, "?view=list", "phone-test");
	viewport(false);
	expect(desktopBoardHref(base, "phone-test")).toBe(base);
	rememberDesktopBoard(base, "?view=owner", "phone-test");
	viewport(true);
	expect(desktopBoardHref(base, "phone-test")).toBe(base + "?view=list");
});

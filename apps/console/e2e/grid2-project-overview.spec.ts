import { expect, type Page, test } from "@playwright/test";

const thread = {
	id: "review",
	project: "demo",
	provider: "codex",
	title: "Prepare the team review",
	model: null,
	mode: null,
	effort: null,
	cwd: "/sample/demo",
	createdAt: "2026-10-03T12:00:00Z",
	updatedAt: "2026-10-03T12:30:00Z",
};
const card = {
	number: 1,
	key: "TASK-1",
	title: "Restore field focus",
	description: "",
	status: "backlog",
	position: 1,
	owner: null,
	branch: null,
	createdAt: thread.createdAt,
	updatedAt: thread.updatedAt,
};

async function workspace(
	page: Page,
	role: "owner" | "viewer" = "owner",
	projects = [{ slug: "demo", name: "Demo", status: "active" }],
): Promise<void> {
	await page.addInitScript(() => {
		const original = Storage.prototype.getItem;
		Storage.prototype.getItem = function (k) {
			return k.startsWith("grid:feature-tour:") ? "seen" : original.call(this, k);
		};
		localStorage.setItem("grid.sidebar.open", '["demo"]');
		localStorage.setItem("grid.private:w1@studio:grid.mobile.pins", '["/inbox"]');
	});
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "w1", username: "maya", email: "maya@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [{ id: "studio", slug: "studio", name: "Studio", role, isDefault: true }],
		"/api/v1/workspaces/studio/projects": projects,
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/api/v1/workspaces/studio/projects/demo/tasks": [card],
		"/runner/machine": { info: { hostname: "Review machine" } },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/chat/sessions": [thread],
		"/runner/projects/folders": { demo: "/sample/demo" },
		"/runner/fs/folders": {
			path: "/sample",
			parent: "/",
			home: "/home/grid",
			folders: [{ name: "demo", path: "/sample/demo", git: true }],
		},
		"/runner/projects/files/demo": {
			path: "",
			entries: [{ name: "review.md", path: "review.md", kind: "file", size: 64 }],
			git: { branch: "main", changes: [], last: {} },
		},
		"/runner/chat/providers": [],
		"/runner/search": { threads: [], files: [] },
		"/api/v1/workspaces/studio/search": { tasks: [], notes: [] },
	};
	await page.route(/\/(api\/v1|runner)\//, (r) => {
		const pathname = new URL(r.request().url()).pathname;
		if (pathname === "/runner/link") return r.fulfill({ status: 426, body: "" });
		return r.fulfill({
			json:
				pathname === "/runner/health"
					? { ok: true, startedAt: 1 }
					: {
							success: true,
							statusCode: 200,
							data: data[pathname] ?? [],
							...(pathname === "/runner/chat/sessions" ? { total: 1, nextCursor: null } : {}),
						},
		});
	});
}

const project = {
	slug: "demo",
	name: "SchoolOS",
	status: "active",
	createdAt: "2026-12-18T12:00:00Z",
	summary:
		"Make homework uploads reliable when a connection drops.\n\nA second attempt must return the original receipt.",
};
const path = "/studio/home/projects/demo";

async function frame(page: Page, name: string) {
	const dest = process.env.GRID2_PROJECT_CAPTURE;
	if (!dest) return;
	await page.evaluate(() => document.fonts.ready);
	await page.mouse.move(0, 0);
	await page.screenshot({ path: `${dest}/${name}.png`, animations: "disabled" });
}

test("Grid 2 project overview uses the live workspace shell and preserves the linked project across viewport sizes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 936 });
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await workspace(page, "owner", [project]);
	const failures: string[] = [];
	page.on("pageerror", (error) => failures.push(error.message));
	await page.goto("/studio/home");
	await page
		.getByRole("navigation", { name: "Project tools", exact: true })
		.getByRole("link", { name: "Home", exact: true })
		.click();
	await expect(page).toHaveURL(path);
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	await expect(page.getByText("A second attempt must return the original receipt.")).toBeVisible();
	await expect(page.getByText("Milestones are not tracked for this project.")).toBeVisible();
	await expect(
		page
			.getByRole("navigation", { name: "Project views" })
			.getByRole("link", { name: "Overview", exact: true }),
	).toHaveAttribute("aria-current", "page");
	const box = await page.locator("[data-desk-work]").boundingBox();
	expect(box?.x).toBeCloseTo(292, 0);
	expect(box?.y).toBe(8);
	await expect
		.poll(async () =>
			page
				.locator(".grid2-project-identity img")
				.evaluate((image) => (image as HTMLImageElement).naturalWidth),
		)
		.toBe(22);
	await frame(page, "overview-1440");
	await page
		.getByRole("navigation", { name: "Project views" })
		.getByRole("link", { name: "Issues" })
		.focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL("/studio/board/demo");
	await expect(page.getByText(card.title, { exact: true }).first()).toBeVisible();
	await page.goBack();
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	await expect(page).toHaveURL(path);
	await page.setViewportSize({ width: 1024, height: 800 });
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
	await frame(page, "overview-1024");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole("link", { name: "Back to projects" })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Primary navigation" })).toHaveCount(0);
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	await expect(page).toHaveURL(path);
	await page.setViewportSize({ width: 1440, height: 936 });
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	expect(failures).toEqual([]);
});

test("the upper shell keeps the existing project tree, viewer restrictions and retry", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1024, height: 800 });
	await workspace(page, "viewer", [project]);
	let fail = true;
	await page.route("**/api/v1/workspaces/studio/projects", (route) => {
		if (fail)
			return route.fulfill({
				status: 503,
				json: { success: false, statusCode: 503, message: "Fixture offline" },
			});
		return route.fallback();
	});
	await page.goto(path);
	await expect(page.getByText("Could not load project", { exact: true })).toBeVisible();
	fail = false;
	await page.getByRole("button", { name: "Retry", exact: true }).last().click();
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	const nav = page.getByRole("navigation", { name: "Project tools", exact: true });
	await nav.getByRole("button", { name: "Projects", exact: true }).click();
	const tree = page.getByRole("navigation", { name: "Workspace", exact: true });
	await expect(tree.getByRole("link", { name: /Prepare the team review/ })).toBeVisible();
	await expect(
		tree.getByRole("button", { name: "Open a folder as a project", exact: true }),
	).toHaveCount(0);
	await expect(page).toHaveURL(path);
});

test("the established 390px mobile Board still opens its native drawer", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await workspace(page, "owner", [project]);
	await page.goto("/studio/board/demo");
	await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
	await expect(page.getByText(card.title, { exact: true }).first()).toBeVisible();
	await expect(page.locator("[data-desktop-workbench]")).toHaveCount(0);
	await frame(page, "board-390");
	await page.getByRole("button", { name: "Open navigation" }).click();
	await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
});

for (const width of [390, 412]) {
	test(`phone workspace reaches live Projects, Overview, Issues and More at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 848 });
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await workspace(page, "owner", [project]);
		const failures: string[] = [];
		page.on("pageerror", (error) => failures.push(error.message));
		await page.goto("/studio/home");
		await expect(page.getByRole("heading", { name: /, maya/ })).toBeVisible();
		await expect(page.getByRole("link", { name: "All threads" })).toHaveAttribute(
			"href",
			"/studio/chat/demo?view=threads",
		);
		await expect(page.getByRole("link", { name: /Prepare the team review/ })).toHaveAttribute(
			"href",
			"/studio/chat/demo/review",
		);
		await expect(page.getByRole("link", { name: "Ask Grid" })).toHaveAttribute(
			"href",
			"/studio/chat/demo/new?focus=composer",
		);
		await frame(page, `phone-home-${width}`);
		const launcher = page.getByRole("button", { name: "Open navigation", exact: true });
		await launcher.press("Enter");
		const navigation = page.getByRole("dialog", { name: "Navigation" });
		await expect(navigation).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(navigation).toBeHidden();
		await expect(launcher).toBeFocused();
		await launcher.click();
		await navigation.getByRole("link", { name: "Projects", exact: true }).click();
		await expect(page).toHaveURL("/studio/home/projects");
		const row = page.getByRole("link", { name: /SchoolOS/ });
		await expect(row.getByText("1 issue", { exact: true })).toBeVisible();
		await frame(page, `phone-projects-${width}`);
		await row.click();
		await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
		await expect(
			page.getByText("A second attempt must return the original receipt."),
		).toBeVisible();
		await frame(page, `phone-overview-${width}`);
		await page.getByRole("link", { name: "Issues", exact: true }).click();
		await expect(page).toHaveURL("/studio/board/demo");
		await expect(page.getByText(card.title, { exact: true }).first()).toBeVisible();
		await page.getByRole("button", { name: "Open navigation", exact: true }).click();
		await expect(navigation.getByRole("link", { name: "Issues", exact: true })).toHaveAttribute(
			"aria-current",
			"page",
		);
		await frame(page, `phone-navigation-${width}`);
		await navigation.getByRole("link", { name: "More", exact: true }).click();
		await expect(page).toHaveURL("/studio/home/more");
		await expect(page.getByRole("heading", { name: "More", exact: true })).toBeVisible();
		await frame(page, `phone-more-${width}`);
		const search = page.getByRole("searchbox", { name: "Search tools" });
		await search.fill("not a tool");
		await expect(page.getByText("No matching tools")).toBeVisible();
		await page.getByRole("button", { name: "Show all tools" }).click();
		await expect(search).toBeFocused();
		await page.getByRole("button", { name: "Close More", exact: true }).click();
		await expect(page).toHaveURL("/studio/board/demo");
		await expect(navigation).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(navigation).toBeHidden();
		await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
		const badAssets = await page
			.locator(".grid-figma-glyph img:visible")
			.evaluateAll((nodes) =>
				nodes
					.filter((node) => !(node as HTMLImageElement).naturalWidth)
					.map((node) => node.getAttribute("src")),
			);
		expect(badAssets).toEqual([]);
		expect(failures).toEqual([]);
	});
}

test("phone project retry and viewer route preserve data and do not reveal edit actions", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await workspace(page, "viewer", [project]);
	let fail = true;
	await page.route("**/api/v1/workspaces/studio/projects", (route) =>
		fail
			? route.fulfill({
					status: 503,
					json: { success: false, statusCode: 503, message: "Fixture offline" },
				})
			: route.fallback(),
	);
	await page.goto("/studio/home/projects");
	await expect(page.getByText("Could not load projects", { exact: true })).toBeVisible();
	fail = false;
	await page.getByRole("button", { name: "Retry", exact: true }).last().click();
	await page.getByRole("link", { name: /SchoolOS/ }).click();
	await expect(page).toHaveURL(path);
	await page.getByRole("button", { name: "Project actions", exact: true }).click();
	await expect(page.getByRole("menuitem", { name: "Copy project link" })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Rename project" })).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	await page.getByRole("link", { name: "Back to projects" }).click();
	await expect(page).toHaveURL("/studio/home/projects");
});

test("320px phone navigation and issue creation retain tap targets at 200% text", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 660 });
	await workspace(page, "owner", [project]);
	await page.goto("/studio/board/demo");
	await page.evaluate(() => document.documentElement.style.setProperty("--ui-scale", "2"));
	const dock = page.getByRole("navigation", { name: "Main", exact: true });
	await expect(dock).toBeVisible();
	for (const control of await dock.getByRole("button").all()) {
		const box = await control.boundingBox();
		expect(box?.width).toBeGreaterThanOrEqual(44);
		expect(box?.height).toBeGreaterThanOrEqual(44);
		expect(box!.x).toBeGreaterThanOrEqual(0);
		expect(box!.x + box!.width).toBeLessThanOrEqual(320);
	}
	await dock.getByRole("button", { name: "Open navigation", exact: true }).click();
	const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
	const close = drawer.getByRole("button", { name: "Close navigation", exact: true });
	await expect(close).toBeVisible();
	const box = await close.boundingBox();
	expect(box!.x + box!.width).toBeLessThanOrEqual(320);
	await close.click();
	await expect(drawer).toBeHidden();
	await dock.getByRole("button", { name: "Create issue", exact: true }).click();
	const create = page.getByRole("dialog", { name: /^New (task|issue)/i });
	await expect(create).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(create).toBeHidden();
	await expect(page).toHaveURL("/studio/board/demo");
});

test("desktop Projects opens a real scoped directory, filters it and keeps project tools", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1363, height: 936 });
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await workspace(page, "owner", [project, { ...project, slug: "other", name: "Other project" }]);
	const failures: string[] = [];
	page.on("pageerror", (error) => failures.push(error.message));
	await page.goto("/studio/home");
	const entry = page
		.getByRole("navigation", { name: "Destinations", exact: true })
		.getByRole("link", { name: "Projects", exact: true });
	await entry.focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL("/studio/home/projects");
	await expect(entry).toHaveAttribute("aria-current", "page");
	const table = page.getByRole("table", { name: "All projects", exact: true });
	const row = table.getByRole("row", { name: /SchoolOS/ });
	await expect(row.getByRole("link", { name: "1 issue in SchoolOS" })).toHaveAttribute(
		"href",
		"/studio/board/demo",
	);
	await expect(table.getByRole("row", { name: /Other project/ })).toBeVisible();
	await expect(table.getByRole("columnheader", { name: "Health", exact: true })).toBeVisible();
	await expect(row.getByTitle("Health is not tracked for this project")).toHaveText("—");
	await expect(page.getByText("On track", { exact: true })).toHaveCount(0);
	await expect
		.poll(async () =>
			page
				.locator(".desktop-project-glyph img:visible")
				.evaluateAll((glyphs) =>
					glyphs.every(
						(glyph) =>
							(glyph as HTMLImageElement).naturalWidth > 0 &&
							glyph.getBoundingClientRect().width > 0,
					),
				),
		)
		.toBe(true);
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await frame(page, "desktop-projects-1363");
	await page.getByRole("button", { name: "Filter projects", exact: true }).click();
	const filter = page.getByRole("searchbox", { name: "Filter projects", exact: true });
	await expect(filter).toBeFocused();
	await filter.fill("not here");
	await expect(page.getByText("No matching projects", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Clear search", exact: true }).click();
	await expect(row).toBeVisible();
	await row.getByRole("link", { name: "SchoolOS", exact: true }).click();
	await expect(page).toHaveURL(path);
	await expect(page.getByRole("heading", { name: "SchoolOS", exact: true })).toBeVisible();
	await page.goBack();
	await expect(table).toBeVisible();
	await page.getByRole("button", { name: "New project", exact: true }).last().click();
	const chooser = page.getByRole("dialog", { name: "Choose the project's folder", exact: true });
	await expect(chooser.getByRole("button", { name: "Use /sample", exact: true })).toBeEnabled();
	await page.keyboard.press("Escape");
	await expect(chooser).toBeHidden();
	await expect(page.locator("dialog:modal")).toHaveCount(0);
	await page
		.getByRole("navigation", { name: "Project tools", exact: true })
		.getByRole("button", { name: "Projects", exact: true })
		.click();
	await expect(page.getByRole("navigation", { name: "Workspace", exact: true })).toBeVisible();
	await expect(page).toHaveURL("/studio/home/projects");
	await page.setViewportSize({ width: 1024, height: 800 });
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
	expect(failures).toEqual([]);
});

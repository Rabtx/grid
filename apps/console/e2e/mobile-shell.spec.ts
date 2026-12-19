import { expect, type Page, test } from "@playwright/test";

/** A phone in its own workspace; no dependency on console.spec's one-use setup link. */
test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 806 } });

async function workspaceFixture(
	page: Page,
	projects = [{ slug: "demo", name: "Demo", status: "active" }],
): Promise<void> {
	await page.addInitScript(() => {
		const read = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : read.call(this, key);
		};
	});
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "owner", username: "maya", email: "maya@example.com" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "first", slug: "studio", name: "Studio", role: "owner", isDefault: true },
			{ id: "second", slug: "other", name: "Other studio", role: "viewer" },
		],
		"/api/v1/workspaces/studio/projects": projects,
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 2 },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/chat/providers": [
			{ id: "claude", name: "Claude Code", available: true, models: [], modes: [] },
		],
		"/runner/chat/crews/thread": null,
		"/runner/chat/sessions": [
			{
				id: "thread",
				provider: "claude",
				cwd: "/projects/demo",
				createdAt: new Date().toISOString(),
				title: "Refresh the invitation flow",
				project: "demo",
				updatedAt: new Date().toISOString(),
			},
		],
	};
	await page.route(/\/(api\/v1|runner)\//, (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/runner/link") return route.fulfill({ status: 426, body: "" });
		return route.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: Date.now() }
					: { success: true, statusCode: 200, data: path in data ? data[path] : [] },
		});
	});
}

test("mobile navigation, scoped pins, recent threads and the keyboard share one shell", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await workspaceFixture(page);
	const dock = page.getByRole("navigation", { name: "Main" });
	await page.goto("/studio/home/more");
	await expect(dock.getByRole("link")).toHaveCount(3);
	await expect(dock.getByRole("link", { name: "More" })).toHaveAttribute("aria-current", "page");
	await expect(page.getByRole("link", { name: "Inbox, 2 unread" })).toHaveAttribute(
		"href",
		"/studio/inbox",
	);
	const search = page.getByRole("searchbox");
	await search.fill("xyz");
	await expect(page.getByText("No matching tools", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Show all tools" }).tap();
	await expect(search).toBeFocused();
	await expect(page.getByRole("button", { name: "Board" })).toBeVisible();
	await search.fill("xyz");
	await page.getByRole("button", { name: "Clear search" }).tap();
	await search.fill("term");
	await expect(page.getByRole("button", { name: "Terminal" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Board" })).toHaveCount(0);
	await search.fill("kanban tasks");
	await expect(page.getByRole("button", { name: "Board" })).toBeVisible();
	await search.fill("decisions");
	await expect(page.getByRole("button", { name: "Memory" })).toBeVisible();
	await search.clear();
	await search.blur();

	// Pinning must not require a long press or rely on the current project's data.
	await page.getByRole("button", { name: "Edit pinned tools" }).press("Enter");
	await page.getByRole("button", { name: "Notes" }).press("Space");
	await page.getByRole("button", { name: "Done pinning" }).press("Enter");
	await page.reload();
	await expect(
		page.getByRole("region", { name: "More" }).getByRole("button").first(),
	).toHaveAccessibleName("Notes pinned");

	await expect(page.getByRole("heading", { name: "Pinned", exact: true })).toBeVisible();
	// Special-case only a single pin: a compact shortcut row, not a half-empty pair of tiles.
	const one = await page.getByRole("button", { name: "Notes pinned", exact: true }).boundingBox();
	const normal = await page.getByRole("button", { name: "Board", exact: true }).boundingBox();
	if (!one || !normal) throw Error("Missing launcher tile");
	expect(one.width).toBeGreaterThan(normal.width * 1.9);
	expect(one.height).toBeGreaterThanOrEqual(44);
	expect(one.height).toBeLessThan(normal.height);
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const saved = page
		.getByRole("navigation", { name: "Pinned tools" })
		.getByRole("link", { name: "Notes" });
	await expect(saved).toHaveAttribute("href", "/studio/notes/demo");
	await saved.tap();
	await expect(page).toHaveURL(/studio\/notes\/demo$/);
	await dock.getByRole("link", { name: "More" }).tap();

	// A real long press reorders the tiles before Android dispatches a compatibility click.
	// Releasing over the new first tile must not open Inbox.
	const tile = page.getByRole("button", { name: "Notes pinned" });
	const box = await tile.boundingBox();
	if (!box) throw new Error("Missing pinned tool");
	const touch = await page.context().newCDPSession(page);
	await touch.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
	});
	await page.waitForTimeout(650);
	await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await touch.detach();
	await expect(page.getByRole("button", { name: "Notes", exact: true })).toBeVisible();
	await expect(page).toHaveURL(/studio\/home\/more$/);
	await page.getByRole("button", { name: /Inbox/ }).tap();
	await expect(page).toHaveURL(/studio\/inbox$/);
	await dock.getByRole("link", { name: "More" }).tap();
	await expect(search).toBeVisible();

	for (const width of [320, 375, 390, 768]) {
		await page.setViewportSize({ width, height: width === 320 ? 568 : 806 });
		await expect(dock).toBeVisible();
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
		).toBe(true);
	}
	await page.setViewportSize({ width: 390, height: 806 });
	const open = page.getByRole("button", { name: "Open navigation" });
	await open.tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await expect(
		drawer.getByRole("navigation", { name: "Destinations" }).getByRole("link", { name: "More" }),
	).toHaveAttribute("aria-current", "page");
	await expect(drawer.getByRole("link", { name: "Refresh the invitation flow" })).toHaveAttribute(
		"href",
		"/studio/chat/demo/thread",
	);
	await drawer.getByRole("link", { name: "More" }).tap();
	await expect(drawer).toBeHidden();
	await open.tap();
	await drawer.getByRole("button", { name: "Projects", exact: true }).tap();
	await expect(drawer.getByRole("button", { name: "Open a folder as a project" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(drawer).toBeHidden();
	await open.tap();
	await drawer.getByRole("link", { name: "New thread" }).tap();
	await expect(page).toHaveURL(/\/studio\/chat\/demo$/);
	const message = page.getByRole("textbox", { name: "Message" });
	await expect(message).toBeEnabled();
	const add = page.getByRole("button", { name: "Add or attach" });
	await add.focus();
	await expect(dock).toBeVisible();
	await add.tap();
	await expect(page.getByText("Photos", { exact: true })).toBeVisible();
	await page.keyboard.press("Escape");
	await message.tap();
	await page.setViewportSize({ width: 390, height: 446 });
	await expect(dock).toBeHidden();
	await expect(page.getByRole("button", { name: "Agent and model" })).toBeVisible();
	await message.fill("Try a short draft");
	await expect(page.getByRole("button", { name: "Send", exact: true })).toBeInViewport();
	// Android Back can dismiss the software keyboard without blurring the textarea.
	await page.setViewportSize({ width: 390, height: 806 });
	await expect(message).toBeFocused();
	await expect(dock).toBeVisible();
	await page.goto("/other/home/more");
	await expect(page.getByRole("button", { name: "Notes", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Terminal" })).toHaveCount(0);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(dock).toBeHidden();
	const desktop = page.getByRole("navigation", { name: "Destinations", exact: true });
	await expect(desktop).toBeVisible();
	await desktop.getByRole("button", { name: "Projects", exact: true }).click();
	await expect(page.getByRole("navigation", { name: "Workspace", exact: true })).toBeVisible();
	expect(errors).toEqual([]);
});

test("choosing a tool in an empty workspace does not silently open Board", async ({ page }) => {
	await workspaceFixture(page, []);
	for (const [label, path] of [
		["Files", "files"],
		["Notes", "notes"],
		["Pull requests", "pulls"],
		["Ship", "ship"],
		["Operate", "operate"],
		["Memory", "memory"],
	]) {
		await page.goto("/studio/home/more");
		await page.getByRole("button", { name: label, exact: true }).tap();
		await expect(page).toHaveURL(new RegExp(`/studio/${path}$`));
		await expect(page.getByRole("button", { name: "Add project", exact: true })).toBeVisible();
	}
});

test("narrow thread headers show the start of a long title beside the full action group", async ({
	page,
}) => {
	await workspaceFixture(page);
	const title = "Refresh the invitation flow";
	await page.routeWebSocket(/\/runner\/link$/, (socket) => {
		socket.onMessage((message) => {
			if (typeof message !== "string") return;
			const frame = JSON.parse(message);
			if (frame.t === "hello") socket.send(JSON.stringify({ t: "welcome" }));
			if (frame.t === "open" && frame.kind === "chat") {
				socket.send(
					JSON.stringify({
						t: "ready",
						ch: frame.ch,
						running: false,
						history: [],
						session: {
							id: "thread",
							project: "demo",
							provider: "claude",
							title,
							cwd: "/projects/demo",
							createdAt: new Date().toISOString(),
							updatedAt: new Date().toISOString(),
						},
					}),
				);
			}
		});
	});
	await page.goto("/studio/chat/demo/thread");
	const open = page.getByRole("button", { name: "Open tabs" });
	await expect(open).toHaveText(title);
	for (const width of [320, 375, 430]) {
		await page.setViewportSize({ width, height: 740 });
		expect(
			await open.evaluate((button) => {
				const row = button.closest("header")!;
				const scroller = button.closest(".overflow-x-auto")!;
				const label = button.querySelector(".truncate")!;
				const box = label.getBoundingClientRect();
				const viewport = scroller.getBoundingClientRect();
				const contentStart = document.createRange();
				const word = label.querySelector("span")?.firstChild ?? label.firstChild;
				if (!word || word.nodeType !== Node.TEXT_NODE) return false;
				contentStart.setStart(word, 0);
				contentStart.setEnd(word, 2);
				const first = contentStart.getBoundingClientRect();
				return (
					first.left >= viewport.left - 1 &&
					first.right <= viewport.right + 1 &&
					box.width > 0 &&
					row.scrollWidth <= window.innerWidth
				);
			}),
		).toBe(true);
		if (width === 320)
			await test.info().attach("narrow-thread-title.png", {
				body: await page.screenshot({ animations: "disabled" }),
				contentType: "image/png",
			});
	}
	await open.tap();
	await expect(page.getByRole("menuitem", { name: title })).toBeVisible();
});

test("the first permitted pin gets one dock shortcut without hiding tools or changing project", async ({
	page,
}) => {
	await workspaceFixture(page, [
		{ slug: "demo", name: "Demo", status: "active" },
		{ slug: "research", name: "Research", status: "active" },
	]);
	await page.goto("/studio/home/more");
	const dock = page.getByRole("navigation", { name: "Main" });
	const launcher = page.getByRole("region", { name: "More", exact: true });
	await page.getByRole("button", { name: "Edit pinned tools" }).press("Enter");
	// Use a different order from the canonical tool catalogue; this is the person's order.
	await launcher.getByRole("button", { name: "Notes", exact: true }).press("Space");
	await launcher.getByRole("button", { name: "Board", exact: true }).press("Space");
	await page.getByRole("button", { name: "Done pinning" }).press("Enter");
	await page.reload();
	await expect(dock.getByRole("link")).toHaveCount(4);
	await expect(dock.getByRole("link", { name: "Notes", exact: true })).toHaveAttribute(
		"href",
		"/studio/notes/demo",
	);
	await expect(launcher.getByRole("button").first()).toHaveAccessibleName("Notes pinned");
	await page.goto("/studio/board/research");
	await expect(dock.getByRole("link", { name: "Notes", exact: true })).toHaveAttribute(
		"href",
		"/studio/notes/research",
	);
	await dock.getByRole("link", { name: "Notes", exact: true }).tap();
	await expect(page).toHaveURL(/\/studio\/notes\/research$/);
	await expect(dock.locator("[aria-current]")).toHaveCount(1);
	await expect(dock.getByRole("link", { name: "Notes", exact: true })).toHaveAttribute(
		"aria-current",
		"page",
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole("navigation", { name: "Destinations" })).toBeVisible();
	await expect(dock).toBeHidden();
	await expect(page).toHaveURL(/\/studio\/notes\/research$/);
	await page.setViewportSize({ width: 320, height: 568 });
	await dock.getByRole("link", { name: "More" }).tap();
	await expect(dock.getByRole("link")).toHaveCount(4);
	for (const link of await dock.getByRole("link").all()) {
		const rect = await link.boundingBox();
		expect(rect?.width).toBeGreaterThanOrEqual(44);
		expect(rect?.height).toBeGreaterThanOrEqual(44);
	}
	await page.getByRole("button", { name: "Edit pinned tools" }).press("Enter");
	await launcher.getByRole("button", { name: "Notes", exact: true }).press("Space");
	await page.getByRole("button", { name: "Done pinning" }).press("Enter");
	await expect(dock.getByRole("link", { name: "Board", exact: true })).toHaveAttribute(
		"href",
		"/studio/board/research",
	);
	await expect(launcher.getByRole("button", { name: "Notes", exact: true })).toBeVisible();
	await page.goto("/other/home/more");
	await expect(dock.getByRole("link")).toHaveCount(3);
	await expect(launcher.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
});

test("the launcher and active-project drawer keep ink, touch targets, and keyboard focus distinct", async ({
	page,
}) => {
	await workspaceFixture(page);
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto("/studio/home/more");
	const launch = page.getByRole("region", { name: "More", exact: true });
	const menu = page.getByRole("button", { name: "Open navigation" });
	const edit = page.getByRole("button", { name: "Edit pinned tools" });
	const inbox = launch.getByRole("button", { name: /Inbox/ });
	const next = launch.getByRole("button", { name: "Threads", exact: true });
	for (const [width, height] of [
		[320, 568],
		[390, 803],
		[768, 900],
	]) {
		await page.setViewportSize({ width, height });
		await expect(menu).toBeVisible();
		const [circle, first, adjacent, hint] = await Promise.all(
			[menu, inbox, next, edit].map((e) => e.boundingBox()),
		);
		if (!circle || !first || !adjacent || !hint) throw Error("Missing launcher surface");
		expect(circle.width).toBeGreaterThanOrEqual(44);
		expect(circle.height).toBeGreaterThanOrEqual(44);
		expect(Math.abs(first.y - adjacent.y)).toBeLessThan(1);
		expect(Math.abs(first.width - adjacent.width)).toBeLessThan(1);
		expect(adjacent.x - first.x - first.width).toBeGreaterThanOrEqual(12);
		expect(first.height).toBeGreaterThanOrEqual(96);
		expect(Math.abs(hint.x + hint.width / 2 - width / 2)).toBeLessThanOrEqual(2);
	}
	await page.setViewportSize({ width: 390, height: 803 });
	await menu.press("Enter");
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await expect(drawer.getByRole("heading", { name: "Recent threads" })).toBeVisible();
	await expect(drawer.getByText("Demo", { exact: true })).toBeVisible();
	await expect(drawer.getByRole("link", { name: "Refresh the invitation flow" })).toHaveAttribute(
		"href",
		"/studio/chat/demo/thread",
	);
	await page.keyboard.press("Escape");
	await expect(drawer).toBeHidden();
	await expect(menu).toBeFocused();
});

test("drawer project actions and native sheet dismissal work without long press", async ({
	page,
}) => {
	await workspaceFixture(page);
	await page.goto("/studio/home/more");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const nav = page.getByRole("dialog", { name: "Navigation" });
	await expect(nav.getByText("Studio", { exact: true })).toBeVisible();
	await nav.getByRole("button", { name: "Projects", exact: true }).tap();
	const options = nav.getByRole("button", { name: "Demo options", exact: true });
	await expect(options).toBeVisible();
	const rectangle = await options.boundingBox();
	expect(rectangle?.width).toBeGreaterThanOrEqual(44);
	expect(rectangle?.height).toBeGreaterThanOrEqual(44);
	await options.tap();
	await expect(page.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
	await page
		.locator("[popover]:popover-open")
		.getByRole("button", { name: "Close", exact: true })
		.tap();
	await expect(options).toBeFocused();
	await expect(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveCount(0);
});

test("mobile search can be closed by touch and does not navigate away", async ({ page }) => {
	await workspaceFixture(page);
	await page.goto("/studio/home/more");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	await page
		.getByRole("dialog", { name: "Navigation" })
		.getByRole("button", { name: "Search", exact: true })
		.tap();
	const search = page.getByRole("dialog", { name: "Search", exact: true });
	await expect(search.getByRole("searchbox", { name: "Search", exact: true })).toBeVisible();
	await search.getByRole("button", { name: "Close search", exact: true }).tap();
	await expect(search).toBeHidden();
	await expect(page.getByRole("button", { name: "Board", exact: true })).toBeVisible();
});

test("bulk thread management stays mounted over the drawer and cancels without deleting", async ({
	page,
}) => {
	await workspaceFixture(page);
	const deletes: string[] = [];
	page.on("request", (r) => {
		if (r.method() === "DELETE") deletes.push(r.url());
	});
	await page.goto("/studio/home/more");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await drawer.getByRole("button", { name: "Projects", exact: true }).tap();
	await drawer.getByRole("button", { name: "Demo options", exact: true }).tap();
	await page.getByRole("menuitem", { name: /^Delete threads/ }).tap();
	const confirm = page.getByRole("dialog", { name: "Delete threads", exact: true });
	await expect(confirm).toBeVisible();
	await confirm.getByRole("button", { name: "Close", exact: true }).tap();
	await expect(confirm).toBeHidden();
	await expect(drawer.getByRole("button", { name: "Demo options", exact: true })).toBeVisible();
	expect(deletes).toEqual([]);
});

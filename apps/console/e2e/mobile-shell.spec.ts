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
	await page.goto("/studio/home/more");
	await expect(page.getByRole("navigation", { name: "Main", exact: true })).toHaveCount(0);
	const search = page.getByRole("searchbox", { name: "Search tools" });
	await search.fill("xyz");
	await expect(page.getByText("No matching tools", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Show all tools" }).tap();
	await expect(search).toBeFocused();
	await expect(page.getByRole("button", { name: "Issues", exact: true })).toBeVisible();
	await search.fill("xyz");
	await page.getByRole("button", { name: "Clear search", exact: true }).tap();
	await search.fill("term");
	await expect(page.getByRole("button", { name: "Terminal", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Issues", exact: true })).toHaveCount(0);
	await search.fill("kanban tasks");
	await expect(page.getByRole("button", { name: "Issues", exact: true })).toBeVisible();
	await search.fill("decisions");
	await expect(page.getByRole("button", { name: "Memory", exact: true })).toBeVisible();
	await search.clear();
	await search.blur();

	await page.getByRole("button", { name: "Edit pinned tools" }).press("Enter");
	await page.getByRole("button", { name: "Documents", exact: true }).press("Space");
	await page.getByRole("button", { name: "Done pinning" }).press("Enter");
	await page.reload();
	const saved = page.getByRole("button", { name: "Documents, pinned", exact: true });
	await expect(saved).toBeVisible();
	expect((await saved.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	await saved.tap();
	await expect(page).toHaveURL("/studio/notes/demo");

	await page.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await expect(drawer.getByRole("link", { name: "Refresh the invitation flow" })).toHaveAttribute(
		"href",
		"/studio/chat/demo/thread",
	);
	await drawer.getByRole("link", { name: "More", exact: true }).tap();

	// A compatibility tap after a hold must not activate the reordered result.
	const box = await saved.boundingBox();
	if (!box) throw new Error("Missing pinned tool");
	const touch = await page.context().newCDPSession(page);
	await touch.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
	});
	await page.waitForTimeout(650);
	await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await touch.detach();
	await expect(page.getByRole("button", { name: "Documents", exact: true })).toBeVisible();
	await expect(page).toHaveURL("/studio/home/more");

	for (const width of [320, 375, 390, 768]) {
		await page.setViewportSize({ width, height: width === 320 ? 568 : 806 });
		await expect(search).toBeVisible();
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
		).toBe(true);
	}
	await page.setViewportSize({ width: 390, height: 806 });
	await page.getByRole("button", { name: "Close More", exact: true }).tap();
	await expect(page).toHaveURL("/studio/notes/demo");
	await expect(drawer).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(drawer).toBeHidden();

	await page.goto("/studio/home");
	await expect(page.getByRole("link", { name: "Ask Grid", exact: true })).toHaveAttribute(
		"href",
		"/studio/chat/demo/new?focus=composer",
	);
	await page.getByRole("link", { name: "Ask Grid", exact: true }).tap();
	await expect(page).toHaveURL("/studio/chat/demo/new?focus=composer");
	const message = page.getByRole("textbox", { name: "Message" });
	await expect(message).toBeEnabled();
	await message.tap();
	await page.setViewportSize({ width: 390, height: 446 });
	await message.fill("Try a short draft");
	await expect(page.getByRole("button", { name: "Send", exact: true })).toBeInViewport();
	// Android Back can dismiss the software keyboard without blurring the textarea.
	await page.setViewportSize({ width: 390, height: 806 });
	await expect(message).toBeFocused();
	await expect(message).toHaveValue("Try a short draft");
	await page.goto("/other/home/more");
	await expect(page.getByRole("button", { name: "Documents", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole("navigation", { name: "Destinations", exact: true })).toBeVisible();
	expect(errors).toEqual([]);
});

test("choosing a tool in an empty workspace does not silently open Board", async ({ page }) => {
	await workspaceFixture(page, []);
	for (const [label, path] of [
		["Files", "files"],
		["Documents", "notes"],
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
	const heading = page.getByRole("heading", { name: title, exact: true });
	await expect(heading).toBeVisible();
	const options = page.getByRole("button", { name: "Thread options", exact: true });
	await expect(page.getByRole("link", { name: "Back to project threads" })).toHaveAttribute(
		"href",
		"/studio/chat/demo?view=threads",
	);
	for (const width of [320, 375, 430]) {
		await page.setViewportSize({ width, height: 740 });
		await expect(options).toBeVisible();
		expect(
			await heading.evaluate((label) => {
				const row = label.closest("header")!;
				const box = label.getBoundingClientRect();
				const word = label.firstChild;
				if (!word || word.nodeType !== Node.TEXT_NODE) return false;
				const contentStart = document.createRange();
				contentStart.setStart(word, 0);
				contentStart.setEnd(word, 2);
				const first = contentStart.getBoundingClientRect();
				return (
					first.left >= box.left - 1 &&
					first.right <= box.right + 1 &&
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
	await options.tap();
	await expect(page.getByRole("button", { name: "Thread details", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: /Context/ })).toBeVisible();
	await expect(page.getByRole("link", { name: "New thread", exact: true })).toBeVisible();
});

test("pinned tools remain ordered, scoped to the account and workspace, and reachable by touch", async ({
	page,
}) => {
	await workspaceFixture(page, [
		{ slug: "demo", name: "Demo", status: "active" },
		{ slug: "research", name: "Research", status: "active" },
	]);
	await page.goto("/studio/home/more");
	const launcher = page.getByRole("region", { name: "More tools", exact: true });
	await page.getByRole("button", { name: "Edit pinned tools" }).press("Enter");
	await launcher.getByRole("button", { name: "Documents", exact: true }).press("Space");
	await launcher.getByRole("button", { name: "Issues", exact: true }).press("Space");
	await page.getByRole("button", { name: "Done pinning" }).press("Enter");
	await page.reload();
	const pins = launcher.getByRole("button", { name: /, pinned$/ });
	await expect(pins).toHaveCount(2);
	await expect(pins.first()).toHaveAccessibleName("Documents, pinned");
	await page.goto("/studio/board/research");
	const dock = page.getByRole("navigation", { name: "Main", exact: true });
	await expect(dock.getByRole("button", { name: "Issues", exact: true })).toHaveAttribute(
		"aria-current",
		"page",
	);
	await dock.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await expect(drawer.getByRole("link", { name: "Documents", exact: true })).toHaveAttribute(
		"href",
		"/studio/notes/research",
	);
	await drawer.getByRole("link", { name: "More", exact: true }).tap();
	await expect(pins.first()).toHaveAccessibleName("Documents, pinned");
	await pins.first().tap();
	await expect(page).toHaveURL("/studio/notes/research");
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole("navigation", { name: "Destinations", exact: true })).toBeVisible();
	await expect(page).toHaveURL("/studio/notes/research");
	await page.setViewportSize({ width: 320, height: 568 });
	await page.getByRole("button", { name: "Open navigation" }).tap();
	await drawer.getByRole("link", { name: "More", exact: true }).tap();
	for (const control of await pins.all()) {
		const rect = await control.boundingBox();
		expect(rect?.width).toBeGreaterThanOrEqual(44);
		expect(rect?.height).toBeGreaterThanOrEqual(44);
	}
	await page.goto("/other/home/more");
	await expect(pins).toHaveCount(0);
	await expect(launcher.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
});

test("the native launcher and drawer keep touch targets and keyboard dismissal usable", async ({
	page,
}) => {
	await workspaceFixture(page);
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto("/studio/home/more");
	const launch = page.getByRole("region", { name: "More tools", exact: true });
	const close = page.getByRole("button", { name: "Close More", exact: true });
	const first = launch.getByRole("button", { name: "Threads", exact: true });
	const next = launch.getByRole("button", { name: "Projects", exact: true });
	for (const [width, height] of [
		[320, 568],
		[390, 803],
		[768, 900],
	]) {
		await page.setViewportSize({ width, height });
		const [circle, a, b] = await Promise.all([close, first, next].map((el) => el.boundingBox()));
		if (!circle || !a || !b) throw new Error("Missing More surface");
		expect(circle.width).toBeGreaterThanOrEqual(44);
		expect(circle.height).toBeGreaterThanOrEqual(44);
		expect(a.x).toEqual(b.x);
		expect(a.y).toBeLessThan(b.y);
		expect(a.height).toBeGreaterThanOrEqual(44);
	}
	await page.setViewportSize({ width: 390, height: 803 });
	await close.tap();
	const menu = page.getByRole("button", { name: "Open navigation" });
	await menu.press("Enter");
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await expect(drawer.getByRole("heading", { name: "Recent thread", exact: true })).toBeVisible();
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
	await page.goto("/studio/home");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const nav = page.getByRole("dialog", { name: "Navigation" });
	await expect(nav.getByRole("button", { name: "Account", exact: true })).toBeVisible();
	await nav.getByRole("button", { name: "Manage projects and threads", exact: true }).tap();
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
	await page.goto("/studio/inbox");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	await page
		.getByRole("dialog", { name: "Navigation" })
		.getByRole("button", { name: "Search workspace", exact: true })
		.tap();
	const search = page.getByRole("dialog", { name: "Search", exact: true });
	await expect(search.getByRole("searchbox", { name: "Search", exact: true })).toBeVisible();
	await search.getByRole("button", { name: "Close search", exact: true }).tap();
	await expect(search).toBeHidden();
	await expect(page).toHaveURL(/studio\/inbox$/);
	await expect(
		page
			.getByRole("navigation", { name: "Main" })
			.getByRole("button", { name: "Issues", exact: true }),
	).toBeVisible();
});

test("phone workspace search filters live results and opens the same issue URL", async ({
	page,
}) => {
	await workspaceFixture(page);
	await page.route("**/runner/search?*", (route) =>
		route.fulfill({ json: { success: true, statusCode: 200, data: { threads: [], files: [] } } }),
	);
	await page.route("**/workspaces/studio/search?*", (route) =>
		route.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					tasks: [
						{
							project: "demo",
							projectName: "Demo",
							number: 12,
							title: "Make uploads retry safe",
							status: "backlog",
						},
					],
					notes: [
						{
							project: "demo",
							projectName: "Demo",
							id: "upload-notes",
							title: "Upload requirements",
						},
					],
				},
			},
		}),
	);
	await page.goto("/studio/inbox");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	await page
		.getByRole("dialog", { name: "Navigation" })
		.getByRole("button", { name: "Search workspace", exact: true })
		.tap();
	const dialog = page.getByRole("dialog", { name: "Search" });
	const query = dialog.getByRole("searchbox", { name: "Search", exact: true });
	await query.fill("upload");
	await expect(dialog.getByRole("button", { name: "Make uploads retry safe" })).toBeVisible();
	const resultTypes = dialog.getByRole("group", { name: "Result type" });
	await resultTypes.getByRole("button", { name: "Documents", exact: true }).tap();
	await expect(dialog.getByRole("button", { name: "Upload requirements" })).toBeVisible();
	await expect(dialog.getByRole("button", { name: "Make uploads retry safe" })).toHaveCount(0);
	await resultTypes.getByRole("button", { name: "Issues", exact: true }).tap();
	await dialog.getByRole("button", { name: "Make uploads retry safe" }).tap();
	await expect(page).toHaveURL(/studio\/board\/demo\/tasks\/12$/);
	await expect(dialog).toBeHidden();
});

test("a Search project result opens its existing Overview on the phone", async ({ page }) => {
	await workspaceFixture(page);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.route("**/runner/search?*", (route) =>
		route.fulfill({ json: { success: true, statusCode: 200, data: { threads: [], files: [] } } }),
	);
	// A malformed companion source must not break a project result from the local workspace.
	await page.route("**/workspaces/studio/search?*", (route) =>
		route.fulfill({ json: { success: true, statusCode: 200, data: [] } }),
	);
	await page.goto("/studio/inbox");
	const dock = page.getByRole("navigation", { name: "Main" });
	await dock.getByRole("button", { name: "Open navigation", exact: true }).tap();
	await page
		.getByRole("dialog", { name: "Navigation" })
		.getByRole("button", { name: "Search workspace", exact: true })
		.tap();
	const dialog = page.getByRole("dialog", { name: "Search" });
	await dialog.getByRole("searchbox", { name: "Search", exact: true }).fill("Demo");
	await dialog
		.getByRole("group", { name: "Result type" })
		.getByRole("button", { name: "Projects", exact: true })
		.tap();
	await expect(dialog.getByText(/Could not search/)).toBeVisible();
	await dialog.getByRole("button", { name: "Demo", exact: true }).tap();
	await expect(page).toHaveURL("/studio/home/projects/demo");
	await expect(dialog).toBeHidden();
	expect(errors).toEqual([]);
});

test("bulk thread management stays mounted over the drawer and cancels without deleting", async ({
	page,
}) => {
	await workspaceFixture(page);
	const deletes: string[] = [];
	page.on("request", (r) => {
		if (r.method() === "DELETE") deletes.push(r.url());
	});
	await page.goto("/studio/home");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await drawer.getByRole("button", { name: "Manage projects and threads", exact: true }).tap();
	await drawer.getByRole("button", { name: "Demo options", exact: true }).tap();
	await page.getByRole("menuitem", { name: /^Delete threads/ }).tap();
	const confirm = page.getByRole("dialog", { name: "Delete threads", exact: true });
	await expect(confirm).toBeVisible();
	await confirm.getByRole("button", { name: "Close", exact: true }).tap();
	await expect(confirm).toBeHidden();
	await expect(drawer.getByRole("button", { name: "Demo options", exact: true })).toBeVisible();
	expect(deletes).toEqual([]);
});

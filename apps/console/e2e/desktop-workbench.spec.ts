import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 830 } });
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
	role: "owner" | "member" | "viewer" = "owner",
	projects = [{ slug: "demo", name: "Demo", status: "active" }],
): Promise<void> {
	await page.addInitScript(() => {
		const original = Storage.prototype.getItem;
		Storage.prototype.getItem = function (k) {
			return k.startsWith("grid:feature-tour:") ? "seen" : original.call(this, k);
		};
		localStorage.setItem("grid.sidebar.open", '["demo"]');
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

test("desktop shows named destinations, keeps the active Board while its project list is open and restores its filters", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/board/demo?owner=me");
	const dest = page.getByRole("navigation", { name: "Destinations" }),
		local = page.getByRole("navigation", { name: "Workspace", exact: true });
	await expect(dest.getByRole("link", { name: "Issues" })).toHaveAttribute("aria-current", "page");
	await expect(page.getByRole("button", { name: "Switch workspace: Studio" })).toBeVisible();
	await expect(local).toHaveCount(0);
	await page.setViewportSize({ width: 1363, height: 936 });
	await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
	await test.info().attach("desktop-issues-rail.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	const options = page.getByRole("button", { name: "Sidebar options" });
	await options.press("Enter");
	await page.getByRole("menuitem", { name: "Show issue views" }).press("Enter");
	await expect(local.getByRole("link", { name: /Assigned to me/ })).toBeVisible();
	await local.getByRole("button", { name: "Projects", exact: true }).click();
	await expect(local.getByRole("link", { name: /Prepare the team review/ })).toBeVisible();
	await expect(page).toHaveURL(/\/board\/demo\?owner=me$/);
	await local.getByRole("button", { name: "Board", exact: true }).click();
	await expect(local.getByRole("link", { name: /Assigned to me/ })).toHaveAttribute(
		"aria-current",
		"page",
	);
	await dest.getByRole("button", { name: "More", exact: true }).click();
	await expect(page.getByRole("menuitem", { name: "Memory" })).toBeVisible();
	await page.getByRole("menuitem", { name: "All tools" }).click();
	await expect(page).toHaveURL(/\/studio\/home\/more$/);
});

test("workspace search/collapse and keyboard close do not lose the selected project or URL", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/board/demo?q=focus");
	const uri = page.url();
	const search = page.getByRole("button", { name: "Search", exact: true }).first();
	await search.click();
	await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog", { name: "Search" })).toHaveCount(0);
	await expect(search).toBeFocused();
	await expect(page).toHaveURL(uri);
	await page.getByRole("button", { name: "Hide panel" }).click();
	await expect(page.getByRole("navigation", { name: "Workspace", exact: true })).toHaveCount(0);
	await page.reload();
	await page.getByRole("button", { name: "Show panel" }).click();
	const local = page.getByRole("navigation", { name: "Workspace", exact: true });
	await expect(local).toHaveCount(0);
	await page.getByRole("button", { name: "Sidebar options" }).click();
	await page.getByRole("menuitem", { name: "Show issue views" }).click();
	await expect(local).toBeVisible();
	await expect(page).toHaveURL(uri);
});

test("a published roadmap opens the original Board card in place and Back restores its Team context", async ({
	page,
}) => {
	await workspace(page);
	const idea = {
		id: "focus-review",
		title: "Improve keyboard navigation",
		summary: "Keep the active field when returning to a task.",
		slug: "demo",
		existing: true,
		author: "human:w1",
		created: card.createdAt,
		steps: [{ kind: "Feature", title: card.title, owner: "human:w1" }],
		reviewers: ["human:w1"],
		votes: { "human:w1": { yes: true, note: "Ready" } },
		state: "published",
		numbers: [card.number],
	};
	await page.route("**/runner/teammates/planning?view=ideas", (r) =>
		r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: { ideas: [idea], profiles: [], autonomous: false },
			},
		}),
	);
	const problems: string[] = [];
	page.on("pageerror", (error) => problems.push(error.message));
	page.on("console", (message) => {
		if (message.type() === "error" && /REACTIVITY_HALTED|Stale read/.test(message.text()))
			problems.push(message.text());
	});
	await page.goto("/studio/team/ideas?idea=focus-review&tab=published");
	const original = page.url();
	const actions = page.getByRole("navigation", { name: "Workspace", exact: true });
	const newTeammate = actions.getByRole("button", { name: "New teammate" });
	const link = page.getByRole("link", { name: "TASK-1", exact: true });
	const title = page
		.getByRole("dialog", { name: "Task 1" })
		.getByRole("textbox", { name: "Task title" });
	await expect(newTeammate).toBeVisible();
	await expect(link).toHaveAttribute("href", "/studio/board/demo/tasks/1");
	await page.evaluate(() => {
		document.documentElement.dataset.roadmapReview = "same-document";
	});
	await link.click();
	await expect(page).toHaveURL(/\/studio\/board\/demo\/tasks\/1$/);
	await expect(title).toHaveValue(card.title);
	await expect(newTeammate).toHaveCount(0);
	await page.goBack();
	await expect(page).toHaveURL(original);
	await expect(page.getByRole("heading", { name: idea.title })).toBeVisible();
	await expect(newTeammate).toBeVisible();
	await link.focus();
	await page.keyboard.press("Enter");
	await expect(title).toHaveValue(card.title);
	await expect(page.locator("html")).toHaveAttribute("data-roadmap-review", "same-document");
	expect(problems).toEqual([]);
});

test("a failed task count does not suppress the desktop project, the actual retry, or its recovered card", async ({
	page,
}) => {
	await workspace(page);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	let failed = true;
	let requests = 0;
	await page.route("**/api/v1/workspaces/studio/projects/demo/tasks", (r) => {
		requests++;
		return failed
			? r.fulfill({
					status: 503,
					json: {
						success: false,
						statusCode: 503,
						message: "The task service is temporarily unavailable.",
					},
				})
			: r.fulfill({ json: { success: true, statusCode: 200, data: [card] } });
	});
	await page.goto("/studio/board/demo");
	await expect(page.getByText("The board could not load", { exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	failed = false;
	await page.getByRole("button", { name: "Try again", exact: true }).click();
	await expect(page.getByText(card.title, { exact: true })).toBeVisible();
	expect(requests).toBeGreaterThan(1);
	await expect(page.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	await expect(page.locator("header").getByText("1 task", { exact: true })).toBeVisible();
	expect(errors).toEqual([]);
});

test("a viewer never regains Terminal through desktop navigation, All tools, or the phone crossover", async ({
	page,
}) => {
	await workspace(page, "viewer");
	await page.goto("/studio/home/more");
	const dest = page.getByRole("navigation", { name: "Destinations" });
	await expect(dest.getByRole("link", { name: "Terminal", exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
	await dest.getByRole("button", { name: "More", exact: true }).click();
	await expect(page.getByRole("menuitem", { name: "Terminal", exact: true })).toHaveCount(0);
	await page.keyboard.press("Escape");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole("button", { name: "Close More", exact: true })).toBeVisible();
	await expect(page.locator("[data-desktop-workbench]")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
	await expect(page).toHaveURL(/\/studio\/home\/more$/);
});

test("desktop → phone → desktop keeps URL and Board query; a remembered floating preference is not overwritten", async ({
	page,
}) => {
	await workspace(page);
	await page.addInitScript(() =>
		localStorage.setItem("grid.appearance", JSON.stringify({ theme: "dark", sidebar: "floating" })),
	);
	await page.goto("/studio/board/demo?q=focus");
	await expect(page.getByRole("navigation", { name: "Destinations" })).toBeVisible();
	const field = page.getByRole("button", { name: "Clear text filter" });
	await expect(field).toHaveText("focus");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
	await expect(field).toHaveText("focus");
	await page.setViewportSize({ width: 1280, height: 830 });
	await expect(page.getByRole("button", { name: "Hide panel" })).toBeVisible();
	await expect(field).toHaveText("focus");
	expect(
		await page.evaluate(() => JSON.parse(localStorage.getItem("grid.appearance") ?? "{}").sidebar),
	).toBe("floating");
});

test("first Escape cancels just the thread edit, then a second Escape closes the mobile drawer without renaming", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await workspace(page);
	let edited = 0;
	page.on("request", (r) => {
		if (r.method() === "PATCH" && r.url().includes("/chat/sessions/review")) edited++;
	});
	await page.goto("/studio/home");
	await page.getByRole("button", { name: "Open navigation" }).click();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await drawer.getByRole("button", { name: "Manage projects and threads", exact: true }).click();
	await drawer.getByRole("button", { name: "Prepare the team review options" }).click();
	await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
	const input = page.getByRole("textbox", { name: "Thread name" });
	await input.fill("Discard this draft rename");
	await input.press("Escape");
	await expect(input).toHaveCount(0);
	await expect(drawer).toBeVisible();
	await expect(drawer.getByRole("link", { name: /Prepare the team review/ })).toBeVisible();
	expect(edited).toBe(0);
	await page.keyboard.press("Escape");
	await expect(drawer).toBeHidden();
});

test("a favorite pinned on mobile is visible in the same desktop workspace without removing its original tool", async ({
	page,
}) => {
	await workspace(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/studio/home/more");
	await page.getByRole("button", { name: "Edit pinned tools" }).click();
	await page.getByRole("button", { name: "Documents", exact: true }).click();
	await page.getByRole("button", { name: "Done pinning" }).click();
	await page.setViewportSize({ width: 1280, height: 830 });
	const pinned = page.getByRole("navigation", { name: "Pinned tools" }),
		dest = page.getByRole("navigation", { name: "Destinations" });
	await expect(pinned.getByRole("link", { name: "Notes", exact: true })).toHaveAttribute(
		"href",
		"/studio/notes/demo",
	);
	await expect(dest.getByRole("link", { name: "Documents", exact: true })).toHaveAttribute(
		"href",
		"/studio/notes/demo",
	);
});

test("the permitted desktop machine indicator tolerates an older runner without metadata", async ({
	page,
}) => {
	await workspace(page);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.route("**/runner/machine", (r) =>
		r.fulfill({ json: { success: true, statusCode: 200, data: {} } }),
	);
	await page.goto("/studio/board/demo");
	await expect(page.getByRole("link", { name: "This machine is online" })).toContainText(
		"This machine",
	);
	await expect(page.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	expect(errors).toEqual([]);
});

test("desktop location is navigation, not a second primary title; Board keeps its accessible fallback", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/home");
	await expect(page.locator("main h1").first()).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Home");
	await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
	await page
		.getByRole("navigation", { name: "Destinations" })
		.getByRole("link", { name: "Issues", exact: true })
		.click();
	await expect(page.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
	await expect(
		page.getByRole("heading", { level: 1, name: /^(Board|Issues)(?:: Demo)?$/ }),
	).toBeAttached();
});

test("empty workspace names the intended tool; members can open a real add dialog and viewers are not offered it", async ({
	page,
}) => {
	await workspace(page, "owner", []);
	await page.goto("/studio/files");
	await expect(page.getByRole("heading", { level: 1, name: "No projects yet" })).toBeVisible();
	await expect(page.getByRole("region", { name: "No projects yet" })).toContainText("Studio");
	await expect(page.getByRole("region", { name: "No projects yet" })).toContainText("Files");
	await page.getByRole("button", { name: "Add project", exact: true }).click();
	await expect(page.getByRole("dialog", { name: "Choose the project's folder" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page).toHaveURL(/\/studio\/files$/);
	await workspace(page, "viewer", []);
	await page.reload();
	await expect(page.getByText(/Ask a workspace member to add a project/)).toBeVisible();
	await expect(page.getByRole("button", { name: "Add project", exact: true })).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Open a folder as a project", exact: true }),
	).toHaveCount(0);
});

test("one unavailable search source leaves working results intact and retries the current query", async ({
	page,
}) => {
	await workspace(page);
	let failed = true;
	const requests: string[] = [];
	await page.route("**/runner/search?*", async (r) => {
		requests.push(new URL(r.request().url()).searchParams.get("q") ?? "");
		if (failed)
			return r.fulfill({
				status: 503,
				json: { success: false, statusCode: 503, message: "Machine is unavailable" },
			});
		return r.fulfill({
			json: { success: true, statusCode: 200, data: { threads: [thread], files: [] } },
		});
	});
	await page.route("**/workspaces/studio/search?*", async (r) =>
		r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					notes: [],
					tasks: [
						{
							project: "demo",
							projectName: "Demo",
							number: 12,
							title: "Keep the review evidence",
							status: "backlog",
						},
					],
				},
			},
		}),
	);
	await page.goto("/studio/board/demo?owner=me");
	const trigger = page
		.getByRole("navigation", { name: "Primary navigation", exact: true })
		.getByRole("button", { name: "Search", exact: true });
	await trigger.click();
	const dialog = page.getByRole("dialog", { name: "Search" });
	await dialog.getByRole("searchbox", { name: "Search" }).fill("review");
	await expect(dialog.getByText("Could not search threads and files.")).toBeVisible();
	await expect(dialog.getByRole("button", { name: /Keep the review evidence/ })).toBeVisible();
	failed = false;
	await dialog.getByText("Retry search", { exact: true }).click();
	await expect(dialog.getByText(thread.title, { exact: true })).toBeVisible();
	expect(requests.filter((q) => q === "review").length).toBeGreaterThan(1);
	await dialog.getByRole("button", { name: "Ask Grid", exact: true }).click();
	await expect(dialog.getByRole("searchbox", { name: "Ask Grid" })).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(trigger).toBeFocused();
	await expect(page).toHaveURL(/owner=me$/);
});

test("a compact laptop still exposes navigation, active project and real task action without horizontal page scrolling", async ({
	page,
}, testInfo) => {
	await page.setViewportSize({ width: 1024, height: 720 });
	await workspace(page, "member");
	const title = "Create from an empty Issues filter";
	const records = [card];
	const writes: unknown[] = [];
	await page.route("**/api/v1/workspaces/studio/projects/demo/tasks", (route) => {
		const request = route.request();
		if (request.method() === "GET")
			return route.fulfill({ json: { success: true, statusCode: 200, data: records } });
		if (request.method() !== "POST") return route.fallback();
		const body = request.postDataJSON();
		writes.push(body);
		const added = { ...card, number: 2, key: "TASK-2", title: body.title, status: body.status };
		records.push(added);
		return route.fulfill({ json: { success: true, statusCode: 201, data: added } });
	});

	await page.goto("/studio/board/demo?owner=me");
	await expect(page.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	await expect(page.getByText("No tasks match these filters")).toBeVisible();
	const create = page.getByRole("button", { name: "New task", exact: true });
	await expect(create).toBeInViewport();
	await expect(page.getByRole("button", { name: "Hide panel" })).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
		true,
	);
	await page.screenshot({ path: testInfo.outputPath("compact-filtered-issues-create.png") });

	await create.click();
	const dialog = page.getByRole("dialog", { name: "New issue in Demo", exact: true });
	await dialog.getByRole("textbox", { name: "Issue title" }).fill(title);
	await dialog.getByRole("button", { name: "Create issue", exact: true }).click();
	await expect(dialog).toBeHidden();
	expect(writes).toEqual([
		{ title, status: "backlog", description: null, ownerKind: null, ownerName: null },
	]);
	await expect(page).toHaveURL(/\/studio\/board\/demo\?owner=me$/);
	await expect(page.getByText("No tasks match these filters")).toBeVisible();
	await page.getByRole("button", { name: "Clear filters", exact: true }).click();
	await expect(page.getByRole("link", { name: `TASK-2 ${title}`, exact: true })).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Add a task to Backlog", exact: true }),
	).toBeInViewport();
	await expect(create).toHaveCount(0);
});

test("a compact laptop viewer can clear an empty Issues filter but cannot open task creation", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1024, height: 720 });
	await workspace(page, "viewer");
	await page.goto("/studio/board/demo?owner=me");
	await expect(page.getByText("No tasks match these filters")).toBeVisible();
	await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
	await page.keyboard.press("c");
	await expect(page.getByRole("dialog", { name: /New issue/ })).toHaveCount(0);
	await page.getByRole("button", { name: "Clear filters", exact: true }).click();
	await expect(page.getByRole("link", { name: /TASK-1 Restore field focus/ })).toBeVisible();
	await expect(page.getByRole("button", { name: /Add a task to/ })).toHaveCount(0);
});

for (const width of [390, 1280]) {
	test(`the project directory can fail and retry in place on a ${width}px window`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 840 });
		await workspace(page);
		const exceptions: string[] = [];
		page.on("pageerror", (e) => exceptions.push(e.message));
		let requests = 0;
		let down = true;
		await page.route("**/api/v1/workspaces/studio/projects", (route) => {
			requests++;
			return down
				? route.fulfill({
						status: 503,
						json: { success: false, statusCode: 503, message: "Project list is unavailable." },
					})
				: route.fallback();
		});
		await page.goto("/studio/files");
		await expect(
			width === 390
				? page.getByRole("button", { name: "Open navigation", exact: true })
				: page.getByRole("navigation", { name: "Destinations", exact: true }),
		).toBeVisible();
		await expect(page.getByText("Couldn’t load projects", { exact: true })).toBeVisible();
		await expect(page.getByRole("heading", { name: "No projects yet" })).toHaveCount(0);
		down = false;
		await page.getByRole("button", { name: "Retry projects" }).click();
		await expect(page).toHaveURL(/\/studio\/files\/demo$/);
		await expect(
			page.getByText("review.md", { exact: true }).filter({ visible: true }).first(),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "Retry projects" })).toHaveCount(0);
		expect(requests).toBeGreaterThan(1);
		expect(exceptions).toEqual([]);
	});
}

test("All tools puts the filter before the desktop tool list, restores a miss, and keeps the same phone pin and project", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/home/more");
	const finder = page.getByRole("region", { name: "More" });
	await expect(finder.getByRole("heading", { name: "All tools", level: 1 })).toBeVisible();
	const input = finder.getByRole("searchbox", { name: "Search tools" });
	const notes = finder.getByRole("button", { name: "Notes", exact: true });
	expect(
		await input.evaluate((el) =>
			Boolean(
				el.compareDocumentPosition(document.querySelector(".phone-launcher-tile")!) &
				Node.DOCUMENT_POSITION_FOLLOWING,
			),
		),
	).toBe(true);
	await input.fill("zzzzzz");
	await expect(finder.getByText("No matching tools")).toBeVisible();
	await finder.getByRole("button", { name: "Show all tools" }).click();
	await expect(input).toBeFocused();
	await page.getByRole("button", { name: "Edit pinned tools" }).click();
	await expect(finder.getByText(/pin or unpin it in the sidebar/)).toBeVisible();
	await notes.click();
	await page.getByRole("button", { name: "Done pinning" }).click();
	await expect(
		page.getByRole("navigation", { name: "Pinned tools" }).getByRole("link", { name: "Notes" }),
	).toHaveAttribute("href", "/studio/notes/demo");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole("button", { name: "Edit pinned tools" })).toHaveText(
		"Hold a tool to pin",
	);
	await expect(
		page
			.getByRole("region", { name: "More tools" })
			.getByRole("button", { name: "Documents, pinned", exact: true }),
	).toBeVisible();
});

test("the real sign-in form shares one visible desktop brand and aligns its title with the email field", async ({
	page,
}) => {
	await workspace(page);
	await page.route("**/api/v1/auth/refresh", (route) =>
		route.fulfill({
			status: 401,
			json: { success: false, statusCode: 401, message: "Not signed in" },
		}),
	);
	await page.goto("/login");
	const title = page.getByRole("heading", { level: 1, name: "Sign in to Grid" });
	const email = page.getByRole("textbox", { name: "Email" });
	await expect(title).toBeVisible();
	await expect(email).toBeVisible();
	await expect(page.locator(".desk-entry-bar")).toContainText(new URL(page.url()).host);
	await expect(page.locator(".desk-entry-bar svg").first()).toBeVisible();
	await expect(page.locator(".entry-form-heading > svg")).toBeHidden();
	const a = await title.boundingBox(),
		b = await email.boundingBox();
	expect(a && b && Math.abs(a.x - b.x)).toBeLessThan(3);
	await email.fill("maya@example.invalid");
	await page.getByRole("button", { name: "Continue", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Enter your password" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("one desktop location and a keyboard-stable panel toggle keep the filtered task queue in place", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/board/demo?q=focus");
	const header = page.locator("[data-desk-header]"),
		path = header.getByRole("navigation", { name: "Breadcrumb" });
	await expect(path.getByRole("button", { name: "Show another project" })).toContainText("Demo");
	await expect(path.locator("[aria-current=page]")).toHaveText("Issues");
	const query = page.getByRole("button", { name: "Clear text filter" });
	await expect(query).toHaveText("focus");
	for (const width of [1024, 1440]) {
		await page.setViewportSize({ width, height: 840 });
		const collapse = header.getByRole("button", { name: "Hide panel" });
		await collapse.focus();
		await collapse.press("Enter");
		const expand = header.getByRole("button", { name: "Show panel" });
		await expect(expand).toBeFocused();
		await expect(path).toBeVisible();
		await expand.press("Enter");
		await expect(collapse).toBeFocused();
		await expect(
			page.getByRole("navigation", { name: "Destinations" }).getByRole("link", { name: "Issues" }),
		).toHaveAttribute("aria-current", "page");
		await expect(page).toHaveURL(/\/studio\/board\/demo\?q=focus$/);
	}
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(header).toHaveCount(0);
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
	await expect(query).toHaveText("focus");
});
test("desktop Home groups work by project without changing the task it opens; view tabs stay local", async ({
	page,
}) => {
	await workspace(page);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.route(/\/runner\/pulse(?:\?|$)/, (r) =>
		r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					days: 30,
					sources: {},
					shipping: {
						deploys: 0,
						merged: 0,
						byAgents: 0,
						byPeople: 0,
						repositories: 0,
						failed: [],
						leadTimeHours: null,
					},
					snapshot: null,
					reading: false,
				},
			},
		}),
	);
	await page.route("**/api/v1/workspaces/studio/projects/demo/tasks", (r) =>
		r.fulfill({
			json: { success: true, statusCode: 200, data: [{ ...card, status: "in_progress" }] },
		}),
	);
	await page.route("**/api/v1/workspaces/studio/projects/demo/tasks/1", (r) =>
		r.fulfill({
			json: { success: true, statusCode: 200, data: { ...card, status: "in_progress" } },
		}),
	);
	await page.goto("/studio/home");
	const nav = page.getByRole("navigation", { name: "Home views" });
	await expect(nav.getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
	await nav.getByRole("link", { name: "Recent" }).click();
	await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Project Demo" })).toBeVisible();
	await nav.getByRole("link", { name: "Today" }).click();
	const queue = page.locator("details.desk-project-work");
	await expect(queue).toContainText("Demo");
	const open = queue.getByRole("button", { name: "Open Restore field focus" });
	await expect(open).toBeVisible();
	await queue.locator("summary").click();
	await expect(open).toBeHidden();
	await queue.locator("summary").press("Enter");
	await open.click();
	await expect(page).toHaveURL(/\/studio\/board\/demo\/tasks\/1$/);
	await page.goBack();
	await nav.getByRole("link", { name: "Pulse" }).click();
	await expect(page).toHaveURL(/\/studio\/home\/pulse$/);
	await expect(nav.getByRole("link", { name: "Pulse" })).toHaveAttribute("aria-current", "page");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(nav).toHaveCount(0);
	await expect(page.getByRole("group", { name: "Home" })).toBeVisible();
	expect(errors).toEqual([]);
});
test("desktop search clears in place without changing project; desktop directory explains real destinations", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/board/demo");
	const trigger = page
		.getByRole("navigation", { name: "Primary navigation", exact: true })
		.getByRole("button", { name: "Search", exact: true });
	await trigger.click();
	const dialog = page.getByRole("dialog", { name: "Search" }),
		query = dialog.getByRole("searchbox", { name: "Search" });
	await query.fill("irrelevant");
	await dialog.getByRole("button", { name: "Clear search" }).click();
	await expect(query).toHaveValue("");
	await expect(query).toBeFocused();
	await expect(query).toHaveAttribute("placeholder", /Demo/);
	await query.press("Escape");
	await expect(trigger).toBeFocused();
	await page.goto("/studio/home/more");
	const tools = page.getByRole("region", { name: "More" }),
		notes = tools.getByRole("button", { name: "Notes", exact: true });
	await expect(notes).toHaveAccessibleDescription("Write and find project documents.");
	await expect(tools.getByRole("searchbox", { name: "Search tools" })).toBeVisible();
	await notes.click();
	await expect(page).toHaveURL(/\/studio\/notes\/demo$/);
});

test("project title menu opens the exact project and keeps restricted actions off a viewer", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/board/demo");
	const title = page.getByRole("navigation", { name: "Breadcrumb", exact: true });
	const actions = title.getByRole("button", { name: "Project title actions" });
	await actions.click();
	await page.getByRole("menuitem", { name: "Rename project", exact: true }).click();
	const rename = page.getByRole("dialog", { name: "Rename project", exact: true });
	await expect(rename.getByRole("textbox", { name: "Name" })).toHaveValue("Demo");
	await rename.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page).toHaveURL("/studio/board/demo");
	await actions.focus();
	await actions.press("Enter");
	await page.getByRole("menuitem", { name: "Open documents", exact: true }).click();
	await expect(page).toHaveURL("/studio/notes/demo");

	await workspace(page, "viewer");
	await page.goto("/studio/board/demo");
	await actions.click();
	await expect(page.getByRole("menuitem", { name: "Rename project", exact: true })).toHaveCount(0);
	await expect(page.getByRole("menuitem", { name: "Remove from Grid", exact: true })).toHaveCount(
		0,
	);
	await expect(
		page.getByRole("menuitem", { name: "Copy project link", exact: true }),
	).toBeVisible();
	await page.getByRole("menuitem", { name: "Project overview", exact: true }).click();
	await expect(page).toHaveURL("/studio/home/projects/demo");
});

import { expect, type Page, type TestInfo, test } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 780 } });

async function projectFixture(page: Page) {
	const now = new Date().toISOString();
	const entry = (id: string, text: string) => ({
		id,
		text,
		project: "demo",
		kind: "decision",
		by: { kind: "person", id: "owner", name: "Maya" },
		sessionId: null,
		used: 0,
		usedAt: null,
		createdAt: now,
		updatedAt: now,
	});
	const notes = [
		{ id: "release", body: "Release checklist\nVerify the build.", pinned: true },
		{ id: "scope", body: "Pilot scope\nOne project first.", pinned: false },
	].map((note) => ({
		...note,
		shared: false,
		author: null,
		editor: null,
		source: null,
		icon: null,
		agents: null,
		threadId: null,
		updatedAt: now,
		createdAt: now,
	}));
	const memories = [entry("first", "Keep one responsive workspace.")];
	const folders = new Map<string, string[]>([
		["", ["design"]],
		["design", []],
	]);
	const writes: { path: string; name: string; kind: string }[] = [];
	let failSave = false;
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "owner", username: "maya", email: "maya@example.com" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "first", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [{ slug: "demo", name: "Demo", status: "active" }],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/ship/demo": {
			repository: "studio/demo",
			defaultBranch: "main",
			environments: [
				{
					name: "production",
					kind: "production",
					version: "v1.2",
					sha: "abc1234",
					state: "healthy",
					url: null,
					deployedAt: now,
					ahead: 0,
				},
			],
			pipelines: [],
			previews: { live: 0, open: 0 },
		},
		"/runner/ship/demo/previews": [],
		"/runner/operate/demo": {
			project: "demo",
			allowed: true,
			services: [],
			incidents: [],
			intervalSeconds: 60,
			checkedAt: now,
		},
		"/runner/operate/demo/logs": {
			project: "demo",
			allowed: true,
			sources: [{ name: "Application", path: "logs/app.log" }],
		},
		"/runner/operate/demo/costs": {
			project: "demo",
			allowed: true,
			currency: "USD",
			agents: { costUsd: null, reportedSessions: 0, totalSessions: 0, providers: [] },
			hosting: { totalCents: null, charges: [] },
		},
		"/runner/operate/demo/logs/Application": {
			name: "Application",
			path: "logs/app.log",
			text: "Server ready",
			readAt: now,
			truncated: false,
			bytes: 12,
			lines: 1,
		},
		"/runner/fs/folders": {
			path: "/projects/demo",
			parent: "/projects",
			home: "/home/owner",
			folders: [],
		},
		"/runner/fs/inspect": { path: "/projects/demo", name: "Demo", repoUrl: null },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/chat/providers": [],
		"/api/v1/workspaces/studio/projects/demo/notes": notes,
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, (route) => {
		const request = route.request();
		const url = new URL(request.url()),
			path = url.pathname;
		let value: unknown = data[path] ?? [];
		if (path === "/runner/github/pulls/demo") {
			const closed = url.searchParams.get("state") !== "open";
			value = closed
				? []
				: [
						{
							number: 14,
							title: "Improve project navigation",
							author: "Maya",
							branch: "nav",
							base: "main",
							draft: false,
							review: "REVIEW_REQUIRED",
							checks: "passing",
							labels: [],
							additions: 4,
							deletions: 2,
							updatedAt: now,
							url: "https://example.com/14",
						},
					];
		}
		if (path === "/runner/memory") {
			if (request.method() === "POST") {
				if (failSave)
					return route.fulfill({ status: 429, json: { message: "Wait and try again." } });
				const saved = entry("second", request.postDataJSON().text);
				memories.push(saved);
				value = saved;
			} else
				value = memories.filter((m) =>
					m.text.toLowerCase().includes((url.searchParams.get("q") ?? "").toLowerCase()),
				);
		}
		if (path === "/runner/projects/files/demo") {
			const folder = url.searchParams.get("path") ?? "";
			if (request.method() === "POST") {
				const item = request.postDataJSON() as (typeof writes)[number];
				writes.push(item);
				const nextPath = [item.path, item.name].filter(Boolean).join("/");
				folders.set(item.path, [...(folders.get(item.path) ?? []), item.name]);
				folders.set(nextPath, []);
				value = { name: item.name, path: nextPath, kind: item.kind };
			} else
				value = {
					path: folder,
					entries: (folders.get(folder) ?? []).map((name) => ({
						name,
						path: [folder, name].filter(Boolean).join("/"),
						kind: "folder",
					})),
					git: {
						branch: "main",
						changes:
							folder === ""
								? [
										{
											path: "logo.svg",
											status: "added",
											added: 5,
											removed: 0,
											agent: "codex",
											editedAt: now,
										},
									]
								: [],
						last: {},
					},
				};
		}
		if (path === "/runner/health")
			return route.fulfill({ json: { ok: true, startedAt: Date.now() } });
		return route.fulfill({ json: { success: true, statusCode: 200, data: value } });
	});
	return {
		writes,
		memoryTexts: () => memories.map((memory) => memory.text),
		rejectSave: (value: boolean) => {
			failSave = value;
		},
	};
}

async function noOverflow(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
		),
	).toBe(true);
}

/** Include a phone preview when the local reviewer requests the optional gallery. */
async function capture(page: Page, info: TestInfo, name: string) {
	if (!process.env.GRID_MOBILE_PREVIEWS) return;
	const path = info.outputPath(`${name}.png`);
	await page.screenshot({ path, animations: "disabled" });
	await info.attach(name, { path, contentType: "image/png" });
}

test("mobile memory can add to a populated project, keeps errors in the sheet and retries", async ({
	page,
}, info) => {
	const fixture = await projectFixture(page);
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await page.goto("/studio/memory/demo");
	await expect(page.getByText("Keep one responsive workspace.")).toBeVisible();
	await capture(page, info, "memory");
	for (const width of [320, 375, 768, 1280]) {
		await page.setViewportSize({ width, height: 780 });
		await noOverflow(page);
	}
	await page.setViewportSize({ width: 320, height: 640 });
	await page.getByRole("button", { name: "Fixes", exact: true }).click();
	await expect(
		page.getByRole("status").getByText("No matching memory", { exact: true }),
	).toBeVisible();
	await expect(page.getByRole("button", { name: "Fixes", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await page.getByRole("button", { name: "Clear filters", exact: true }).tap();
	await expect(page.getByText("Keep one responsive workspace.")).toBeVisible();
	const add = page.getByRole("button", { name: "Add", exact: true });
	await expect(add).toHaveCount(1);
	await add.tap();
	const sheet = page.getByRole("dialog", { name: "Add to memory" });
	const field = sheet.getByRole("textbox", { name: "What to remember" });
	await field.fill("Run the accessibility checks.");
	fixture.rejectSave(true);
	await sheet.getByRole("button", { name: "Add", exact: true }).tap();
	await expect(sheet.getByText("Wait and try again.")).toBeVisible();
	await expect(field).toHaveValue("Run the accessibility checks.");
	expect(fixture.memoryTexts()).toEqual(["Keep one responsive workspace."]);
	fixture.rejectSave(false);
	await sheet.getByRole("button", { name: "Add", exact: true }).tap();
	await expect(sheet).toBeHidden();
	await page.reload();
	await expect(page.getByText("Run the accessibility checks.", { exact: true })).toBeVisible();
	expect(fixture.memoryTexts()).toEqual([
		"Keep one responsive workspace.",
		"Run the accessibility checks.",
	]);
});

for (const width of [390, 1280]) {
	test(`a malformed file list offers retry and restores the real rows at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 840 });
		await projectFixture(page);
		const exceptions: string[] = [];
		page.on("pageerror", (cause) => exceptions.push(cause.message));
		let broken = true;
		await page.route(/\/runner\/projects\/files\/demo\?/, (route) =>
			route.fulfill({
				json: {
					data: broken
						? []
						: {
								path: "",
								entries: [{ name: "review.md", path: "review.md", kind: "file" }],
								git: null,
							},
				},
			}),
		);
		await page.goto("/studio/files/demo");
		const main = page.getByRole("main");
		await expect(main.getByText("Could not read the files", { exact: true })).toBeVisible();
		await expect(
			main.getByText("The runner returned an unreadable file list.", { exact: true }),
		).toBeVisible();
		await expect(main.getByText("This folder is empty", { exact: true })).toHaveCount(0);
		broken = false;
		await main.getByRole("button", { name: "Try again", exact: true }).click();
		await expect(main.getByRole("link", { name: /review\.md/ })).toBeVisible();
		await expect(main.getByText("Could not read the files", { exact: true })).toHaveCount(0);
		await expect(page).toHaveURL(/\/studio\/files\/demo$/);
		expect(exceptions).toEqual([]);
	});
}

test("mobile files filter changes and create in the nested folder being viewed", async ({
	page,
}) => {
	const fixture = await projectFixture(page);
	await page.goto("/studio/files/demo");
	await expect(page.getByText("Changed by agents")).toBeVisible();
	const search = page.getByRole("searchbox", { name: "Filter files in Demo" });
	await search.fill("design");
	await expect(page.getByText("Changed by agents")).toBeHidden();
	await page.getByRole("link", { name: /^design/i }).tap();
	await expect(page).toHaveURL(/dir=design/);
	await expect(page.getByRole("searchbox", { name: "Filter files in design" })).toHaveValue("");
	await page.getByRole("button", { name: "Create in this folder" }).tap();
	await page.getByRole("menuitem", { name: "New folder", exact: true }).tap();
	const sheet = page.getByRole("dialog", { name: "New folder" });
	await expect(sheet.getByText("In design")).toBeVisible();
	await sheet.getByRole("textbox", { name: "Name" }).fill("assets");
	await sheet.getByRole("button", { name: "Create", exact: true }).tap();
	await expect(page.getByRole("link", { name: /^assets/i })).toBeVisible();
	await page.getByRole("link", { name: /^assets/i }).tap();
	await expect(page).toHaveURL(/dir=design%2Fassets/i);
	await page.getByRole("link", { name: "Parent folder" }).tap();
	await expect(page).toHaveURL(/dir=design$/);
	expect(fixture.writes).toEqual([{ path: "design", name: "assets", kind: "folder" }]);
	await noOverflow(page);
});

test("phone notes search and open a pinned record without leaving the workspace", async ({
	page,
}, info) => {
	await projectFixture(page);
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await page.goto("/studio/home/more");
	const launch = page.getByRole("button", { name: "Documents", exact: true });
	await expect(launch).toBeVisible();
	expect((await launch.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	await launch.tap();
	await expect(page).toHaveURL(/\/notes\/demo$/);
	const pinned = page.getByRole("link", { name: /Release checklist/ });
	await expect(pinned).toBeVisible();
	expect((await pinned.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	await capture(page, info, "project-notes");
	await page.getByRole("searchbox", { name: "Search notes" }).fill("scope");
	await expect(page.getByRole("link", { name: /Pilot scope/ })).toBeVisible();
	await expect(page.getByRole("link", { name: /Release checklist/ })).toBeHidden();
	await page.getByRole("searchbox", { name: "Search notes" }).clear();
	await page.getByRole("link", { name: /Release checklist/ }).tap();
	await expect(page).toHaveURL(/\/notes\/demo\/release/);
	await expect(page.getByText("Verify the build.", { exact: true })).toBeVisible();
	await noOverflow(page);
});

test("project review, ship and operate stay usable on a narrow phone", async ({ page }, info) => {
	await projectFixture(page);
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await page.setViewportSize({ width: 375, height: 780 });
	await page.goto("/studio/pulls/demo");
	await expect(page.getByRole("link", { name: /Improve project navigation/ })).toBeVisible();
	await capture(page, info, "project-pull-list");
	await page.getByRole("button", { name: "Merged", exact: true }).tap();
	await expect(page.getByText("Nothing merged yet")).toBeVisible();
	await noOverflow(page);
	await page.goto("/studio/ship/demo");
	await expect(page.getByRole("link", { name: /Production/ })).toBeVisible();
	await page.getByRole("link", { name: /Previews/ }).tap();
	await expect(page).toHaveURL(/\/ship\/demo\/previews$/);
	await noOverflow(page);
	await page.goto("/studio/operate/demo");
	await page.getByRole("tab", { name: "Logs" }).tap();
	await expect(page.getByRole("button", { name: "Add log source" })).toBeVisible();
	await page.getByRole("button", { name: "Add log source" }).tap();
	const sheet = page.getByRole("dialog", { name: "Add log source" });
	await expect(sheet).toBeVisible();
	await sheet.getByRole("button", { name: "Cancel" }).tap();
	await expect(sheet).toBeHidden();
	await noOverflow(page);
});

test("adding a project suggests an available link before the name is changed", async ({ page }) => {
	await projectFixture(page);
	await page.goto("/studio/notes/demo");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await drawer.getByRole("link", { name: "Projects", exact: true }).tap();
	await page.getByRole("button", { name: "Project directory actions", exact: true }).tap();
	await page.getByRole("menuitem", { name: "Add project", exact: true }).tap();
	const choose = page.getByRole("dialog", { name: "Choose the project's folder" });
	await choose.getByRole("button", { name: /Use.*demo/ }).tap();
	const form = page.getByRole("dialog", { name: "Add project" });
	await expect(form.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Demo");
	await expect(form.getByText("demo-2", { exact: true })).toBeVisible();
	await noOverflow(page);
});

test("a folder being opened cannot accidentally select the previous folder", async ({ page }) => {
	await projectFixture(page);
	let resolve: () => void = () => {};
	const slow = new Promise<void>((done) => {
		resolve = done;
	});
	await page.route(/\/runner\/fs\/folders\?/, async (route) => {
		const child = new URL(route.request().url()).searchParams.get("path") === "/projects/demo";
		if (child) await slow;
		return route.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: child
					? { path: "/projects/demo", parent: "/projects", home: "/home/owner", folders: [] }
					: {
							path: "/projects",
							parent: "/",
							home: "/home/owner",
							folders: [{ path: "/projects/demo", name: "Demo", git: true }],
						},
			},
		});
	});
	await page.goto("/studio/notes/demo");
	await page.getByRole("button", { name: "Open navigation" }).tap();
	const drawer = page.getByRole("dialog", { name: "Navigation" });
	await drawer.getByRole("link", { name: "Projects", exact: true }).tap();
	await page.getByRole("button", { name: "Project directory actions", exact: true }).tap();
	await page.getByRole("menuitem", { name: "Add project", exact: true }).tap();
	const choose = page.getByRole("dialog", { name: "Choose the project's folder" });
	await choose.getByRole("button", { name: /Demo.*git/i }).tap();
	await expect(choose.getByRole("button", { name: "Opening folder…" })).toBeDisabled();
	resolve();
	await expect(choose.getByRole("button", { name: "Use /projects/demo" })).toBeEnabled();
});

test("work views keep project, selected view and recovery actions through resize and reload", async ({
	page,
}) => {
	await projectFixture(page);
	await page.goto("/studio/operate/demo?view=logs");
	const logs = page.getByRole("tab", { name: "Logs" });
	await expect(logs).toHaveAttribute("aria-selected", "true");
	await page.getByRole("tab", { name: "Costs" }).tap();
	await expect(page).toHaveURL(/operate\/demo\?view=costs$/);
	await page.reload();
	await page.setViewportSize({ width: 1280, height: 840 });
	await expect(page.getByRole("tab", { name: "Costs" })).toHaveAttribute("aria-selected", "true");
	await expect(page.getByText("Reported agent costs", { exact: true })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(/operate\/demo\?view=logs$/);
	await expect(logs).toHaveAttribute("aria-selected", "true");
	await expect(page.getByRole("main").getByText("Server ready")).toBeVisible();
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto("/studio/memory/demo?kind=fix");
	await expect(page.getByRole("heading", { name: "Memory", exact: true })).toBeVisible();
	await expect(
		page.getByRole("status").getByText("No matching memory", { exact: true }),
	).toBeVisible();
	await page.getByRole("button", { name: "Clear filters" }).tap();
	await expect(page).toHaveURL(/\/studio\/memory\/demo$/);
	const actions = page.getByRole("button", { name: "Memory actions" });
	const hit = await actions.boundingBox();
	expect(Math.min(hit!.width, hit!.height)).toBeGreaterThanOrEqual(44);
	await actions.tap();
	await page.getByRole("menuitem", { name: "Edit", exact: true }).tap();
	await expect(page.getByRole("dialog", { name: "Edit memory" })).toBeVisible();
	await page.getByRole("button", { name: "Cancel" }).tap();
	await page.goto("/studio/files/demo");
	await expect(page.getByRole("heading", { name: "Files", exact: true })).toBeVisible();
	const files = page.getByRole("searchbox", { name: /Filter files/ });
	await files.fill("no-such-file");
	await page.getByRole("button", { name: "Clear filters" }).tap();
	await expect(files).toHaveValue("");
	await expect(page.getByRole("link", { name: /^design/i })).toBeVisible();
	await page.goto("/studio/notes/demo");
	const notes = page.getByRole("searchbox", { name: "Search notes" });
	await notes.fill("no-such-note");
	await page.getByRole("button", { name: "Clear search" }).tap();
	await expect(page.getByRole("link", { name: /Release checklist/ })).toBeVisible();
	await noOverflow(page);
});

test.describe("Desktop project resources", () => {
	test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 840 } });
	test("desktop project resources keep their project, folder and pinned document across tools", async ({
		page,
	}) => {
		await projectFixture(page);
		// The rail has an independent shortcut to this note. Verify the record inside Notes.
		const pinnedNote = page.getByRole("main").getByRole("link", { name: /Release checklist/ });
		await page.goto("/studio/files/demo");
		await page.getByRole("link", { name: /^design/i }).click();
		await expect(page.getByRole("searchbox", { name: "Filter files in design" })).toBeVisible();
		const nav = page.getByRole("navigation", { name: "Project resources" });
		const files = nav.getByRole("link", { name: "Files" }),
			notes = nav.getByRole("link", { name: "Notes" }),
			memory = nav.getByRole("link", { name: "Memory" });
		await expect(files).toHaveAttribute("aria-current", "page");
		await expect(files).toHaveAttribute("href", "/studio/files/demo?dir=design");
		await files.click();
		await expect(page).toHaveURL(/files\/demo\?dir=design$/);
		await notes.click();
		await expect(page).toHaveURL(/notes\/demo$/);
		await expect(pinnedNote).toBeVisible();
		const resources = page.getByRole("button", { name: "Project resources", exact: true });
		await resources.focus();
		await page.keyboard.press("Enter");
		await expect(nav.getByRole("link", { name: "Documents", exact: true })).toHaveAttribute(
			"aria-current",
			"page",
		);
		await page.keyboard.press("Escape");
		await expect(nav).toBeHidden();
		await expect(resources).toBeFocused();
		await resources.click();
		await memory.click();
		await expect(page).toHaveURL(/memory\/demo$/);
		await expect(page.getByRole("heading", { name: "Memory", exact: true })).toBeVisible();
		await page.goBack();
		await expect(pinnedNote).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(/files\/demo\?dir=design$/);
		await expect(page.getByRole("searchbox", { name: "Filter files in design" })).toBeVisible();
		await notes.click();
		await pinnedNote.click();
		await expect(page).toHaveURL(/notes\/demo\/release$/);
		await page.getByRole("button", { name: "Document actions", exact: true }).click();
		await expect(memory).toHaveAttribute("href", "/studio/memory/demo");
		await memory.click();
		await expect(page).toHaveURL(/memory\/demo$/);
		await page.goBack();
		await expect(page).toHaveURL(/notes\/demo\/release$/);
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(nav).toBeHidden();
		await expect(page.getByRole("button", { name: "Project resources", exact: true })).toHaveCount(
			0,
		);
		await expect(page.getByText("Verify the build.", { exact: true })).toBeVisible();
		await page.goBack();
		await expect(pinnedNote).toBeVisible();
		await pinnedNote.click();
		await expect(page).toHaveURL(/notes\/demo\/release$/);
		await expect(page.getByText("Verify the build.", { exact: true })).toBeVisible();
	});
});

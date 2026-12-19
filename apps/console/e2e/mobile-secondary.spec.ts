import { expect, type Page, test } from "@playwright/test";

// The product routes and their sheets are real. This small workspace supplies two projects,
// one completed activity, and one provider so each phone control can do something observable.
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

async function workspace(page: Page) {
	await page.addInitScript(() => {
		const read = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : read.call(this, key);
		};
	});
	const timestamp = new Date().toISOString();
	const items = ["alpha", "beta"].map((project, i) => ({
		id: project,
		kind: "turn_done",
		project,
		title: `${project} build`,
		body: "Unit checks passed",
		url: `/chat/${project}/history`,
		createdAt: timestamp,
		readAt: i ? timestamp : null,
	}));
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "owner", username: "maya", email: "maya@example.com" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/chat/accounts": { accounts: [], supported: [], usage: [] },
		"/runner/chat/providers": [
			{ id: "claude", name: "Claude Code", available: true, models: [], modes: [] },
		],
		"/runner/projects/folders": {},
		"/runner/inbox": { items, unread: 1, github: true },
		"/runner/inbox/unread": { unread: 1 },
		"/runner/environments": [],
		"/runner/machine": {
			info: {
				hostname: "Local",
				cores: 2,
				cpuPercent: 10,
				cpu: "Test CPU",
				startedAt: timestamp,
				runnerVersion: "test",
				system: "Linux",
				memory: { totalBytes: 2, usedBytes: 1 },
				disk: { totalBytes: 4, freeBytes: 1 },
			},
			prefs: { keepAwake: false, concurrency: 2, startAtLogin: false },
			agentsRunning: 0,
			terminals: 0,
			projectsDir:
				"/workspaces/this-is-a-single-folder-whose-name-is-longer-than-a-phone-screen/projects",
		},
		"/api/v1/workspaces/studio/machines": { machines: [], placements: [], canProvision: false },
	};
	await page.route(/\/(api\/v1|runner)\//, (route) => {
		const path = new URL(route.request().url()).pathname;
		return route.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: Date.now() }
					: { success: true, statusCode: 200, data: data[path] ?? [] },
		});
	});
}
test("finds settings by purpose and opens a formerly desktop-only action", async ({ page }) => {
	await workspace(page);
	await page.goto("/studio/settings");
	const search = page.getByRole("searchbox", { name: "Search settings" });
	await search.fill("whatnow");
	await expect(page.getByText("No matching settings")).toBeVisible();
	await page.getByRole("button", { name: "Clear search" }).tap();
	await search.fill("agents outside");
	const keys = page.getByRole("link", { name: /Agent keys/ });
	await expect(keys).toHaveAttribute("href", "/studio/settings/agent-keys");
	await keys.tap();
	const make = page.getByRole("button", { name: "New key", exact: true });
	await expect(make).toBeVisible();
	await make.tap();
	await expect(page.getByRole("dialog")).toBeVisible();
	await page.keyboard.press("Escape");
	await page.setViewportSize({ width: 1280, height: 840 });
	await expect(make).toBeVisible();
	await expect(make).toHaveCount(1);
});
test("filters real inbox rows and agent routes without opening the sidebar", async ({ page }) => {
	await workspace(page);
	await page.goto("/studio/inbox?view=all");
	await page.getByRole("button", { name: "Filter inbox by project" }).tap();
	await page.getByRole("button", { name: "beta", exact: true }).tap();
	await expect(page).toHaveURL(/project=beta/);
	await expect(page.getByText("beta build").first()).toBeVisible();
	await expect(page.getByText("alpha build")).toHaveCount(0);
	await page.goto("/studio/inbox?view=done");
	await expect(page.getByRole("button", { name: "Clear done", exact: true })).toBeVisible();
	await page.goto("/studio/agents");
	await page.getByRole("button", { name: "Filter by agent" }).tap();
	await page.getByRole("button", { name: "Claude Code", exact: true }).tap();
	await expect(page).toHaveURL(/\/studio\/agents\/claude$/);
	await page.goto("/studio/machines");
	await expect(page.getByRole("button", { name: "Choose machine" })).toBeVisible();
	await page.setViewportSize({ width: 320, height: 580 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the quiet Inbox opens its existing actions from the phone overflow", async ({ page }) => {
	await workspace(page);
	const when = new Date().toISOString();
	await page.route("**/runner/inbox", (route) =>
		route.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					unread: 0,
					github: true,
					items: [
						{
							id: "read",
							project: "beta",
							kind: "turn_done",
							title: "Checklist ready",
							body: "Checks passed",
							url: "/chat/beta/history",
							createdAt: when,
							readAt: when,
						},
					],
				},
			},
		}),
	);
	await page.goto("/studio/inbox?view=all");
	await expect(page.getByRole("button", { name: /^Checklist ready/ })).toBeVisible();
	const options = page.getByRole("button", { name: "Inbox options" });
	const projectFilter = page.getByRole("button", { name: "Filter inbox by project" });
	await expect(options).toHaveAttribute("aria-expanded", "false");
	await expect(projectFilter).toBeHidden();
	await options.tap();
	await expect(options).toHaveAttribute("aria-expanded", "true");
	await projectFilter.tap();
	await page.getByRole("button", { name: "beta", exact: true }).tap();
	await expect(page).toHaveURL(/project=beta/);
	await expect(page.getByRole("button", { name: /^Checklist ready/ })).toBeVisible();
});

test("keeps Team actions below the summary and opens the mobile new teammate sheet", async ({
	page,
}) => {
	await workspace(page);
	await page.setViewportSize({ width: 320, height: 650 });
	await page.goto("/studio/team");
	const intro = page
		.locator("main header")
		.filter({ has: page.getByRole("heading", { name: "Team", exact: true }) });
	const title = intro.getByRole("heading", { name: "Team", exact: true });
	const ideas = intro.getByRole("link", { name: "Ideas", exact: true });
	const chat = intro.getByRole("link", { name: "Team chat", exact: true });
	await expect(ideas).toBeVisible();
	await expect(chat).toBeVisible();
	const titleBox = await title.boundingBox();
	const ideasBox = await ideas.boundingBox();
	expect(ideasBox!.y).toBeGreaterThan(titleBox!.y + titleBox!.height);
	await expect(intro.getByRole("button", { name: "New teammate", exact: true })).toHaveCount(0);
	await page.getByRole("button", { name: "New teammate", exact: true }).tap();
	await expect(page.getByRole("dialog")).toBeVisible();
});

test("keeps long machine paths, concurrency and the terminal action usable on a narrow phone", async ({
	page,
}) => {
	await workspace(page);
	await page.setViewportSize({ width: 320, height: 630 });
	await page.goto("/studio/settings/machines");
	await expect(page.getByRole("button", { name: "Open terminals" })).toBeVisible();
	await expect(page.getByRole("group", { name: "Agents at the same time" })).toBeVisible();
	const restriction = page.getByText(/^Only work inside/).first();
	await expect(restriction).toBeVisible();
	expect(await restriction.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
	await page.getByRole("button", { name: "Open terminals" }).tap();
	await expect(page).toHaveURL(/\/studio\/terminal/);
});

test("settings destinations keep their workspace and remain readable with enlarged text", async ({
	page,
}) => {
	await workspace(page);
	await page.goto("/studio/settings");
	await page.setViewportSize({ width: 320, height: 700 });
	await page.addStyleTag({ content: ":root{font-size:200%}" });
	const appearance = page.getByRole("link", { name: /^Appearance/ });
	await expect(appearance).toHaveAttribute("href", "/studio/settings/appearance");
	await expect(appearance).toBeVisible();
	expect(
		await appearance.evaluate((element) => element.getBoundingClientRect().height),
	).toBeGreaterThanOrEqual(44);
	expect(
		await appearance.evaluate((element) =>
			Array.from(element.querySelectorAll(".phone-record-title,.phone-record-meta")).every(
				(item) => item.scrollWidth <= item.clientWidth + 1,
			),
		),
	).toBe(true);
	await appearance.focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/studio\/settings\/appearance$/);
	await page.goBack();
	await expect(appearance).toBeVisible();
});

test("filtered Inbox actions never modify a different project", async ({ page }) => {
	await workspace(page);
	const reads: unknown[] = [],
		removals: unknown[] = [];
	page.on("request", (request) => {
		if (request.method() !== "POST") return;
		const path = new URL(request.url()).pathname;
		if (path.endsWith("/inbox/read")) reads.push(request.postDataJSON());
		if (path.endsWith("/inbox/remove")) removals.push(request.postDataJSON());
	});
	await page.goto("/studio/inbox?view=all&project=alpha");
	await page.getByRole("button", { name: "Mark shown done" }).tap();
	await expect.poll(() => reads).toEqual([{ id: "alpha" }]);
	await page.getByRole("button", { name: "Done", exact: true }).tap();
	await expect(page).toHaveURL(/(?=.*view=done)(?=.*project=alpha)/);
	await expect(page.getByRole("button", { name: /^alpha build/ })).toBeVisible();
	await page.getByRole("button", { name: "Clear shown" }).tap();
	await expect.poll(() => removals).toEqual([{ ids: ["alpha"] }]);
	await page.getByRole("button", { name: "Filter inbox by project" }).tap();
	await page.getByRole("button", { name: "beta", exact: true }).tap();
	await expect(page.getByText("beta build").first()).toBeVisible();
});

test("a shared Inbox lens can be reset after every project row is gone", async ({ page }) => {
	await workspace(page);
	await page.route("**/runner/inbox", (route) =>
		route.fulfill({
			json: { success: true, statusCode: 200, data: { items: [], unread: 0, github: true } },
		}),
	);
	await page.setViewportSize({ width: 1280, height: 840 });
	await page.goto("/studio/inbox?view=all&project=archived-project");
	const reset = page.getByRole("link", { name: "All projects", exact: true });
	await expect(reset).toHaveAttribute("href", "/studio/inbox?view=all");
	await reset.click();
	await expect(page).toHaveURL(/\/studio\/inbox\?view=all$/);
});

test.describe("Desktop inbox triage", () => {
	test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 840 } });
	test("desktop Inbox browses a filtered queue without writing to either source", async ({
		page,
	}) => {
		await workspace(page);
		const writes: string[] = [];
		page.on("request", (r) => {
			if (r.method() !== "GET" && r.url().includes("/runner/inbox")) writes.push(r.url());
		});
		await page.goto("/studio/inbox?view=all&item=alpha");
		const nav = page.getByRole("group", { name: "Browse this queue" });
		const prev = nav.getByRole("button", { name: "Previous item" }),
			next = nav.getByRole("button", { name: "Next item" });
		await expect(prev).toBeDisabled();
		await expect(page.getByRole("heading", { name: "alpha build" })).toBeVisible();
		await next.click();
		await expect(page.getByRole("heading", { name: "beta build" })).toBeVisible();
		await expect(page).toHaveURL(/item=beta/);
		await expect(next).toBeDisabled();
		await page.reload();
		await expect(page.getByRole("heading", { name: "beta build" })).toBeVisible();
		await prev.click();
		await expect(page.getByRole("heading", { name: "alpha build" })).toBeVisible();
		expect(writes).toEqual([]);
	});
	test("desktop Inbox retry restores the deep-linked project activity without opening its source", async ({
		page,
	}) => {
		await workspace(page);
		let refreshed = false;
		const writes: string[] = [];
		await page.route("**/runner/inbox**", async (route) => {
			const request = route.request(),
				url = new URL(request.url());
			if (!url.pathname.startsWith("/runner/inbox")) return route.fallback();
			if (request.method() !== "GET") writes.push(request.url());
			if (url.pathname !== "/runner/inbox") return route.fallback();
			if (url.searchParams.get("refresh") === "1") refreshed = true;
			if (!refreshed)
				return route.fulfill({ status: 503, json: { message: "Temporarily unavailable" } });
			return route.fallback();
		});
		await page.goto("/studio/inbox?view=all&project=alpha&item=alpha");
		const failure = page.getByRole("alert").filter({ hasText: "Inbox unavailable" });
		await expect(failure).toBeVisible();
		expect(refreshed).toBe(false);
		await page.getByRole("button", { name: "Try again", exact: true }).click();
		await expect(page.getByRole("heading", { name: "alpha build" })).toBeVisible();
		await expect(page.getByRole("group", { name: "Browse this queue" })).toContainText("1 of 1");
		await expect(page).toHaveURL(/project=alpha/);
		expect(refreshed).toBe(true);
		expect(writes).toEqual([]);
	});
});

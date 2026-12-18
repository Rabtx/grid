import { expect, type Page, test } from "@playwright/test";

// Production routes render normally; only the services are replaced by this local workspace.
// Deliberately no real accounts, runner, proxy tokens, machine paths or sign-in providers.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function openSettings(page: Page) {
	const user = { id: "owner", username: "mira", email: "mira@example.test" };
	const workspace = {
		id: "studio",
		slug: "studio",
		name: "Studio",
		role: "owner",
		isDefault: true,
	};
	const members = ["Mira", "Robin", "Anika", "Adrian"].map((name, index) => ({
		userId: index === 0 ? "owner" : name.toLowerCase(),
		username: name.toLowerCase(),
		displayName: name,
		email: name.toLowerCase() + "@example.test",
		role: index === 0 ? "owner" : "member",
		avatarUrl: null,
		joinedAt: "2026-09-01T00:00:00Z",
	}));
	const responses: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user,
			accessToken: "local-review",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/users/me": { ...user, profile: { displayName: "Mira", avatarUrl: null } },
		"/api/v1/workspaces": [workspace],
		"/api/v1/workspaces/studio/members": members,
		"/api/v1/workspaces/studio/invites": [],
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/chat/providers": [],
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/projects/folders": {},
		"/runner/diagnostics": { events: [], reconnects24h: 0 },
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
		if (!localStorage.getItem("grid.appearance"))
			localStorage.setItem(
				"grid.appearance",
				JSON.stringify({ design: 4, theme: "dark", hue: 120, density: "compact", uiScale: 1.4 }),
			);
	});
	await page.route(/\/(api\/v1|runner)\//, (r) => {
		const path = new URL(r.request().url()).pathname;
		return r.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: 1 }
					: { success: true, statusCode: 200, data: responses[path] ?? [] },
		});
	});
}

test("Appearance preserves previous device customizations; its accessible scale survives a reload", async ({
	page,
}) => {
	await openSettings(page);
	await page.goto("/studio/settings/appearance");
	await expect(page.getByRole("heading", { name: "Appearance", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Text size" })).toContainText("140%");
	await expect(page.getByText("Corners", { exact: true })).toHaveCount(0);
	await page.getByRole("button", { name: "Text size" }).tap();
	await page.getByRole("button", { name: "150%", exact: true }).tap();
	await page.getByRole("switch", { name: "Reduce motion" }).tap();
	await page.reload();
	await expect(page.getByRole("button", { name: "Text size" })).toContainText("150%");
	await expect(page.getByRole("switch", { name: "Reduce motion" })).toBeChecked();
	expect(
		await page.evaluate(() => JSON.parse(localStorage.getItem("grid.appearance") ?? "{}")),
	).toMatchObject({
		theme: "dark",
		hue: 120,
		density: "compact",
		uiScale: 1.5,
		reduceMotion: true,
	});
});

test("finds diagnostics from Settings, and returning keeps the same workspace", async ({
	page,
}) => {
	await openSettings(page);
	await page.goto("/studio/settings");
	await page.getByRole("searchbox", { name: "Search settings" }).fill("diagnostics");
	const destination = page.getByRole("link", { name: /Diagnostics/ });
	await expect(destination).toHaveAttribute("href", "/studio/settings/diagnostics");
	await destination.tap();
	await expect(page.getByRole("heading", { name: "Diagnostics", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Back to Settings" }).tap();
	await expect(page).toHaveURL(/\/studio\/settings\/?$/);
});

test("keeps member search available on a phone even when no person matches", async ({ page }) => {
	await openSettings(page);
	await page.goto("/studio/settings/members");
	const search = page.getByRole("searchbox", { name: "Search people" });
	await search.fill("nobody");
	await expect(page.getByText("No matching people")).toBeVisible();
	await expect(search).toBeVisible();
	await page.getByRole("button", { name: "Clear search" }).tap();
	await expect(page.getByText("Adrian", { exact: true })).toBeVisible();
	await search.fill("Anika");
	await expect(page.getByText("Anika", { exact: true })).toBeVisible();
	await expect(page.getByText("Adrian", { exact: true })).toHaveCount(0);
});

test("retries a failed worktrees read without leaving a permanent loader or changing workspace", async ({
	page,
}) => {
	await openSettings(page);
	let failed = true;
	await page.route("**/runner/chat/worktrees", (r) =>
		failed
			? r.fulfill({
					status: 503,
					json: { success: false, statusCode: 503, message: "Temporarily offline" },
				})
			: r.fulfill({ json: { success: true, statusCode: 200, data: [] } }),
	);
	await page.goto("/studio/settings/worktrees");
	await expect(page.getByRole("alert")).toContainText("Temporarily offline");
	await expect(page.getByText("Loading worktrees…")).toHaveCount(0);
	failed = false;
	await page.getByRole("button", { name: "Try again" }).tap();
	await expect(page.getByText("No worktrees", { exact: true })).toBeVisible();
	await expect(page.getByRole("alert")).toHaveCount(0);
	await expect(page).toHaveURL(/\/studio\/settings\/worktrees$/);
});

test("offers skill editing with one visible tap, without a long press", async ({ page }) => {
	await openSettings(page);
	await page.route("**/runner/skills", (r) =>
		r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					skills: [
						{
							id: "review",
							name: "review-changes",
							description: "Check each change",
							enabled: true,
							scope: { type: "workspace" },
							source: { type: "written", label: "Written in Grid" },
							skillMarkdown: "Check the change.",
							files: [],
						},
					],
					providers: [],
					projects: [],
					canManage: true,
				},
			},
		}),
	);
	await page.goto("/studio/settings/skills");
	const more = page.getByRole("button", { name: "Actions for review-changes" });
	await expect(more).toBeVisible();
	await more.tap();
	await page.getByRole("menuitem", { name: "Edit skill" }).tap();
	await expect(page.getByRole("dialog")).toContainText("Edit review-changes");
	await page.getByRole("button", { name: "Cancel" }).tap();
	await expect(more).toBeVisible();
});

test("offers an enrolled team machine even when no peer environment is paired", async ({
	page,
}) => {
	await openSettings(page);
	await page.route("**/api/v1/workspaces/studio/machines", (r) =>
		r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: {
					machines: [
						{
							id: "west",
							name: "Studio West",
							kind: "byom",
							status: "online",
							createdAt: "2026-09-01T00:00:00.000Z",
						},
					],
					placements: {},
					canPlace: true,
					canProvision: true,
					provisionReason: null,
				},
			},
		}),
	);
	await page.goto("/studio/settings/agents");
	await page.getByRole("button", { name: "Machine", exact: true }).tap();
	const read = page.waitForRequest(
		(r) => new URL(r.url()).pathname === "/runner/machines/west/chat/providers",
	);
	await page.getByRole("button", { name: "Studio West", exact: true }).tap();
	await read;
	await expect(page.getByText("Running on Studio West")).toBeVisible();
});

test("keeps New key with its page title, reachable at 200% text, and only once on desktop", async ({
	page,
}) => {
	await openSettings(page);
	await page.goto("/studio/settings/agent-keys");
	// Use the user's text preference, not a screenshot transform.
	const setScale = async (scale: number) => {
		await page.evaluate((value) => {
			const prefs = JSON.parse(localStorage.getItem("grid.appearance") ?? "{}");
			localStorage.setItem("grid.appearance", JSON.stringify({ ...prefs, uiScale: value }));
		}, scale);
		await page.reload();
	};
	await setScale(1);
	const title = page.getByRole("heading", { name: "Agent keys", exact: true });
	const create = page.getByRole("button", { name: "New key", exact: true });
	await expect(create).toBeVisible();
	const t = (await title.boundingBox())!;
	const a = (await create.boundingBox())!;
	expect(Math.abs(t.y + t.height / 2 - a.y - a.height / 2)).toBeLessThan(8);
	expect(a.height).toBeGreaterThanOrEqual(44);

	await page.setViewportSize({ width: 320, height: 670 });
	await setScale(2);
	await expect(title).toBeVisible();
	const description = page.getByText(/Agents outside Grid \(Claude Desktop/);
	const large = (await create.boundingBox())!;
	const intro = (await description.boundingBox())!;
	expect(large.x).toBeGreaterThanOrEqual(0);
	expect(large.x + large.width).toBeLessThanOrEqual(320);
	expect(large.y + large.height).toBeLessThanOrEqual(intro.y + 1);
	await create.tap();
	await expect(page.getByRole("dialog")).toContainText("New agent key");
	await page.getByRole("button", { name: "Cancel" }).tap();
	await expect(page.getByRole("dialog")).toHaveCount(0);

	await page.setViewportSize({ width: 1280, height: 800 });
	await setScale(1);
	await expect(create).toHaveCount(1);
	await create.click();
	await expect(page.getByRole("dialog")).toContainText("New agent key");
});

test.describe("Desktop settings directory", () => {
	test.use({ viewport: { width: 1280, height: 840 }, isMobile: false, hasTouch: false });
	test("recovers a filtered directory and retains the owning destination on a deep link", async ({
		page,
	}) => {
		await openSettings(page);
		await page.goto("/studio/settings/connectors/github");
		const directory = page.getByRole("navigation", { name: "Settings", exact: true });
		await expect(directory.getByRole("link", { name: "Connectors", exact: true })).toHaveAttribute(
			"aria-current",
			"page",
		);
		const filter = directory.getByRole("searchbox", { name: "Filter settings pages" });
		await filter.fill("nonexistent");
		await expect(directory.getByRole("status")).toHaveText("No matching settings");
		await expect(page).toHaveURL(/\/studio\/settings\/connectors\/github$/);
		await directory.getByRole("button", { name: "Clear filter" }).click();
		await expect(filter).toBeFocused();
		await filter.fill("text size");
		const appearance = directory.getByRole("link", { name: "Appearance", exact: true });
		await appearance.click();
		await expect(page).toHaveURL(/\/studio\/settings\/appearance$/);
		await expect(
			page.getByRole("main").getByRole("heading", { name: "Appearance", exact: true, level: 1 }),
		).toBeVisible();
		await expect(appearance).toHaveAttribute("aria-current", "page");
		await expect(page.getByRole("switch", { name: "Reduce motion" })).toHaveCount(1);
	});
});

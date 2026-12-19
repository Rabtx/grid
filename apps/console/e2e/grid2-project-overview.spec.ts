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
	await page.screenshot({ path: `${dest}/${name}.png`, animations: "disabled" });
}

test("Grid 2 project overview uses the live workspace shell and preserves the linked project across viewport sizes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1363, height: 936 });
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
	await frame(page, "overview-1363");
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
	await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Primary navigation" })).toHaveCount(0);
	await expect(page.getByText("Project overview desktop view", { exact: true })).toBeVisible();
	await expect(page).toHaveURL(path);
	await page.setViewportSize({ width: 1363, height: 936 });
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
	const nav = page.getByRole("navigation", { name: "Destinations", exact: true });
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

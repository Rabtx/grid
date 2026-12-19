import { expect, test } from "@playwright/test";
import type { Task } from "../src/modules/projects/types/project.types";

test.use({
	colorScheme: "dark",
	isMobile: true,
	hasTouch: true,
	viewport: { width: 320, height: 568 },
});

test("a phone can correct a search, create and assign a task, and move it without dragging", async ({
	page,
}, testInfo) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addInitScript(() => {
		const original = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : original.call(this, key);
		};
	});
	const now = new Date().toISOString();
	const card = (number: number, title: string, status: string, position = 0): Task => ({
		number,
		key: `TASK-${number}`,
		title,
		description: null,
		status,
		position,
		owner: null,
		branch: null,
		createdAt: now,
		updatedAt: now,
	});
	const tasks = [
		card(1, "Design the camera controls", "backlog"),
		card(2, "Fix an unrelated route", "review", 37),
	];
	const role = {
		id: "riley",
		name: "Riley",
		icon: "code",
		specialty: "Designer",
		provider: "claude",
		brief: "",
		model: null,
		effort: null,
		mode: null,
		skills: [],
		connectors: null,
		autoStart: true,
		planFirst: true,
		parallel: 1,
		handoffTo: null,
		createdAt: now,
		updatedAt: now,
	};
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "one", username: "maya", email: "maya@example.com" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "one", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{ slug: "demo", name: "Demo", status: "active", createdAt: now, updatedAt: now },
		],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/chat/providers": [
			{ id: "claude", name: "Claude Code", available: true, models: [], modes: [] },
		],
		"/runner/roles": [role],
	};
	const work: unknown[] = [];
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request();
		const path = new URL(req.url()).pathname;
		const body = req.postDataJSON() ?? {};
		let value: unknown = data[path] ?? [];
		if (path === "/api/v1/workspaces/studio/projects/demo/tasks") {
			if (req.method() === "POST") {
				const added = card(tasks.length + 1, body.title, body.status);
				tasks.push(added);
				value = added;
			} else value = tasks;
		} else if (
			path.startsWith("/api/v1/workspaces/studio/projects/demo/tasks/") &&
			req.method() === "PATCH"
		) {
			const task = tasks.find((item) => item.number === Number(path.split("/").at(-1)));
			if (!task) throw new Error("Task not found");
			if (typeof body.status === "string") task.status = body.status;
			if (typeof body.position === "number") task.position = body.position;
			if ("ownerKind" in body)
				task.owner = body.ownerKind ? { kind: body.ownerKind, name: body.ownerName ?? null } : null;
			value = task;
		} else if (path === "/runner/teammates/riley/work" && req.method() === "POST") {
			work.push(body);
			value = { id: "run", state: "planning" };
		}
		await route.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: Date.now() }
					: { success: true, statusCode: 200, data: value },
		});
	});

	// A late initial intersection is not a gesture and must not erase a shared
	// link. Check the actual card is onscreen, not only the location string.
	await page.goto("/studio/board/demo?lane=review");
	const lanes = page.getByRole("navigation", { name: "Board lanes" });
	await expect(lanes.getByRole("button", { name: /In review/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByRole("link", { name: /TASK-2 Fix an unrelated route/ })).toBeInViewport();
	await page.reload();
	await expect(lanes.getByRole("button", { name: /In review/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByRole("link", { name: /TASK-2 Fix an unrelated route/ })).toBeInViewport();
	await lanes.getByRole("button", { name: /Backlog/ }).tap();
	await expect(page).toHaveURL(/lane=backlog/);
	const search = page.getByRole("searchbox", { name: "Search tasks" });
	await search.fill("nowhere");
	await expect(page.getByText("No tasks match these filters")).toBeVisible();
	await expect(search).toBeFocused();
	await search.fill("camera");
	await expect(page.getByText("Design the camera controls", { exact: true })).toBeVisible();
	await search.fill("unrelated");
	await expect(page.getByRole("link", { name: /TASK-2 Fix an unrelated route/ })).toBeInViewport();
	await search.clear();
	await search.blur();
	await page.getByRole("button", { name: /^(New task|Create issue)$/ }).tap();
	const form = page.getByRole("dialog", { name: "New issue in Demo" });
	const title = form.getByRole("textbox", { name: "Issue title" });
	await title.fill("Polish the mobile camera controls");
	await page.setViewportSize({ width: 320, height: 370 });
	const submit = form.getByRole("button", { name: "Create issue", exact: true });
	await expect(submit).toBeInViewport();
	await page.screenshot({ path: testInfo.outputPath("phone-create-task.png") });
	await submit.tap();
	await expect(form).toBeHidden();
	await page.setViewportSize({ width: 320, height: 568 });
	const cardLink = page.getByRole("link", { name: /TASK-3 Polish the mobile camera controls/ });
	await cardLink.tap();
	const detail = page.getByRole("dialog", { name: "Task 3", exact: true });
	await expect(detail).toBeVisible();
	await detail.getByRole("button", { name: "Assignee", exact: true }).tap();
	await page.locator("[popover]:popover-open").getByRole("button", { name: /Riley/ }).tap();
	await expect.poll(() => tasks[2].owner?.name).toBe("Riley");
	await expect
		.poll(() => work)
		.toEqual([
			{
				project: "demo",
				task: {
					number: 3,
					key: "TASK-3",
					title: "Polish the mobile camera controls",
					description: "",
				},
			},
		]);
	await page.screenshot({ path: testInfo.outputPath("phone-task-detail.png") });
	await detail.getByRole("button", { name: "Close task" }).tap();

	const options = page.getByRole("button", { name: "Board options", exact: true });
	await options.tap();
	await page.getByRole("menuitem", { name: "Given to agents" }).tap();
	await expect(page).toHaveURL(/owner=agents/);
	const clearOwner = page.getByRole("button", { name: "Clear owner filter: Given to agents" });
	await expect(clearOwner).toBeInViewport();
	const actions = page.getByRole("button", { name: "Actions for TASK-3" });
	await expect(actions).toBeInViewport();
	const box = await actions.boundingBox();
	expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
	await actions.tap();
	await page.getByRole("menuitem", { name: "In review", exact: true }).tap();
	await expect.poll(() => tasks[2].status).toBe("review");
	expect(tasks[2].position).toBe(38);
	const stages = page.getByRole("navigation", { name: "Board lanes" });
	await stages.getByRole("button", { name: /In review/ }).tap();
	await expect(cardLink).toBeInViewport();
	await expect(cardLink).toHaveAttribute("href", /owner=agents/);
	await page.screenshot({ path: testInfo.outputPath("phone-board.png") });
	await expect(page).toHaveURL(/lane=review/);
	await page.setViewportSize({ width: 1280, height: 840 });
	const issueFilter = page.getByRole("button", { name: "Filter issues" });
	await expect(issueFilter).toBeVisible();
	if ((await issueFilter.getAttribute("aria-expanded")) === "false") await issueFilter.click();
	await expect(page.getByRole("searchbox", { name: "Filter tasks" })).toBeVisible();
	await page.setViewportSize({ width: 390, height: 806 });
	await expect(stages.getByRole("button", { name: /In review/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(cardLink).toBeInViewport();
	await cardLink.tap();
	await expect(detail).toBeVisible();
	await expect(page).toHaveURL(/tasks\/3.*lane=review/);
	await page.reload();
	await expect(detail).toBeVisible();
	await detail.getByRole("button", { name: "Close task" }).tap();
	await expect(stages.getByRole("button", { name: /In review/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(clearOwner).toBeVisible();
	await expect(cardLink).toBeInViewport();
	await page.screenshot({ path: testInfo.outputPath("board-filtered-390.png") });
	await options.tap();
	await page.getByRole("menuitem", { name: "Project activity", exact: true }).tap();
	const activity = page.locator(".board-project-activity");
	await expect(activity.getByRole("heading", { name: "Project activity" })).toBeVisible();
	await expect(activity.getByText(/done in the last 7 days/)).toBeVisible();
	await activity.getByRole("button", { name: "Close", exact: true }).tap();
	await expect(activity).toBeHidden();
	await expect(clearOwner).toBeVisible();
	await options.tap();
	await page.getByRole("menuitem", { name: "List", exact: true }).tap();
	await expect(page.getByRole("button", { name: "Status of TASK-3: In review" })).toBeVisible();
	await options.tap();
	await page.getByRole("menuitem", { name: "By owner" }).tap();
	await expect(stages.getByRole("button", { name: /Riley/ })).toBeVisible();
	await clearOwner.tap();
	await expect(page).not.toHaveURL(/owner=agents/);
	await expect(page.getByText("By owner view", { exact: true })).toBeVisible();

	for (const width of [320, 375, 768, 1280]) {
		await page.setViewportSize({ width, height: 760 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true,
		);
	}
	await expect(options).toBeHidden();
	await expect(issueFilter).toBeVisible();
	if ((await issueFilter.getAttribute("aria-expanded")) === "false") await issueFilter.click();
	await expect(page.getByRole("searchbox", { name: "Filter tasks" })).toBeVisible();
	expect(errors).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";

import type { Task } from "../src/modules/projects/types/project.types";

test.use({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });

/** Test the built Board using a deterministic project, without a live task or runner write. */
async function seed(page: Page) {
	const at = "2026-12-12T12:00:00.000Z";
	const project = "release";
	const tasks: Task[] = [
		["Preserve the workspace on refresh", "backlog", "agent", "Ada"],
		["Show review status in the release queue", "ready", "human", "Maya"],
		["Open release evidence from the inspector", "ready", "human", "Maya"],
		["Bring keyboard focus back to the active task", "in_progress", "agent", "Ada"],
		["Review the light theme contrast", "review", "human", "Kai"],
		["Keep mobile navigation stable", "done", "human", "Maya"],
	].map(([title, status, kind, name], i) => ({
		createdAt: at,
		updatedAt: at,
		project,
		position: i,
		number: i + 1,
		key: `TASK-${i + 1}`,
		title,
		description: "Keep the project and filters intact when switching between views.",
		status,
		owner: { kind: kind === "human" ? "human" : "agent", name },
		branch: null,
	}));
	const writes: string[] = [];
	const failures = new Map<number, string>();
	let holdRead: (() => Promise<void>) | undefined;
	function deferTaskRead() {
		const requested = Promise.withResolvers<void>();
		const response = Promise.withResolvers<void>();
		holdRead = () => {
			holdRead = undefined;
			requested.resolve();
			return response.promise;
		};
		return { requested: requested.promise, release: response.resolve };
	}
	await page.clock.setFixedTime(new Date("2026-12-16T12:00:00.000Z"));
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "maya", username: "Maya", email: "maya@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: "2030-12-18T00:00:00Z",
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{
				slug: project,
				name: "Release engineering",
				status: "active",
				createdAt: at,
				updatedAt: at,
			},
		],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/projects/folders": { release: "/projects/release" },
	};
	const path = "/api/v1/workspaces/studio/projects/release/tasks";
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request();
		const url = new URL(req.url()).pathname;
		let result: unknown = data[url] ?? [];
		if (url === path && req.method() === "POST") {
			const body = req.postDataJSON();
			const n = tasks.length + 1;
			const added: Task = {
				number: n,
				key: `TASK-${n}`,
				title: body.title,
				status: body.status,
				description: body.description ?? null,
				position: n,
				owner: body.ownerKind ? { kind: body.ownerKind, name: body.ownerName } : null,
				branch: null,
				createdAt: at,
				updatedAt: at,
			};
			tasks.push(added);
			result = added;
			writes.push("add");
		} else if (url === path) {
			await holdRead?.();
			result = tasks;
		} else if (url.startsWith(path + "/") && req.method() === "PATCH") {
			const task = tasks.find((item) => item.number === Number(url.split("/").at(-1)));
			if (!task) throw new Error("Unknown task");
			const failure = failures.get(task.number);
			if (failure) {
				failures.delete(task.number);
				await route.fulfill({
					status: 409,
					json: { success: false, statusCode: 409, message: failure },
				});
				return;
			}
			Object.assign(task, req.postDataJSON());
			result = task;
			writes.push("edit");
		}
		await route.fulfill({
			json:
				url === "/runner/health"
					? { ok: true, startedAt: 1 }
					: { success: true, statusCode: 200, data: result },
		});
	});
	return { tasks, writes, failures, deferTaskRead };
}

test("the filtered desktop queue stays interactive while inspecting and editing a task", async ({
	page,
}, testInfo) => {
	const { tasks, failures, deferTaskRead } = await seed(page);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.goto("/studio/board/release");
	const queue = page.locator(".board-work-queue");
	const layout = queue.getByRole("group", { name: "Task layout" });
	const activity = queue.getByRole("button", { name: "Project activity" });
	await expect(queue.getByRole("link", { name: /TASK-1 Preserve/ })).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("desktop-board.png") });
	await activity.click();
	await expect(queue.getByText("No agent working")).toBeVisible();
	await activity.click();
	await expect(queue.getByText("No agent working")).toBeHidden();
	await layout.getByRole("button", { name: "By owner" }).click();
	await expect(page).toHaveURL(/view=owner/);
	await layout.getByRole("button", { name: "List" }).click();
	await queue.getByRole("button", { name: "Filter by owner", exact: true }).click();
	const picker = page.locator("[popover]:popover-open");
	await picker.getByRole("button", { name: "Assigned to me", exact: true }).click();
	const search = queue.getByRole("searchbox", { name: "Filter tasks" });
	await search.fill("nowhere");
	await expect(queue.getByText("No tasks match these filters")).toBeVisible();
	await search.fill("release");
	const first = queue.getByRole("link", { name: /Show review status/ });
	const next = queue.getByRole("link", { name: /Open release evidence/ });
	await expect(first).toBeVisible();
	await expect(next).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("desktop-queue.png") });
	await first.focus();
	await page.keyboard.press("Enter");
	const two = page.getByRole("dialog", { name: "Task 2", exact: true });
	await expect(two).toHaveAttribute("aria-modal", "false");
	await expect(first).toHaveAttribute("aria-current", "page");
	await page.screenshot({ path: testInfo.outputPath("desktop-inspector.png") });
	const draftField = "Message an agent about this task";
	await two
		.getByRole("textbox", { name: draftField })
		.fill("Only this task needs different checks.");
	const failure = "This release task changed before its status was saved.";
	failures.set(2, failure);
	await two.getByRole("button", { name: "Status", exact: true }).click();
	await picker.getByRole("button", { name: "In review", exact: true }).click();
	await expect(two.getByText(failure)).toBeVisible();
	expect(tasks[1].status).toBe("ready");
	await next.click();
	const three = page.getByRole("dialog", { name: "Task 3", exact: true });
	await expect(three).toBeVisible();
	await expect(three.getByText(failure)).toBeHidden();
	await expect(three.getByRole("textbox", { name: draftField })).toHaveValue("");
	await three.getByRole("textbox", { name: draftField }).fill("A second task holds its own note.");
	await first.click();
	await expect(two.getByRole("textbox", { name: draftField })).toHaveValue(
		"Only this task needs different checks.",
	);
	await next.click();
	await expect(three.getByRole("textbox", { name: draftField })).toHaveValue(
		"A second task holds its own note.",
	);
	await expect(next).toHaveAttribute("aria-current", "page");
	const refreshing = deferTaskRead();
	try {
		await three.getByRole("button", { name: "Status", exact: true }).click();
		await picker.getByRole("button", { name: "In progress", exact: true }).click();
		await expect.poll(() => tasks[2].status).toBe("in_progress");
		await refreshing.requested;
		await page.keyboard.press("Escape");
		// The old Board may still be visible during this navigation. Two drawn
		// frames let an early focus attempt run before the regrouped row arrives.
		await page.evaluate(
			() =>
				new Promise<void>((done) =>
					requestAnimationFrame(() => requestAnimationFrame(() => done())),
				),
		);
	} finally {
		refreshing.release();
	}
	await expect(three).toBeHidden();
	await expect(next).toBeFocused();
	await expect(search).toHaveValue("release");
	await expect(page).toHaveURL(/view=list.*owner=me.*q=release/);
	await page.reload();
	await expect(search).toHaveValue("release");
	await expect(next).toBeVisible();
	expect(errors).toEqual([]);
});

test("resizing preserves the task draft and the native modality of the task sheet", async ({
	page,
}) => {
	const { writes } = await seed(page);
	await page.goto("/studio/board/release/tasks/2?view=list&q=release");
	const dialog = page.getByRole("dialog", { name: "Task 2", exact: true });
	const input = dialog.getByRole("textbox", { name: "Message an agent about this task" });
	await expect(dialog).toHaveAttribute("aria-modal", "false");
	await input.fill("Review the handoff before sending.");
	for (const width of [1024, 390, 1440]) {
		await page.setViewportSize({ width, height: 850 });
		await expect(dialog).toHaveAttribute("aria-modal", width === 1440 ? "false" : "true");
		await expect(input).toHaveValue("Review the handoff before sending.");
		await expect.poll(() => dialog.evaluate((node) => node.matches(":modal"))).toBe(width !== 1440);
	}
	expect(writes).toEqual([]);
});

test("desktop create leads with the task and saves the chosen status and named owner", async ({
	page,
}, testInfo) => {
	const { tasks, writes } = await seed(page);
	await page.goto("/studio/board/release");
	await expect(page.getByRole("link", { name: /TASK-1 Preserve/ })).toBeVisible();
	await page.getByRole("button", { name: "New task", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "New task in Release engineering" });
	await dialog.getByRole("textbox", { name: "Task title" }).fill("Verify release handoff");
	await dialog
		.getByRole("textbox", { name: "Description" })
		.fill("Keep the reviewer with the work.");
	const picker = page.locator("[popover]:popover-open");
	await dialog.getByRole("button", { name: "Starting status", exact: true }).click();
	await picker.getByRole("button", { name: "Todo", exact: true }).click();
	await dialog.getByRole("button", { name: "Owner type", exact: true }).click();
	await picker.getByRole("button", { name: "Person", exact: true }).click();
	await dialog.getByRole("textbox", { name: "Owner name" }).fill("Maya");
	await page.screenshot({ path: testInfo.outputPath("desktop-create.png") });
	await dialog.getByRole("button", { name: "Add task", exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect
		.poll(() => tasks.at(-1))
		.toMatchObject({
			title: "Verify release handoff",
			status: "ready",
			owner: { kind: "human", name: "Maya" },
		});
	expect(writes).toEqual(["add"]);
});

test("the explicit Board shortcut restores this project's same filter, owner, lane, and view after a task handoff", async ({
	page,
}) => {
	const { writes } = await seed(page);
	await page.goto("/studio/board/release?view=list&owner=me&lane=ready");
	const filter = page.getByRole("searchbox", { name: "Filter tasks" });
	await filter.fill("release");
	await expect(page).toHaveURL(/q=release/);
	const target = page.getByRole("link", { name: /TASK-2 Show review status/ });
	await expect(target).toBeVisible();
	const lens = Object.fromEntries(new URL(page.url()).searchParams);
	expect(lens).toEqual({ view: "list", owner: "me", lane: "ready", q: "release" });
	await target.focus();
	await target.press("Enter");
	const task = page.getByRole("dialog", { name: "Task 2", exact: true });
	await task
		.getByRole("textbox", { name: "Message an agent about this task" })
		.fill("Review this release.");
	await task.getByRole("button", { name: "Start a thread", exact: true }).click();
	await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue(
		/TASK-2: Show review status[\s\S]*Review this release\./,
	);
	const nav = page.getByRole("navigation", { name: "Destinations", exact: true });
	await nav.getByRole("link", { name: "Inbox", exact: true }).click();
	await expect(page).toHaveURL(/\/studio\/inbox/);
	await nav.getByRole("link", { name: "Board", exact: true }).click();
	await expect(filter).toHaveValue("release");
	expect(new URL(page.url()).pathname).toBe("/studio/board/release");
	expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(lens);
	await page.reload();
	await expect(filter).toHaveValue("release");
	await expect(target).toBeVisible();
	await expect(page.getByRole("link", { name: /TASK-1 Preserve/ })).toBeHidden();
	expect(writes).toEqual([]);
});

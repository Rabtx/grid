import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const at = "2026-12-17T10:00:00Z";

async function localWorkspace(page: Page, empty = false) {
	const workspace = {
		id: "studio",
		slug: "studio",
		name: "Studio",
		role: "owner",
		isDefault: true,
	};
	const project = { id: "demo", slug: "demo", name: "Demo", status: "active" };
	const user = { id: "owner", username: "mira", email: "mira@example.test" };
	const hitWrites: string[] = [];
	const job = {
		id: "proof",
		name: "Read the release notes",
		ownerId: "owner",
		workspace: "studio",
		createdAt: at,
		updatedAt: at,
		enabled: true,
		prompt: "Compare the release notes to the preview.",
		provider: "claude",
		project: "demo",
		model: null,
		effort: null,
		mode: null,
		workspaceMode: "folder",
		triggers: [{ kind: "schedule", cadence: "daily", time: "10:00", timezone: "UTC" }],
		options: {
			icon: null,
			role: null,
			branch: null,
			pullRequest: false,
			waitForReview: false,
			minutes: 10,
			budgetUsd: 1,
			offLimits: ["notes"],
		},
		nextRunAt: null,
		lastRun: null,
		recent: [],
	};
	const run = {
		id: "read",
		automationId: "proof",
		status: "succeeded",
		trigger: "schedule",
		startedAt: at,
		finishedAt: at,
		scheduledFor: null,
		summary: "Checked the preview",
		error: null,
		pullNumber: null,
		costUsd: 0,
		sessionId: "thread-one",
		steps: [],
	};
	const machine = (hostname: string) => ({
		info: {
			hostname,
			system: "Linux",
			cores: 4,
			cpuPercent: 4,
			memory: { totalBytes: 4e9, usedBytes: 1e9 },
			disk: { totalBytes: 40e9, freeBytes: 30e9 },
			runnerVersion: "test",
		},
		prefs: {},
		projectsDir: "/projects/demo",
	});
	const agents = [
		{
			id: "claude",
			name: "Claude Code",
			available: true,
			models: [{ id: "demo", name: "Demo model" }],
			modes: [],
		},
	];
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user,
			accessToken: "runtime-review-only",
			accessTokenExpiresAt: new Date(Date.now() + 600000).toISOString(),
		},
		"/api/v1/workspaces": [workspace],
		"/api/v1/workspaces/studio": workspace,
		"/api/v1/workspaces/studio/projects": [project],
		"/api/v1/users/me": user,
		"/api/v1/workspaces/studio/machines": {
			machines: [
				{ id: "west", name: "Studio West", kind: "byom", status: "online", createdAt: at },
			],
			placements: {},
			canProvision: true,
			canPlace: true,
		},
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/environments/placements": {},
		"/runner/machine": machine("Local review"),
		"/runner/machines/west/machine": machine("Studio West"),
		"/runner/chat/providers": agents,
		"/runner/machines/west/chat/providers": agents,
		"/runner/chat/accounts": { accounts: [], supported: [], usage: [] },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/automations": empty ? [] : [job],
		"/runner/automations/proof/runs": [run],
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (k) {
			return k.startsWith("grid:feature-tour:") ? "seen" : get.call(this, k);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, (r) => {
		const path = new URL(r.request().url()).pathname;
		if (r.request().method() !== "GET" && path !== "/api/v1/auth/refresh") {
			hitWrites.push(path);
			return r.fulfill({
				status: 403,
				json: { success: false, statusCode: 403, message: "The fixture blocks writes." },
			});
		}
		return r.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: 1 }
					: { success: true, statusCode: 200, data: data[path] ?? [] },
		});
	});
	return hitWrites;
}

test("an enrolled machine keeps its identity, scope, and working deep link", async ({ page }) => {
	const writes = await localWorkspace(page);
	await page.goto("/studio/machines");
	await page.getByRole("button", { name: "Choose machine" }).tap();
	const read = page.waitForRequest(
		(r) => new URL(r.url()).pathname === "/runner/machines/west/machine",
	);
	await page.getByRole("button", { name: "Studio West", exact: true }).tap();
	await read;
	await expect(page.getByRole("heading", { name: "Studio West", exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByRole("heading", { name: "Studio West", exact: true })).toBeVisible();
	expect(writes).toEqual([]);
});

test("an empty workspace can recover from a deleted automation link", async ({ page }) => {
	const writes = await localWorkspace(page, true);
	await page.goto("/studio/automations/does-not-exist");
	await expect(page.getByText("This automation is gone", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "All automations", exact: true }).tap();
	await expect(page).toHaveURL(/\/studio\/automations\/?$/);
	await expect(page.getByText("Let an agent take the recurring work")).toBeVisible();
	expect(writes).toEqual([]);
});

test("retries a history failure without losing the recipe or starting a run", async ({ page }) => {
	const writes = await localWorkspace(page);
	let fail = true;
	await page.route("**/runner/automations/proof/runs", async (r) =>
		fail
			? r.fulfill({
					status: 503,
					json: { success: false, statusCode: 503, message: "History temporarily unavailable" },
				})
			: r.fallback(),
	);
	await page.goto("/studio/automations/proof");
	await expect(
		page.getByRole("main").getByRole("heading", { name: "Read the release notes", exact: true }),
	).toBeVisible();
	await expect(page.getByRole("alert")).toContainText("Run history unavailable");
	await expect(page.getByText("No runs yet", { exact: true })).toHaveCount(0);
	fail = false;
	await page.getByRole("button", { name: "Try history again" }).tap();
	await expect(page.getByRole("region", { name: "Runs" })).toBeVisible();
	await expect(page.getByRole("alert")).toHaveCount(0);
	await expect(page.getByText("Compare the release notes to the preview.")).toBeVisible();
	expect(writes).toEqual([]);
});

test("an activity read failure is not reported as no work, and can recover on demand", async ({
	page,
}) => {
	const writes = await localWorkspace(page);
	let fail = true;
	await page.route("**/runner/chat/activity?*", (r) =>
		fail
			? r.fulfill({ status: 503, json: { success: false, statusCode: 503, message: "Offline" } })
			: r.fallback(),
	);
	await page.goto("/studio/agents");
	await expect(page.getByText("Live work could not be confirmed")).toBeVisible();
	await expect(page.getByText("No agents working right now", { exact: true })).toHaveCount(0);
	fail = false;
	await page.getByRole("button", { name: "Try again" }).tap();
	await expect(page.getByText("No agents working right now", { exact: true })).toBeVisible();
	expect(writes).toEqual([]);
});

test("tablet users can see Run now and edit the recipe without running anything", async ({
	page,
}) => {
	const writes = await localWorkspace(page);
	await page.setViewportSize({ width: 830, height: 820 });
	await page.goto("/studio/automations/proof");
	await expect(page.getByRole("button", { name: "Run now", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Edit automation", exact: true }).tap();
	await expect(
		page.getByRole("dialog").getByRole("textbox", { name: "Name", exact: true }),
	).toHaveValue("Read the release notes");
	await page.getByText("Automation icon", { exact: true }).click();
	await expect(page.getByRole("button", { name: "Digest", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).tap();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	expect(writes).toEqual([]);
});

test("desktop shows the actual workspace schedule when only templates fail", async ({ page }) => {
	const writes = await localWorkspace(page);
	await page.setViewportSize({ width: 1280, height: 830 });
	await page.route("**/runner/automations/templates", (r) =>
		r.fulfill({
			status: 503,
			json: { success: false, statusCode: 503, message: "Templates unavailable" },
		}),
	);
	await page.goto("/studio/automations");
	await expect(page.getByRole("heading", { name: "Saved automations" })).toBeVisible();
	await expect(page.getByRole("alert")).toContainText("Templates unavailable");
	await page
		.getByRole("link", { name: /Read the release notes/ })
		.filter({ visible: true })
		.last()
		.click();
	await expect(
		page.getByRole("main").getByRole("heading", { name: "Read the release notes", exact: true }),
	).toBeVisible();
	expect(writes).toEqual([]);
});

test("a missing provider and failed catalog are distinct and retryable", async ({ page }) => {
	const writes = await localWorkspace(page);
	let offline = true;
	await page.route("**/runner/chat/providers", (r) =>
		offline
			? r.fulfill({
					status: 503,
					json: { success: false, statusCode: 503, message: "Catalog unreachable" },
				})
			: r.fallback(),
	);
	await page.goto("/studio/agents/not-installed");
	await expect(page.getByRole("alert")).toContainText("Agent catalog unavailable");
	await expect(page.getByText("No matching agent in this workspace")).toHaveCount(0);
	offline = false;
	await page.getByRole("button", { name: "Reload agents" }).tap();
	await expect(page.getByText("No matching agent in this workspace")).toBeVisible();
	await expect(page.getByRole("alert")).toHaveCount(0);
	expect(writes).toEqual([]);
});

test("an incomplete machine read leaves the workspace and recovery action usable", async ({
	page,
}) => {
	const writes = await localWorkspace(page);
	await page.route("**/runner/machine", (r) =>
		r.fulfill({
			json: { success: true, statusCode: 200, data: { info: { hostname: "Legacy fixture" } } },
		}),
	);
	await page.goto("/studio/machines");
	await expect(page.getByRole("alert")).toContainText("resource counters");
	await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
	await expect(page.getByText("Runner version unavailable")).toBeVisible();
	await expect(page.getByRole("region", { name: "Machine resources" })).toHaveCount(0);
	expect(writes).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";

test.use({
	viewport: { width: 390, height: 844 },
	isMobile: true,
	hasTouch: true,
	colorScheme: "dark",
});

async function studio(page: Page, broken: string[], emptyTeam = false, workspaceRole = "owner") {
	const failures = new Set(broken);
	const role = {
		id: "reviewer",
		name: "Robin",
		icon: "code",
		specialty: "Quality engineer",
		provider: "codex",
		model: null,
		brief: "Check the original ask.",
		skills: [],
		connectors: null,
		parallel: 1,
	};
	const owner = {
		id: "maya",
		userId: "maya",
		displayName: "Maya Chen",
		role: workspaceRole,
		username: "maya",
		email: "maya@example.test",
	};
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: owner,
			accessToken: "local-test",
			accessTokenExpiresAt: new Date(Date.now() + 9e5).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: workspaceRole, isDefault: true },
		],
		"/api/v1/workspaces/studio/members": [owner],
		"/api/v1/users/me": { profile: { displayName: "Maya Chen", avatarUrl: null } },
		"/runner/roles": emptyTeam ? [] : [role],
		"/runner/teammates/reviewer/lessons": [
			{
				id: "note",
				teammateId: "reviewer",
				text: "Show the original request.",
				state: "kept",
				createdAt: "2026-12-17T10:00:00Z",
			},
		],
		"/runner/projects/folders": {},
		"/runner/chat/accounts": { accounts: [], supported: [], usage: [] },
		"/runner/inbox": { items: [], unread: 0, github: true },
		"/runner/inbox/unread": { unread: 0 },
		"/runner/skills": {
			skills: [{ id: "writing", name: "Release notes", description: "Readable summaries" }],
		},
		"/runner/connectors": {
			connections: [{ id: "files", name: "Workspace files", enabled: true }],
		},
	};
	await page.addInitScript(() => {
		const read = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : read.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const path = new URL(route.request().url()).pathname;
		if (failures.has(path))
			return route.fulfill({ status: 503, json: { message: "The workspace is reconnecting." } });
		if (path === "/runner/health")
			return route.fulfill({ json: { ok: true, startedAt: Date.now() } });
		return route.fulfill({ json: { success: true, statusCode: 200, data: data[path] ?? [] } });
	});
	return failures;
}

test("a failed roster is not an empty team or a departed teammate", async ({ page }) => {
	const failures = await studio(page, ["/runner/roles"]);
	await page.goto("/studio/team");
	await expect(page.getByRole("alert").filter({ hasText: "Teammates unavailable" })).toBeVisible();
	await expect(page.getByText("No teammates yet", { exact: true })).toHaveCount(0);
	await page.goto("/studio/team/reviewer");
	await expect(page.getByRole("alert").filter({ hasText: "Teammates unavailable" })).toBeVisible();
	await expect(page.getByText("Teammate not found", { exact: true })).toHaveCount(0);
	failures.delete("/runner/roles");
	await page.getByRole("button", { name: "Retry teammates" }).tap();
	await expect(page.getByRole("heading", { name: "Robin", exact: true })).toBeVisible();
});

test("an empty team can still add a specialist", async ({ page }) => {
	await studio(page, [], true);
	await page.goto("/studio/team");
	await expect(page.getByText("No teammates yet", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Add one" }).tap();
	await expect(page.getByRole("dialog", { name: "New teammate" })).toBeVisible();
});

test("People and Memory retry their own failed request without losing the selected view", async ({
	page,
}) => {
	const members = "/api/v1/workspaces/studio/members",
		memory = "/runner/teammates/reviewer/lessons";
	const failures = await studio(page, [members, memory]);
	await page.goto("/studio/team");
	const people = page.getByRole("region", { name: "People", exact: true });
	await expect(people.getByRole("alert")).toContainText("People unavailable");
	failures.delete(members);
	await people.getByRole("button", { name: "Retry people" }).tap();
	await expect(people.getByText("Maya Chen (you)", { exact: true })).toBeVisible();
	await page.getByRole("link", { name: /Robin/ }).last().tap();
	await page.getByRole("button", { name: "Memory", exact: true }).tap();
	await expect(page).toHaveURL(/\/studio\/team\/reviewer\?tab=memory$/);
	await expect(page.getByRole("alert").filter({ hasText: "Memory unavailable" })).toBeVisible();
	failures.delete(memory);
	await page.getByRole("button", { name: "Retry memory" }).tap();
	await expect(page.getByText("Show the original request.", { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByText("Show the original request.", { exact: true })).toBeVisible();
});

test("editor distinguishes unavailable choices from no installed skills or tools", async ({
	page,
}) => {
	const failures = await studio(page, ["/runner/skills", "/runner/connectors"]);
	await page.goto("/studio/team");
	await page.getByRole("button", { name: "New teammate", exact: true }).tap();
	const sheet = page.getByRole("dialog", { name: "New teammate" });
	await expect(sheet.getByRole("alert").filter({ hasText: "Skills unavailable" })).toBeVisible();
	failures.delete("/runner/skills");
	await sheet.getByRole("button", { name: "Retry skills" }).tap();
	await expect(sheet.getByRole("button", { name: /Release notes/ })).toBeVisible();
	await sheet.getByRole("switch", { name: "Every connector" }).tap();
	await expect(
		sheet.getByRole("alert").filter({ hasText: "Connectors unavailable" }),
	).toBeVisible();
	failures.delete("/runner/connectors");
	await sheet.getByRole("button", { name: "Retry connectors" }).tap();
	await expect(sheet.getByRole("button", { name: /Workspace files/ })).toBeVisible();
});

test.describe("desktop workbench", () => {
	test.use({ viewport: { width: 1280, height: 840 }, isMobile: false, hasTouch: false });
	test("viewers can inspect the directory and lessons without being offered write actions", async ({
		page,
	}) => {
		await studio(page, [], false, "viewer");
		await page.goto("/studio/team");
		await expect(page.getByRole("heading", { name: "Teammates", exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "New teammate", exact: true })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "Invite", exact: true })).toHaveCount(0);
		await page.goto("/studio/team/reviewer?tab=memory");
		await expect(page.getByText("Show the original request.", { exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "Forget this", exact: true })).toHaveCount(0);
		await expect(page.getByRole("textbox", { name: "Teach Robin", exact: true })).toHaveCount(0);
	});

	test("a link restores the inspected activity; changing projects discards the old bulk selection", async ({
		page,
	}) => {
		await studio(page, []);
		const row = (id: string, project: string) => ({
			id,
			project,
			kind: "turn_done",
			title: "Review " + project,
			body: "The teammate finished.",
			url: "/team/reviewer",
			readAt: null,
			createdAt: "2026-12-17T10:00:00Z",
		});
		const rows = [row("a", "atlas"), row("b", "beacon")];
		await page.route("**/runner/inbox", (route) =>
			route.fulfill({ json: { data: { items: rows, unread: 2, github: true } } }),
		);
		await page.goto("/studio/inbox?view=all");
		await page.locator("[data-feed-id=b]").click();
		await expect(page.locator("article h2")).toHaveText("Review beacon");
		await page.reload();
		await expect(page.locator("article h2")).toHaveText("Review beacon");
		await page.getByRole("button", { name: "Select", exact: true }).click();
		await page.getByRole("checkbox", { name: "Review atlas" }).click();
		await page.getByRole("link", { name: /beacon/i }).click();
		await expect(page.locator("[data-feed-id=a]")).toHaveCount(0);
		await expect(page.getByRole("checkbox")).toHaveCount(0);
		await expect(page.locator("article h2")).toHaveText("Review beacon");
	});

	test("failed completion and deletion leave activity in place and recover without leaving the workspace", async ({
		page,
	}) => {
		await studio(page, []);
		const item = {
			id: "one",
			project: "atlas",
			kind: "turn_done",
			title: "Review atlas",
			body: "One item",
			url: "/team/reviewer",
			readAt: null,
			createdAt: "2026-12-17T10:00:00Z",
		};
		let removed = false,
			fail = true;
		await page.route("**/runner/inbox", (r) =>
			r.fulfill({
				json: { data: { items: removed ? [] : [item], unread: removed ? 0 : 1, github: true } },
			}),
		);
		await page.route("**/runner/inbox/read", (r) =>
			r.fulfill({ status: 503, json: { message: "Read failed" } }),
		);
		await page.route("**/runner/inbox/remove", (r) => {
			if (fail) return r.fulfill({ status: 503, json: { message: "Delete failed" } });
			removed = true;
			return r.fulfill({ json: { data: { removed: 1, unread: 0 } } });
		});
		await page.goto("/studio/inbox");
		const detail = page.locator("article");
		await detail.getByRole("button", { name: "Mark done", exact: true }).click();
		await expect(page.getByText("Inbox change not saved", { exact: true })).toBeVisible();
		await expect(detail.locator("h2")).toHaveText("Review atlas");
		await detail.getByRole("button", { name: "Delete", exact: true }).click();
		await expect(page.getByText(/Could not delete every selected item/)).toBeVisible();
		await expect(detail.locator("h2")).toHaveText("Review atlas");
		fail = false;
		await detail.getByRole("button", { name: "Delete", exact: true }).click();
		await expect(page.locator("[data-feed-id=one]")).toHaveCount(0);
	});
});

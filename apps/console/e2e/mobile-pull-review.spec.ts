import { expect, test } from "@playwright/test";

test.use({
	viewport: { width: 390, height: 844 },
	isMobile: true,
	hasTouch: true,
	colorScheme: "dark",
});

test("on a phone an independent reviewer can read a split diff, keep a draft and submit a comment without approving", async ({
	page,
}) => {
	const stamp = "2026-12-17T12:00:00.000Z";
	const base = "/runner/github/pulls/demo";
	const project = {
		slug: "demo",
		name: "Studio",
		status: "active",
		createdAt: stamp,
		updatedAt: stamp,
	};
	const file = {
		path: "src/navigation.ts",
		patch: "@@ -1 +1 @@\n-open(view);\n+open(project, view);",
		added: 1,
		removed: 1,
	};
	const detail = {
		number: 17,
		title: "Keep project context",
		author: "Robin",
		branch: "ui/navigation",
		base: "main",
		draft: false,
		review: "REVIEW_REQUIRED",
		checks: "passing",
		labels: [],
		additions: 1,
		deletions: 1,
		updatedAt: stamp,
		createdAt: stamp,
		url: "https://example.invalid/17",
		state: "OPEN",
		body: "Restore the project and its selected view.",
		mergeable: "MERGEABLE",
		checkList: [],
		conversation: [],
		files: [{ path: file.path, additions: 1, deletions: 1 }],
	};
	const review = { viewer: "Maya", pullId: "demo-17", viewed: [], threads: [], reviews: [] };
	const submit: unknown[] = [];
	let failDiff = false;
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "maya", username: "Maya", email: "maya@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [project],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		[base]: [detail],
		[base + "/17"]: detail,
		[base + "/17/review"]: review,
		[base + "/17/diff"]: [file],
		[base + "/17/history"]: {
			base: "main",
			ahead: 1,
			behind: 0,
			baseTip: null,
			commits: [],
			mergeBase: null,
		},
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request(),
			path = new URL(req.url()).pathname;
		if (path === "/runner/health") return route.fulfill({ json: { ok: true, startedAt: 1 } });
		if (path === base + "/17/diff" && failDiff)
			return route.fulfill({
				status: 503,
				json: { success: false, message: "The diff is unavailable." },
			});
		if (req.method() === "POST" && path === base + "/17/review") submit.push(req.postDataJSON());
		return route.fulfill({ json: { success: true, statusCode: 200, data: data[path] ?? [] } });
	});
	await page.goto("/studio/pulls/demo");
	await page.getByRole("link", { name: /Keep project context/ }).tap();
	await page.getByRole("link", { name: /View changes/ }).tap();
	const diff = page.getByRole("region", { name: file.path, exact: true });
	await expect(diff).toBeVisible();
	await expect(diff.locator("code").filter({ hasText: /^open\(view\);$/ })).toBeVisible();
	await expect(diff.locator("code").filter({ hasText: /^open\(project, view\);$/ })).toBeVisible();
	await page.getByRole("button", { name: "View", exact: true }).tap();
	await page.getByRole("menuitem", { name: "Side by side", exact: true }).tap();
	const pair = diff.locator("[data-diff-pair]").first();
	await expect(pair).toBeVisible();
	await expect(pair.locator("code").nth(0)).toHaveText("open(view);");
	await expect(pair.locator("code").nth(1)).toHaveText("open(project, view);");
	await page.getByRole("button", { name: "Comment on a line", exact: true }).tap();
	await diff.getByRole("button", { name: "Comment on line 1", exact: true }).last().tap();
	await diff.getByRole("textbox", { name: "Your comment" }).fill("Keep the project on reload.");
	await diff.getByRole("button", { name: "Comment", exact: true }).tap();
	await expect(diff.getByText("Keep the project on reload.", { exact: true })).toBeVisible();
	await page.reload();
	await expect(diff.getByText("Keep the project on reload.", { exact: true })).toBeVisible();
	expect(submit).toEqual([]);
	await page.getByRole("button", { name: "Finish review", exact: true }).tap();
	const dialog = page.getByRole("dialog", { name: "Finish review" });
	await expect(dialog.getByRole("button", { name: "Comment", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await dialog.getByRole("button", { name: "Submit review", exact: true }).tap();
	await expect
		.poll(() => submit)
		.toEqual([
			{
				event: "COMMENT",
				body: "",
				comments: [
					{ path: file.path, line: 1, side: "RIGHT", body: "Keep the project on reload." },
				],
			},
		]);
	failDiff = true;
	await page.reload();
	await expect(page.getByText("The diff is unavailable.", { exact: true })).toBeVisible();
	failDiff = false;
	await page.getByRole("button", { name: "Try again", exact: true }).tap();
	await expect(diff).toBeVisible();
	review.viewer = "Robin";
	await page.reload();
	await expect(diff).toBeVisible();
	await expect(page.getByRole("button", { name: "Finish review", exact: true })).toHaveCount(0);
});

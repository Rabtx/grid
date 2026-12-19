import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });

/** Only the runner and API boundary are substituted; the app, routing, roles and
 * editors are the production build. No GitHub review or release is written. */
async function fixture(page: Page) {
	const at = "2026-12-17T12:00:00.000Z";
	const base = "/runner/github/pulls/demo";
	const file = {
		path: "src/route.ts",
		patch: "@@ -5,2 +9,2 @@\n-oldRoute();\n-return result;\n+newRoute();\n+return  result;",
		added: 2,
		removed: 2,
	};
	const item = (number: number, state: string, title: string) => ({
		number,
		state,
		title,
		author: "Robin",
		branch: `feature/item-${number}`,
		base: "main",
		draft: false,
		review: "REVIEW_REQUIRED",
		checks: "passing",
		labels: [],
		additions: 2,
		deletions: 2,
		updatedAt: at,
		createdAt: at,
		url: "https://example.invalid/17",
		body: "Preserve the project.",
		mergeable: "MERGEABLE",
		checkList: [],
		conversation: [],
		files: [{ path: file.path, additions: 2, deletions: 2 }],
	});
	const open = item(17, "OPEN", "Keep project context"),
		merged = item(16, "MERGED", "Review the saved release");
	const local = {
		assignmentsFail: false,
		writes: [] as { path: string; body: unknown }[],
		paths: [] as string[],
	};
	const data: Record<string, unknown> = {
		"/runner/reviews": { settings: null, reviews: [], canManage: false },
		"/api/v1/auth/refresh": {
			user: { id: "maya", username: "Maya", email: "maya@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{ slug: "demo", name: "Demo project", status: "active", createdAt: at, updatedAt: at },
		],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		[base + "/17"]: open,
		[base + "/16"]: merged,
		"/runner/ship/demo": {
			repository: "studio/demo",
			defaultBranch: "trunk",
			environments: [],
			previews: { open: 0, live: 0 },
			pipelines: [],
		},
	};
	for (const number of [16, 17]) {
		data[`${base}/${number}/review`] = {
			viewer: "Maya",
			pullId: `demo-${number}`,
			viewed: [],
			threads: [],
			reviews: [],
		};
		data[`${base}/${number}/history`] = {
			base: "main",
			ahead: 1,
			behind: 0,
			baseTip: null,
			commits: [],
			mergeBase: null,
		};
		data[`${base}/${number}/diff`] = [file];
	}
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request(),
			url = new URL(req.url()),
			path = url.pathname;
		local.paths.push(path);
		if (path === "/runner/health") return route.fulfill({ json: { ok: true, startedAt: 1 } });
		if (path === base && url.searchParams.get("filter") === "review" && local.assignmentsFail)
			return route.fulfill({
				status: 503,
				json: { success: false, message: "Review queue is unavailable" },
			});
		if (req.method() === "POST" && path === base + "/17/review")
			local.writes.push({ path, body: req.postDataJSON() });
		const value =
			path === base
				? url.searchParams.get("state") === "merged"
					? [merged]
					: url.searchParams.get("state") === "closed"
						? []
						: [open]
				: (data[path] ?? []);
		return route.fulfill({ json: { success: true, statusCode: 200, data: value } });
	});
	return local;
}

test("desktop PR queue survives an assignments failure and preserves its merged lens across a round trip", async ({
	page,
}) => {
	const f = await fixture(page);
	const pageErrors: string[] = [];
	page.on("pageerror", (error) => pageErrors.push(error.message));
	f.assignmentsFail = true;
	await page.goto("/studio/pulls/demo");
	const queue = page.locator(".project-pulls");
	await expect(queue.getByRole("heading", { name: "Pull requests", exact: true })).toBeVisible();
	await expect(queue.getByText("Review assignments unavailable")).toBeVisible();
	await expect(queue.getByRole("link", { name: /Keep project context/ })).toBeVisible();
	f.assignmentsFail = false;
	await queue.getByRole("button", { name: "Retry assignments" }).click();
	await expect(queue.getByRole("heading", { name: "Needs your review" })).toBeVisible();
	await page.getByRole("button", { name: "Merged", exact: true }).click();
	await queue.getByRole("link", { name: /Review the saved release/ }).click();
	await expect(page).toHaveURL(/\/16\?state=merged$/);
	await page.getByRole("link", { name: /View changes/ }).click();
	await expect(page).toHaveURL(/\/16\/changes\?state=merged$/);
	await page.getByRole("link", { name: "demo / Pull request #16", exact: true }).click();
	await page.getByRole("link", { name: "demo / Pull requests", exact: true }).click();
	await expect(page).toHaveURL(/\/pulls\/demo\?state=merged$/);
	await expect(queue.getByRole("link", { name: /Review the saved release/ })).toBeVisible();
	expect(f.writes).toEqual([]);
	expect(pageErrors).toEqual([]);
});

test("hiding whitespace preserves the real hunk, proposed line and independent comment across reload", async ({
	page,
}) => {
	const f = await fixture(page);
	await page.goto("/studio/pulls/demo/17/changes");
	const diff = page.getByRole("region", { name: "src/route.ts", exact: true });
	const quiet = page.getByRole("checkbox", { name: "Hide whitespace" });
	await expect(quiet).toBeChecked();
	await quiet.uncheck();
	await expect(diff.getByText("oldRoute();", { exact: true })).toBeVisible();
	await quiet.check();
	await page.getByRole("button", { name: "Split", exact: true }).click();
	await expect(diff.getByText("newRoute();", { exact: true })).toBeVisible();
	const comment = diff.getByRole("button", { name: "Comment on line 9", exact: true });
	await comment.focus();
	await comment.press("Enter");
	await diff
		.getByRole("textbox", { name: "Your comment" })
		.fill("Review this actual route change.");
	await diff.getByRole("button", { name: "Comment", exact: true }).click();
	await page.reload();
	await expect(diff.getByText("Review this actual route change.")).toBeVisible();
	expect(f.writes).toEqual([]);
	await page
		.getByRole("group", { name: "Your verdict" })
		.getByRole("button", { name: "Comment", exact: true })
		.click();
	await page.getByRole("button", { name: "Submit review", exact: true }).click();
	await expect
		.poll(() => f.writes)
		.toEqual([
			{
				path: "/runner/github/pulls/demo/17/review",
				body: {
					event: "COMMENT",
					body: "",
					comments: [
						{
							path: "src/route.ts",
							line: 9,
							side: "RIGHT",
							body: "Review this actual route change.",
						},
					],
				},
			},
		]);
});

test("empty desktop Ship stays in its actual repository and never requests a fabricated main pipeline", async ({
	page,
}) => {
	const f = await fixture(page);
	await page.goto("/studio/ship/demo");
	await expect(page.getByText("No environments yet", { exact: true })).toBeVisible();
	await expect(page).toHaveURL(/\/ship\/demo$/);
	expect(f.paths.some((path) => path.startsWith("/runner/ship/demo/pipelines/"))).toBe(false);
});

test("keyboard review restores the filtered queue, document properties and actual diff outline", async ({
	page,
}) => {
	const fx = await fixture(page);
	await page.goto("/studio/pulls/demo?state=merged");
	const queue = page.locator(".project-pulls");
	const box = queue.getByRole("searchbox", { name: "Filter loaded pull requests" });
	await box.fill("nonexistent");
	await expect(queue.getByText("No matching pull requests")).toBeVisible();
	await queue.getByRole("button", { name: "Clear filter" }).click();
	await expect(box).toHaveValue("");
	await box.fill("#16 Robin");
	const row = queue.getByRole("link", { name: /Review the saved release/ });
	await row.focus();
	await row.press("Enter");
	const props = page.getByRole("complementary", { name: "Pull request properties" });
	await expect(props.getByText("feature/item-16")).toBeVisible();
	await expect(props.getByText("Opened", { exact: true })).toBeVisible();
	await expect(props.getByText("Updated", { exact: true })).toBeVisible();
	const toggle = page.getByRole("button", { name: "Properties", exact: true });
	await toggle.focus();
	await toggle.press("Space");
	await expect(props).not.toBeVisible();
	await expect(toggle).toBeFocused();
	await toggle.press("Enter");
	await expect(props).toBeVisible();
	await page.getByRole("link", { name: /View changes/ }).click();
	const outline = page.getByRole("complementary", { name: "Review outline" });
	const files = page.getByRole("button", { name: "File outline", exact: true });
	await expect(outline).toBeVisible();
	await files.click();
	await expect(outline).not.toBeVisible();
	await expect(page.getByRole("region", { name: "src/route.ts", exact: true })).toBeVisible();
	await files.click();
	await expect(outline).toBeVisible();
	await page.getByRole("link", { name: "demo / Pull request #16", exact: true }).click();
	await page.getByRole("link", { name: "demo / Pull requests", exact: true }).click();
	await expect(box).toHaveValue("#16 Robin");
	await page.reload();
	await expect(box).toHaveValue("#16 Robin");
	await expect(row).toBeVisible();
	expect(fx.writes).toEqual([]);
});
test("the queue options still open the review agent after restoring project navigation", async ({
	page,
}) => {
	await fixture(page);
	await page.goto("/studio/pulls/demo");
	await page.getByRole("button", { name: "Pull request options", exact: true }).click();
	await page.getByRole("menuitem", { name: "Review agent", exact: true }).click();
	const dlg = page.getByRole("dialog", { name: "Review agent" });
	await expect(dlg).toBeVisible();
	await expect(dlg.getByText("Latest reviews")).toBeVisible();
});
test("opening populated Ship does not select production; previews can return to the same index", async ({
	page,
}) => {
	const f = await fixture(page);
	const overview = {
		repository: "studio/demo",
		defaultBranch: "trunk",
		environments: [
			{
				name: "production",
				kind: "production",
				state: "healthy",
				url: null,
				version: "v1.0",
				sha: "abc",
				deployedAt: null,
				ahead: 0,
			},
		],
		previews: { open: 1, live: 1 },
		pipelines: [],
	};
	const data = [
		{
			number: 17,
			title: "Review the saved release",
			branch: "feature/review",
			state: "ready",
			url: "https://example.invalid/review-17",
			at: null,
			author: "Robin",
			agent: null,
			thread: null,
			pullUrl: "https://example.invalid/pull/17",
		},
	];
	for (const [pathname, value] of [
		["/runner/ship/demo", overview],
		["/runner/ship/demo/previews", data],
	] as const) {
		await page.route(
			(url) => url.pathname === pathname,
			(route) => route.fulfill({ json: { success: true, statusCode: 200, data: value } }),
		);
	}
	await page.goto("/studio/ship/demo");
	const list = page.locator(".operations-overview");
	await expect(list.getByRole("heading", { name: "Ship", exact: true })).toBeVisible();
	await expect(list.getByRole("link", { name: /Production/i })).toBeVisible();
	await list.getByRole("link", { name: /Previews/i }).click();
	const preview = page.locator(".operations-preview-record");
	await expect(preview.getByText(/#17 · Review the saved release/)).toBeVisible();
	await expect(preview.getByRole("link", { name: "Open", exact: true })).toHaveAttribute(
		"href",
		"https://example.invalid/review-17",
	);
	await page.getByRole("link", { name: "demo / Ship", exact: true }).click();
	await expect(list.getByRole("heading", { name: "Ship", exact: true })).toBeVisible();
	expect(f.paths.some((p) => p.includes("/ship/demo/env/production"))).toBe(false);
	expect(f.writes).toEqual([]);
});
test("a phone keeps the established pill controls and no desktop-only filter", async ({ page }) => {
	await fixture(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/studio/pulls/demo");
	const queue = page.locator(".project-pulls"),
		pills = queue.locator(":scope > fieldset");
	await expect(pills.getByRole("button", { name: "Merged", exact: true })).toBeVisible();
	expect(await queue.getByRole("searchbox").count()).toBe(0);
	await pills.getByRole("button", { name: "Merged", exact: true }).click();
	await expect(queue.getByRole("link", { name: /Review the saved release/ })).toBeVisible();
});

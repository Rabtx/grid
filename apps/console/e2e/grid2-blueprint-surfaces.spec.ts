import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1363, height: 936 }, colorScheme: "dark" });

/** Only the local app is running. Auth and read endpoints are fixtures, never live providers. */
async function scene(page: Page, opts: { retry?: boolean; workspaceSlug?: string } = {}) {
	const slug = opts.workspaceSlug ?? "studio";
	const queries: string[] = [],
		writes: string[] = [],
		errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addInitScript(() => {
		// A fixture outage persists until the browser dispatches the actual user's Retry click.
		// Auth/layout hydration can restart a preliminary GET; it must not heal the failure by itself.
		document.addEventListener(
			"click",
			(e) => {
				if (
					e.isTrusted &&
					e.target instanceof Element &&
					e.target.closest("button")?.textContent?.trim() === "Retry read"
				)
					sessionStorage.setItem("qa:attempt-retry-clicked", "1");
			},
			true,
		);
		const original = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			return key.startsWith("grid:feature-tour:") ? "seen" : original.call(this, key);
		};
	});
	const attempts = [42, 15].map((taskNumber, i) => ({
		kind: "legacy",
		attemptId: "run-" + taskNumber,
		workspaceId: "studio",
		project: "demo",
		taskNumber,
		taskKey: "GRID-" + taskNumber,
		taskTitle: "Recorded issue " + taskNumber,
		teammateId: "t",
		fromRun: null,
		createdAt: "2026-12-19T12:10:00Z",
		endedAt: "2026-12-19T12:30:00Z",
		runState: "review",
		submittedForReview: true,
		checks: "not-recorded",
		decision: "not-recorded",
		checkpoint: i === 0 ? { pull: 184, head: "b".repeat(40) } : null,
	}));
	attempts.push({
		...attempts[0]!,
		attemptId: "foreign",
		workspaceId: "unrelated-workspace",
		taskTitle: "Foreign workspace record",
	});
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "qa", username: "reader", email: "reader@example.invalid" },
			accessToken: "test",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{
				id: slug,
				slug,
				name: slug === "studio" ? "Studio" : "Blueprints",
				role: "viewer",
				isDefault: true,
			},
		],
		["/api/v1/workspaces/" + slug + "/projects"]: [
			{ slug: "demo", name: "Demo", status: "active" },
		],
		"/api/v1/users/me": { profile: { displayName: "Reader", avatarUrl: null } },
		"/runner/projects/folders": { demo: "/sample/demo" },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/machine": { info: { hostname: "Local fixture" } },
	};
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const u = new URL(route.request().url());
		if (u.pathname === "/runner/link") return route.fulfill({ status: 426, body: "" });
		if (u.pathname === "/runner/health") return route.fulfill({ json: { ok: true, startedAt: 1 } });
		if (route.request().method() !== "GET" && u.pathname !== "/api/v1/auth/refresh")
			writes.push(u.pathname);
		if (u.pathname === "/runner/teammates/attempt-facts") {
			queries.push(u.search);
			if (
				opts.retry &&
				!(await page.evaluate(() => sessionStorage.getItem("qa:attempt-retry-clicked") === "1"))
			)
				return route.fulfill({ status: 503, json: { message: "Temporarily unavailable" } });
			return route.fulfill({
				json: {
					data: { project: "demo", hasMore: false, currentRequiredChecks: ["ci"], attempts },
				},
			});
		}
		return route.fulfill({
			json: { success: true, data: data[u.pathname] ?? [], statusCode: 200 },
		});
	});
	return { queries, writes, errors };
}
test("upper Graph to Pulse keeps the labelled design example out of project data and out of the runner", async ({
	page,
}, info) => {
	const watch = await scene(page);
	await page.goto("/studio/home/blueprints/demo/graph?preview=schoolos");
	const ui = page.locator("[data-blueprint-view]");
	await expect(ui.getByRole("heading", { name: "Build v2" })).toBeVisible();
	await expect(
		ui
			.getByRole("complementary", { name: "Selected graph step" })
			.getByRole("heading", { name: "Human review" }),
	).toBeVisible();
	await page.screenshot({
		path: info.outputPath("03-blueprint-graph-example.png"),
		animations: "disabled",
	});
	await ui.getByRole("link", { name: "Read Human review step" }).focus();
	await page.keyboard.press("Enter");
	await expect(ui.getByRole("complementary", { name: "Selected graph step" })).toBeFocused();
	await expect(ui.getByText("Mobile check", { exact: true })).toBeVisible();
	await ui.getByRole("link", { name: "Project pulse" }).click();
	await expect(
		ui.getByRole("heading", { name: "Independent acceptance is pending" }),
	).toBeVisible();
	await expect(ui.getByRole("heading", { name: "Evidence package" })).toBeVisible();
	await page.screenshot({
		path: info.outputPath("04-project-pulse-example.png"),
		animations: "disabled",
	});
	await ui.getByRole("combobox").selectOption("01");
	await expect(ui.getByRole("heading", { name: "Attempt 01" })).toBeVisible();
	await expect(ui.getByText(/Check failed on Attempt 01/)).toBeVisible();
	await ui.getByRole("link", { name: "Open review" }).click();
	await expect(ui.getByRole("heading", { name: "Build v2" })).toBeVisible();
	await expect(ui.getByRole("link", { name: /Build history|^History$|^Policy$/ })).toHaveCount(0);
	expect(watch.queries).toEqual([]);
	expect(watch.writes).toEqual([]);
	expect(watch.errors).toEqual([]);
});
test("read fails honestly, retry opens precise evidence; selected legacy issue does not acquire acceptance", async ({
	page,
}, info) => {
	const watch = await scene(page, { retry: true });
	await page.goto("/studio/home/blueprints/demo/pulse");
	const ui = page.locator("[data-blueprint-view]");
	await expect(ui.getByRole("alert").getByText("Project history unavailable")).toBeVisible();
	await ui.getByRole("button", { name: "Retry read" }).click();
	await expect(ui.getByRole("heading", { name: "GRID-42" })).toBeVisible();
	await expect(ui.getByText("PR #184 at " + "b".repeat(40))).toBeVisible();
	await expect(
		ui.getByRole("heading", { name: "Independent decision not recorded" }),
	).toBeVisible();
	await expect(ui.getByRole("link", { name: "Open issue" })).toHaveAttribute(
		"href",
		"/studio/board/demo/tasks/42",
	);
	await page.screenshot({
		path: info.outputPath("04-project-pulse-recorded.png"),
		animations: "disabled",
	});
	await ui.getByRole("combobox").selectOption("run-15");
	await expect(ui.getByRole("heading", { name: "GRID-15" })).toBeVisible();
	await expect(
		ui.getByText("No attributable recording or server assertion is available for this attempt."),
	).toBeVisible();
	await expect(ui.getByRole("link", { name: "Open issue" })).toHaveAttribute(
		"href",
		"/studio/board/demo/tasks/15",
	);
	await page.reload();
	await expect(ui.getByRole("heading", { name: "GRID-15" })).toBeVisible();
	await ui.getByRole("link", { name: "Open issue" }).click();
	await expect(page).toHaveURL(/\/studio\/board\/demo\/tasks\/15/);
	expect(watch.queries.some((u) => u.includes("attempt=run-15"))).toBeTruthy();
	expect(watch.writes).toEqual([]);
	expect(watch.errors).toEqual([]);
});
test("phone reads the bookmarked attempt without inventing acceptance or borrowing another record", async ({
	page,
}) => {
	await page.setViewportSize({ width: 412, height: 848 });
	const watch = await scene(page, { retry: true });
	await page.goto("/studio/home/blueprints/demo/graph?attempt=run-42");
	const run = page.locator("[data-blueprint-run]");
	await expect(page.getByRole("heading", { name: "Blueprint run", exact: true })).toBeVisible();
	await expect(run.getByRole("alert")).toHaveText(/Project history unavailable/);
	await run.getByRole("button", { name: "Retry read" }).click();
	await expect(run.getByRole("heading", { name: "Recorded attempt" })).toBeVisible();
	await expect(run.getByText("Demo / GRID-42", { exact: true })).toBeVisible();
	await expect(run.getByText("Independent decision not recorded", { exact: true })).toBeVisible();
	await expect(
		run.getByText("Integration and release not recorded", { exact: true }),
	).toBeVisible();
	await expect(run.getByText(/Approved requirement v3|Passed ·|Awaiting human review/)).toHaveCount(
		0,
	);
	await expect(run.getByRole("link", { name: /Candidate pull request #184/ })).toHaveAttribute(
		"href",
		"/studio/pulls/demo/184",
	);
	await page.reload();
	await expect(run.getByText("Demo / GRID-42", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "More Blueprint actions" }).click();
	await expect(page.getByRole("link", { name: "Open issue" })).toHaveAttribute(
		"href",
		"/studio/board/demo/tasks/42",
	);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("button", { name: "More Blueprint actions" })).toBeFocused();
	await page.goto("/studio/home/blueprints/demo/pulse?attempt=foreign");
	await expect(run.getByText("No recorded candidate", { exact: true })).toBeVisible();
	await expect(run.getByText("GRID-42", { exact: false })).toHaveCount(0);
	await expect(run.getByText("Foreign workspace record")).toHaveCount(0);
	expect(watch.queries).toContain("?project=demo&attempt=run-42");
	expect(watch.queries).toContain("?project=demo&attempt=foreign");
	expect(watch.writes).toEqual([]);
	expect(watch.errors).toEqual([]);
});

test("phone opens the labeled Figma example, preserves readable step order, and goes Back", async ({
	page,
}, info) => {
	await page.setViewportSize({ width: 412, height: 848 });
	const watch = await scene(page);
	await page.goto("/studio/home/blueprints/demo/graph?attempt=run-42");
	const run = page.locator("[data-blueprint-run]");
	await expect(run.getByRole("heading", { name: "Recorded attempt" })).toBeVisible();
	const queries = watch.queries.length;
	await page.getByRole("button", { name: "More Blueprint actions" }).click();
	await page.getByRole("link", { name: "View the SchoolOS design example" }).click();
	await expect(run.getByRole("heading", { name: "Build · Attempt 02" })).toBeVisible();
	await expect(run.getByText("Design example", { exact: false })).toBeVisible();
	await expect(run.getByRole("heading", { level: 4 })).toHaveText([
		"Confirm scope",
		"Implement fix",
		"Mobile check",
		"API check",
		"Human review",
		"Integration",
	]);
	await expect(run.getByRole("link", { name: /candidate pull request/i })).toHaveCount(0);
	await expect
		.poll(() =>
			run
				.locator("img")
				.evaluateAll((all) => all.every((el) => (el as HTMLImageElement).naturalWidth > 0)),
		)
		.toBe(true);
	await page.screenshot({
		path: info.outputPath("phone-blueprint-run.png"),
		animations: "disabled",
	});
	await page.setViewportSize({ width: 320, height: 740 });
	await expect.poll(() => run.evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true);
	await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
	await run.getByText("Candidate pull request", { exact: true }).scrollIntoViewIfNeeded();
	await expect.poll(() => run.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

	expect(watch.queries).toHaveLength(queries);
	await page.getByRole("button", { name: "Back", exact: true }).click();
	await expect(page).toHaveURL(/graph\?attempt=run-42$/);
	await expect(run.getByRole("heading", { name: "Recorded attempt" })).toBeVisible();
	expect(watch.writes).toEqual([]);
	expect(watch.errors).toEqual([]);
});

test("an existing workspace named blueprints keeps its chat URL and can open its own project graph", async ({
	page,
}) => {
	const watch = await scene(page, { workspaceSlug: "blueprints" });
	const sessions = page.waitForResponse((response) => {
		const q = new URL(response.url());
		return (
			q.pathname.endsWith("/runner/chat/sessions") &&
			q.searchParams.get("project") === "demo" &&
			response.ok()
		);
	});
	await page.goto("/blueprints/chat");
	const chatResponse = await sessions;
	expect(chatResponse.request().headers()["x-grid-workspace"]).toBe("blueprints");
	const switcher = page.getByRole("button", { name: /^Switch workspace(?:: Blueprints)?$/ });
	await expect(switcher).toBeVisible();
	await expect(page).toHaveURL(/\/blueprints\/chat(?:\/|$|\?)/);
	await page.goto("/blueprints/home/blueprints/demo/graph?preview=schoolos");
	await expect(switcher).toBeVisible();
	await expect(
		page.locator("[data-blueprint-view]").getByRole("heading", { name: "Build v2" }),
	).toBeVisible();
	await page.getByRole("link", { name: "Project pulse" }).click();
	await expect(page).toHaveURL(/\/blueprints\/home\/blueprints\/demo\/pulse/);
	expect(watch.errors).toEqual([]);
});

test("a bookmarked attempt never borrows evidence from the older runner’s unfiltered response", async ({
	page,
}) => {
	const watch = await scene(page);
	// This stand-in returns the project list even when the attempt does not exist.
	await page.goto("/studio/home/blueprints/demo/pulse?attempt=unknown-attempt");
	const ui = page.locator("[data-blueprint-view]");
	await expect(ui.getByRole("heading", { name: "No recorded candidate" })).toBeVisible();
	await expect(ui.getByRole("combobox")).toHaveValue("");
	await expect(ui.getByText("Past GitHub checks")).toHaveCount(0);
	await expect(ui.getByRole("link", { name: "Open issue" })).toHaveCount(0);
	expect(watch.queries).toContain("?project=demo&attempt=unknown-attempt");
	await ui.getByRole("combobox").selectOption("run-42");
	await expect(ui.getByRole("heading", { name: "GRID-42" })).toBeVisible();
	await expect(ui.getByText("PR #184 at " + "b".repeat(40))).toBeVisible();
	expect(watch.writes).toEqual([]);
	expect(watch.errors).toEqual([]);
});

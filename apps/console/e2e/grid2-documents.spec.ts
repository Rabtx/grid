import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1363, height: 936 }, colorScheme: "dark", reducedMotion: "reduce" });

const notesPath = "/studio/notes/schoolos";
const projectApi = "/api/v1/workspaces/studio/projects/schoolos";
const title = "Homework upload reliability";
const sourceId = "4916a608-2da6-4cbd-ac0c-ee259a349abf";
const scope = "A lost server response must not create a second homework submission.";
const now = "2026-12-19T12:00:00Z";

// The built app is real; workspace, permissions, documents, and the read-only API data are fixtures.
async function documents(
	page: Page,
	role: "owner" | "viewer" = "owner",
	waitForNotes?: Promise<void>,
) {
	const notes = [
		{
			id: sourceId,
			title,
			body: "The editable note has different content from the frozen scope.",
			revision: 3,
			day: 19,
		},
		{
			id: "de6fcd54-ea11-441b-87bf-2dc46b89b130",
			title: "Submission contract",
			body: "Keep the original receipt.",
			revision: 2,
			day: 18,
		},
		{
			id: "400eac50-072c-437c-800c-e831dfdb900f",
			title: "Lost-response test plan",
			body: "Simulate a dropped connection.",
			revision: 1,
			day: 17,
		},
	];
	const revisions = notes.map((note, i) => ({
		workspaceId: "fixture-workspace",
		projectId: "fixture-project",
		requirementId: "requirement-" + (17 + i),
		sourceKind: "document",
		sourceId: note.id,
		key: "REQ-" + (17 + i),
		revision: note.revision,
		isLatest: true,
		sourceMatches: true,
		title: note.title,
		decision:
			i === 0
				? {
						outcome: "approved",
						actorId: "reviewer",
						actorName: "Maya",
						authority: "owner",
						policyVersion: "1",
						at: now,
					}
				: null,
		linkedIssues: i === 0 ? [{ number: 42, key: "GRID-42" }] : [],
	}));
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "member", username: "member", email: "member@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "fixture-workspace", slug: "studio", name: "Grid", role, isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{ slug: "schoolos", name: "SchoolOS", status: "active" },
		],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		[projectApi + "/notes"]: notes.map((note, i) => ({
			id: note.id,
			body: note.title + "\n\n" + note.body,
			pinned: i === 0,
			shared: false,
			author: { id: "reviewer", name: "Maya Kumar" },
			editor: null,
			source: null,
			icon: null,
			agents: null,
			threadId: null,
			createdAt: "2026-12-" + note.day + "T11:00:00Z",
			updatedAt: "2026-12-" + note.day + "T12:00:00Z",
		})),
		[projectApi + "/requirement-revisions"]: revisions,
		[projectApi + "/requirement-revisions/document/" + sourceId + "/3"]: {
			...revisions[0],
			scope,
			scenarios: [
				"Drop the response after the server stores the submission.",
				"Retry the upload. The server still holds exactly one submission.",
				"The student sees one receipt for the original submission.",
			],
			exclusions: [
				"Late submissions are a separate scope decision.",
				"Grading and parent notifications stay unchanged.",
				"The pilot uses synthetic records, never production pupil data.",
			],
		},
		[projectApi + "/requirement-revisions/document/" + sourceId + "/2"]: {
			...revisions[0],
			revision: 2,
			isLatest: false,
			sourceMatches: false,
			scope: "Historical scope, frozen before the retry decision.",
			scenarios: ["Open the older workflow."],
			exclusions: [],
		},
		"/runner/projects/folders": { schoolos: "/sample/schoolos" },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
	};
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addInitScript(() => {
		const original = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			return key.startsWith("grid:feature-tour:") ? "seen" : original.call(this, key);
		};
		localStorage.setItem("grid.sidebar.open", '["schoolos"]');
	});
	let rejectHistoricalRead = false;
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === projectApi + "/notes") await waitForNotes;
		if (path === "/runner/link") return route.fulfill({ status: 426, body: "" });
		if (path === "/runner/health") return route.fulfill({ json: { ok: true, startedAt: 1 } });
		if (rejectHistoricalRead && path.endsWith("/document/" + sourceId + "/2"))
			return route.fulfill({
				status: 503,
				json: { success: false, statusCode: 503, message: "Fixture offline" },
			});
		return route.fulfill({
			json: { success: true, statusCode: 200, data: data[path] ?? [] },
		});
	});
	return {
		errors,
		rejectHistory(value: boolean) {
			rejectHistoricalRead = value;
		},
	};
}

async function expectGlyphs(page: Page) {
	await expect
		.poll(() =>
			page.locator(".g2-doc-glyph img").evaluateAll(
				(images) =>
					images.length > 0 &&
					images.every((element) => {
						const img = element as HTMLImageElement;
						const box = img.getBoundingClientRect();
						const { width, height } = getComputedStyle(img);
						return (
							img.complete &&
							img.naturalWidth > 0 &&
							img.naturalHeight > 0 &&
							width === `${img.naturalWidth}px` &&
							height === `${img.naturalHeight}px` &&
							box.width > 0 &&
							box.height > 0 &&
							Math.abs(box.width / box.height - img.naturalWidth / img.naturalHeight) < 0.01
						);
					}),
			),
		)
		.toBe(true);
}

async function capture(page: Page, name: string) {
	const dest = process.env.GRID2_DOCUMENT_CAPTURE;
	if (!dest) return;
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: dest + "/" + name + ".png", animations: "disabled" });
}

test("Documents keeps its project and pinned revision reachable by keyboard", async ({ page }) => {
	const scene = await documents(page);
	await page.goto(notesPath);
	const table = page.getByRole("table", { name: "Project documents" });
	await expect(table.getByText("v3 · Approved")).toBeVisible();
	await expect(table.getByText("Workspace members")).toHaveCount(3);
	await expectGlyphs(page);
	await capture(page, "documents-1363");
	await expect(table.locator("tbody").getByRole("row").nth(1)).toContainText(title);
	await expect(table.locator("tbody").getByRole("row").nth(2)).toContainText("Submission contract");
	await expect(table.locator("tbody").getByRole("row").nth(3)).toContainText(
		"Lost-response test plan",
	);
	await page.getByRole("button", { name: "Filter documents" }).click();
	const search = page.getByRole("searchbox", { name: "Filter documents" });
	await search.fill("does not match");
	await expect(page.getByText("No matching documents.")).toBeVisible();
	await expect(search).toBeVisible();
	await search.fill("homework");
	await expect(table.getByRole("link", { name: title })).toBeVisible();
	await page.getByRole("button", { name: "Filter documents" }).click();
	await page.getByRole("link", { name: "Open document", exact: true }).focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(notesPath + "/" + sourceId);
	await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
	await expect(page.getByText(scope)).toBeVisible();
	await expect(page.getByText("Scope approved by Maya")).toBeVisible();
	await expect(page.getByRole("link", { name: "GRID-42" })).toHaveAttribute(
		"href",
		"/studio/board/schoolos/tasks/42",
	);
	await expectGlyphs(page);
	await capture(page, "requirement-1363");
	await page.setViewportSize({ width: 1024, height: 820 });
	await expect(page.getByText(scope)).toBeVisible();
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
	await page.goBack();
	await expect(page).toHaveURL(notesPath);
	await expect(table.getByText("v3 · Approved")).toBeVisible();
	await capture(page, "documents-1024");
	expect(scene.errors).toEqual([]);
});

test("a viewer can retry the exact historical snapshot without substituting editable content", async ({
	page,
}) => {
	const scene = await documents(page, "viewer");
	scene.rejectHistory(true);
	const historicalUrl = notesPath + "/" + sourceId + "?revision=2";
	await page.goto(historicalUrl);
	await expect(page.getByText("Requirement revision unavailable")).toBeVisible();
	await expect(page.getByText(scope)).toHaveCount(0);
	await expect(page.getByText(/The editable note has different content/)).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Pin document", exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Unpin document", exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeDisabled();
	scene.rejectHistory(false);
	await page.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(page.getByText("Historical scope, frozen before the retry decision.")).toBeVisible();
	await expect(page.getByText("Approved snapshot · Historical")).toBeVisible();
	await expect(page.getByText("Scope approved by Maya")).toHaveCount(0);
	await expect(page).toHaveURL(historicalUrl);
	await page.reload();
	await expect(page.getByText("Historical scope, frozen before the retry decision.")).toBeVisible();
	expect(scene.errors).toEqual([]);
});

test("the unredesigned phone Notes path still opens a pinned note without replacing a frozen snapshot", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const scene = await documents(page);
	await page.goto(notesPath + "?note=" + sourceId);
	await expect(page).toHaveURL(notesPath + "/" + sourceId);
	await expect(
		page.getByText("The editable note has different content from the frozen scope."),
	).toBeVisible();
	await capture(page, "notes-phone-390");
	await page.goto(notesPath + "/" + sourceId + "?revision=2");
	await expect(page.getByText("Open this revision on desktop")).toBeVisible();
	await expect(page.getByText(/The editable note has different content/)).toHaveCount(0);
	await page.getByRole("link", { name: "Open the current note instead" }).click();
	await expect(page).toHaveURL(notesPath + "/" + sourceId);
	await expect(
		page.getByText("The editable note has different content from the frozen scope."),
	).toBeVisible();
	expect(scene.errors).toEqual([]);
});

test("Copy link keeps a requested revision while the source list is still loading", async ({
	page,
	context,
}) => {
	let finishNotes = () => {};
	const pendingNotes = new Promise<void>((resolve) => {
		finishNotes = resolve;
	});
	await documents(page, "owner", pendingNotes);
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const target = notesPath + "/" + sourceId + "?revision=2";
	try {
		await page.goto(target);
		await expect(page.getByText("Loading document…")).toBeVisible();
		await page.getByRole("button", { name: "Copy document link" }).click();
		await expect
			.poll(() => page.evaluate(() => navigator.clipboard.readText()))
			.toBe(new URL(target, page.url()).href);
	} finally {
		finishNotes();
	}
	await expect(page.getByText("Historical scope, frozen before the retry decision.")).toBeVisible();
});

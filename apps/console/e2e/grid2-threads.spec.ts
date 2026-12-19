import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1363, height: 936 }, serviceWorkers: "block" });

const clock = "2026-12-19T10:09:00.000Z";
const project = "school";
const roleId = "reviewer";
const role = (id: string, name: string, provider: string, specialty: string) => ({
	id,
	name,
	provider,
	specialty,
	icon: "code",
	model: "sonnet",
	effort: null,
	mode: null,
	brief: "",
	connectors: null,
	skills: [],
	autoStart: false,
	handoffTo: null,
	planFirst: false,
	parallel: 1,
	createdAt: clock,
	updatedAt: clock,
});
const reviewer = role(roleId, "QA reviewer", "claude", "Independent evidence review");
const engineer = role("engineer", "Backend engineer", "claude", "Implementation and handoff");
const missing = role("not-on-machine", "Unavailable profile", "unavailable", "Separate runtime");
const original = {
	id: "homework",
	project,
	title: "Homework upload reliability",
	provider: "claude",
	model: "sonnet",
	effort: null,
	mode: null,
	cwd: "/sandbox/school",
	createdAt: clock,
	updatedAt: clock,
	role: { id: engineer.id, icon: engineer.icon, name: engineer.name, brief: engineer.brief },
};

const attempt = {
	kind: "legacy",
	attemptId: "attempt-2",
	workspaceId: "studio",
	project,
	taskNumber: 42,
	taskKey: "GRID-42",
	taskTitle: "Make homework uploads retry-safe",
	teammateId: engineer.id,
	fromRun: null,
	createdAt: clock,
	endedAt: clock,
	runState: "review",
	submittedForReview: true,
	checks: "not-recorded",
	decision: "not-recorded",
	checkpoint: { pull: 184, head: "0123456789abcdef0123456789abcdef01234567" },
};

async function setup(
	page: Page,
	theme: "light" | "dark",
	phoneList = false,
): Promise<{
	sent: string[];
	created: Record<string, unknown>[];
	problems: string[];
	attemptReads: { session: string | null; project: string | null; workspace: string | undefined }[];
}> {
	const sent: string[] = [];
	const created: Record<string, unknown>[] = [];
	const problems: string[] = [];
	const attemptReads: {
		session: string | null;
		project: string | null;
		workspace: string | undefined;
	}[] = [];
	const newThread = {
		...original,
		id: "fresh",
		role: { id: reviewer.id, icon: reviewer.icon, name: reviewer.name, brief: "" },
	};
	page.on("pageerror", (error) => problems.push(error.message));
	page.on("console", (message) => {
		if (message.type() === "error" && /REACTIVITY_HALTED|Stale read/.test(message.text()))
			problems.push(message.text());
	});
	await page.addInitScript((appearance) => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
		localStorage.setItem("grid.appearance", JSON.stringify({ theme: appearance }));
		localStorage.setItem("grid.chat.role", "engineer");
		localStorage.setItem("grid.sidebar.open", '["school","other"]');
	}, theme);
	const paths: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "demo-author", username: "David", email: "david@example.invalid" },
			accessToken: "test-local",
			accessTokenExpiresAt: "2099-12-19T10:09:00.000Z",
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{ slug: project, name: "SchoolOS", status: "active" },
			{ slug: "other", name: "Other project", status: "active" },
		],
		"/api/v1/users/me": { profile: { displayName: "David", avatarUrl: null } },
		"/runner/chat/providers": [
			{
				id: "claude",
				name: "Claude",
				available: true,
				models: [
					{ id: "sonnet", name: "Sonnet" },
					{ id: "opus", name: "Opus" },
				],
				modes: [],
			},
		],
		"/runner/roles": [engineer, reviewer, missing],
		"/runner/projects/folders": { school: "/sandbox/school", other: "/sandbox/other" },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/machine": { info: { hostname: "Fixture runner" } },
		"/runner/chat/crews/homework": null,
		"/runner/chat/crews/fresh": null,
		"/runner/inbox": { items: [], unread: 0 },
	};
	await page.route(/\/(?:api\/v1|runner)\//, (route) => {
		const { pathname, searchParams } = new URL(route.request().url());
		if (pathname === "/runner/link") return route.fulfill({ status: 426, body: "" });
		if (pathname === "/runner/health") return route.fulfill({ json: { ok: true, startedAt: 1 } });
		if (pathname === "/runner/chat/sessions" && route.request().method() === "POST") {
			created.push(route.request().postDataJSON());
			return route.fulfill({ json: { success: true, statusCode: 201, data: newThread } });
		}
		if (pathname === "/runner/teammates/attempt-facts") {
			const request = {
				session: searchParams.get("session"),
				project: searchParams.get("project"),
				workspace: route.request().headers()["x-grid-workspace"],
			};
			attemptReads.push(request);
			return route.fulfill({
				json: {
					success: true,
					statusCode: 200,
					data: {
						project,
						hasMore: false,
						attempts:
							request.session === original.id &&
							request.project === project &&
							request.workspace === "studio"
								? [
										{ ...attempt, workspaceId: "another-workspace", taskTitle: "Must not appear" },
										attempt,
									]
								: [],
					},
				},
			});
		}
		if (pathname === "/runner/chat/sessions") {
			const sessions =
				searchParams.get("project") === project
					? created.length
						? [newThread, original]
						: [
								original,
								...(phoneList
									? [
											{
												...original,
												id: "test-replay",
												title: "Lost-response test replay",
												role: reviewer,
												updatedAt: "2026-12-19T09:40:00.000Z",
											},
											{
												...original,
												id: "retry-doc",
												title: "Document the retry contract",
												updatedAt: "2026-12-18T10:18:00.000Z",
											},
											{
												...original,
												id: "mobile-queue",
												title: "Android upload queue",
												updatedAt: "2026-12-17T10:18:00.000Z",
											},
										]
									: []),
							]
					: [];
			return route.fulfill({
				json: {
					success: true,
					statusCode: 200,
					data: sessions,
					total: sessions.length,
					nextCursor: null,
				},
			});
		}
		return route.fulfill({
			json: { success: true, statusCode: 200, data: pathname in paths ? paths[pathname] : [] },
		});
	});
	await page.routeWebSocket(/\/runner\/link$/, (socket) => {
		socket.onMessage((message) => {
			if (typeof message !== "string") return;
			const frame = JSON.parse(message);
			if (frame.t === "hello") socket.send(JSON.stringify({ t: "welcome" }));
			if (frame.t === "msg" && frame.m?.t === "prompt") sent.push(frame.m.text);
			if (frame.t === "open" && frame.kind === "chat")
				socket.send(
					JSON.stringify({
						t: "ready",
						ch: frame.ch,
						session: created.length ? newThread : original,
						running: false,
						history: created.length
							? []
							: [
									{
										type: "user",
										text: "What’s ready for review? Show what the lost-response test proved and who decides next.",
										at: clock,
									},
									{
										type: "message",
										text: "The first attempt stored a duplicate. The retry on Attempt 02 stored one submission.\n\nNothing has been merged or released.",
										at: clock,
									},
								],
					}),
				);
		});
	});
	return { sent, created, problems, attemptReads };
}

test("desktop project thread keeps its selected project, current role, real reply, and draft across resizing", async ({
	page,
}) => {
	const { sent, problems, attemptReads } = await setup(page, "dark");
	await page.goto("/studio/chat/school/homework");
	const sidebar = page.locator(".grid2-project-thread-context");
	await expect(sidebar.getByRole("link", { name: /Homework upload reliability/ })).toHaveAttribute(
		"aria-current",
		"page",
	);
	await expect(sidebar.getByRole("link", { name: "Project files" })).toHaveAttribute(
		"href",
		"/studio/files/school",
	);
	await expect(
		sidebar
			.getByRole("region", { name: "Thread context" })
			.getByText("Backend engineer", { exact: true }),
	).toBeVisible();
	await expect(
		page.getByText("Nothing has been merged or released.", { exact: true }),
	).toBeVisible();
	const receipt = page.getByRole("region", { name: "Linked issue attempt" });
	await expect(receipt.getByRole("link", { name: /GRID-42/ })).toHaveAttribute(
		"href",
		"/studio/board/school/tasks/42",
	);
	await expect(receipt.getByRole("link", { name: "Open PR #184" })).toHaveAttribute(
		"href",
		"/studio/pulls/school/184",
	);
	await expect(receipt.getByText("Recorded revision")).toBeVisible();
	await expect(
		receipt.getByText("This record does not show acceptance, integration, or release."),
	).toBeVisible();
	await expect(page.getByText("Must not appear")).toHaveCount(0);
	expect(attemptReads).toContainEqual({ project, session: original.id, workspace: "studio" });
	await expect(page.getByPlaceholder("Reply…")).toBeEditable();
	const ratio = await page
		.locator(".writing-send img")
		.evaluate((img: HTMLImageElement) => [
			img.naturalWidth,
			img.naturalHeight,
			img.clientWidth,
			img.clientHeight,
		]);
	expect(ratio).toEqual([16, 16, 16, 16]);
	await test.info().attach("desktop-project-thread.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	const destinations = page.getByRole("navigation", { name: "Destinations", exact: true });
	await expect(destinations).toHaveCount(0);
	const context = sidebar.getByRole("region", { name: "Thread context" });
	await expect(context).toBeVisible();
	await expect
		.poll(
			async () =>
				(await sidebar.getByRole("button", { name: "Thread project" }).boundingBox())?.y ?? 936,
		)
		.toBeLessThan(936 * 0.2);
	await expect.poll(async () => (await context.boundingBox())?.y ?? 0).toBeGreaterThan(936 * 0.6);
	const sidebarOptions = page.getByRole("button", { name: "Sidebar options" });
	await sidebarOptions.click();
	await page.getByRole("menuitem", { name: "Browse project threads" }).click();
	const legacyTree = page.getByRole("navigation", { name: "Workspace", exact: true });
	await expect(legacyTree.getByRole("link", { name: /Homework upload reliability/ })).toBeVisible();
	await expect(sidebar).toHaveCount(0);
	await sidebarOptions.click();
	await page.getByRole("menuitem", { name: "Hide project threads" }).click();
	await expect(context).toBeVisible();
	await expect(sidebar.getByRole("link", { name: /Homework upload reliability/ })).toHaveAttribute(
		"aria-current",
		"page",
	);
	await expect(
		page.getByRole("heading", { level: 1, name: "Homework upload reliability", exact: true }),
	).toBeVisible();
	await expect(page).toHaveURL(/\/studio\/chat\/school\/homework$/);
	await sidebarOptions.click();
	await page.getByRole("menuitem", { name: "Browse workspace tools" }).click();
	await expect(destinations.getByRole("link", { name: "Documents", exact: true })).toBeVisible();
	await sidebarOptions.click();
	await page.getByRole("menuitem", { name: "Show thread context" }).click();
	await expect(destinations).toHaveCount(0);
	await expect(page).toHaveURL(/\/studio\/chat\/school\/homework$/);
	const projectMenu = sidebar.getByRole("button", { name: "Thread project" });
	await projectMenu.click();
	await expect(page.getByRole("menuitem", { name: "Other project" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(projectMenu).toBeFocused();
	const field = page.getByRole("textbox", { name: "Message" });
	await field.fill("Verify the original revision.");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(sidebar).toHaveCount(0);
	await expect(receipt.getByRole("link", { name: /Review evidence PR #184/ })).toHaveAttribute(
		"href",
		"/studio/pulls/school/184",
	);
	await expect(field).toHaveValue("Verify the original revision.");
	await expect(page.getByPlaceholder("Ask Grid")).toBeVisible();
	await test.info().attach("phone-existing-thread.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	await page.setViewportSize({ width: 1363, height: 936 });
	await expect(field).toHaveValue("Verify the original revision.");
	await page.getByRole("button", { name: "Send", exact: true }).click();
	await expect.poll(() => sent).toEqual(["Verify the original revision."]);
	await expect(page).toHaveURL(/\/studio\/chat\/school\/homework$/);
	expect(problems).toEqual([]);
});

test("agent profile uses live roles without replacing the model picker; keyboard selects and the role reaches the runner", async ({
	page,
}) => {
	const { created, sent, problems } = await setup(page, "light");
	await page.goto("/studio/chat/school");
	const profile = page.getByRole("button", { name: "Agent profile" });
	await expect(profile).toBeVisible();
	await profile.focus();
	await page.keyboard.press("Enter");
	const options = page.getByRole("radiogroup", { name: "Agent profiles" });
	const qa = options.getByRole("radio", { name: /QA reviewer/ });
	await expect(qa).toBeVisible();
	const area = page.getByRole("region", { name: "Project context", exact: true });
	const destinations = page.getByRole("navigation", { name: "Destinations", exact: true });
	await expect(area).toBeVisible();
	await expect(destinations).toBeHidden();
	await expect.poll(async () => (await area.boundingBox())?.y ?? 0).toBeGreaterThan(936 * 0.6);
	await expect
		.poll(async () => {
			const panel = await options.locator("xpath=ancestor::*[@popover]").boundingBox();
			const editor = await page.getByRole("textbox", { name: "Message" }).boundingBox();
			return Boolean(panel && editor && panel.y + panel.height <= editor.y);
		})
		.toBe(true);
	await expect(options.getByRole("radio", { name: /Backend engineer/ })).toHaveAttribute(
		"aria-checked",
		"true",
	);
	await expect(options.getByRole("radio", { name: /Unavailable profile/ })).toBeDisabled();
	await test.info().attach("desktop-profile-picker.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	await page.keyboard.press("Escape");
	await expect(profile).toBeFocused();
	await expect(options).toHaveCount(0);
	await expect(area).toBeHidden();
	await expect(destinations).toBeVisible();
	await profile.click();
	const backend = options.getByRole("radio", { name: /Backend engineer/ });
	await backend.focus();
	await page.keyboard.press("ArrowDown");
	await expect(qa).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(profile).toContainText("QA reviewer");
	const chooser = page.getByRole("button", { name: "Agent and model" });
	await chooser.click();
	await expect(page.locator(".chat-model-sheet")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(chooser).toBeFocused();
	await page
		.getByRole("textbox", { name: "Message" })
		.fill("Check that the result is supported by evidence.");
	await page.getByRole("button", { name: "Send", exact: true }).click();
	await expect.poll(() => created.length).toBe(1);
	expect(created[0]).toMatchObject({ project, role: roleId, provider: "claude", model: "sonnet" });
	await expect.poll(() => sent).toEqual(["Check that the result is supported by evidence."]);
	await expect(page).toHaveURL(/\/studio\/chat\/school\/fresh$/);
	expect(problems).toEqual([]);
});

test("thread attempt lookup has a localized retry and exposes no out-of-scope record", async ({
	page,
}) => {
	await setup(page, "dark");
	let outcome = 503;
	let calls = 0;
	await page.route("**/runner/teammates/attempt-facts?*", (request) => {
		calls++;
		return request.fulfill({ status: outcome, json: { message: "Unavailable" } });
	});
	await page.goto("/studio/chat/school/homework");
	await expect(page.getByText("Could not load the linked attempt.")).toBeVisible();
	await expect(page.getByRole("region", { name: "Linked issue attempt" })).toHaveCount(0);
	await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable();
	outcome = 404;
	await page.getByRole("button", { name: "Retry", exact: true }).click();
	await expect.poll(() => calls).toBeGreaterThan(1);
	await expect(page.getByText("Could not load the linked attempt.")).toHaveCount(0);
	await expect(page.getByRole("region", { name: "Linked issue attempt" })).toHaveCount(0);
	await expect(page).toHaveURL(/\/studio\/chat\/school\/homework$/);
});

test.describe("approved phone thread workflow", () => {
	test.use({ viewport: { width: 412, height: 848 }, isMobile: true, hasTouch: true });

	test("opens a project thread and real review evidence, keeps its draft across Back, and retains thread actions", async ({
		page,
	}) => {
		const { problems } = await setup(page, "dark", true);
		await page.clock.setFixedTime(new Date("2026-12-19T10:18:00.000Z"));
		await page.route("**/runner/chat/running", (route) =>
			route.fulfill({
				json: {
					success: true,
					statusCode: 200,
					data: [{ id: original.id, project, waiting: true }],
				},
			}),
		);
		const snoozes: (string | null)[] = [];
		await page.route("**/runner/chat/sessions/homework/snooze", async (route) => {
			expect(route.request().method()).toBe("PUT");
			const { until } = route.request().postDataJSON();
			snoozes.push(until);
			await route.fulfill({
				json: { success: true, statusCode: 200, data: { ...original, snoozedUntil: until } },
			});
		});
		await page.goto("/studio/chat/school?view=threads");
		const list = page.getByRole("region", { name: "Project threads" });
		await expect(list.getByRole("heading", { name: "Threads", exact: true })).toBeVisible();
		const row = list
			.getByRole("region", { name: "Waiting on you" })
			.getByRole("link", { name: /Homework upload reliability/ });
		await expect(row).toBeVisible();
		const waitGlyph = row.locator("img");
		await expect(waitGlyph).toHaveJSProperty("naturalWidth", 6);
		await expect(
			list
				.getByRole("region", { name: "Recent threads" })
				.getByRole("link", { name: /Lost-response test replay/ }),
		).toBeVisible();
		await expect(page.getByRole("link", { name: "New thread" })).toHaveAttribute(
			"href",
			"/studio/chat/school/new",
		);
		const listPath = test.info().outputPath("phone-project-threads.png");
		await page.screenshot({ path: listPath, animations: "disabled" });
		await test
			.info()
			.attach("phone-project-threads.png", { path: listPath, contentType: "image/png" });
		await row.tap();
		await expect(page).toHaveURL("/studio/chat/school/homework");
		await expect(
			page.getByRole("heading", { name: "Homework upload reliability", exact: true }),
		).toBeVisible();
		await expect(
			page
				.getByRole("navigation", { name: "Thread context" })
				.getByRole("link", { name: "GRID-42" }),
		).toHaveAttribute("href", "/studio/board/school/tasks/42");
		await expect(page.getByRole("link", { name: /Review evidence PR #184/ })).toHaveAttribute(
			"href",
			"/studio/pulls/school/184",
		);
		await expect(page.getByText("Must not appear")).toHaveCount(0);
		const field = page.getByRole("textbox", { name: "Message" });
		await expect(field).toHaveAttribute("placeholder", "Ask Grid");
		const conversationPath = test.info().outputPath("phone-review-conversation.png");
		await page.screenshot({ path: conversationPath, animations: "disabled" });
		await test.info().attach("phone-review-conversation.png", {
			path: conversationPath,
			contentType: "image/png",
		});
		await field.fill("Keep this unsent reply.");
		await page.getByRole("link", { name: "Back to project threads" }).tap();
		await expect(page).toHaveURL("/studio/chat/school?view=threads");
		await row.tap();
		await expect(field).toHaveValue("Keep this unsent reply.");
		const more = page.getByRole("button", { name: "Thread options" });
		await more.tap();
		await expect(page.getByRole("menuitem", { name: "Snooze for an hour" })).toBeVisible();
		await expect(page.getByRole("menuitem", { name: "Share with a guest…" })).toBeVisible();
		await page.getByRole("button", { name: "Thread details", exact: true }).tap();
		await expect(page.getByText("No files changed yet.")).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("menuitem", { name: "Snooze for an hour" })).toBeVisible();
		await page.getByRole("menuitem", { name: "Snooze for an hour" }).tap();
		await expect.poll(() => snoozes).toEqual(["2026-12-19T11:18:00.000Z"]);
		await more.tap();
		await page.getByRole("menuitem", { name: "Wake", exact: true }).tap();
		await expect.poll(() => snoozes).toEqual(["2026-12-19T11:18:00.000Z", null]);
		await expect(field).toHaveValue("Keep this unsent reply.");
		expect(problems).toEqual([]);
	});

	test("Home handoffs open the same editable draft and native attachment sheet", async ({
		page,
	}) => {
		const { problems } = await setup(page, "dark");
		await page.goto("/studio/chat/school/new?focus=composer");
		const field = page.getByRole("textbox", { name: "Message" });
		await expect(field).toBeFocused();
		await field.fill("My half-written note");
		await page.goto("/studio/chat/school/new?focus=attach");
		await expect(page.getByRole("menuitem", { name: "Files" })).toBeVisible();
		await page.getByRole("button", { name: "Close", exact: true }).tap();
		await expect(field).toHaveValue("My half-written note");
		expect(problems).toEqual([]);
	});
});

test("desktop Attach keeps the approved glyph geometry and opens the actual file picker", async ({
	page,
}) => {
	await setup(page, "light");
	await page.goto("/studio/chat/school/homework");
	const field = page.getByRole("textbox", { name: "Message" });
	await field.fill("Keep this draft while adding a file.");
	const add = page.getByRole("button", { name: "Add or attach" });
	await add.click();
	const file = page.getByRole("menuitem", { name: /^Upload files/ });
	const context = page.getByRole("menuitem", { name: "Add from project", exact: true });
	await expect(file).toBeVisible();
	await expect(context).toBeVisible();
	const panel = page.locator("[popover]:popover-open").filter({ has: file });
	expect((await panel.boundingBox())?.width).toBeCloseTo(185);
	for (const row of [file, context]) {
		const icon = row.locator(".grid2-attach-menu-glyph");
		const capture = row.locator(".grid2-attach-menu-capture");
		await expect(icon).toHaveJSProperty("naturalWidth", 32);
		await expect(capture).toHaveJSProperty("naturalWidth", 16);
		const bounds = await icon.boundingBox();
		expect(bounds?.width).toBeCloseTo(15);
		expect(bounds?.height).toBeCloseTo(15);
		expect((await capture.boundingBox())?.width).toBeCloseTo(16);
	}
	const screenshot = test.info().outputPath("desktop-attach.png");
	await page.screenshot({ path: screenshot, animations: "disabled" });
	await test.info().attach("desktop-attach.png", { path: screenshot, contentType: "image/png" });
	const chooser = page.waitForEvent("filechooser");
	await file.click();
	expect((await chooser).isMultiple()).toBe(true);
	await expect(field).toHaveValue("Keep this draft while adding a file.");
});

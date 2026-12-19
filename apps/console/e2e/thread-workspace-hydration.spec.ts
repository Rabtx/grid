import { expect, type Page, test } from "@playwright/test";

test.use({
	viewport: { width: 1280, height: 860 },
	isMobile: false,
	hasTouch: false,
	serviceWorkers: "block",
});

/** The project is real to the UI; its machine deliberately withholds the first ready frame. */
async function delayedMachine(page: Page, changed = false) {
	const session = {
		id: "writing",
		project: "demo",
		title: "Release review",
		provider: "claude",
		model: "sonnet",
		cwd: "/projects/demo",
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
	};
	let current = session;
	const fixtures: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "u", username: "Riley", email: "riley@example.com" },
			accessToken: "fixture-only",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [{ slug: "demo", name: "Demo", status: "active" }],
		"/api/v1/users/me": { profile: { displayName: "Riley" } },
		"/runner/chat/sessions": [session],
		"/runner/chat/crews/writing": null,
		"/runner/projects/files/demo/content": {
			path: "docs/review.md",
			name: "review.md",
			size: 29,
			tooLarge: false,
			binary: false,
			text: "Review the signed-off release.",
		},
		"/runner/projects/folders": { demo: "/projects/demo" },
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
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, (r) => {
		const path = new URL(r.request().url()).pathname;
		if (path === "/runner/chat/sessions" && r.request().method() === "POST") {
			const ask = r.request().postDataJSON();
			current = {
				...session,
				id: "created",
				title: "Release notes review",
				project: ask.project,
				provider: ask.provider,
				model: ask.model,
				cwd: ask.cwd,
			};
			fixtures[path] = [current, session];
			return r.fulfill({ json: { success: true, statusCode: 201, data: current } });
		}
		if (path === "/runner/link") return r.fulfill({ status: 426, body: "" });
		if (path === "/runner/health") return r.fulfill({ json: { ok: true, startedAt: 1 } });
		return r.fulfill({
			json: {
				success: true,
				statusCode: 200,
				data: Object.hasOwn(fixtures, path) ? fixtures[path] : [],
			},
		});
	});
	const sent: { t: string; text?: string }[] = [];
	const configured: string[] = [];
	let release: undefined | (() => void);
	await page.routeWebSocket(/\/runner\/link$/, (ws) =>
		ws.onMessage((raw) => {
			if (typeof raw !== "string") return;
			const f = JSON.parse(raw),
				write = (data: unknown) => ws.send(JSON.stringify(data));
			if (f.t === "hello") write({ t: "welcome" });
			if (f.t === "ping") write({ t: "pong" });
			if (f.t === "open" && f.kind === "chat")
				release = () =>
					write({
						t: "ready",
						ch: f.ch,
						session: current,
						running: false,
						history:
							current.id === "created"
								? []
								: [
										{ type: "message", text: "The machine joined this workspace." },
										...(changed
											? [
													{
														type: "tool",
														id: "edit",
														title: "Update release notes",
														kind: "edit",
														status: "completed",
														diffs: [
															{
																path: "docs/review.md",
																patch: "@@ -1 +1 @@\n-before\n+after",
																added: 1,
																removed: 1,
															},
														],
													},
												]
											: []),
									],
					});
			if (f.t === "msg" && f.m?.t === "configure" && f.m.model) configured.push(f.m.model);
			if (f.t === "msg" && (f.m?.t === "prompt" || f.m?.t === "cancel")) {
				sent.push(f.m);
				write({ t: "state", ch: f.ch, running: f.m.t === "prompt" });
			}
		}),
	);
	return {
		sent,
		configured,
		waitOpen: () => expect.poll(() => !!release).toBe(true),
		ready: () => release!(),
	};
}

for (const device of ["desktop", "phone"] as const) {
	test(`the same ${device} writing field, unsent text and caret survive arrival of the initial workspace`, async ({
		page,
	}) => {
		if (device === "phone") await page.setViewportSize({ width: 390, height: 844 });
		const machine = await delayedMachine(page);
		await page.goto("/studio/chat/demo/writing");
		await machine.waitOpen();
		const editor = page.getByRole("textbox", { name: "Message", exact: true });
		await editor.fill("Keep this unsent release draft");
		// Moving focus or remounting loses the caret/selection even if a delayed save restored the text.
		await editor.evaluate((entry) => {
			const e = entry as HTMLTextAreaElement;
			e.setAttribute("data-fixture-original-editor", "yes");
			e.setSelectionRange(5, 9);
		});
		machine.ready();
		await expect(
			page.getByText("The machine joined this workspace.", { exact: true }),
		).toBeVisible();
		await expect(editor).toHaveValue("Keep this unsent release draft");
		await expect(editor).toHaveAttribute("data-fixture-original-editor", "yes");
		await expect(editor).toBeFocused();
		expect(
			await editor.evaluate((entry) => [
				(entry as HTMLTextAreaElement).selectionStart,
				(entry as HTMLTextAreaElement).selectionEnd,
			]),
		).toEqual([5, 9]);
	});
}

test("Send during connection waits once; the actual running state offers Stop and Cancel travels on the same thread", async ({
	page,
}) => {
	const machine = await delayedMachine(page);
	await page.goto("/studio/chat/demo/writing");
	await machine.waitOpen();
	await page
		.getByRole("textbox", { name: "Message", exact: true })
		.fill("Check the pending release");
	await page.getByRole("button", { name: "Send", exact: true }).click();
	expect(machine.sent).toEqual([]);
	machine.ready();
	await expect
		.poll(() => machine.sent.filter((m) => m.t === "prompt").map((m) => m.text))
		.toEqual(["Check the pending release"]);
	const stop = page.getByRole("button", { name: "Stop", exact: true });
	await expect(stop).toBeVisible();
	await stop.click();
	await expect.poll(() => machine.sent.map((m) => m.t)).toEqual(["prompt", "cancel"]);
	await expect(stop).toBeHidden();
});

test("reviewing a changed file opens the correct project file beside the live thread, without clearing the draft", async ({
	page,
}) => {
	const machine = await delayedMachine(page, true);
	await page.goto("/studio/chat/demo/writing");
	await machine.waitOpen();
	machine.ready();
	const editor = page.getByRole("textbox", { name: "Message", exact: true });
	await editor.fill("Finish this review later");
	const details = page.getByRole("button", { name: "Thread details", exact: true });
	await details.click();
	const rail = page.getByRole("complementary", { name: "Thread inspector", exact: true });
	await expect(rail).toBeVisible();
	const load = page.waitForRequest((r) => {
		const u = new URL(r.url());
		return (
			r.method() === "GET" &&
			u.pathname === "/runner/projects/files/demo/content" &&
			u.searchParams.get("path") === "docs/review.md"
		);
	});
	await rail.getByRole("button", { name: /review\.md/ }).click();
	await load;
	const tab = page.getByRole("tab", { name: "review.md", exact: true });
	await expect(tab).toHaveAttribute("aria-selected", "true");
	await expect(tab).toBeFocused();
	await expect(page.getByText("Review the signed-off release.", { exact: true })).toBeVisible();
	await expect(editor).toHaveValue("Finish this review later");
	await page.getByRole("button", { name: "Close the split", exact: true }).first().click();
	await expect(rail).toBeVisible();
	await rail.getByRole("button", { name: "Close thread details" }).click();
	await expect(details).toBeFocused();
	await expect(editor).toHaveValue("Finish this review later");
	await expect(page).toHaveURL(/\/studio\/chat\/demo\/writing$/);
});

for (const width of [1024, 390]) {
	test(`the ${width}px thread details menu can open the same project file without changing threads`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const machine = await delayedMachine(page, true);
		await page.goto("/studio/chat/demo/writing");
		await machine.waitOpen();
		machine.ready();
		const editor = page.getByRole("textbox", { name: "Message", exact: true });
		await editor.fill("Return to this draft");
		if (width === 390) await page.getByRole("button", { name: "Thread options" }).click();
		await page.getByRole("button", { name: "Thread details", exact: true }).click();
		const sheet = page.locator("[popover]:popover-open").filter({ hasText: "review.md" }).last();
		await sheet.getByRole("button", { name: /review\.md/ }).click();
		const tab = page.getByRole("tab", { name: "review.md", exact: true });
		await expect(tab).toHaveAttribute("aria-selected", "true");
		await expect(tab).toBeFocused();
		await expect(page.getByText("Review the signed-off release.", { exact: true })).toBeVisible();
		await expect(page.locator("[popover]:popover-open")).toHaveCount(0);
		await expect(editor).toHaveValue("Return to this draft");
	});
}

test("a laptop can choose a model in the anchored panel and send the selected model to this thread", async ({
	page,
}) => {
	const machine = await delayedMachine(page);
	await page.goto("/studio/chat/demo/writing");
	await machine.waitOpen();
	machine.ready();
	await expect(page.getByText("The machine joined this workspace.", { exact: true })).toBeVisible();
	const model = page.getByRole("button", { name: "Agent and model", exact: true });
	const editor = page.getByRole("textbox", { name: "Message", exact: true });
	await editor.fill("Keep the text when choosing a model");
	await model.focus();
	await page.keyboard.press("Enter");
	const panel = page
		.locator("[popover]:popover-open")
		.filter({ has: page.getByRole("searchbox", { name: "Search models" }) });
	await expect(panel).toBeVisible();
	await expect
		.poll(async () => {
			const [anchor, menu] = await Promise.all([model.boundingBox(), panel.boundingBox()]);
			if (!anchor || !menu) return false;
			const mid = anchor.x + anchor.width / 2;
			return (
				menu.x >= -1 && menu.x <= mid && menu.x + menu.width >= mid && menu.x + menu.width <= 1281
			);
		})
		.toBe(true);
	// Keeping the list open while resizing must not leave a laptop offset on the phone sheet.
	await page.setViewportSize({ width: 390, height: 844 });
	await expect
		.poll(async () => {
			const menu = await panel.boundingBox();
			return Boolean(
				menu &&
				menu.x >= -1 &&
				menu.x < 12 &&
				menu.x + menu.width <= 391 &&
				menu.y + menu.height <= 845 &&
				menu.y + menu.height >= 816,
			);
		})
		.toBe(true);
	await page.setViewportSize({ width: 1024, height: 720 });
	await expect(panel.getByRole("button", { name: "Close model picker" })).toBeVisible();
	await panel.getByRole("button", { name: "Close model picker" }).click();
	await expect(model).toBeFocused();
	await model.click();
	await panel.getByRole("button", { name: "Opus", exact: true }).click();
	await expect.poll(() => machine.configured).toEqual(["opus"]);
	await expect(panel).toBeHidden();
	await expect(editor).toHaveValue("Keep the text when choosing a model");
});

test("the thread drawer distinguishes a malformed machine response from an empty project and retries in place", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await delayedMachine(page);
	let bad = true;
	const unhandled: string[] = [];
	page.on("pageerror", (error) => unhandled.push(error.message));
	await page.route(/\/runner\/chat\/sessions\?/, (route) =>
		bad
			? route.fulfill({ json: { success: true, data: { unexpected: "not a list" } } })
			: route.fallback(),
	);
	await page.goto("/studio/chat/demo/new");
	await page.getByRole("button", { name: "Open navigation", exact: true }).click();
	const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
	const retry = drawer.getByRole("button", { name: "Retry recent thread", exact: true });
	await expect(retry).toBeVisible();
	await expect(page.getByText("No recent threads yet.", { exact: true })).toBeHidden();
	bad = false;
	await retry.click();
	const restored = drawer.getByRole("link", { name: "Release review", exact: true });
	await expect(restored).toBeVisible();
	await expect(restored).toHaveAttribute("href", "/studio/chat/demo/writing");
	await expect(retry).toBeHidden();
	expect(unhandled).toEqual([]);
});

test("select a model while the desktop draft is blank, recover a search, and send the first prompt with that model", async ({
	page,
}) => {
	const machine = await delayedMachine(page);
	await page.goto("/studio/chat/demo/new");
	const editor = page.getByRole("textbox", { name: "Message", exact: true });
	await expect(editor).toBeEnabled();
	await expect(editor).toHaveValue("");
	const picker = page.getByRole("button", { name: "Agent and model", exact: true });
	await picker.click();
	const search = page.getByRole("searchbox", { name: "Search models" });
	await search.fill("wrong");
	await expect(page.getByText(/No model matches/)).toBeVisible();
	await page.getByRole("button", { name: "Clear model search" }).click();
	await expect(search).toHaveValue("");
	await page.getByRole("button", { name: "Opus", exact: true, pressed: false }).click();
	await expect(picker).toContainText("Opus");
	await editor.fill("Review the release notes");
	const req = page.waitForRequest(
		(r) => r.method() === "POST" && new URL(r.url()).pathname === "/runner/chat/sessions",
	);
	await page.getByRole("button", { name: "Send", exact: true }).click();
	expect((await req).postDataJSON()).toMatchObject({
		project: "demo",
		provider: "claude",
		model: "opus",
		cwd: "/projects/demo",
	});
	await expect(page).toHaveURL(/\/studio\/chat\/demo\/created$/);
	await machine.waitOpen();
	machine.ready();
	await expect
		.poll(() => machine.sent.filter((m) => m.t === "prompt").map((m) => m.text))
		.toEqual(["Review the release notes"]);
});

test("resuming a thread allows repeated Escape and Enter into its changed-file menu and focuses the selected document", async ({
	page,
}) => {
	const m = await delayedMachine(page, true);
	const liveReads: string[] = [];
	page.on("request", (req) => {
		const url = new URL(req.url());
		if (url.pathname === "/runner/projects/files/demo/content")
			liveReads.push(url.searchParams.get("path") ?? "");
	});
	await page.goto("/studio/chat/demo/new");
	const editor = page.getByRole("textbox", { name: "Message", exact: true });
	await editor.fill("Unsent new thread");
	const recent = page.getByRole("region", { name: "Recent threads" });
	const link = recent.getByRole("link", { name: /Release review/ });
	await expect(link).toHaveAttribute("href", "/studio/chat/demo/writing");
	await link.focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/studio\/chat\/demo\/writing$/);
	await m.waitOpen();
	m.ready();
	await editor.fill("Keep this review");
	const trigger = page.getByRole("button", { name: "Review changed files", exact: true });
	const item = page.getByRole("menuitem", { name: "docs/review.md" });
	await trigger.focus();
	await page.keyboard.press("Enter");
	await expect(item).toBeFocused();
	for (let i = 0; i < 4; i++) {
		await page.keyboard.press("Escape");
		await expect(trigger).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(item).toBeFocused();
	}
	await page.keyboard.press("Enter");
	const tab = page.getByRole("tab", { name: "review.md", exact: true });
	await expect(tab).toBeFocused();
	const views = page.getByRole("group", { name: "File view" });
	await expect(views.getByRole("button", { name: "Recorded changes" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	const pane = page.locator(".tool-pane").filter({ has: views });
	await expect(pane.getByText("after", { exact: true })).toBeVisible();
	expect(liveReads).toEqual([]);
	await views.getByRole("button", { name: "Current file" }).click();
	await expect(pane.getByText("Review the signed-off release.", { exact: true })).toBeVisible();
	expect(liveReads).toEqual(["docs/review.md"]);
	await expect(editor).toHaveValue("Keep this review");
	await page.goBack();
	await expect(recent).toBeVisible();
	await expect(editor).toHaveValue("Unsent new thread");
});

test("the desktop project-file dialog distinguishes a failed request, retries and keeps the file and draft", async ({
	page,
}) => {
	await delayedMachine(page);
	let failed = true;
	await page.route("**/runner/projects/files/demo/search?*", (route) =>
		route.fulfill(
			failed
				? { status: 503, json: { success: false, message: "Busy" } }
				: { json: { success: true, data: ["docs/release.md"] } },
		),
	);
	await page.goto("/studio/chat/demo/new");
	const editor = page.getByRole("textbox", { name: "Message", exact: true });
	await editor.fill("Review this attachment");
	await page.getByRole("button", { name: "Add or attach" }).click();
	await page.getByRole("menuitem", { name: "Add from project", exact: true }).click();
	const sheet = page.getByRole("dialog", { name: "Add from project" });
	await expect(sheet.getByRole("heading", { name: "Add from project" })).toBeVisible();
	await expect(sheet.getByText("Could not load project files.")).toBeVisible();
	failed = false;
	await sheet.getByRole("button", { name: "Retry" }).click();
	await sheet.getByRole("button", { name: /release\.md/ }).click();
	await expect(sheet).toBeHidden();
	await expect(page.getByRole("button", { name: "Remove docs/release.md" })).toBeVisible();
	await expect(editor).toHaveValue("Review this attachment");
});

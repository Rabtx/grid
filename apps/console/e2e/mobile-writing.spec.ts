import { expect, type Page, test } from "@playwright/test";

test.use({
	viewport: { width: 375, height: 812 },
	isMobile: true,
	hasTouch: true,
	colorScheme: "dark",
	// API and runner responses are local fixtures; keep a cache worker from bypassing the routes.
	serviceWorkers: "block",
});

/** Model a keyboard that resizes only the visual viewport, not the browser layout. */
async function setVisibleHeight(page: Page, height: number | null): Promise<void> {
	await page.evaluate((height) => {
		const viewport = window.visualViewport!;
		if (height === null) Reflect.deleteProperty(viewport, "height");
		else Object.defineProperty(viewport, "height", { configurable: true, value: height });
		viewport.dispatchEvent(new Event("resize"));
	}, height);
}

async function writingFixture(page: Page) {
	const now = new Date().toISOString();
	const session = {
		id: "writing",
		project: "demo",
		provider: "claude",
		title: "Check the mobile flow",
		cwd: "/projects/demo",
		model: "sonnet",
		mode: null,
		effort: null,
		createdAt: now,
		updatedAt: now,
	};
	const paths: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "author", username: "Riley", email: "riley@example.com" },
			accessToken: "local-fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [
			{ id: "writing", slug: "studio", name: "Studio", role: "owner", isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [{ slug: "demo", name: "Demo", status: "active" }],
		"/api/v1/users/me": { profile: { displayName: "Riley", avatarUrl: null } },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/chat/providers": [
			{
				id: "claude",
				name: "Claude",
				available: true,
				models: [{ id: "sonnet", name: "Sonnet" }],
				modes: [],
			},
		],
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/chat/sessions": [session],
		"/runner/chat/crews/writing": null,
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/pulse": {
			days: 30,
			sources: {},
			shipping: {
				deploys: 0,
				merged: 0,
				byAgents: 0,
				byPeople: 0,
				repositories: 0,
				failed: [],
				leadTimeHours: null,
			},
			snapshot: null,
			reading: false,
		},
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === "/runner/link") return route.fulfill({ status: 426, body: "" });
		return route.fulfill({
			json:
				pathname === "/runner/health"
					? { ok: true, startedAt: 1 }
					: { success: true, statusCode: 200, data: pathname in paths ? paths[pathname] : [] },
		});
	});
	const long = [
		"Can we make it easier to move a board card from a phone?",
		"Keep drag and drop on desktop.",
		"Show the current stage before I choose a new one.",
		"Make the action usable with the keyboard, too.",
		"Confirm the change when it saves.",
	].join("\n");
	const sent: string[] = [];
	let stops = 0;
	await page.routeWebSocket(/\/runner\/link$/, (socket) => {
		socket.onMessage((message) => {
			if (typeof message !== "string") return;
			const frame = JSON.parse(message);
			if (frame.t === "hello") socket.send(JSON.stringify({ t: "welcome" }));
			if (frame.t === "msg" && frame.m?.t === "prompt") {
				sent.push(frame.m.text);
				socket.send(JSON.stringify({ t: "state", ch: frame.ch, running: true }));
			}
			if (frame.t === "msg" && frame.m?.t === "cancel") {
				stops++;
				socket.send(JSON.stringify({ t: "state", ch: frame.ch, running: false }));
			}
			if (frame.t === "open" && frame.kind === "chat")
				socket.send(
					JSON.stringify({
						t: "ready",
						ch: frame.ch,
						session,
						running: false,
						history: [
							{ type: "user", text: long },
							{
								type: "message",
								text: "I’ll check the Board with touch and keyboard input and keep the desktop flow intact.",
							},
						],
					}),
				);
		});
	});

	return { sent, stops: () => stops };
}

test("a phone can read a full turn, compose a reply and review the workspace without losing tools", async ({
	page,
}) => {
	const { sent, stops } = await writingFixture(page);
	await page.goto("/studio/chat/demo/writing");
	const field = page.getByRole("textbox", { name: "Message" });
	await expect(field).toBeEnabled();
	const expand = page.getByRole("button", { name: "Show more", exact: true });
	await expect(expand).toBeVisible();
	await test.info().attach("mobile-thread.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	await expand.tap();
	await expect(page.getByRole("button", { name: "Show less", exact: true })).toHaveAttribute(
		"aria-expanded",
		"true",
	);
	const form = field.locator("xpath=ancestor::form");
	await expect
		.poll(async () => Math.round((await form.boundingBox())?.height ?? 0))
		.toBeLessThanOrEqual(64);
	await expect(field).toHaveAttribute("enterkeyhint", "enter");
	await page.setViewportSize({ width: 320, height: 812 });
	const dock = page.getByRole("navigation", { name: "Main" });
	await expect(dock).toBeVisible();
	await field.tap();
	await setVisibleHeight(page, 440);
	await expect(dock).toBeHidden();
	await expect(page.getByRole("button", { name: "Agent and model" })).toBeVisible();
	await field.fill("Follow up");
	await field.press("Enter");
	await expect(field).toHaveValue("Follow up\n");
	await expect(page.getByRole("button", { name: "Send", exact: true })).toBeInViewport();
	await test.info().attach("mobile-reply.png", {
		body: await page.screenshot({
			animations: "disabled",
			clip: { x: 0, y: 0, width: 320, height: 440 },
		}),
		contentType: "image/png",
	});
	const add = page.getByRole("button", { name: "Add or attach" });
	await add.tap();
	const settings = page.getByRole("menuitem", { name: /^Thread settings/ });
	await expect(settings).toBeVisible();
	await expect(page.getByRole("menuitem", { name: /^Dictate into message/ })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: /^Mention a file/ })).toBeVisible();
	await settings.tap();
	// It is the real thread-settings shelf, not a mobile copy. The draft survives.
	const shelf = page.getByRole("region", { name: "Thread settings" });
	await expect(shelf).toBeVisible();
	await expect(shelf.getByRole("button").last()).toBeVisible();
	await expect(dock).toBeHidden();
	await shelf.getByRole("button", { name: "Close thread settings" }).tap();
	await expect(shelf).toBeHidden();
	await expect(field).toHaveValue("Follow up\n");
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await field.focus();
	await page.getByRole("button", { name: "Send", exact: true }).tap();
	await expect.poll(() => sent).toEqual(["Follow up"]);
	const stop = page.getByRole("button", { name: "Stop", exact: true });
	await expect(stop).toBeInViewport();
	await stop.tap();
	await expect.poll(stops).toBe(1);
	await expect(stop).toBeHidden();
	await expect(field).toHaveValue("");
	await expect(dock).toBeHidden();
	await setVisibleHeight(page, null);
	await expect(dock).toBeVisible();
	await page.setViewportSize({ width: 390, height: 806 });
	await dock.getByRole("link", { name: "Home" }).tap();
	await expect(page).toHaveURL(/\/studio\/home$/);
	await expect(page.getByRole("button", { name: "Ask Grid", exact: true })).toBeVisible();
	await test.info().attach("mobile-today.png", {
		body: await page.screenshot({ animations: "disabled" }),
		contentType: "image/png",
	});
	await page.getByRole("button", { name: "Pulse", exact: true }).tap();
	const week = page.getByRole("button", { name: "7 days", exact: true });
	const read = page.waitForRequest((request) => request.url().includes("/pulse?days=7"));
	await week.tap();
	await read;
	await expect(week).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByRole("button", { name: "Investor update", exact: true })).toBeVisible();
	await page.emulateMedia({ colorScheme: "light" });
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(
		page.getByRole("button", { name: "Draft investor update", exact: true }),
	).toBeVisible();
});

test("one live editor carries the same model and draft between the compact surface, keyboard, and desktop", async ({
	page,
}) => {
	await writingFixture(page);
	await page.setViewportSize({ width: 390, height: 803 });
	await page.goto("/studio/chat/demo/new");
	const field = page.getByRole("textbox", { name: "Message" });
	await expect(field).toBeEnabled();
	const writing = field.locator("xpath=ancestor::form");
	const add = writing.getByRole("button", { name: "Add or attach" });
	const mic = writing.getByRole("button", { name: "Voice input" });
	const model = writing.getByRole("button", { name: "Agent and model" });
	const send = writing.getByRole("button", { name: "Send", exact: true });
	const capture = async (name: string, height = 803) => {
		await test.info().attach(name + ".png", {
			body: await page.screenshot({
				animations: "disabled",
				clip: { x: 0, y: 0, width: 390, height },
			}),
			contentType: "image/png",
		});
	};
	const bounds = async (locator: typeof writing) => {
		const r = await locator.boundingBox();
		expect(r).toBeTruthy();
		return r!;
	};
	const idle = await bounds(writing);
	expect(idle.x).toBeGreaterThanOrEqual(17);
	expect(idle.x).toBeLessThanOrEqual(20);
	expect(idle.height).toBeGreaterThanOrEqual(48);
	expect(idle.height).toBeLessThanOrEqual(52);
	await expect(mic).toBeVisible();
	await expect(model).toBeHidden();
	await expect(send).toBeHidden();
	await capture("new-idle-390");
	await field.tap();
	await setVisibleHeight(page, 523);
	await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
	await expect(model).toBeVisible();
	const edit = await bounds(writing);
	expect(edit.x).toBeGreaterThanOrEqual(10);
	expect(edit.x).toBeLessThanOrEqual(13);
	expect(edit.height).toBeGreaterThanOrEqual(85);
	expect(edit.height).toBeLessThanOrEqual(100);
	expect(523 - edit.y - edit.height).toBeGreaterThanOrEqual(7);
	expect(523 - edit.y - edit.height).toBeLessThanOrEqual(15);
	const plus = await bounds(add),
		name = await bounds(model),
		speech = await bounds(mic);
	expect(plus.width).toBeGreaterThanOrEqual(44);
	expect(speech.height).toBeGreaterThanOrEqual(44);
	expect(name.x).toBeGreaterThanOrEqual(plus.x + plus.width - 1);
	expect(name.x - plus.x - plus.width).toBeLessThan(12);
	expect(name.x + name.width).toBeLessThanOrEqual(speech.x);
	expect(await writing.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
	await capture("new-focused-390", 523);
	const canonical = page.url();
	await field.fill("Inspect the release plan");
	await expect(send).toBeVisible();
	await expect(mic).toBeHidden();
	const submit = await bounds(send);
	expect(Math.abs(submit.x - speech.x)).toBeLessThan(2);
	await capture("new-draft-390", 523);
	await setVisibleHeight(page, null);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(field).toHaveValue("Inspect the release plan");
	await expect(page.getByRole("region", { name: "Thread settings" })).toBeVisible();
	await expect(mic).toBeVisible();
	await expect(model).toBeVisible();
	expect(page.url()).toBe(canonical);
	await page.setViewportSize({ width: 390, height: 803 });
	await expect(field).toHaveValue("Inspect the release plan");
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const size of [
	{ width: 320, height: 660, usable: 380 },
	{ width: 390, height: 803, usable: 523 },
]) {
	test(`a 2× enlarged light composer keeps Send, Model, and Add above the keyboard at ${size.width}px`, async ({
		page,
	}) => {
		await page.setViewportSize(size);
		await writingFixture(page);
		await page.addInitScript(() => {
			localStorage.setItem(
				"grid.appearance",
				JSON.stringify({
					theme: "light",
					corners: "square",
					uiScale: 2,
					design: 4,
					reduceMotion: true,
				}),
			);
		});
		await page.goto("/studio/chat/demo");
		const field = page.getByRole("textbox", { name: "Message" });
		await expect(field).toBeEnabled();
		// The setting is read at startup; this isn't browser zoom or one enlarged widget.
		expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
			"32px",
		);
		await field.tap();
		await setVisibleHeight(page, size.usable);
		await field.fill("Draft a project checklist");
		const form = field.locator("xpath=ancestor::form");
		const controls = [
			form.getByRole("button", { name: "Add or attach" }),
			form.getByRole("button", { name: "Agent and model" }),
			form.getByRole("button", { name: "Send", exact: true }),
		];
		let x = 0;
		for (const control of controls) {
			const rect = await control.boundingBox();
			expect(rect).toBeTruthy();
			expect(rect!.width).toBeGreaterThanOrEqual(44);
			expect(rect!.height).toBeGreaterThanOrEqual(44);
			expect(rect!.x).toBeGreaterThanOrEqual(x - 0.5);
			expect(rect!.x + rect!.width).toBeLessThanOrEqual(size.width);
			expect(rect!.y + rect!.height).toBeLessThanOrEqual(size.usable);
			x = rect!.x + rect!.width;
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true,
		);
		await controls[1].tap();
		await expect(page.getByRole("button", { name: "Close", exact: true }).last()).toBeVisible();
		await test.info().attach(`model-2x-${size.width}.png`, {
			body: await page.screenshot({
				animations: "disabled",
				clip: { x: 0, y: 0, width: size.width, height: size.usable },
			}),
			contentType: "image/png",
		});
	});
}

test("actual device-file affordance keeps the draft and the same editor through keyboard navigation", async ({
	page,
}) => {
	await writingFixture(page);
	await page.setViewportSize({ width: 390, height: 803 });
	await page.goto("/studio/chat/demo/new");
	const field = page.getByRole("textbox", { name: "Message" });
	await expect(field).toBeEnabled();
	const form = field.locator("xpath=ancestor::form");
	await field.tap();
	await setVisibleHeight(page, 523);
	await field.fill("Review this brief");
	await form.getByRole("button", { name: "Add or attach" }).tap();
	const add = page.waitForEvent("filechooser");
	await page.getByRole("menuitem", { name: /^Files/ }).tap();
	await (
		await add
	).setFiles({ name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from("Fixture brief") });
	const remove = form.getByRole("button", { name: "Remove brief.txt" });
	await expect(remove).toBeVisible();
	await expect(field).toHaveValue("Review this brief");
	await test.info().attach("attachment-390.png", {
		body: await page.screenshot({
			animations: "disabled",
			clip: { x: 0, y: 0, width: 390, height: 523 },
		}),
		contentType: "image/png",
	});
	await remove.tap();
	await expect(remove).toBeHidden();
	await field.fill("");
	await setVisibleHeight(page, null);
	await field.press("Tab");
	await page.keyboard.press("Shift+Tab");
	await expect(field).toBeFocused();
	expect(await form.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
	await expect(field).toHaveValue("");
});

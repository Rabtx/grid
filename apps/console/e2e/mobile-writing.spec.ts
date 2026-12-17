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

test("a phone can read a full turn, compose a reply and review the workspace without losing tools", async ({
	page,
}) => {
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
	const settings = page.getByRole("button", { name: "Thread settings" });
	await settings.tap();
	await expect(settings).toHaveAttribute("aria-expanded", "true");
	// Tapping another control can take focus before the software keyboard finishes closing.
	await expect(dock).toBeHidden();
	expect(
		await settings.evaluate((el) => {
			const pane = document.getElementById(el.getAttribute("aria-controls")!);
			return !!pane && pane.getBoundingClientRect().height > 0;
		}),
	).toBe(true);
	await settings.tap();
	await expect(settings).toHaveAttribute("aria-expanded", "false");
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await field.focus();
	await page.getByRole("button", { name: "Send", exact: true }).tap();
	await expect.poll(() => sent).toEqual(["Follow up"]);
	const stop = page.getByRole("button", { name: "Stop", exact: true });
	await expect(stop).toBeInViewport();
	await stop.tap();
	await expect.poll(() => stops).toBe(1);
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

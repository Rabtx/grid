import { expect, test, type Page } from "@playwright/test";

import type { Participation, TeamMessage, TeamPost } from "../src/modules/team/types/team.types";

const specialist = { id: "reviewer", name: "Robin", icon: "review" };

async function screenshot(page: Page, name: string) {
	const path = test.info().outputPath(name + ".png");
	await page.screenshot({ path });
	await test.info().attach(name, { path, contentType: "image/png" });
}

async function room(page: Page, options: { viewer?: boolean; failFirstPost?: boolean } = {}) {
	const member = { id: "owner", username: "maya", email: "maya@example.com" };
	const createdAt = "2026-01-08T09:20:00Z";
	const rows: TeamMessage[] = [
		{ id: 1, createdAt, author: { agent: specialist }, text: "The mobile review is ready." },
		{ id: 2, createdAt, author: { userId: member.id }, text: "Thanks. I’ll check it on my phone." },
	];
	const calls: TeamPost[] = [];
	const participation: Participation = { mode: "direct", typing: null };
	const workspace = {
		slug: "studio",
		id: "studio-id",
		isDefault: true,
		name: "Studio",
		role: options.viewer ? "viewer" : "owner",
	};
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: member,
			accessToken: "fixture",
			accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
		},
		"/api/v1/workspaces": [workspace],
		"/api/v1/workspaces/studio/projects": [{ slug: "demo", name: "Demo", status: "active" }],
		"/api/v1/workspaces/studio/members": [
			{ ...member, userId: member.id, displayName: "Maya", role: workspace.role },
		],
		"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/roles": [{ ...specialist, specialty: "Design reviewer", provider: "codex" }],
	};
	await page.addInitScript(() => {
		const read = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : read.call(this, key);
		};
	});
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request();
		const url = new URL(req.url());
		let result = data[url.pathname] ?? [];
		if (url.pathname === "/runner/health")
			return route.fulfill({ json: { ok: true, startedAt: Date.now() } });
		if (url.pathname === "/runner/teammates/chat") {
			if (url.searchParams.has("participation")) {
				if (req.method() === "POST") {
					const change = req.postDataJSON() as Partial<Participation>;
					if (change.mode) participation.mode = change.mode;
				}
				result = participation;
			} else if (req.method() === "POST") {
				const input = req.postDataJSON() as TeamPost;
				calls.push(input);
				if (options.failFirstPost && calls.length === 1)
					return route.fulfill({
						status: 503,
						json: { message: "The test runner is reconnecting." },
					});
				const quoted = rows.find((item) => item.id === input.replyTo);
				const saved: TeamMessage = {
					id: rows.length + 1,
					createdAt,
					author: { userId: member.id },
					text: input.text,
					...(quoted
						? { replyTo: { id: quoted.id, author: quoted.author, text: quoted.text } }
						: {}),
					...(input.target ? { target: specialist } : {}),
				};
				rows.push(saved);
				result = saved;
			} else {
				result = rows.filter((row) => row.id > Number(url.searchParams.get("after") ?? 0));
			}
		}
		return route.fulfill({ json: { success: true, statusCode: 200, data: result } });
	});
	return calls;
}

async function mockRecognition(page: Page) {
	// No microphone or external transcription; feed the browser recogniser the same result
	// object it would send after a person dictated this phrase and stopped.
	await page.addInitScript(() => {
		Object.defineProperty(window, "SpeechRecognition", {
			value: class {
				onresult?: (event: unknown) => void;
				onend?: () => void;
				start() {
					this.onresult?.({
						resultIndex: 0,
						results: [{ isFinal: true, 0: { transcript: "check the layout" } }],
					});
				}
				stop() {
					this.onend?.();
				}
				abort() {
					this.onend?.();
				}
			},
		});
	});
}

test.describe("team room on a phone", () => {
	test.use({
		colorScheme: "dark",
		isMobile: true,
		hasTouch: true,
		viewport: { width: 390, height: 806 },
	});

	test("room controls, recipient, retry and quoted reply stay reachable with a keyboard", async ({
		page,
	}) => {
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		const calls = await room(page, { failFirstPost: true });
		await page.goto("/studio/team");
		await page.getByRole("link", { name: "Team chat", exact: true }).last().tap();
		const chat = page.getByRole("region", { name: "Team chat" });
		const settings = chat.getByRole("button", { name: "Room settings" });
		const replies = chat.getByRole("button", { name: "Agent replies" });
		const editor = chat.getByRole("textbox", { name: "Team message" });
		const send = chat.getByRole("button", { name: "Send", exact: true });
		const recipient = chat.getByRole("button", { name: "Choose teammate" });
		const message = chat
			.getByRole("article")
			.filter({ hasText: "The mobile review is ready." })
			.first();
		const dock = page.getByRole("navigation", { name: "Main" });
		await expect(message).toBeVisible();
		await expect(replies).toBeHidden();
		await expect(recipient).toBeVisible();
		await expect(send).toBeHidden();
		await expect(chat.getByRole("button", { name: "Voice input" })).toBeVisible();
		await expect(dock).toBeVisible();
		const idle = await chat.getByRole("form").boundingBox();
		expect(idle?.height).toBe(50);
		if (!idle) throw new Error("Team composer did not render.");
		expect(Math.abs(idle.x - 18.5)).toBeLessThanOrEqual(1.5);
		for (const button of [
			settings,
			recipient,
			message.getByRole("button", { name: "Message actions" }),
		]) {
			const rect = await button.boundingBox();
			expect(Math.min(rect?.width ?? 0, rect?.height ?? 0)).toBeGreaterThanOrEqual(44);
		}
		await screenshot(page, "mobile-team-room");
		await settings.tap();
		await expect(settings).toHaveAttribute("aria-expanded", "true");
		await replies.tap();
		await page.locator("[popover]:popover-open").getByRole("button", { name: /^Off/ }).tap();
		await expect(replies).toContainText("Off");
		await settings.tap();

		await recipient.tap();
		await page.locator("[popover]:popover-open").getByRole("button", { name: /Robin/ }).tap();
		await editor.tap();
		await page.setViewportSize({ width: 320, height: 440 });
		await expect(dock).toBeHidden();
		await editor.fill("Check the active filter");
		await expect(send).toBeInViewport();
		await expect(page.getByRole("button", { name: "Voice input" })).toHaveCount(1);
		const visibleAtCenter = await send.evaluate((el) => {
			const rect = el.getBoundingClientRect();
			return el.contains(
				document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
			);
		});
		expect(visibleAtCenter).toBe(true);
		// A button receives focus before touch's compatibility click. Do not move
		// it (or show the dock) until the keyboard viewport actually has room again.
		const beforeFocus = await send.boundingBox();
		await send.focus();
		await expect(send).toBeFocused();
		await expect(dock).toBeHidden();
		expect(await send.boundingBox()).toEqual(beforeFocus);
		await editor.focus();
		await screenshot(page, "mobile-team-compose");
		await editor.press("Enter"); // A touch keyboard inserts a newline, never a surprise post.
		await expect(editor).toHaveValue("Check the active filter\n");
		expect(calls).toHaveLength(0);
		await send.tap();
		await expect(chat.getByText("The test runner is reconnecting.")).toBeVisible();
		await expect(editor).toHaveValue("Check the active filter\n");
		await send.tap();
		await expect(
			chat.getByRole("article").filter({ hasText: "Check the active filter" }),
		).toBeVisible();
		expect(calls).toHaveLength(2);
		expect(calls[0]?.requestId).toBe(calls[1]?.requestId);
		expect(calls[1]).toMatchObject({ target: "reviewer" });
		expect(calls[1]?.startThread).toBeUndefined();
		await page.setViewportSize({ width: 390, height: 806 });
		await expect(dock).toBeVisible();
		await message.getByRole("button", { name: "Message actions" }).tap();
		await page.getByRole("menuitem", { name: "Reply", exact: true }).tap();
		await expect(chat.getByRole("button", { name: "Cancel reply" })).toBeVisible();
		await editor.fill("Approved for the pilot.");
		await send.tap();
		await expect(
			chat.getByRole("article").filter({ hasText: "Approved for the pilot." }),
		).toContainText("The mobile review is ready.");
		expect(calls.at(-1)?.replyTo).toBe(1);
		expect(calls.at(-1)?.startThread).toBeUndefined();
		for (const width of [320, 390, 768]) {
			await page.setViewportSize({ width, height: 700 });
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				width,
			);
		}
		expect(errors).toEqual([]);
	});

	test("dictation stays in the composer, inserts at the caret and never posts by itself", async ({
		page,
	}) => {
		await mockRecognition(page);
		const calls = await room(page);
		await page.goto("/studio/team/chat");
		const chat = page.getByRole("region", { name: "Team chat" });
		const editor = chat.getByRole("textbox", { name: "Team message" });
		await editor.fill("Please review tomorrow.");
		await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 13));
		await chat.getByRole("button", { name: "Voice input" }).tap();
		await expect(chat.getByText("check the layout", { exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "Stop voice input" })).toHaveCount(1);
		await expect(chat.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
		await chat.getByRole("button", { name: "Stop voice input" }).tap();
		await expect(editor).toHaveValue("Please check the layout tomorrow.");
		await expect(chat.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
		expect(calls).toEqual([]);
	});

	test("only an explicit start with a teammate and project requests a work thread", async ({
		page,
	}) => {
		const calls = await room(page);
		await page.goto("/studio/team/chat");
		const chat = page.getByRole("region", { name: "Team chat" });
		await chat.getByRole("article").first().getByRole("button", { name: "Message actions" }).tap();
		await page.getByRole("menuitem", { name: "Start thread" }).tap();
		const editor = chat.getByRole("textbox", { name: "Team message" });
		await editor.fill("Verify one card in the test project");
		const start = chat.getByRole("button", { name: "Start thread", exact: true });
		await expect(start).toBeDisabled();
		await chat.getByRole("button", { name: "Choose teammate" }).tap();
		await page.locator("[popover]:popover-open").getByRole("button", { name: /Robin/ }).tap();
		await expect(chat.getByRole("button", { name: "Project" })).toContainText("Demo");
		await start.tap();
		await expect.poll(() => calls.length).toBe(1);
		expect(calls[0]).toMatchObject({
			replyTo: 1,
			target: "reviewer",
			startThread: true,
			project: "demo",
		});
	});

	test("keeps a targeted draft and keyboard affordance through desktop and phone layouts", async ({
		page,
	}) => {
		const calls = await room(page);
		await page.goto("/studio/team/chat");
		const chat = page.getByRole("region", { name: "Team chat" });
		const editor = chat.getByRole("textbox", { name: "Team message" });
		await chat.getByRole("button", { name: "Choose teammate" }).tap();
		await page.locator("[popover]:popover-open").getByRole("button", { name: /Robin/ }).tap();
		await editor.tap();
		await editor.fill("Same room, same draft");
		await expect(editor).toHaveAccessibleDescription("To Robin");
		await expect(editor).toHaveCSS("outline-style", "none");
		await page.setViewportSize({ width: 1280, height: 840 });
		await expect(chat.getByRole("button", { name: "Choose teammate" })).toContainText("Robin");
		await expect(editor).toHaveValue("Same room, same draft");
		await page.setViewportSize({ width: 390, height: 806 });
		await editor.press("Tab");
		await page.keyboard.press("Shift+Tab");
		await expect(editor).toBeFocused();
		await expect(editor).toHaveCSS("outline-style", "solid");
		await expect(editor).toHaveValue("Same room, same draft");
		expect(calls).toEqual([]);
	});

	test("viewers keep the full conversation without posting or changing replies", async ({
		page,
	}) => {
		const calls = await room(page, { viewer: true });
		await page.goto("/studio/team/chat");
		const chat = page.getByRole("region", { name: "Team chat" });
		await expect(chat.getByRole("article").first()).toContainText("The mobile review is ready.");
		await chat.getByRole("button", { name: "Room settings" }).tap();
		await expect(chat.getByText("When asked", { exact: true })).toBeVisible();
		await expect(chat.getByRole("button", { name: "Agent replies" })).toHaveCount(0);
		await expect(chat.getByRole("textbox")).toHaveCount(0);
		await expect(chat.getByText("You have read-only access.")).toBeVisible();
		expect(calls).toEqual([]);
	});
});

test("desktop room keeps dictation inside the composer and Enter sends only the completed draft", async ({
	page,
}) => {
	await mockRecognition(page);
	const calls = await room(page);
	await page.goto("/studio/team/chat");
	const chat = page.getByRole("region", { name: "Team chat" });
	await expect(chat.getByRole("button", { name: "Room settings" })).toBeHidden();
	await expect(chat.getByRole("button", { name: "Agent replies" })).toBeVisible();
	const editor = chat.getByRole("textbox", { name: "Team message" });
	await editor.fill("Desktop keyboard check");
	await editor.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(8, 22));
	const composer = chat.getByRole("form", { name: "Post to team chat" });
	const mic = composer.getByRole("button", { name: "Voice input", exact: true });
	await expect(mic).toBeVisible();
	await expect(page.getByRole("button", { name: "Voice input", exact: true })).toHaveCount(1);
	const send = composer.getByRole("button", { name: "Send", exact: true });
	const [voiceBox, sendBox] = await Promise.all([mic.boundingBox(), send.boundingBox()]);
	expect(voiceBox && sendBox && voiceBox.x + voiceBox.width <= sendBox.x).toBe(true);
	await mic.click();
	await expect(composer.getByText("check the layout", { exact: true })).toBeVisible();
	await expect(send).toBeDisabled();
	await composer.getByRole("button", { name: "Stop voice input" }).click();
	await expect(editor).toHaveValue("Desktop check the layout");
	expect(calls).toEqual([]);
	await editor.press("Enter");
	await expect(
		chat.getByRole("article").filter({ hasText: "Desktop check the layout" }),
	).toBeVisible();
	expect(calls).toHaveLength(1);
});

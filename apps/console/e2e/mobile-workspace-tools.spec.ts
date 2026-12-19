import { expect, type Page, test } from "@playwright/test";

test.use({
	viewport: { width: 390, height: 844 },
	isMobile: true,
	hasTouch: true,
	colorScheme: "dark",
	serviceWorkers: "block",
});

const project = { slug: "demo", name: "Demo", status: "active" };
const session = {
	id: "writing",
	project: "demo",
	provider: "claude",
	model: "sonnet",
	title: "Release review",
	cwd: "/projects/demo",
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
};
const shell = (id: string, title: string, ports: number[] = []) => ({
	id,
	title,
	cwd: "/projects/demo",
	cols: 80,
	rows: 24,
	createdAt: session.createdAt,
	exitCode: null,
	status: {
		cwd: "/projects/demo",
		command: null,
		ports,
		branch: "release",
		ahead: null,
		preview: ["Review checklist loaded"],
	},
});
/** The runner and the port shown in the iframe are deterministic fixtures. No system shell, provider or external server is opened. */
async function seed(page: Page, role = "owner") {
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "u", username: "Riley", email: "test@example.com" },
			accessToken: "local-only-test",
			accessTokenExpiresAt: new Date(Date.now() + 900000).toISOString(),
		},
		"/api/v1/workspaces": [{ id: "studio", slug: "studio", name: "Studio", role, isDefault: true }],
		"/api/v1/workspaces/studio/projects": [project],
		"/api/v1/users/me": { profile: { displayName: "Riley" } },
		"/runner/chat/sessions": [session],
		"/runner/chat/crews/writing": null,
		"/runner/projects/folders": { demo: "/projects/demo" },
		"/runner/chat/providers": [
			{
				id: "claude",
				name: "Claude",
				available: true,
				models: [{ id: "sonnet", name: "Sonnet" }],
				modes: [],
			},
		],
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		"/runner/inbox": { items: [], unread: 0 },
	};
	const s = {
		listError: false,
		closeError: false,
		previewError: false,
		browserError: false,
		fileError: false,
		readDelay: 0,
		opened: 0,
		deleted: 0,
		input: [] as string[],
		sessions: [shell("desk", "Release console"), shell("review", "Review tools")],
	};
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	await page.route(/^http:\/\/(?:localhost|127\.0\.0\.1):4547[12]\//, (r) =>
		r.fulfill({
			contentType: "text/html",
			body: "<!doctype html><title>Preview fixture</title><p>Release preview</p>",
		}),
	);
	await page.route(/\/(api\/v1|runner)\//, async (r) => {
		const req = r.request(),
			path = new URL(req.url()).pathname,
			m = req.method();
		const send = (value: unknown, status = 200) =>
			r.fulfill({
				status,
				json: {
					success: status === 200,
					statusCode: status,
					data: value,
					message: "Machine temporarily unavailable",
				},
			});
		if (path === "/runner/health") return r.fulfill({ json: { ok: true, startedAt: 1 } });
		if (path === "/runner/link") return r.fulfill({ status: 426, body: "" });
		if (path === "/runner/terminals" && m === "POST") {
			s.opened++;
			if (s.previewError) return send(null, 503);
			const v = shell("thread", "Thread shell", [45471, 45472]);
			s.sessions = [...s.sessions, v];
			return send(v);
		}
		if (path === "/runner/terminals" && m === "GET") {
			if (s.readDelay) await new Promise((done) => setTimeout(done, s.readDelay));
			return send(s.listError ? null : s.sessions, s.listError ? 503 : 200);
		}
		if (path.startsWith("/runner/terminals/") && m === "DELETE") {
			s.deleted++;
			if (s.closeError) return send(null, 503);
			s.sessions = s.sessions.filter((t) => t.id !== path.split("/").at(-1));
			return r.fulfill({ status: 204, body: "" });
		}
		if (path === "/runner/projects/files/demo/content")
			return send(
				s.fileError
					? null
					: {
							path: "docs/review.md",
							name: "review.md",
							size: 10,
							tooLarge: false,
							binary: false,
							text: "Verified mobile preview",
						},
				s.fileError ? 502 : 200,
			);
		if (path === "/runner/chat/browser/writing")
			return send(
				s.browserError ? null : { available: true, open: false, url: "about:blank", title: "" },
				s.browserError ? 503 : 200,
			);
		return send(Object.hasOwn(data, path) ? data[path] : []);
	});
	await page.routeWebSocket(/\/runner\/link$/, (ws) =>
		ws.onMessage((raw) => {
			if (typeof raw !== "string") {
				s.input.push(Buffer.from(raw).subarray(2).toString());
				return;
			}
			const f = JSON.parse(raw);
			const send = (value: unknown) => ws.send(JSON.stringify(value));
			if (f.t === "hello") send({ t: "welcome" });
			else if (f.t === "ping") send({ t: "pong" });
			else if (f.t === "open" && f.kind === "terminal") {
				send({ t: "ready", ch: f.ch, at: 0 });
				const prefix = Buffer.alloc(2);
				prefix.writeUInt16BE(f.ch);
				ws.send(Buffer.concat([prefix, Buffer.from("Local fixture ready\r\n> ")]));
			} else if (f.t === "open" && f.kind === "chat")
				send({
					t: "ready",
					ch: f.ch,
					session,
					running: false,
					history: [
						{ type: "user", text: "Review this release" },
						{ type: "message", text: "The release checklist is ready." },
						{
							type: "tool",
							id: "edit-docs",
							title: "Edit checklist",
							kind: "edit",
							status: "completed",
							diffs: [
								{ path: "docs/review.md", patch: "@@ -1 +1 @@\n-Old\n+New", added: 1, removed: 1 },
							],
						},
					],
				});
		}),
	);
	return s;
}

async function openTool(page: Page, tool: string) {
	await page.getByRole("button", { name: "Add or attach" }).tap();
	await page.getByRole("menuitem", { name: /^Thread settings/ }).tap();
	await page.getByRole("button", { name: "Open beside the thread" }).tap();
	await page
		.getByRole("dialog", { name: "Open beside the thread" })
		.getByRole("button", { name: new RegExp("^" + tool) })
		.tap();
}
test("list errors do not masquerade as empty; a denied close preserves the current terminal and retries that close", async ({
	page,
}) => {
	const runner = await seed(page);
	runner.listError = true;
	await page.goto("/studio/terminal");
	await expect(page.getByText("Machine temporarily unavailable", { exact: true })).toBeVisible();
	await expect(page.getByText("No terminal is open", { exact: true })).not.toBeVisible();
	runner.listError = false;
	await page.getByRole("button", { name: "Try again" }).tap();
	await expect(page.getByRole("heading", { name: /This machine/ })).toBeVisible();
	await page.getByRole("link", { name: /Release console, At prompt/ }).tap();
	runner.closeError = true;
	await page.getByRole("button", { name: "Close Release console", exact: true }).tap();
	await expect(page.getByText(/Could not close Release console/)).toBeVisible();
	await expect(page).toHaveURL(/\/terminal\/desk$/);
	await expect(page.locator(".xterm-helper-textarea").first()).toBeAttached();
	runner.closeError = false;
	await page.getByRole("button", { name: "Try again" }).tap();
	await expect(page).toHaveURL(/\/terminal\/review$/);
	expect(runner.deleted).toBe(2);
});

test("at 320px the function-key switch stays under the thumb and real terminal input reaches the isolated transport", async ({
	page,
}) => {
	const runner = await seed(page);
	await page.setViewportSize({ width: 320, height: 690 });
	await page.goto("/studio/terminal/desk");
	const field = page.locator(".xterm-helper-textarea").first();
	await field.focus();
	await field.press("x");
	await expect.poll(() => runner.input.includes("x")).toBe(true);
	await page.evaluate(() => {
		Object.defineProperty(visualViewport, "height", { configurable: true, value: 420 });
		visualViewport?.dispatchEvent(new Event("resize"));
	});
	const fn = page.getByRole("button", { name: "Show function and extra keys" });
	await expect(fn).toBeInViewport();
	const rect = await fn.boundingBox();
	expect(rect!.x + rect!.width).toBeLessThanOrEqual(321);
	expect(rect!.y + rect!.height).toBeLessThanOrEqual(421);
	await fn.tap();
	await page.getByRole("button", { name: "F1", exact: true }).tap();
	await expect.poll(() => runner.input.some((text) => text.length > 1)).toBe(true);
	await page.getByRole("button", { name: "Show main keys" }).tap();
	await expect(page.getByRole("button", { name: "Escape", exact: true })).toBeVisible();
});
test("retry reads the real preview ports, switching ports moves the iframe, and closing the pane preserves the thread draft", async ({
	page,
}) => {
	const runner = await seed(page);
	runner.previewError = true;
	await page.goto("/studio/chat/demo/writing");
	const draft = page.getByRole("textbox", { name: "Message" });
	await draft.fill("Release notes still in progress");
	await openTool(page, "Preview");
	await expect(page.getByText("Could not load the preview", { exact: true })).toBeVisible();
	await expect(page.getByText("Nothing to preview yet", { exact: true })).not.toBeVisible();
	runner.previewError = false;
	await page.getByRole("button", { name: "Retry", exact: true }).tap();
	await page.getByRole("button", { name: ":45472", exact: true }).tap();
	const expectedPreview = new URL(page.url());
	expectedPreview.port = "45472";
	await expect(page.locator("iframe").last()).toHaveAttribute("src", expectedPreview.origin + "/");
	await expect(page.frameLocator("iframe").last().getByText("Release preview")).toBeVisible();
	await page.getByRole("button", { name: "Close the split", exact: true }).last().tap();
	await expect(draft).toHaveValue("Release notes still in progress");
	await expect(page).toHaveURL(/\/writing$/);
});
test("a role without terminal access sees the reason, not a clickable start action", async ({
	page,
}) => {
	const runner = await seed(page, "viewer");
	await page.goto("/studio/chat/demo/writing");
	await openTool(page, "Preview");
	await expect(page.getByText("Preview needs terminal access", { exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Open the terminal" })).toHaveCount(0);
	expect(runner.opened).toBe(0);
});
test("recovering the thread browser and selecting it through plus returns to the right tab", async ({
	page,
}) => {
	const runner = await seed(page);
	runner.browserError = true;
	await page.goto("/studio/chat/demo/writing");
	await openTool(page, "Browser");
	await expect(page.getByText("Could not load the thread browser", { exact: true })).toBeVisible();
	await expect(page.getByText("No page open", { exact: true })).not.toBeVisible();
	runner.browserError = false;
	await page.getByRole("button", { name: "Retry", exact: true }).tap();
	await expect(page.getByText("No page open", { exact: true })).toBeVisible();
	const address = page.getByRole("textbox", { name: "Address", exact: true });
	await address.fill("http://localhost:5173/");
	await page.getByRole("tab", { name: "Terminal", exact: true }).tap();
	await page.getByRole("button", { name: "Open a tab here" }).tap();
	await page
		.getByRole("dialog")
		.last()
		.getByRole("button", { name: /^Browser/ })
		.tap();
	await expect(page.getByRole("tab", { name: "Browser", exact: true })).toHaveAttribute(
		"aria-selected",
		"true",
	);
	await expect(address).toBeVisible();
	await expect(address).toHaveValue("http://localhost:5173/");
});

test("a changed-file read failure can retry without losing its tab or switching projects", async ({
	page,
}) => {
	const runner = await seed(page);
	runner.fileError = true;
	await page.goto("/studio/chat/demo/writing");
	await openTool(page, "review.md");
	await expect(page.getByText("Could not read the file", { exact: true })).toBeVisible();
	runner.fileError = false;
	await page.getByRole("button", { name: "Retry", exact: true }).tap();
	await expect(page.getByText("Verified mobile preview", { exact: true })).toBeVisible();
	await expect(page.getByRole("tab", { name: "review.md", exact: true })).toHaveAttribute(
		"aria-selected",
		"true",
	);
});
for (const profile of [
	{ width: 390, height: 844, scale: 1 },
	{ width: 320, height: 690, scale: 2 },
]) {
	test(`with a preview docked, Send and the tool tab stay reachable at ${profile.width}px and ${profile.scale}× text`, async ({
		page,
	}) => {
		await seed(page);
		await page.setViewportSize({ width: profile.width, height: profile.height });
		await page.addInitScript(
			(scale) =>
				localStorage.setItem(
					"grid.appearance",
					JSON.stringify({
						theme: "dark",
						uiScale: scale,
						corners: "round",
						design: 4,
						reduceMotion: true,
					}),
				),
			profile.scale,
		);
		await page.goto("/studio/chat/demo/writing");
		await openTool(page, "Preview");
		const draft = page.getByRole("textbox", { name: "Message" });
		await draft.tap();
		await draft.fill("Preparing a release");
		await page.evaluate((height) => {
			Object.defineProperty(visualViewport, "height", { configurable: true, value: height });
			visualViewport?.dispatchEvent(new Event("resize"));
		}, profile.height - 265);
		await expect(page.locator("html")).toHaveAttribute("data-phone-keyboard", "");
		for (const control of [
			page.getByRole("button", { name: "Send", exact: true }),
			page.getByRole("tab", { name: "Preview", exact: true }),
		]) {
			const box = await control.boundingBox();
			expect(box).not.toBeNull();
			expect(box!.y).toBeGreaterThanOrEqual(0);
			expect(box!.y + box!.height).toBeLessThanOrEqual(profile.height - 264);
			expect(box!.height).toBeGreaterThanOrEqual(44);
		}
		await expect(draft).toHaveValue("Preparing a release");
	});
}
test.describe("desktop compatibility", () => {
	test.use({ viewport: { width: 1280, height: 860 }, isMobile: false, hasTouch: false });
	test("resize, maximize, restore and close the real pane without losing the thread", async ({
		page,
	}) => {
		await seed(page);
		await page.goto("/studio/chat/demo/writing");
		const draft = page.getByRole("textbox", { name: "Message" });
		await draft.fill("Draft on a laptop");
		await page.getByRole("button", { name: "Split view", exact: true }).click();
		await page
			.getByRole("dialog", { name: "Open beside the thread" })
			.getByRole("button", { name: /^Preview/ })
			.click();
		const divider = page.getByRole("separator", { name: "Resize the thread and its workspace" });
		const start = await divider.getAttribute("aria-valuenow");
		await divider.focus();
		await divider.press("ArrowRight");
		await expect(divider).not.toHaveAttribute("aria-valuenow", start!);
		await page.getByRole("button", { name: "Maximize", exact: true }).click();
		await expect(page.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
		await page.getByRole("button", { name: "Restore", exact: true }).click();
		await page.getByRole("button", { name: "Close the split", exact: true }).last().click();
		await expect(draft).toHaveValue("Draft on a laptop");
		await expect(page).toHaveURL(/\/writing$/);
	});
});

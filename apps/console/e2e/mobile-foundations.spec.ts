import { expect, type Page, test } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 806 } });

/** Real console routes, with the signed-in workspace isolated from a user's server. */
async function openMore(page: Page, appearance: Record<string, unknown>) {
	await page.addInitScript((value) => {
		localStorage.setItem("grid.appearance", JSON.stringify(value));
		const read = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key: string) {
			return key.startsWith("grid:feature-tour:") ? "seen" : read.call(this, key);
		};
	}, appearance);
	await page.route(/\/(api\/v1|runner)\//, (route) => {
		const path = new URL(route.request().url()).pathname;
		const data: Record<string, unknown> = {
			"/api/v1/auth/refresh": {
				user: { id: "owner", username: "maya", email: "maya@example.com" },
				accessToken: "fixture",
				accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
			},
			"/api/v1/workspaces": [
				{ id: "studio", slug: "studio", name: "Studio", role: "owner", isDefault: true },
			],
			"/api/v1/workspaces/studio/projects": [{ slug: "demo", name: "Demo", status: "active" }],
			"/api/v1/users/me": { profile: { displayName: "Maya", avatarUrl: null } },
			"/runner/inbox": { items: [], unread: 0 },
			"/runner/chat/accounts": { accounts: [], supported: [], usage: [] },
		};
		if (path === "/runner/link") return route.fulfill({ status: 426, body: "" });
		return route.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: Date.now() }
					: { success: true, statusCode: 200, data: data[path] ?? [] },
		});
	});
	await page.goto("/studio/home/more");
	await expect(page.getByRole("button", { name: "Board", exact: true })).toBeVisible();
}

async function palette(page: Page) {
	return page.evaluate(() => {
		const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
		const bg = style(".backdrop-app").backgroundColor;
		const material = style('.phone-tool[aria-label="Settings"]').backgroundColor;
		const primary = style('.phone-tool[aria-label="Settings"]').color;
		const selected = style(".phone-dock [aria-current] > span").backgroundColor;
		const muted = getComputedStyle(
			document.querySelector('input[type="search"]')!,
			"::placeholder",
		).color;
		const ctx = document.createElement("canvas").getContext("2d")!;
		const rgb = (background: string, foreground?: string) => {
			ctx.clearRect(0, 0, 1, 1);
			for (const layer of foreground ? [background, foreground] : [background]) {
				ctx.fillStyle = layer;
				ctx.fillRect(0, 0, 1, 1);
			}
			return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
		};
		const luminance = (channels: number[]) =>
			channels.reduce((sum, byte, i) => {
				const v = byte / 255;
				return (
					sum +
					[0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
				);
			}, 0);
		const surface = luminance(rgb(bg, material));
		const contrast = (fg: string) => {
			const ink = luminance(rgb(material, fg));
			return (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05);
		};
		return {
			canvas: rgb(bg),
			material: rgb(bg, material),
			selected: rgb(bg, selected),
			primary: contrast(primary),
			muted: contrast(muted),
		};
	});
}

for (const theme of ["dark", "light"] as const) {
	test(`phone control hierarchy and legibility follow ${theme} Appearance`, async ({ page }) => {
		await openMore(page, { theme, corners: "round" });
		const result = await palette(page);
		expect(result.primary).toBeGreaterThanOrEqual(4.5);
		expect(result.muted).toBeGreaterThanOrEqual(4.5);
		if (theme === "dark") {
			// The reference has three distinct neutral planes, NOT three outlined blue buttons.
			expect(Math.max(...result.canvas)).toBeLessThan(12);
			expect(result.selected[0]).toBeGreaterThan(result.canvas[0]);
			expect(result.selected[0]).toBeLessThan(result.material[0]);
			expect(result.material[0]).toBeGreaterThanOrEqual(44);
			expect(result.material[0]).toBeLessThanOrEqual(53);
		} else {
			expect(Math.min(...result.canvas)).toBeGreaterThan(244);
			expect(result.material[0]).toBeLessThan(result.canvas[0]);
			expect(result.selected[0]).toBeLessThan(result.material[0]);
		}
		const settings = page.getByRole("link", { name: "Settings", exact: true });
		const rect = await settings.boundingBox();
		expect(rect?.height).toBeGreaterThanOrEqual(44);
		expect(rect?.width).toBeGreaterThanOrEqual(44);
		await page.keyboard.press("Tab");
		await settings.focus();
		await expect(settings).toBeFocused();
		await expect(settings).toHaveCSS("outline-style", "solid");
		await expect(settings).toHaveCSS("outline-width", "2px");
	});
}

test("small type cannot shrink the hit area; custom corners and lightness survive", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await openMore(page, {
		theme: "dark",
		corners: "square",
		uiScale: 0.6,
		density: "compact",
		darkLightness: 24,
	});
	const settings = page.getByRole("link", { name: "Settings", exact: true });
	await expect(settings).toHaveCSS("border-top-left-radius", "0px");
	const box = await settings.boundingBox();
	expect(box?.width).toBeGreaterThanOrEqual(44);
	expect(box?.height).toBeGreaterThanOrEqual(44);
	expect((await palette(page)).canvas[0]).toBeGreaterThan(30);
	// Going wide keeps the same route, without bringing the phone's geometry onto the laptop.
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
	expect(
		await page.evaluate(() =>
			getComputedStyle(document.documentElement).getPropertyValue("--phone-hit"),
		),
	).toBe("");
	await expect(page).toHaveURL(/\/studio\/home\/more$/);
});

test("forced colors keep a non-fill marker on the selected destination", async ({ page }) => {
	await page.emulateMedia({ forcedColors: "active" });
	await openMore(page, { theme: "dark" });
	const current = page
		.getByRole("navigation", { name: "Main" })
		.getByRole("link", { name: "More" });
	await expect(current).toHaveAttribute("aria-current", "page");
	await expect(current.locator(":scope > span")).toHaveCSS("outline-style", "solid");
});

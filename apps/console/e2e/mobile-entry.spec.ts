import { expect, test } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 568 } });

test("the phone identifies its server throughout sign-in, setup and link recovery", async ({
	page,
}) => {
	await page.route(/\/api\/v1\//, (route) =>
		route.fulfill({
			status: route.request().url().includes("/invites/") ? 404 : 401,
			json: { success: false, statusCode: 401, message: "Signed out" },
		}),
	);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/login");
	const home = await page.evaluate(() => window.location.host);
	const banner = page.getByRole("banner");
	const server = banner.getByText(home, { exact: false });
	const email = page.getByRole("textbox", { name: "Email" });
	await expect(server).toBeVisible();
	await email.fill("pilot@example.com");
	await page.getByRole("button", { name: "Continue", exact: true }).tap();
	await expect(page.getByRole("heading", { name: "Enter your password" })).toBeVisible();
	await page.setViewportSize({ width: 320, height: 330 });
	await page.getByRole("button", { name: "Sign in", exact: true }).scrollIntoViewIfNeeded();
	await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeInViewport();
	await page.setViewportSize({ width: 320, height: 568 });
	await page.goto("/setup?code=fixture");
	await expect(page.getByRole("heading", { name: "Set up Grid" })).toBeVisible();
	await expect(server).toBeVisible();
	await page.goto("/invite/invalid");
	await expect(page.getByRole("heading", { name: "This invite can't be used" })).toBeVisible();
	await page.getByRole("link", { name: "Go to sign in" }).tap();
	await expect(page).toHaveURL(/\/login$/);
	await expect(email).toBeVisible();
	await page.goto("/magic-link");
	await expect(page.getByRole("heading", { name: "That link didn't work" })).toBeVisible();
	await page.getByRole("button", { name: "Sign in" }).tap();
	await expect(page).toHaveURL(/\/login$/);
	await expect(email).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.setViewportSize({ width: 1280, height: 800 });
	// Desktop keeps the same server beside its single Grid mark, not in a second footer.
	await expect(banner.getByRole("img", { name: "Grid", exact: true })).toBeVisible();
	await expect(server).toBeInViewport();
	await expect(page.getByRole("img", { name: "Grid", exact: true })).toHaveCount(1);
	await expect(page.getByRole("heading", { name: "Sign in to Grid", level: 1 })).toBeVisible();
	await email.fill("review@example.com");
	await page.getByRole("button", { name: "Continue", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Enter your password" })).toBeVisible();
	expect(errors).toEqual([]);
});

test("the mobile design gallery picker jumps to the selected sample", async ({ page }) => {
	await page.route("**/api/v1/auth/refresh", (route) =>
		route.fulfill({ status: 401, json: { success: false, message: "Signed out" } }),
	);
	await page.goto("/design");
	const picker = page.getByRole("combobox", { name: "Jump to a design section" });
	await expect(picker).toBeVisible();
	await picker.selectOption({ label: "Work surfaces" });
	const heading = page.getByRole("heading", { name: "Work surfaces", exact: true });
	await expect(heading).toBeFocused();
	await expect(heading).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(picker).toBeHidden();
});

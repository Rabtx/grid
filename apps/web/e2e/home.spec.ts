import { expect, test } from "@playwright/test";

test("home page says what grid is and offers both installs", async ({ page }) => {
	await page.goto("/");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: /One workspace for your team and your AI coding agents/i,
		}),
	).toBeVisible();

	const panel = page.getByRole("tabpanel");
	await expect(panel).toContainText(/curl -fsSL \S+\/install\.sh \| bash$/);
	await page.getByRole("tab", { name: "Runner only" }).click();
	await expect(panel).toContainText("| bash -s -- runner");
});

test("the installer is served as a shell script", async ({ request }) => {
	const response = await request.get("/install.sh");
	expect(response.ok()).toBe(true);
	expect(response.headers()["content-type"]).toContain("shellscript");
	expect(await response.text()).toMatch(/^#!\/usr\/bin\/env bash/);
});

test("visitors can browse the workspace, inspect a feature and read the FAQ", async ({ page }) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Next preview" }).click();
	await page.getByRole("button", { name: "Enlarge Agent threads preview" }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toHaveAccessibleName("Agent threads");
	await page.keyboard.press("ArrowRight");
	await expect(dialog).toHaveAccessibleName("File editor");
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await page.getByRole("button", { name: "View details for Terminal" }).click();
	await expect(dialog).toHaveAccessibleName("Terminal");
	await page.getByRole("button", { name: "Close details" }).click();
	await page.getByRole("button", { name: "Next step" }).click();
	await expect(page.getByText("Step 2 of 3")).toBeVisible();
	await page.getByText("Which agents can I use?").click();
	await expect(page.getByText(/Agent Client Protocol/)).toBeVisible();
});

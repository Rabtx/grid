import { createRouter, memoryHistory } from "@solidjs/router";
import { type JSX, render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appearance, resetAppearance, updateAppearance } from "@/lib/appearance";
import { AuthProvider } from "@/modules/auth";
import { WorkspaceProvider } from "@/modules/projects";
import { ShellProvider, useShell } from "@/modules/shell";
import { WorkspacesProvider } from "@/modules/workspaces";

import { AppearanceScreen } from "./appearance-screen";

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify({ success: status < 400, statusCode: status, data }), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function settle(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The top bar's actions, where the page puts its menu. */
function ShellActions(): JSX.Element {
	const shell = useShell();
	return <div data-slot="actions">{shell.actions()?.()}</div>;
}

describe("AppearanceScreen", () => {
	let container: HTMLElement;
	let dispose: () => void;

	beforeEach(() => {
		resetAppearance();
		localStorage.clear();
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: string | URL | Request) => {
				const url = input.toString();
				if (url.endsWith("/auth/refresh")) {
					return json({
						accessToken: "token",
						accessTokenExpiresAt: "2026-09-23T01:00:00.000Z",
						user: { id: "u1", email: "person@example.com", username: "person" },
					});
				}
				if (url.endsWith("/projects")) return json([]);
				return json(null, 404);
			}),
		);

		const Router = createRouter({
			routes: [{ path: "/settings/appearance", component: AppearanceScreen }],
			history: memoryHistory("/settings/appearance"),
		});

		container = document.createElement("div");
		document.body.append(container);
		dispose = render(
			() => (
				<AuthProvider>
					<Router>
						{(route) => (
							<WorkspacesProvider>
								<WorkspaceProvider>
									<ShellProvider>
										<ShellActions />
										{route.children}
									</ShellProvider>
								</WorkspaceProvider>
							</WorkspacesProvider>
						)}
					</Router>
				</AuthProvider>
			),
			container,
		);
	});

	afterEach(() => {
		dispose();
		container.remove();
		vi.unstubAllGlobals();
		resetAppearance();
		localStorage.clear();
	});

	it("offers only theme and accessible reading preferences, without reset or decorative controls", async () => {
		await settle();
		const text = container.textContent ?? "";
		for (const label of [
			"Theme",
			"System",
			"Light",
			"Dark",
			"Accessibility",
			"Text size",
			"Reduce motion",
		])
			expect(text).toContain(label);
		for (const removed of [
			"Accent color",
			"Corners",
			"Rail labels",
			"Hue",
			"Background",
			"Celebrations",
			"Restore defaults",
		])
			expect(text).not.toContain(removed);
	});
	it("changes the theme without resetting previously saved appearance values", async () => {
		updateAppearance({ hue: 117, density: "compact", uiScale: 1.4 });
		await settle();
		const dark = [...container.querySelectorAll("button")].find(
			(button) => button.textContent === "Dark",
		);
		expect(dark).toBeDefined();
		dark?.click();
		await settle();
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(appearance()).toMatchObject({ hue: 117, density: "compact", uiScale: 1.4 });
	});
	it("reduces motion without overwriting the stored scale", async () => {
		updateAppearance({ uiScale: 1.4 });
		container.querySelector<HTMLButtonElement>('button[aria-label="Reduce motion"]')?.click();
		await settle();
		expect(document.documentElement.getAttribute("data-motion")).toBe("reduced");
		expect(appearance().uiScale).toBe(1.4);
	});
});

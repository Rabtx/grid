import { createRouter, memoryHistory } from "@solidjs/router";
import { type JSX, render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@/modules/auth";
import { WorkspaceProvider } from "@/modules/projects";
import { ShellProvider, useShell } from "@/modules/shell";
import { WorkspacesProvider } from "@/modules/workspaces";

import { DiagnosticsScreen } from "./diagnostics-screen";

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify({ success: status < 400, statusCode: status, data }), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function settle(): Promise<void> {
	for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The top bar's actions, where the page puts its menu. */
function ShellActions(): JSX.Element {
	const shell = useShell();
	return <div data-slot="actions">{shell.actions()?.()}</div>;
}

describe("DiagnosticsScreen", () => {
	let container: HTMLElement;
	let dispose: () => void;
	let fetcher: ReturnType<typeof vi.fn>;
	let failErrors: boolean;

	beforeEach(() => {
		localStorage.clear();
		failErrors = false;
		fetcher = vi.fn(async (input: string | URL | Request) => {
			const url = input.toString();
			if (url.endsWith("/auth/refresh")) {
				return json({
					accessToken: "token",
					accessTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
					user: { id: "u1", email: "person@example.com", username: "person" },
				});
			}
			if (url.endsWith("/workspaces")) {
				return json([{
					id: "ws-1", slug: "team", name: "Team", role: "owner", isDefault: true,
					icon: null, color: null, createdAt: "2026-01-01", updatedAt: "2026-01-01",
				}]);
			}
			if (url.includes("/runner/diagnostics")) {
				const errors = url.includes("kind=error");
				if (errors && failErrors) return json(null, 503);
				return json({
					events: [
						{
							id: 1,
							at: Date.now(),
							workspace: "ws-1",
							kind: errors ? "error" : "connection",
							source: "chat",
							message: errors ? "runner request failed" : "chat socket closed",
							details: { code: 1006, reason: "The connection dropped", sessionId: "session-1" },
						},
					],
					reconnects24h: 2,
				});
			}
			if (url.endsWith("/projects")) return json([]);
			return json(null, 404);
		});
		vi.stubGlobal("fetch", fetcher);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText: vi.fn(async () => {}) },
		});

		const Router = createRouter({
			routes: [{ path: "/settings/diagnostics", component: DiagnosticsScreen }],
			history: memoryHistory("/settings/diagnostics"),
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
		localStorage.clear();
	});

	it("shows reconnect count and safe socket details, filters and copies visible events", async () => {
		await settle();
		const text = container.textContent ?? "";
		expect(text).toContain("Diagnostics");
		expect(text).toContain("Reconnects in the last 24 hours");
		expect(text).toContain("2");
		expect(text).toContain("1006");
		expect(text).toContain("session-1");

		const errors = [...container.querySelectorAll("button")].find(
			(button) => button.textContent === "Errors",
		);
		errors?.click();
		await settle();
		expect(fetcher.mock.calls.some(([input]) => input.toString().includes("kind=error"))).toBe(
			true,
		);

		const copy = container.querySelector<HTMLButtonElement>('button[aria-label="Copy as text"]');
		copy?.click();
		await settle();
		expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
			expect.stringContaining("session-1"),
		);
	});

	it("keeps an unavailable filter distinct from empty and retries the current query", async () => {
		await settle();
		expect(container.textContent).toContain("chat socket closed");

		failErrors = true;
		const errors = [...container.querySelectorAll("button")].find(
			(button) => button.textContent === "Errors",
		);
		expect(errors).toBeDefined();
		errors?.click();
		await settle();

		expect(container.textContent).toContain("Diagnostics couldn’t load");
		expect(container.textContent).not.toContain("chat socket closed");
		expect(container.textContent).not.toContain("No diagnostic events");
		expect(container.querySelector<HTMLButtonElement>('button[aria-label="Copy as text"]')?.disabled).toBe(true);

		failErrors = false;
		const retry = [...container.querySelectorAll("button")].find(
			(button) => button.textContent === "Try again",
		);
		expect(retry).toBeDefined();
		retry?.click();
		await settle();
		expect(container.textContent).toContain("runner request failed");
		expect(container.textContent).not.toContain("Diagnostics couldn’t load");
		expect(fetcher.mock.calls.filter(([input]) => input.toString().includes("kind=error"))).toHaveLength(2);
	});

});

import { WorkspacesProvider } from "@/modules/workspaces";
import { createRouter, memoryHistory } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@/modules/auth";
import { ShellProvider, useShell } from "@/modules/shell";
import { WorkspaceProvider, useWorkspace } from "@/modules/projects/context/workspace-context";
import { Toasts } from "@/kit";

import { BoardScreen } from "./board-screen";
import { NewTaskDialog } from "./new-task-dialog";

const projects = [
	{ slug: "alpha", name: "Alpha" },
	{ slug: "beta", name: "Beta" },
].map((project) => ({
	...project,
	summary: null,
	repoUrl: null,
	status: "active",
	createdAt: "2026-09-23T00:00:00.000Z",
	updatedAt: "2026-09-23T00:00:00.000Z",
}));

const tasks = [
	{
		key: "TASK-1",
		number: 1,
		title: "First task in backlog",
		description: null,
		status: "backlog",
		owner: { kind: "human", name: "Alice" },
		branch: "feature/first-task",
		position: 0,
		createdAt: "2026-09-23T00:00:00.000Z",
		updatedAt: "2026-09-23T00:00:00.000Z",
	},
	{
		key: "TASK-2",
		number: 2,
		title: "Second task ready for work",
		description: null,
		status: "ready",
		owner: { kind: "agent", name: "Morgan" },
		branch: "feature/second-task",
		position: 1,
		createdAt: "2026-09-23T00:00:00.000Z",
		updatedAt: "2026-09-23T00:00:00.000Z",
	},
];

type Call = { method: string; url: string; body: Record<string, unknown> | undefined };

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify({ success: status < 400, statusCode: status, data }), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

/** The API's failure envelope, which carries the human reason in `message`. */
function fail(message: string, status = 500): Response {
	return new Response(JSON.stringify({ success: false, statusCode: status, message }), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The keys of the cards currently in one lane, in the order the lane shows them. */
function laneTaskKeys(container: HTMLElement, lane: string): string[] {
	const section = container.querySelector(`section[data-lane="${lane}"]`);
	if (!section) return [];
	return [...section.querySelectorAll("article")].map(
		(card) => /TASK-\d+/.exec(card.textContent ?? "")?.[0] ?? "",
	);
}

/** Opens a card's ⋯ menu the way a pointer does and returns its entries' buttons. */
async function openCardMenu(container: HTMLElement, key: string): Promise<HTMLButtonElement[]> {
	container.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${key}"]`)?.click();
	await settle();
	const panel = document.querySelector<HTMLElement>("[data-test-popover-open]");
	return [...(panel?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? [])];
}

/** Click one entry of a card's menu: "Run with agent" or a stage to move it to. */
async function clickMenuItem(container: HTMLElement, key: string, item: string): Promise<void> {
	const button = (await openCardMenu(container, key)).find(
		(candidate) => candidate.textContent?.trim() === item,
	);
	expect(button, `no "${item}" entry in the menu for ${key}`).toBeDefined();
	button?.click();
}

/** What the shell draws around a screen: its actions and its panel, so tests can reach them. */
function ShellOutlet(): JSX.Element {
	const shell = useShell();
	return (
		<>
			<div data-slot="actions">{shell.actions()?.()}</div>
			<div data-slot="panel">{shell.panel()?.()}</div>
		</>
	);
}

/** Opens the new-task sheet through the workspace, the way the shell's control does. */
function NewTaskTrigger(): JSX.Element {
	const workspace = useWorkspace();
	return (
		<button type="button" onClick={() => workspace.setNewTaskOpen(true)}>
			New task
		</button>
	);
}

describe("BoardScreen", () => {
	let container: HTMLElement;
	let dispose: () => void;
	let calls: Call[];
	/** The stub's own board, so a re-read after a write returns the move that was accepted. */
	let board: typeof tasks;
	/** Hold the next PATCH open, so a test can watch the board before the write lands. */
	let holdPatch: boolean;
	let releasePatch: () => void;
	let patchFailure: string | null;

	beforeAll(() => {
		if (!HTMLDialogElement.prototype.showModal) {
			HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
				this.open = true;
			});
		}
		if (!HTMLDialogElement.prototype.close) {
			HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
				this.open = false;
			});
		}
	});

	beforeEach(() => {
		// This suite exercises the original phone / column layout. The new desktop list
		// and explicit switch back to legacy columns run in compiled Chromium.
		const match = window.matchMedia.bind(window);
		vi.stubGlobal("matchMedia", (query: string) =>
			match(query === "(min-width: 64rem)" ? "(min-width: 10000px)" : query),
		);
		calls = [];
		board = tasks.map((task) => ({ ...task }));
		holdPatch = false;
		releasePatch = () => undefined;
		patchFailure = null;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
				const url = input.toString();
				const method = init?.method ?? "GET";
				const body: Record<string, unknown> | undefined =
					typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
				calls.push({ method, url, body });
				if (url.endsWith("/workspaces"))
					return json([{ id: "w", slug: "alpha", name: "Alpha", role: "member", isDefault: true }]);
				if (url.endsWith("/auth/refresh")) {
					return json({
						accessToken: "token",
						accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
						user: { id: "u1", email: "person@example.com", username: "person" },
					});
				}
				if (method === "POST" && url.endsWith("/tasks")) {
					const created = {
						...tasks[0],
						key: "TASK-3",
						number: 3,
						title: String(body?.title ?? "New task"),
						status: "backlog",
						position: -1,
					};
					board = [created, ...board];
					return json(created);
				}
				if (method === "PATCH") {
					if (holdPatch) await new Promise<void>((resolve) => (releasePatch = resolve));
					if (patchFailure) return fail(patchFailure);
					const number = Number(url.slice(url.lastIndexOf("/") + 1));
					const moved = board.find((task) => task.number === number);
					if (!moved) return fail("That task does not exist", 404);
					if (typeof body?.status === "string") moved.status = body.status;
					if (typeof body?.position === "number") moved.position = body.position;
					return json(moved);
				}
				if (url.endsWith("/projects")) return json(projects);
				if (url.includes("/tasks")) return json(board);
				return json(null, 404);
			}),
		);

		const Router = createRouter({
			routes: [
				{
					path: "/board/:slug",
					component: () => (
						<>
							<BoardScreen />
							<NewTaskTrigger />
							<NewTaskDialog />
							<Toasts />
						</>
					),
				},
			],
			history: memoryHistory("/board/alpha?view=status"),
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
										<ShellOutlet />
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
	});

	it("draws one column per status of the workflow, each task in its own status", async () => {
		await settle();

		const headings = container.querySelectorAll("section[id^=lane-] h2");
		const labels = Array.from(headings).map((h) => h.textContent?.trim());
		// The default workflow, Blocked and QA hidden until a task is in them.
		expect(labels).toEqual(["Backlog", "Todo", "In progress", "In review", "Done"]);
		const counts = container.querySelectorAll("section[id^=lane-] header [data-count]");
		expect(Array.from(counts).map((n) => Number(n.textContent))).toEqual([1, 1, 0, 0, 0]);
		expect(laneTaskKeys(container, "backlog")).toEqual(["TASK-1"]);
		expect(laneTaskKeys(container, "ready")).toEqual(["TASK-2"]);
		// Its column names its status: the card does not say it again.
		const backlog = container.querySelector('a[href="/board/alpha/tasks/1?view=status"]');
		expect(backlog?.textContent).not.toContain("Backlog");
	});

	it("names the columns in phone tabs with their counts", async () => {
		await settle();

		const tabs = container.querySelectorAll('nav[aria-label="Board lanes"] button');
		const named = Array.from(tabs).filter((tab) => tab.getAttribute("aria-controls"));
		expect(named.map((tab) => tab.textContent?.replace(/\d+/g, "").trim())).toEqual([
			"Backlog",
			"Todo",
			"In progress",
			"In review",
			"Done",
		]);
		expect(named[0].getAttribute("aria-pressed")).toBe("true");
		expect(named[0].getAttribute("aria-controls")).toBe("lane-backlog");
		// After them, a way to add a status.
		expect(
			container.querySelector('nav[aria-label="Board lanes"] button[aria-label="Add a status"]'),
		).not.toBeNull();
	});

	it("focuses a status form only when a person opens it and removes it on cancel", async () => {
		await settle();
		const sheet = () =>
			container.querySelector<HTMLDialogElement>('dialog[aria-label="Add a status"]');
		expect(sheet()).toBeNull();
		container
			.querySelector<HTMLButtonElement>(
				'nav[aria-label="Board lanes"] button[aria-label="Add a status"]',
			)
			?.click();
		await settle();
		expect(sheet()?.open).toBe(true);
		expect(document.activeElement).toBe(sheet()?.querySelector("input"));
		[...(sheet()?.querySelectorAll("button") ?? [])]
			.find((button) => button.textContent?.trim() === "Cancel")
			?.click();
		await settle();
		expect(sheet()).toBeNull();
	});

	it("shows 'No tasks' in empty columns", async () => {
		await settle();

		const emptyMessages = container.querySelectorAll("section[id^=lane-] p");
		const noTasksCount = Array.from(emptyMessages).filter((p) =>
			p.textContent?.includes("No tasks"),
		).length;
		expect(noTasksCount).toBe(3);
	});

	it("filters to what agents hold, and to what is yours, from the panel", async () => {
		await settle();

		const panel = container.querySelector('[data-slot="panel"]');
		const views = [...(panel?.querySelectorAll("a") ?? [])].map((link) =>
			link.textContent?.replace(/\s+/g, " ").trim(),
		);
		expect(views.slice(0, 3)).toEqual(["All tasks2", "Given to agents1", "Assigned to me0"]);
		expect(panel?.querySelector('a[href="/board/alpha?view=status&owner=agents"]')).not.toBeNull();
	});

	it("groups tasks into one lane per owner", async () => {
		await settle();

		container.querySelector<HTMLButtonElement>('button[aria-label="Board view"]')?.click();
		await settle();
		const ownerView = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent?.trim() === "By owner",
		);
		expect(ownerView).toBeDefined();
		ownerView?.click();
		await settle();

		const lanes = container.querySelectorAll("section[data-lane]");
		const labels = Array.from(lanes).map((lane) => lane.querySelector("h2")?.textContent?.trim());
		expect(Array.from(lanes).map((lane) => lane.getAttribute("data-lane"))).toEqual([
			"human:Alice",
			"agent:Morgan",
		]);
		expect(labels).toEqual(["Alice", "Morgan"]);
	});

	it("hides task cards that do not match the query", async () => {
		await settle();

		const input = container.querySelector<HTMLInputElement>('input[aria-label="Filter tasks"]');
		expect(input).not.toBeNull();
		if (!input) return;
		input.value = "second";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();

		const cards = container.querySelectorAll("article");
		expect(cards).toHaveLength(1);
		expect(cards[0].textContent).toContain("Second task ready for work");
	});

	it("keeps the same phone search field mounted after no results, and tabs jump to matching stages", async () => {
		await settle();
		const input = container.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]');
		expect(input).toBeInstanceOf(HTMLInputElement);
		if (!input) return;
		input.focus();
		input.value = "no-such-card";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		expect(container.textContent).toContain("No tasks match these filters");
		expect(container.querySelector('input[aria-label="Search tasks"]')).toBe(input);
		input.value = "second";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		const tabs = container.querySelectorAll('nav[aria-label="Board lanes"] button[aria-controls]');
		expect(Array.from(tabs, (tab) => tab.getAttribute("aria-controls"))).toEqual(["lane-ready"]);
		expect(document.activeElement).toBe(input);
	});

	it("gives owner lanes with spaces and quotes valid DOM targets", async () => {
		board[0] = { ...board[0], owner: { kind: "human", name: 'Robin "QA" Chen' } };
		await settle();
		container.querySelector<HTMLButtonElement>('button[aria-label="Board view"]')?.click();
		await settle();
		const byOwner = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent?.trim() === "By owner",
		);
		byOwner?.click();
		await settle();
		const tab = [
			...container.querySelectorAll<HTMLButtonElement>(
				'nav[aria-label="Board lanes"] button[aria-controls]',
			),
		].find((item) => item.textContent?.includes('Robin "QA" Chen'));
		const id = tab?.getAttribute("aria-controls");
		expect(id).toBeTruthy();
		expect(id).not.toMatch(/\s/);
		expect(document.getElementById(id ?? "")?.dataset.lane).toBe('human:Robin "QA" Chen');
	});

	it("shows the filtered empty state and restores every task", async () => {
		await settle();

		const input = container.querySelector<HTMLInputElement>('input[aria-label="Filter tasks"]');
		expect(input).not.toBeNull();
		if (!input) return;
		input.value = "missing";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();

		expect(container.textContent).toContain("No tasks match these filters");
		expect(container.querySelectorAll("section[data-lane]")).toHaveLength(0);
		const clear = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent?.trim() === "Clear filters",
		);
		expect(clear).toBeDefined();
		clear?.click();
		await settle();

		expect(container.querySelectorAll("section[data-lane]")).toHaveLength(5);
		expect(container.querySelectorAll("article")).toHaveLength(2);
	});

	it("offers the workflow's other shown statuses from a menu outside the card's link", async () => {
		await settle();

		const card = container.querySelector('a[href="/board/alpha/tasks/1?view=status"]');
		const trigger = container.querySelector<HTMLButtonElement>(
			'button[aria-label="Actions for TASK-1"]',
		);
		expect(trigger).not.toBeNull();
		// Opening the menu must not navigate, so it cannot live inside the card's link.
		expect(trigger?.closest("a")).toBeNull();
		expect(card?.contains(trigger ?? null)).toBe(false);

		const items = (await openCardMenu(container, "TASK-1")).map((item) => item.textContent?.trim());
		expect(items).toEqual(["Run with agent", "Todo", "In progress", "In review", "Done"]);
	});

	it("moves a card into the target lane as soon as the move is chosen", async () => {
		await settle();
		holdPatch = true;

		await clickMenuItem(container, "TASK-1", "In progress");
		await settle();

		// Optimistic: the card changes lane before the write has come back.
		expect(laneTaskKeys(container, "backlog")).toEqual([]);
		expect(laneTaskKeys(container, "in_progress")).toEqual(["TASK-1"]);

		releasePatch();
		await settle();

		const patches = calls.filter((call) => call.method === "PATCH");
		expect(patches).toHaveLength(1);
		expect(patches[0].url).toContain("/projects/alpha/tasks/1");
		expect(patches[0].body).toEqual({ status: "in_progress", position: 0 });
		// Once the write lands the overlay is gone: the card stays where the API put it.
		expect(laneTaskKeys(container, "backlog")).toEqual([]);
		expect(laneTaskKeys(container, "in_progress")).toEqual(["TASK-1"]);
	});

	it("puts the card back and says why when the move is rejected", async () => {
		await settle();
		patchFailure = "Stage 'in_progress' is not allowed here";

		await clickMenuItem(container, "TASK-1", "In progress");
		await settle();

		expect(container.textContent).toContain(
			"Couldn't move TASK-1: Stage 'in_progress' is not allowed here",
		);
		expect(laneTaskKeys(container, "backlog")).toEqual(["TASK-1"]);
		expect(laneTaskKeys(container, "in_progress")).toEqual([]);
	});

	it("toasts after adding a task and, with Add another on, keeps the sheet open", async () => {
		await settle();

		const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent?.trim() === "New task",
		);
		expect(trigger).toBeDefined();
		trigger?.click();
		await settle();

		const input = container.querySelector<HTMLInputElement>('input[aria-label="Issue title"]');
		expect(input).not.toBeNull();
		if (!input) return;
		const options = container.querySelector<HTMLButtonElement>(
			'button[aria-label="More issue options"]',
		);
		options?.click();
		await settle();
		const another = Array.from(
			container.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
		).find((button) => button.textContent?.includes("Add another"));
		expect(another).toBeDefined();
		another?.click();
		input.value = "Write the docs";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();

		const form = input.closest("form");
		expect(form).not.toBeNull();
		form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
		await settle();

		expect(container.textContent).toContain("Added TASK-3");
		const sheet = container.querySelector<HTMLDialogElement>('dialog[aria-label^="New issue"]');
		expect(sheet?.open).toBe(true);
		expect(input.value).toBe("");

		options?.click();
		await settle();
		Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
			.find((button) => button.textContent?.includes("Add another"))
			?.click();
		input.value = "One more";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
		await settle();

		expect(sheet?.open).toBe(false);
	});
});

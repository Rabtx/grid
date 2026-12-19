import { expect, test, type Page } from "@playwright/test";

import type { Task, WorkflowState } from "../src/modules/projects/types/project.types";

const api = "/api/v1/workspaces/studio/projects/school";
const at = "2026-12-18T12:00:00.000Z";
const workflow: WorkflowState[] = [
	{ key: "in_progress", name: "In Progress", category: "started" },
	{ key: "ready", name: "Todo", category: "unstarted" },
	{ key: "backlog", name: "Backlog", category: "backlog" },
	{ key: "review", name: "In review", category: "review", hidden: true },
	{ key: "done", name: "Done", category: "done" },
];
const row = (
	key: number,
	title: string,
	status: string,
	description: string | null = null,
): Task => ({
	key: "GRID-" + key,
	number: key,
	title,
	description,
	status,
	position: key,
	owner: null,
	branch: null,
	createdAt: at,
	updatedAt: at,
});

async function setup(page: Page, role = "owner") {
	await page.clock.setFixedTime(new Date("2026-12-19T15:00:00Z"));
	await page.addInitScript(() => {
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			return key.startsWith("grid:feature-tour:") ? "seen" : get.call(this, key);
		};
	});
	const tasks = [
		row(43, "Test a dropped server response", "in_progress"),
		row(
			42,
			"Make homework uploads retry-safe",
			"in_progress",
			"A response can disappear after an upload is saved. A retry must return the original receipt, not a duplicate.",
		),
		row(45, "Review mobile retry feedback", "ready"),
		row(46, "Verify the original receipt after reconnect", "ready"),
		row(44, "Scope the staging delivery gate", "ready"),
		row(47, "Define late-submission behavior", "backlog"),
		row(48, "Document rollout and recovery", "backlog"),
		row(40, "Approve upload reliability scope", "done"),
		row(41, "Capture the initial duplicate submission", "done"),
	];
	const issue = tasks[1]!;
	const reference = {
		workspaceId: "studio",
		projectId: "school",
		requirementId: "req-1",
		sourceKind: "document",
		sourceId: "homework",
		key: "UPLOAD",
		revision: 3,
		isLatest: true,
		sourceMatches: true,
		title: "Homework upload reliability",
		linkedIssues: [{ number: 42, key: "GRID-42" }],
		decision: {
			outcome: "approved",
			actorId: "david",
			actorName: "David",
			authority: "owner",
			policyVersion: "2",
			at,
		},
	};
	const legacy = {
		project: "school",
		currentRequiredChecks: [],
		hasMore: false,
		attempts: [
			{
				kind: "legacy",
				attemptId: "attempt-02",
				workspaceId: "studio",
				project: "school",
				taskNumber: 42,
				taskKey: "GRID-42",
				taskTitle: issue.title,
				teammateId: "Backend agent",
				fromRun: null,
				createdAt: at,
				endedAt: at,
				runState: "ready_for_review",
				submittedForReview: true,
				checks: "not-recorded",
				decision: "not-recorded",
				checkpoint: { pull: 184, head: "0123456789abff" },
			},
			{
				kind: "legacy",
				attemptId: "wrong",
				workspaceId: "another",
				project: "school",
				taskNumber: 42,
				taskKey: "GRID-42",
				taskTitle: issue.title,
				teammateId: "Other workspace",
				fromRun: null,
				createdAt: "2026-12-20T00:00:00Z",
				runState: "complete",
				submittedForReview: true,
				checkpoint: { pull: 999, head: "bad" },
			},
		],
	};
	const data: Record<string, unknown> = {
		"/api/v1/auth/refresh": {
			user: { id: "one", username: "David", email: "d@example.invalid" },
			accessToken: "fixture",
			accessTokenExpiresAt: "2026-12-19T15:15:00Z",
		},
		"/api/v1/workspaces": [
			{ id: "studio", slug: "studio", name: "Grid workspace", role, isDefault: true },
		],
		"/api/v1/workspaces/studio/projects": [
			{
				slug: "school",
				name: "SchoolOS",
				status: "active",
				workflow,
				createdAt: at,
				updatedAt: at,
			},
		],
		"/api/v1/users/me": { profile: { displayName: "David", avatarUrl: null } },
		"/runner/projects/folders": { school: "/projects/school" },
		"/runner/inbox": { items: [], unread: 0 },
		"/runner/chat/accounts": { accounts: [], usage: [], supported: [] },
		[api + "/requirement-revisions"]: [reference],
		[api + "/requirement-revisions/document/homework/3"]: {
			...reference,
			scope: "Save exactly one receipt.",
			scenarios: ["retry"],
			exclusions: [],
		},
		"/runner/teammates/attempt-facts": legacy,
	};
	const writes: { method: string; body: Record<string, unknown> }[] = [];
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.route(/\/(api\/v1|runner)\//, async (route) => {
		const req = route.request(),
			method = req.method(),
			path = new URL(req.url()).pathname,
			body = req.postDataJSON() ?? {};
		let value: unknown = data[path] ?? [];
		if (path === api + "/tasks" && method === "POST") {
			const added = row(
				49 + writes.filter((write) => write.method === "POST").length,
				body.title,
				body.status,
				body.description,
			);
			added.owner = body.ownerKind ? { kind: body.ownerKind, name: body.ownerName } : null;
			tasks.push(added);
			writes.push({ method, body });
			value = added;
		} else if (path === api + "/tasks") {
			value = tasks;
		} else if (path.startsWith(api + "/tasks/") && method === "PATCH") {
			const task = tasks.find((item) => item.number === Number(path.split("/").at(-1)));
			if (!task) throw new Error("Unknown fixture task");
			if (typeof body.status === "string") task.status = body.status;
			if ("ownerKind" in body)
				task.owner = body.ownerKind ? { kind: body.ownerKind, name: body.ownerName } : null;
			writes.push({ method, body });
			value = task;
		}
		await route.fulfill({
			json:
				path === "/runner/health"
					? { ok: true, startedAt: 1 }
					: { success: true, statusCode: 200, data: value },
		});
	});
	return { writes, errors, issue };
}

test.describe("compact Grid v2 Issues", () => {
	test.use({
		colorScheme: "dark",
		isMobile: true,
		hasTouch: true,
		viewport: { width: 412, height: 848 },
	});

	test("lists real issue groups, opens exact evidence and properties, and returns to the same list", async ({
		page,
	}, info) => {
		const { writes, errors } = await setup(page);
		await page.goto("/studio/board/school");
		await expect(page.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
		const list = page.locator("[data-g2-issue-list]");
		await expect(list.getByRole("link", { name: /GRID-42 Make homework/ })).toBeVisible();
		await expect(list.getByRole("link")).toHaveCount(9);
		await page.screenshot({
			animations: "disabled",
			path: info.outputPath("01-issues-list-412.png"),
		});
		await list.getByRole("link", { name: /GRID-42 Make homework/ }).tap();
		const detail = page.getByRole("dialog", { name: "Task 42", exact: true });
		await expect(detail.getByText("Candidate PR #184", { exact: false })).toBeVisible();
		await expect(detail.getByText("Submitted for review. No acceptance recorded.")).toBeVisible();
		await expect(detail.getByText("Integration and release not recorded")).toBeVisible();
		await expect(detail.getByText("PR #999", { exact: false })).toHaveCount(0);
		await page.screenshot({
			animations: "disabled",
			path: info.outputPath("02-issue-detail-412.png"),
		});
		await detail.getByRole("button", { name: "See all issue properties" }).tap();
		const properties = page.getByRole("dialog", { name: "Issue properties" });
		await expect(properties).toBeVisible();
		const linked = properties.getByRole("link", { name: "Homework upload reliability · v3" });
		await expect(linked).toHaveAttribute("href", "/studio/notes/school/homework?revision=3");
		await expect(properties.getByText("Approved", { exact: true })).toBeVisible();
		await page.screenshot({
			animations: "disabled",
			path: info.outputPath("03-issue-properties-412.png"),
		});
		await properties.getByRole("button", { name: "Close properties" }).tap();
		await expect(properties).not.toBeVisible();
		await expect(detail).toBeVisible();
		await detail.getByRole("button", { name: "Close task" }).tap();
		await expect(page).toHaveURL(/\/studio\/board\/school$/);
		await expect(list.getByRole("link", { name: /GRID-42 Make homework/ })).toBeVisible();
		expect(writes).toEqual([]);
		expect(errors).toEqual([]);
	});

	test("keeps the composer action reachable with the phone keyboard and saves the draft once", async ({
		page,
	}, info) => {
		const { writes, errors } = await setup(page);
		await page.goto("/studio/board/school");
		await page.getByRole("button", { name: "Board options" }).tap();
		await page.getByRole("menuitem", { name: "Create issue" }).tap();
		const dialog = page.getByRole("dialog", { name: "New issue in SchoolOS" });
		const submit = dialog.getByRole("button", { name: "Create issue", exact: true });
		await expect(submit).toBeDisabled();
		await page.screenshot({
			animations: "disabled",
			path: info.outputPath("04-new-issue-412.png"),
		});
		await dialog.getByRole("textbox", { name: "Issue title" }).fill("Persist one user receipt");
		await dialog.getByRole("textbox", { name: "Description", exact: true }).fill("Check recovery");
		await dialog.getByRole("button", { name: "Starting status" }).tap();
		await page
			.locator("[popover]:popover-open")
			.getByRole("button", { name: "Todo", exact: true })
			.tap();
		await expect(dialog.getByRole("button", { name: "Starting status" })).toContainText("Todo");
		await page.setViewportSize({ width: 320, height: 370 });
		await expect(submit).toBeInViewport();
		await submit.tap();
		await expect(dialog).toBeHidden();
		await expect
			.poll(() => writes)
			.toEqual([
				{
					method: "POST",
					body: {
						title: "Persist one user receipt",
						description: "Check recovery",
						status: "ready",
						ownerKind: null,
						ownerName: null,
					},
				},
			]);
		await expect(
			page.getByRole("link", { name: /GRID-49 Persist one user receipt/ }),
		).toBeVisible();
		expect(errors).toEqual([]);
	});

	test("does not show issue mutation controls to a viewer on mobile", async ({ page }) => {
		const { writes } = await setup(page, "viewer");
		await page.goto("/studio/board/school/tasks/42");
		const detail = page.getByRole("dialog", { name: "Task 42", exact: true });
		await expect(
			detail.getByRole("heading", { name: "Make homework uploads retry-safe" }),
		).toBeVisible();
		await expect(detail.getByRole("button", { name: "Assignee", exact: true })).toHaveCount(0);
		await detail.getByRole("button", { name: "See all issue properties" }).tap();
		const properties = page.getByRole("dialog", { name: "Issue properties" });
		await expect(properties.getByText("Unassigned", { exact: true })).toBeVisible();
		await expect(properties.getByRole("button", { name: "Status", exact: true })).toHaveCount(0);
		await expect(properties.getByRole("button", { name: "Delete task" })).toHaveCount(0);
		expect(writes).toEqual([]);
	});
});

test("desktop status filter survives reload, can clear, and grouped list switches to Board", async ({
	page,
}, info) => {
	await page.setViewportSize({ width: 1363, height: 936 });
	const { writes, errors } = await setup(page);
	await page.goto("/studio/board/school");
	const list = page.locator("[data-g2-issue-list]");
	await expect(list.getByRole("link", { name: /GRID-42 Make homework/ })).toBeVisible();
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath("05-issues-desktop-1363.png"),
	});
	const filter = page.getByRole("button", { name: "Filter issues", exact: true });
	const popup = page.locator("[popover]:popover-open");
	await filter.click();
	await expect(popup.getByRole("searchbox", { name: "Filter tasks" })).toBeFocused();
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath("06-issue-filter-desktop-1363.png"),
	});
	await popup.getByRole("button", { name: "Status", exact: true }).click();
	await popup.getByRole("button", { name: "In Progress", exact: true }).click();
	await expect(page).toHaveURL(/state=in_progress/);
	await expect(list.getByRole("link", { name: /GRID-45 Review/ })).toHaveCount(0);
	await page.reload();
	await expect(page.getByRole("button", { name: "Clear status filter" })).toBeVisible();
	await page.getByRole("button", { name: "Clear status filter" }).click();
	await expect(list.getByRole("link", { name: /GRID-45 Review/ })).toBeVisible();
	await page.getByRole("button", { name: "Issue display", exact: true }).click();
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath("07-issue-display-desktop-1363.png"),
	});
	await popup.getByRole("button", { name: "Board", exact: true }).click();
	await expect(page).toHaveURL(/view=status/);
	await expect(
		page.locator('[data-lane="in_progress"]').getByText("Make homework uploads retry-safe"),
	).toBeVisible();
	expect(writes).toEqual([]);
	expect(errors).toEqual([]);
});

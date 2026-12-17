---
id: str-mobile-board-and-cards
title: Carry Grid's mobile shell language into the Board and task sheets
type: feature
from: human
to: ui-ux
priority: high
status: doing
assignee: grid-astra62-board
reviewer: grid-redesign-integration
parent: full-mobile-redesign
depends_on: []
branch: agent/ui-ux/mobile-board-and-cards
worktree: grid-astra62-board
scope: [console-board, console-task-create, console-task-detail, board-tests]
allowed_shared: [apps/console/src/kit/board.tsx, apps/console/src/kit/board-mobile.css]
created: 2026-12-17
updated: 2026-12-17
---

## Intent
Extend the approved #284 shell to the Board's stages, lists, cards, creation and task detail. Keep the full responsive PWA and desktop layout. No change to runner, project API, automatic assignment or approvals.

## Acceptance
A phone user can search to zero results and edit the same query, find filters and views, open and assign a task, and move it without dragging or long-pressing. Preserve deep links and source filters. Fit 320 px with touch targets and keyboard-friendly sheets. Verify the production entry point with local browser fixtures and targeted console tests; no push or deployment.

## Scope
Board-specific components in apps/console/src/modules/projects/components, Board kit component plus its board-mobile.css, and apps/console/e2e/mobile-board.spec.ts. Isolated detached-source clone (WTP unavailable), based on the verified #284 main tree. Browser preview: port 3054.

## Resolution and review
Implemented local Board screen, lane, card and modal changes; no API, runner, authentication, or deployment contract changed. Use one responsive markup tree. Coverage includes a touch-visible card menu, phone board/list/owner and per-owner filters, editable zero-result search, revealing matches off the current lane, position against the complete stage when filtered, options on every lane, and retained filters on finished-task links. The task/creation surfaces reuse #284's theme- and corner-aware materials. Status input mounts/focuses only on request; order and deep links survive names containing quotes and spaces.

Evidence against #284's main tree: console typecheck, production build, changed-path oxlint/oxfmt, and repo architecture all passed. Full Vitest suite passed 855/855 before the final test-only status-form regression; the final Board file passed 14/14 including that regression. A built-PWA Playwright touch run passed with authenticated fixtures at 320/375/768/1280, a short 320×370 viewport, exact one teammate work request, 44px card menu, and a non-drag move after a hidden task. Separate fresh local PGlite API/runner smoke: setup passed; actual card creation, named assignment, persisted owner and queued/planning/ready run were verified with a stand-in provider. Real device, production CI and deployment were not exercised. Repo-wide application linters completed; the separate Bash lint step requires ShellCheck, absent on this machine. Independent integration review pending.

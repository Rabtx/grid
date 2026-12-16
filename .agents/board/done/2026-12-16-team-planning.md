---
id: backend-team-planning
title: Teammate profiles and ideas that become project roadmaps
type: feature
from: human
to: backend
priority: high
status: done
assignee: codex
reviewer: grid_reviewer
parent: none
depends_on: []
branch: agent/backend/team-planning
worktree: grid (isolated checkout matching 6bd68ab)
scope: [apps/runner/src/teammates/**, apps/runner/src/main.ts, apps/api/src/modules/runner/**, apps/api/src/modules/projects/**]
allowed_shared: [apps/console/src/modules/team/**, apps/console/e2e/console.spec.ts, apps/docs/content/docs/backend-api.mdx]
created: 2026-12-16
updated: 2026-12-16
---

## What

Let people and working profiles propose, discuss and vote on an ordered roadmap. Publish an
agreed plan once to a new or existing project with named human and agent assignments.
Support team profiles, pictures and context alongside existing skills, lessons and handoffs.

## Validation

Review API, runner, UI and QA together. Check scope, identity, votes, retries, permission
boundaries, real project and task creation, mobile layouts and persistence. Ports 3021/4021/4121.

## Evidence

Implemented on the shared planning branch. Local Git used an equivalent snapshot of main
because WTP was unavailable. The GitHub branch starts at 6bd68ab.

- All 718 runner tests, 853 console tests and 67 API tests passed. 38 API tests skipped locally.
- Console build and 16 Playwright scenarios passed. The focused rerun also covers agent avatar
  persistence and the proposal form at 320, 390, 768 and 1280 pixels.
- Type checks, architecture checks, formatting and lint with ShellCheck 0.9 passed.
  ShellCheck 0.12 additionally warns on an unchanged grep pipeline in scripts/bash/grid.sh.
- Initial independent review identified provider limits, human board filters and publication
  conflicts. Agent votes only publish, board owners use usernames and a definite rejection
  leaves a proposal open for revision. Live model behavior is unverified.

## Resolution

Implementation a58e3b1fcf90aabdb2104b35ea5f92d642aea4e7 on agent/backend/team-planning.
Independent reviewer grid_reviewer approved the implementation tree d5c0c9f after the fixes.
Roll out the API, runner and console together. Agent-only decisions default to off.

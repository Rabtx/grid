---
id: str-team-chat-review
title: Track board work and review an exact revision from Team Chat
type: feature
from: human
to: backend
priority: high
status: done
assignee: backend
reviewer: lead
parent: none
depends_on: []
branch: agent/backend/team-chat-review
worktree: ../grid-chat
scope: [apps/runner/src/teammates, apps/runner/src/main.ts, apps/docs/content/docs/backend-api.mdx]
allowed_shared: [apps/console/src/modules/team, apps/console/e2e/console.spec.ts]
created: 2026-12-17
updated: 2026-12-17
---

## What

Track an existing project card from one room message without starting an agent. Keep
one live view of the latest run, blocker, PR and evidence. Let an authorized person
record a revision-specific verdict with a note, never merge or deploy.

## Why / Context

A teammate finishing is not a human accepting the result. See the runner team chat
and opt-in verification sections of the backend API contract.

## Proposal or Ask

Use the existing message menu, kit Dialog, Select, buttons and fields in one PWA.
Reuse the runner's verification gate. No alternate task, agent, or status engine.

## Scope

The user requested the console and runner slice together. No changes to work
execution, runner policy, desktop-only UI, release or automated approval.
Git worktree used because WTP was unavailable. Local test ports 3021, 4021, 4121.

## Validation

Exercise workspace scoping, roles, concurrency, stale/missing evidence, persisted
verdict and same-task handback. Run runner tests, console checks and browser
interaction at phone and desktop widths. Independent review pending.

## Resolution

Implemented as a runner-local board link plus an immutable human QA verdict on
a verified PR and commit. No automated execution or board-column change. The
original task displays returned feedback. See the backend API contract for rollout.

- Runner teammate suite: 52 passed, including 8 new route and persistence tests.
- Runner and console typechecks and lint: passed (existing warnings). Architecture
  and naming: passed.
- Focused Playwright against the built console, embedded API and runner: 3 passed.
  Exercised linking at 375px, reload, the original task link, no new teammate run,
  and overflow checks at 320, 375, 768 and 1280px. Used a local Chromium executable
  and a localhost preview binding. GitHub responses in runner tests are fixtures;
  no Azure changes, live GitHub work or release was performed.
- Independent review and CI are separate integration gates.

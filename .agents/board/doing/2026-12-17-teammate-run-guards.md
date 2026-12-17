---
id: backend-teammate-run-guards
title: Preserve teammate approval and cancellation across retries
type: fix
from: human
to: backend
priority: high
status: doing
assignee: codex
reviewer: grid_reviewer
parent: none
depends_on: []
branch: agent/backend/teammate-run-guards
worktree: run-guards (isolated git worktree, WTP unavailable)
scope: [apps/runner/src/teammates/work.ts, apps/runner/src/teammates/store.ts, apps/runner/src/teammates/work.test.ts]
allowed_shared: []
created: 2026-12-17
updated: 2026-12-17
---

## Acceptance

A retry must respect the saved approval phase. A stopped launch cannot dispatch a turn
or overwrite a later result. Check restart, cancellation and late completion in the
runner suite; run type checks and lint. No service ports needed.

## Evidence

Bun 1.4.2: all 736 runner tests passed across 107 files with a temporary headless
Chromium (the system launcher had no browser binary). The 36 teammate tests include
restart, legacy SQLite, HTTP retry while stopping, late launch resolution and rejection,
and cancellation during an active turn. Runner typecheck, changed-file lint,
architecture and naming checks passed. Independent review and CI pending.

---
id: backend-room-conversation
title: Threadless teammate conversation
type: feature
from: human
to: backend
priority: high
status: done
assignee: codex
reviewer: grid_reviewer
parent: none
depends_on: []
branch: agent/backend/room-conversation
worktree: grid (isolated checkout matching 5a61222)
scope: [apps/runner/src/teammates/**, apps/runner/src/main.ts, apps/runner/src/chat/hub.ts, apps/runner/src/agents/**, apps/runner/src/chaos/fake-claude.ts]
allowed_shared: [apps/console/src/modules/team/**, apps/console/e2e/console.spec.ts, apps/docs/content/docs/backend-api.mdx]
created: 2026-12-16
updated: 2026-12-16
---

## What

Keep conversation in the room, allow automatic contributions and check-ins, reserve thread
creation for explicit work and give agents and people full messages.

## Validation

Check workspace policy, costs, retries, complete history, thread isolation and responsive UI.
Independent review by grid_reviewer. Ports 3021/4021/4121.

## Evidence

- Local Git used an equivalent snapshot of main because WTP was unavailable. The GitHub
  branch starts at 5a61222 after PR #278. Merge order is #278 followed by #279.
- 728 runner tests and 853 console tests passed. Type checks, lint with ShellCheck 0.9,
  architecture and naming passed. All 16 Playwright scenarios passed on a local stack with
  the stand-in CLI, including the in-room conversation and explicit work link. Captured
  Grid-Room.png, Grid-Mobile.png and Grid-Work-thread.png. Live models remain unverified.
- Review caught a missing startup timeout, provider visibility and changelog. The revised
  runner suite covers a stalled Codex handshake and reuse of a single turn slot.

## Resolution

Implementation c3f0c27e508d6f3e1fc02d2a0c12a1b4270cb580 on agent/backend/room-conversation.
Independent reviewer grid_reviewer approved tree df9b3eb after fixes. Deploy runner and
console together. Automatic replies are on by default. The check-in happens on opening
a quiet room, at most once per day. Room turns can use model credits.

---
id: backend-room-conversation
title: Threadless teammate conversation
type: feature
from: human
to: backend
priority: high
status: doing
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

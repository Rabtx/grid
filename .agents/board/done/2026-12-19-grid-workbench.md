---
id: str-grid-workbench
title: Align Grid console with the desktop and mobile redesign
type: feature
from: human
to: ui-ux
priority: high
status: done
assignee: codex
reviewer: web
parent: none
depends_on: []
branch: agent/ui-ux/grid-workbench
worktree: /workspace/grid
scope: ["apps/console/**", "apps/runner/src/teammates/**", "scripts/bash/grid.sh"]
allowed_shared: []
created: 2026-12-19
updated: 2026-12-19
---

## What
Implement the requested console redesign and accurate evidence states.
## Why / Context
Figma CteucR4xmq3SDKrZiZrJJL pages 82:2353 and 111:8451 and the supplied architecture lock.
## Proposal or Ask
Align shared controls and route layouts with active frames and distinguish missing evidence from passing checks.
## Scope
User-requested product UI and related metrics. Excludes deployment. Dedicated cloud checkout on port 5188.
## Validation
Compare Chromium screenshots, run console tests, typecheck, format and lint.
## Resolution
Implemented the shared console treatment and the first architecture milestone for recorded checks. The Recent view uses real Inbox events. No release or acceptance authority was added.

- Production build and repository lint passed. Architecture and naming checks passed.
- Chromium against production assets and fixture APIs passed 53 cases, plus 9 focused reruns including Home and Team navigation.
- Console Vitest passed 46 tests. Runner teammate tests passed 49 tests.
- Remaining work includes complete screen comparison, versioned delivery attempts, independent acceptance and integration. Ready for web review.

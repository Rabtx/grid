---
id: web-thread-screens
title: Show real thread controls on the Grid homepage
type: feature
from: human
to: web
priority: normal
status: doing
assignee: web
reviewer: shabirkhan-dev
parent: none
depends_on: []
branch: agent/web/thread-screens
worktree: ../grid-worktrees/agent/web/thread-screens
scope: [apps/web/src/modules/landing/components/features-section.tsx, apps/web/src/modules/landing/landing.css, apps/web/public/landing/thread/**, apps/web/e2e/home.spec.ts]
allowed_shared: []
created: 2026-12-15
updated: 2026-12-15
---

## What

Use fresh product screenshots in the marketing page section above the sample workflow.

## Why / Context

Show the decisions someone can make before sending the first message to an agent.

## Proposal or Ask

Show the model picker, crew option and worktree controls. Keep account details and
project history out of all images. Preserve the existing workspace gallery.

## Scope

Limit changes to the homepage, its static assets, this card and web coverage.

## Validation

Check the web build, tests, lint, type checks and both themes at mobile and desktop widths.

## Resolution

Replaced the three icon summaries with real model, crew, worktree and composer
captures in both themes. The composer shows the Pill corner setting. Images only
show product controls, with no project history or account information.

- Production build passed with a local workaround for unavailable LAN interfaces.
- Web typecheck and lint passed with four existing warnings. All 10 unit tests passed.
- All four Playwright tests passed on the production build using local Chromium,
  including the new phone screenshot check.
- Checked light and dark at 320, 375, 768, 1024 and 1280 pixels. All four images
  loaded for each theme and there was no horizontal page overflow.
- Architecture and naming checks passed. Review pending.

---
id: web-grid-landing-redesign
title: Replace the Grid marketing homepage
type: feature
from: human
to: web
priority: normal
status: doing
assignee: web
reviewer: shabirkhan-dev
parent: none
depends_on: []
branch: agent/web/grid-landing-redesign
worktree: ../grid-worktrees/agent/web/grid-landing-redesign
scope: [apps/web/src/app/page.tsx, apps/web/src/modules/landing/**, apps/web/src/components/theme/**, apps/web/public/landing/**, apps/web/public/screens/**, apps/web/e2e/home.spec.ts]
allowed_shared: []
created: 2026-12-15
updated: 2026-12-15
---

## What

Replace the marketing homepage with the approved cloud and marble design.

## Why / Context

Give visitors a visual tour of Grid before they install it.

## Proposal or Ask

Use the existing homepage route. Preserve metadata, console sign-in when configured,
theme selection, and the two installation commands. Include mobile navigation, gallery,
workflow, and FAQ.

## Scope

Only the marketing app paths above and this card. Keep the console, installer, shared
packages and deployment configuration unchanged.

## Validation

Run the web checks, verify both installation tabs, and check the carousel and dialog
at phone and desktop widths.

## Resolution

The homepage uses Grid screenshots in light and dark mode. It defaults to light for new
visitors, respects a stored theme, and keeps both installer options and optional sign-in.
The marketing change is ready for review on the card branch. Review and CI are pending.

- Web production build succeeded. The validation environment does not expose LAN interfaces,
  so the local build used an empty LAN interface list. No config changes are included.
- Web unit tests passed (10/10). Playwright against the production build on port 3005
  passed (3/3) with a local headless Chromium executable.
- Verified the gallery, modal navigation, workflow steps, FAQ, runner tab, and installer.
  Screenshots checked at 375 and 1280 pixels. No horizontal overflow at 320, 375, 768 or
  1280 pixels. The dark theme persisted after reload.
- Workspace lint and type checks passed on an isolated copy of the staged files.
  Existing lint warnings remain. Formatting ran in that copy, excluding optional Rust
  formatting as Cargo was unavailable. No Rust files changed.
- Architecture and naming checks passed. The commit is titled
  `feat(web): replace grid homepage with an interactive product tour`.

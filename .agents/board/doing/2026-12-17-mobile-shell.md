---
id: str-mobile-shell
title: Give Grid's phone navigation a launcher and a quieter new chat
type: feature
from: human
to: web
priority: high
status: doing
assignee: mobile-design
reviewer: grid-integration
parent: none
depends_on: []
branch: agent/web/mobile-shell
worktree: ../grid-mobile
scope: [apps/console/src/modules/shell, apps/console/src/kit, apps/console/src/styles/global.css, apps/console/src/modules/chat/components, apps/console/src/app.tsx, apps/console/src/routes/app-shell.tsx, apps/console/e2e/mobile-shell.spec.ts]
allowed_shared: []
created: 2026-12-17
updated: 2026-12-17
---

## What

Make the installable console's narrow layout feel like the supplied phone references. Keep desktop, permissions and every existing project action intact.

## Proposal and scope

Reuse the rail's destinations, workspace-aware links, inbox count, native Dialog, ProjectTree, account menu, thread store, existing search and composer. Add a Home / Team / More dock, launcher at /home/more and recent threads in the drawer. Use the console's existing theme tokens. No API, runner, Team, Home, Inbox or project-tree changes. Git worktree from main (wtp unavailable); local ports 3037/4037/4137.

## Validation

Console lint, types, unit tests, build, and browser checks including 320, 390, 768 and 1280 widths. Check keyboard reachability, filtering and shortcuts, thread creation, navigation and desktop layout.

## Resolution

Local launcher, navigation, thread drawer, composer and regression checks implemented. Validated in the built app with a local runner and a stand-in agent, including a simulated phone keyboard viewport. Independent review pending.

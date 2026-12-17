---
id: str-mobile-workspace-hierarchy
title: Give Grid workspace tools one mobile reading and action hierarchy
from: human
to: ui-ux
status: doing
assignee: ui-ux-workspace
reviewer: integration-owner, ui-ux-visual-system
branch: agent/ui-ux/mobile-workspace-hierarchy
worktree: grid-polish-projects
scope: [console-project-tools, console-operations, console-settings, mobile-route-tests]
allowed_shared: [console-project-mobile-css, console-kit-settings, console-kit-ship]
ports: [3376]
---

Use the coordinated mobile materials for genuine search, record rows, grouped services and unambiguous subject/primary action; keep the same routes and capabilities as desktop. Verify the built console with local simulated data and touch, keyboard and resize checks. No remote actions.

## Local review handoff

- Differentiate persistent work records from launch tiles, increase the phone reading size and touch targets, keep the project switcher plus an explicit Files/Memory title. Settings pages retain ordinary, workspace-qualified browser links; sheets remain buttons.
- Preserve the selected Operate view and Memory kind in the URL, keep private free-text queries out of the route, and give empty Files/Notes/Memory results a direct recovery action. Keep Memory edits, thread navigation and confirmation of removal available from a named phone actions menu.
- Scope Inbox bulk actions, title counts and view changes to the chosen project. All-project semantics stay available with no filter. Tests check the exact identifiers sent for filtered read and removal.
- Verified local production build, typecheck, touched-file lint/format, architecture/naming, 254 unit tests and 14 Chromium browser scenarios including 320px, 200% text in Settings, desktop resize, reload, keyboard, links and project-scoped Inbox writes. Captured 12 matched route pairs using synthetic workspaces. Physical devices, live deployments and production account data not tested. Shared links to a now-empty Inbox project still have a way back to All projects on desktop. Integrated review pending.

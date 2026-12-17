---
id: str-mobile-project-surfaces
title: Bring the mobile project tools into the approved Grid shell
type: feature
from: human
to: ui-ux
priority: high
status: doing
assignee: ui-ux-projects
reviewer: integration-owner
branch: agent/ui-ux/mobile-project-surfaces
worktree: grid-astra62-projects
scope: [console-project-tools, workspace-forms, project-mobile-tests]
allowed_shared: [console-project-presentational-components]
created: 2026-12-17
updated: 2026-12-17
---

## What
Extend #284's mobile language to project records and tools, keeping work possible directly from a phone and leaving desktop intact. Do not publish or deploy.

## Plan
Reuse the existing phone-card, phone-plate and phone-pill kit materials, native Grid forms and menus. Put primary actions where the user is working, not in a desktop-only panel. Keep shared project navigation with the shell owner and all Board work with its owner.

## Validation
Check the actual console routes on a phone with deterministic API data; verify reachability, action outcomes, long labels, filter bounds and desktop layout. Exercise relevant unit suites, typecheck, formatting and production build. Bring local evidence to the integration owner for independent review.

## Implementation and verification
- Added a responsive project layer reusing the launcher's existing materials, scoped to Files and source control, Notes, Memory, project/workspace forms, Pulls, Ship and Operate. No server or route contracts, database, deployment, desktop navigation, or Board changes.
- Mobile Files now has create-file/create-folder next to search, a nested-folder parent link, and drops the previous directory's local text filter. Filtered entries no longer compete with unrelated “changed” rows.
- Mobile Memory can add to a populated project, handle save errors without hiding the reason behind the sheet, and use every kind filter at 320px. Operate exposes Add log source with an existing source and appropriate permission. A project folder gets a valid available link by default; slow folder navigation cannot choose the stale previous folder.
- Console typecheck and Vite production build passed. Its production output contains the scoped project stylesheet. Architecture/naming and touched-file lint/format passed. Project/workspace/GitHub/Ship/Operate and kit guards: 180 tests in 33 files.
- Six local Chromium Playwright tests exercise the built PWA with deterministic fixture endpoints. Includes phone navigation, nested folder write and back navigation, Notes via the launcher with exact computed tile color/radius parity, Memory error/retry/save plus 320–1280px bounds, Pulls→Merged, Ship→Previews, Operate→Logs and project setup. No writes to real services.
- This isolated change remains under integration review; validate combined changes before release. Physical phone/keyboard, live remote deployments and real private workspace operations were not exercised.

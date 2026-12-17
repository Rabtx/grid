---
id: str-mobile-tool-navigation
title: Find and revisit workspace tools on a phone
type: feature
from: human
to: web
priority: high
status: done
assignee: mobile-shell
reviewer: integration-lead
parent: str-mobile-shell
depends_on: []
branch: agent/web/mobile-tool-navigation
worktree: grid-astra62-shell
scope: [apps/console/src/modules/shell, apps/console/src/modules/chat/components/session-list.tsx, apps/console/src/modules/projects/context/workspace-context.tsx, apps/console/e2e/mobile-shell.spec.ts, apps/console/e2e/mobile-entry.spec.ts, apps/console/src/kit/frame.tsx, apps/console/src/styles/global.css (dock keyboard selector), apps/console/src/kit/docs.tsx (gallery specimens), apps/console/src/modules/workspaces/components/invite-screen.tsx, apps/console/src/routes/design-gallery.tsx, apps/console/src/routes/design/more-sections.tsx]
allowed_shared: []
created: 2026-12-17
updated: 2026-12-17
---

## Outcome

Keep the three familiar dock destinations. A phone user can find a tool by what they want to do, reach saved tools directly from navigation, and get to the intended section even before a project exists. Keep the same workspace, permissions, desktop components, and store the favourites only with their signed-in owner. The shared mobile sign-in/setup/invite frame identifies the real server; the gallery has a section navigator. No backend or production changes.

## Verification

Check real app navigation, pin/unpin, reload, workspace isolation, keyboard and touch input, 320px and desktop overflow. Exercise project-less tools and Memory deep links. Compare console typecheck, targeted tests and the existing shell E2E.

## Resolution

- The launcher searches section names and task vocabulary, exposes project Memory / Agents / Machines, and shows a Pinned group. The drawer has direct pin shortcuts and visibly marks the current destination. Pins remain private to the account and workspace. No desktop destinations were removed.
- Projectless Files, Notes, Pull requests, Ship and Operate no longer send the user to Board. A Memory deep link selects the correct project; switching projects keeps the person in Memory.
- Mobile login, setup and invite identify the actual server; an unusable invite has a way out. A phone can jump directly to any design gallery sample. Wide gallery examples scroll inside the example rather than pushing the page off-screen.
- Very narrow conversation headers truncate the end rather than clipping the beginning of the active thread name. The full title and actions remain accessible. The navigation dock hides only while a text field is active and the usable viewport has actually shrunk: button focus or dismissal of a software keyboard without blur restores it.

**Evidence:** production console build, console typecheck, 855/855 console tests, changed-file oxfmt/oxlint, architecture/naming, and 5/5 touch-Chromium browser flows pass. Browser cases cover narrow title geometry at 320/375/430, 320px gallery overflow, signed-out link recovery and setup, pin persistence/permissions and drawer interaction, empty project routing, keyboard behavior, and a 1280px desktop layout check. Uses fixture HTTP and WebSocket data with the actual built PWA; no production, physical iPhone/Android keyboard, passkey server exchange or native installation test is claimed. Ready for integrated review; not deployed.

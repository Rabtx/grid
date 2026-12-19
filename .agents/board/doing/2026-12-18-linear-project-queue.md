---
id: linear-desktop-board
title: Linear-inspired desktop Board and task inspector
type: feature
from: human
to: web
priority: high
status: doing
assignee: web
reviewer: qa
parent: none
depends_on: []
branch: agent/ui/linear-board-queue-recovered
scope: [apps/console/src/modules/projects, apps/console/src/kit/board.tsx, apps/console/src/kit/dialog.tsx, apps/console/src/app.tsx, apps/console/e2e]
created: 2026-12-18
updated: 2026-12-19
---

Keep the existing mobile Board, task form and task sheet. Give desktop project work the primary position: a separate local filter strip, optional activity, first-class task layouts, and an inspector which leaves the queue available when there's room. Keep task/owner, project, and filters intact across navigation and resizing. Use local synthetic data and the real URL, browser, and keyboard.

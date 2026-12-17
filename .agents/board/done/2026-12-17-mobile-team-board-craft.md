---
id: str-mobile-team-board-craft
title: Polish Team Chat and Board with one responsive hierarchy
type: feature
from: human
to: ui-ux
priority: high
status: done
assignee: grid-polish-team-board
reviewer: grid-polish-quality
parent: responsive-craft
depends_on: []
branch: agent/ui-ux/mobile-team-board-craft
scope: [console-board, console-team-chat, console-task-sheets, mobile-tests]
allowed_shared: [apps/console/src/kit/board.tsx, apps/console/src/kit/board-mobile.css]
created: 2026-12-17
updated: 2026-12-17
---

# Mobile Team Chat and Board: one family of controls

**Role:** UI / UX. **Scope:** responsive Team room and Board only; no new app, router, permissions, provider, or deploy changes.

Compare the merged mobile baseline against the supplied idle, keyboard, launcher and menu references. Preserve desk-side information architecture and real Grid actions. Distinguish content, selected state and action. Validate unread/retry/explicit work threads, dictation and input focus, visible filters, no-result recovery, task creation, assignment and non-drag movement on touch. Capture real rendered UI in a seeded local production build, check responsive context, and hand isolated changes to integration.

## Result
- Group task rows into a legible surface, expose applied filters with individual clearing, and keep non-drag actions independently tappable. Project activity remains available on phones through Board options; it uses the same contents as the desktop summary.
- Preserve a selected stage in task URLs and reloads without horizontal page movement. A Task's owner, key, and stage stay legible.
- Compose in the actual Team room. At rest its single field is 50px tall at default scale; targeted writing adds the recipient below the text with a clear send action. Keep voice, replies, explicit work threads and read-only access unchanged.
- Room date boundaries and quieter utility icons put participants and message text ahead of time and tools. Keyboard focus is visible without putting a saturated ring around touch composition.

## Verification
- Real production console build, console typecheck, scoped static checks. Board component tests: 14. Chromium Playwright: seven Board and Team workflows, testing real rendered UI with seeded API responses.
- Measured 46px default controls, 390px composer inset, 320px keyboard-sized viewport, task assignment and status movement, deep-link reload, phone/desktop continuity, retry idempotency, explicit agent work, and viewer restrictions. Captured idle/typing/new/detail/filtered states. No live provider or deploy.

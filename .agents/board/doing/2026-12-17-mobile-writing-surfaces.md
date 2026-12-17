---
id: str-mobile-writing-surfaces
title: Give new and continuing conversations one phone writing surface
type: feature
from: human
to: web
priority: high
status: doing
assignee: mobile-writing
reviewer: mobile-integration
parent: mobile-pwa-redesign
depends_on: [str-mobile-shell]
branch: agent/web/mobile-writing-surface
worktree: ../grid-mobile-62-composer
scope: [apps/console/src/modules/chat/components, apps/console/src/modules/home/components, apps/console/src/kit/message.tsx, apps/console/e2e/mobile-writing.spec.ts]
allowed_shared: [apps/console/src/kit/message.tsx]
created: 2026-12-17
updated: 2026-12-17
---

## What

Use the same quiet, thumb-friendly writing surface for a new thread and a follow-up. Keep all tools, settings and actions in reach even at 320px, preserve desktop, and keep drafts and attachments scoped to their original project. Give Today and Pulse the mobile card language and controls that are available on desktop. No service, shell or deployment changes.

## Validation

Run console typecheck, lint and existing tests, add focused behavior tests, build the console and exercise the real phone routes with a local browser at phone, keyboard-height and desktop sizes. Local browser port 3042. Independent integrated review by mobile-integration.

## Local validation and handoff

Both new and ongoing chats use one adaptive writing field. An idle reply is one row; editing reveals model and send controls; the explicit settings disclosure keeps all workspace/branch/mode/role/account controls reachable. Attachments are cleared on a project switch and an older send cannot clear the replacement draft. When a touch action would move the input while the pointer is still down, activation happens on release without first moving focus. A soft keyboard's Enter is labeled and behaves as newline.

Touch exposes message actions, including expansion of previously unreadable clamped messages. Today exposes Ask Grid; Pulse exposes its time range and investor draft in the same phone action row. No service, auth or desktop capability changes.

- Console typecheck, production build and architecture/naming checks pass. Console lint exits successfully with existing warnings only. Formatting checked for touched files; diff passes whitespace checks.
- 854 console tests pass across 160 files, including a representative send still pending when its project changes.
- Chromium exercised the built PWA routes with a fixture API and the runner's WebSocket protocol. At 375px: expand a clamped user message; at 320×440: edit a multi-line reply, reveal thread settings and model, send exactly once, then tap Stop and verify a cancel reaches the runner. Dismiss input focus; use the Home dock; choose a 7-day Pulse report, checking the request and current selection. Desktop actions remain available at 1280px. The new scenario passed twice; the shell navigation regression also passed separately.
- The browser test attaches dark phone conversation, typing and Today screenshots. These are touch and keyboard-height emulations, not a physical-device or Azure test.
- Independent integration review remains open; nothing pushed, merged or deployed.

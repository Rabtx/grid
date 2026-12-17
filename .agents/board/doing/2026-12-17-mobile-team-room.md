---
id: str-mobile-team-room
title: Bring the shared team room onto the mobile shell
type: feature
from: human
to: web
priority: normal
status: doing
assignee: web (team room)
reviewer: mobile redesign integration
branch: agent/web/mobile-team-chat
worktree: grid-astra62-teamchat
scope: [team-chat.tsx, team-composer.tsx, team-room.css, mobile-team-room.spec.ts]
allowed_shared: []
created: 2026-12-17
updated: 2026-12-17
---

## What
Apply the approved mobile PWA shell to the built-in Team Chat without changing desktop or runner contracts. Use the existing phone plate/card/pill materials, focus ring, Select, Menu, Avatar and standard glyphs; no new global tokens. Keep the live conversation legible, its controls reachable and the composer anchored above the phone keyboard. Do not auto-start work from an ordinary message.

## Validation
Exercise real Team Chat route from the shell on a phone, including its room settings, reading, recipient selection, drafting, failure/retry, sending and quoted reply. Verify desktop and viewer behavior. Browser fixtures isolate the UI from paid providers. Run console typecheck, lint, build, unit tests and focused Playwright tests. Separate production rollout and independent review.

## Implementation and proof
- Same Team Chat route, room and message actions. Phone settings fold out, messages keep attribution and selection, and voice and recipients share the existing composer. Plain posts never request a work thread; an explicit start still needs permission, project and teammate.
- Fixed mobile tap movement when the recipient picker was opened and removed the overlap between dictation and Send. A failed post retains its draft and idempotency key. No new endpoints, background jobs, billing paths or deployment settings.
- Console production build and typecheck passed. Console lint completed with existing warnings in unrelated files; lint/format of the changed TS/TSX is clean. Architecture/naming and diff checks passed. Console unit suite: 160 files, 853 tests passed.
- Five Chromium tests passed on the production PWA with isolated API responses: phone reading, room settings, targeted/retried post and quoted reply; synthetic dictation into selection without sending; explicit project thread start; read-only viewer; desktop keyboard submit. Tested 320, 390, 768 and 1280 wide and a shortened 320×440 keyboard viewport. Playwright attaches the dark room and expanded composer screenshots.
- No microphone recording, live provider, production data or physical iOS/Android keyboard used. Additional unmocked local stack verification was stopped when a dependency attempted an unapproved external connection. It is not counted as a pass.
- Independent review/integration pending. No push, merge or deploy.

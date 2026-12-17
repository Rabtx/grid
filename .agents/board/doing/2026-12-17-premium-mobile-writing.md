---
id: str-premium-mobile-writing
title: Make the mobile composer one credible writing surface
type: feature
from: human
to: ui-ux
priority: high
status: doing
assignee: composer
reviewer: integration-lead
parent: str-mobile-shell
depends_on: []
branch: agent/ui-ux/premium-mobile-writing
worktree: grid-polish-composer
scope: [apps/console/src/kit/prompt-box.tsx, apps/console/src/kit/prompt-mobile.css, apps/console/src/modules/chat/components/composer.tsx, apps/console/src/modules/chat/components/chat-screen.tsx, apps/console/src/modules/chat/components/conversation.tsx, apps/console/src/modules/chat/components/pickers.tsx, apps/console/e2e/mobile-writing.spec.ts]
allowed_shared: []
created: 2026-12-17
updated: 2026-12-17
---

## Outcome
Use the supplied idle and focused references to distinguish the one-row entry from the two-row writing tray. Aim for an 18px idle inset, 50px field, 12px writing inset and ≥44px targets on a 390px viewport. Preserve the actual textarea, canonical thread and project, work controls, captions, keyboard operation and full desktop shelf. Source current model/effort from the real thread. No changes to storage, permissions, production, native packages or desktop routes.

## Verification
Compare the merged build and proposed build with the same PWA entrypoint, seeded data and viewport. Touch and keyboard tests must cover empty, focus, draft, project controls, send and stop, with an actual narrow browser and a modeled visual keyboard viewport. Review in the integrated build too; device-native keyboard and dictation permission require real device testing.

## Resolution and evidence
- The shared editor is a single 50px entry capsule; focusing opens a 91px writing surface instead of adding a second editor or settings row. On a default 390px screen the inset goes from 18px to 12px, and the surface stays 11px above the modeled keyboard. The reference scales to roughly 19px/49px and 11px/91px, respectively.
- Add and voice use calibrated painted glyphs over 46px targets, the real model/effort follows Add, and Send occupies the same trailing position as dictation. With a draft, dictation and the original branch/role/settings controls remain available through Add; desktop retains its full shelf. Nothing about permissions, canonical routes or device-local draft storage changes.
- Independent comparison found an existing fresh-project failure at 2× interface scale: the four-line greeting pushed Send behind the software keyboard. The intro now scrolls independently while the actual editor stays visible. Independent QA verified the corrected path at widths 320 and 390, with 32px text and no overlap.
- Browser evidence covers first prompt, touch focus versus keyboard ring, real local-file attachment/removal, model access, controls and desktop continuity, multi-line reply, send once and stop once. The same synthetic conversation was captured on the merged baseline for comparison. Local checks: production build, console typecheck, 862/862 console unit tests and the five mobile-writing Playwright scenarios, naming and boundaries. These are Chromium device emulations with local API/runner fixtures, not physical Android/iOS keyboards, live model output, or a native microphone test.
- Independent lane QA reviewed the keyboard fix. The integration lead owns final cross-lane review; no publication or deployment by this lane.

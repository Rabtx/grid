---
id: mobile-shell-craft
title: Make Grid navigation feel deliberate on a phone
type: feature
from: human
to: ui-ux
priority: high
status: review
branch: agent/ui-ux/mobile-shell-craft
scope: [apps/console/src/modules/shell/components, apps/console/src/modules/home/components, apps/console/src/kit/frame.tsx, apps/console/src/kit/phone-entry.css, apps/console/e2e/mobile-shell.spec.ts]
created: 2026-12-17
updated: 2026-12-17
---
Use the approved phone reference for hierarchy and reach, not a second information architecture. Review the launcher, primary bar and workspace navigation; keep Today, Pulse, signed-out entry and the desktop context intact. Preserve projectless and role-limited routes, keyboard, zoom, access to every tool, custom themes and screen-reader control names.

Implementation and browser evidence are local; no change to production or deployment.

## Design decisions and evidence

- Follow the supplied 390-CSS-pixel reference for figure/ground contrast, 46px menu target, 59×36 active mark, 18px gutters and two-column launch tiles. Use original Grid two-tone symbols instead of pasted artwork. The visible ink is smaller than the tab hit area.
- [OpenAI’s mobile guide](https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app) describes discoverability and a favorite within one tap. Grid keeps Home, Team and More stable, with one additional direct shortcut for the first permitted pin, rather than giving workspace tools new routes. Removing it preserves the tool in More; the next permitted pin is promoted. Keyboard editing remains equivalent to long press.
- Show the actual project with its recent threads and mark the open thread. Today/Pulse occupy the phone header rather than duplicating the same context above Home. Preserve project switching, route history, sign-in server identity, existing appearance options and keyboard behavior.

## Local verification

On the same built-PWA HTTP fixture: 8 committed mobile browser tests plus one screenshot capture passed (320, 375, 390, 430, 768 and 1280 CSS px across flows); 29 existing auth, Home, pin and style tests passed; console typecheck, production build, architecture, naming and affected-source lint passed. An independent replay measured the 390px menu at 46×46, tile at 168×99, selected marker at 59×36 and default-dark New CTA contrast at 5.71:1 (previously 3.94:1). No hardware-keyboard/IME, physical device, deployment or production CI claims.

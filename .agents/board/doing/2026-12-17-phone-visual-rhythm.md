---
id: str-phone-visual-rhythm
title: Share one measured visual hierarchy across the Grid phone workspace
type: feature
from: human
to: ui-ux
priority: high
status: doing
assignee: visual-system
reviewer: mobile-quality
parent: str-mobile-shell
depends_on: []
branch: agent/ui-ux/mobile-visual-rhythm
worktree: ../grid-polish-foundations
scope: [DESIGN.md, apps/console/src/styles/phone-foundations.css, apps/console/src/styles/global.css, apps/console/e2e/mobile-foundations.spec.ts]
allowed_shared: [apps/console/src/styles/global.css]
created: 2026-12-17
updated: 2026-12-17
---

## Request

Give the shell, composer and workspace a common control hierarchy matching the supplied phone
reference without sacrificing Grid’s desktop actions, context or Appearance settings. Scope is
shared tokens, phone primitives, their contract and tests; routes and feature-specific layouts
belong to the other designers.

## Validation

Build the console. Verify the neutral surface and readable ink under dark, light, and custom
Appearance settings; test enabled focus, minimum target size, corner choice, and unchanged desktop
dimensions. Feature tests cover the actual end-to-end tasks after integration.

## Coordination

Composer owns replacement writing styles; the old first-prompt rules in global.css retire with it.
Shell owns header, navigation, More and the drawer. Board/Team, projects/secondary, and independent
QA own their scoped changes. Local work only; no backend, push or deployment.

## Local proof

Measured the four original reference images and sampled the previous dark Grid release. New
phone scale compared against the reference in DESIGN.md. Four executable Chromium checks cover
dark/light legibility (plain and secondary text ≥ 4.5:1), user-chosen square corners at reduced
interface scale, a real 44px touch floor, custom brightness and high-contrast current-location
indicator. Desktop keeps the same More URL with the regular navigation. Those four plus the
existing signed-out entry, shell, and writing tests passed (10/10); console build, typecheck,
targeted lint, and all three kit guards passed. No live server or user data was used.

Independent integrated visual review is still required. The existing viewport/Safari zoom
restriction is separate from Appearance's text scale and not fixed by this pass.

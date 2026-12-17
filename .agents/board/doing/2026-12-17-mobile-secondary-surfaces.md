---
title: Extend the mobile shell to operational tools and settings
type: feature
from: human
to: web
priority: high
status: doing
assignee: mobile-secondary
reviewer: grid-integration
branch: agent/web/mobile-secondary-surfaces
worktree: ../grid-astra62-secondary
scope: [apps/console/src/kit/settings.tsx, apps/console/src/kit/settings-clipboard.test.tsx, apps/console/src/kit/automation.tsx, apps/console/src/kit/terminal.tsx, apps/console/src/kit/machine.tsx, apps/console/src/modules/settings/components, apps/console/src/modules/inbox/components, apps/console/src/modules/environments/components, apps/console/src/modules/automations/components, apps/console/src/modules/team/components, apps/console/e2e/mobile-secondary.spec.ts]
---

Use the existing #284 phone plates and capsule controls for Settings, Inbox, Machines, Agents, Automations, Terminals, Team People, Ideas and profile views. Restore access on phones to operational filters and inbox actions; keep desktop, account permissions, existing APIs and every alternate input. One responsive PWA. No change to Inbox decision/runner logic or Team Chat. Validate with console tests and a built local PWA at phone and desktop sizes. Independent review: grid integration.


## Implementation and review

- Settings index and its detail pages use the existing phone materials; the index is searchable by purpose. Page actions (including New key, Add skill and audit filters) are now reachable below the phone header. Roles supports keyboard scrolling and touch-size switches. Copy fields confirm only a successful clipboard write and otherwise select the text.
- Inbox has a project chooser and a scoped Clear done affordance. Machines and Agents have an inline selector instead of depending on the desktop sidebar. Automation lists, terminals, Team People, profiles and Ideas share the same compact grouped surfaces, and plan/thread actions remain reachable on a phone. Team's title and action row do not collide at 320px.
- Test paths: four Playwright interactions in `apps/console/e2e/mobile-secondary.spec.ts` and permission-denied/success clipboard tests. No changes to runner/Inbox decisions, data access, public endpoints or deployments. Awaiting independent integration review.

Responsive review follow-up: actual 320px Machine Settings revealed a long project path could extend past the physical viewport. Labels now wrap without hiding the path or its enabled state; Open terminals and the admin-only concurrency control are available on mobile as well as desktop. The fixture includes an unbroken path longer than a phone and checks the real mobile controls and terminal destination.

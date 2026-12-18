# Design System Brief

This file is the source of truth for AI agents and humans when creating UI in Grid.
Keep it updated before generating new screens with Codex, Claude Code, Cursor, v0, Open Design,
Figma MCP, Onlook, Scamp, or similar tools.

## Product Intent

Grid should produce production-grade application interfaces, not generic demo pages.
Generated UI must feel domain-specific, accessible, responsive, and built from reusable components.

## Audience

- Developers starting new products from this monorepo.
- Designers or product builders using AI tools to explore screens.
- AI coding agents implementing UI from product briefs, Figma frames, or design-system prompts.

## Visual Principles

- Prefer clear hierarchy over decoration.
- Prefer operational density for dashboards, admin panels, and internal tools.
- Prefer calm, readable surfaces for documentation and product workflows.
- Avoid generic SaaS hero sections inside actual applications.
- Avoid decorative blobs, background glows, unnecessary nested cards, and one-note purple/blue gradients.
  Glass is an intentional component material described below, not a default page decoration.
- Use real state design: loading, empty, error, disabled, hover, focus-visible, selected, saving,
  success, and permission denied.

## Layout Rules

- Use stable dimensions for toolbars, sidebars, tables, cards, and repeated controls.
- Do not let text overflow buttons, tabs, cards, table cells, or narrow-viewport headers.
- Do not place cards inside cards unless it is a true repeated item or modal body.
- Keep desktop workflows scannable and narrow-viewport workflows thumb-friendly; Grid is a
  browser-first control plane, and a phone is a control surface for it rather than a separate app.
- Use responsive constraints instead of viewport-scaled font sizes.
- Design mobile first: the unprefixed styles are the phone layout, and breakpoint prefixes add the
  tablet and desktop layout in the same component. The rules and checklist live in
  `.agents/skills/mobile-first/SKILL.md`.

## One workspace, two scales

Changing screen size should not change what the user is doing. Preserve the Grid workspace,
project, room, thread, board filter, card and in-progress draft as applicable. Keep the same
action names and order, even if a desktop toolbar becomes a phone sheet. Never make a hover,
long press or drag the only way to run a command.

[OpenAI's November 19 mobile release](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)
and [its mobile guide](https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app)
describe making tools easier to discover and favorites easy to open. For Grid that means a useful
pinned shortcut and searchable More, not removing tools or renaming Team to match another app.
The dimensions below come from the four supplied phone references, not an official design spec.
The supplied JPEGs are 995×2048. Scale the observed bounds by 390/995 for CSS pixels at 390px
and default scale; compare **equivalent states** instead of giving the app a similarity score.
The reference's dominant dark samples are canvas #000, grouped controls #303030, selected mark
#1f1f1f, foreground #fff, supporting text #afafaf and lower drawer #212121. These explain
relative contrast, not compulsory theme colors.

| Visible role | Reference target | Grid behavior |
| --- | --- | --- |
| Global chrome | 18–19px side inset; 46px discs, 20px symbols | Stable leading navigation; only current actions at the right. Keep project/thread identity. |
| Idle / writing | 50px quiet pill; writing opens to ~90px, ~12px inset, ~22px corners | The same draft and caret survive activation. Add leads, relevant agent/model sits alongside, send/stop/dictation trails. Preserve tools through labeled disclosure. The keyboard isn't Grid UI. |
| More | Two ~167×99px tiles; 18–19px gap, 21px corners | Label leads, one small colored identity glyph below. Do not turn Board rows, files or settings into launcher tiles. |
| Dock / drawer | ~59×36px **visual** active mark inside a larger target; plain labeled drawer rows | One selected destination. Give recent items and favorites stable names; only New is visually primary in the drawer. |
| Text | ~19–20px for the greeting, ~15–16px for tile labels/fields, ~13px for secondary copy | Keep Grid's system font and regular/medium weights. Prefer quieter ink, alignment and space to extra lines, caps or panels. Wrap informative labels; do not replace useful data with a generic greeting. |

Use the scoped `--phone-*` aliases from `apps/console/src/styles/phone-foundations.css`.
Use a single group surface for related work; the supporting controls are not a row of primary
buttons. Neutral canvas → material → selected mark; reserve accent for a genuinely primary action
or meaningful signal, with a label. Light mode, custom theme, corners, density, larger type,
wallpaper and reduced motion are user choices, not variants to paint over.

Acceptance means the user can **open, act, recover and return**, not just recognize a screenshot:
check empty and populated, focus/typing/attachment, submitting and error/retry, keyboard back,
no-results/clear search and viewer permissions. Targets may look small; the interactive area on
phone is at least 44×44px. Keep keyboard focus visible, avoid relying on color alone and respect
safe areas. Check 320 and 390 widths, a narrow tablet, and a desktop deep link. Compare action,
title and project identity across those widths; do not reproduce mobile chrome on a laptop.

### Operational screens and sheets

Use the reference for **navigation and composition**, not as a template for every work item.
A settings group, board card, unread event, pull request and composer still need different
information. They should agree about what is primary, what is context and where to recover.

| Role on a phone | Treatment at the default scale |
| --- | --- |
| Location | Keep the same workspace, project, screen or record name seen on a laptop; avoid two titles claiming the same hierarchy. A switcher should say what it switches. |
| Page, group, row | 24px / 1.16 medium-to-semibold page title; 16–17px / 1.3 named groups and 16px / 1.35 row labels; 14px / 1.45 secondary context. Use `rem` so text grows. Wrap the selected object rather than reduce it to an unexplained icon. |
| Actions | One high-emphasis action per decision, with other named actions quiet. Hit areas of at least 44px are independent of icon size. Provide a discoverable tap path for every context menu; long press and a hardware keyboard are shortcuts. |
| Dialog, menu or editor | Name the current decision and make dismissal explicit. A titled sheet uses 20px / 1.25, the same side inset as the page, a recognizably round Close and a separately reachable, safe-area-aware footer when needed. A native popover remains a popover; destructive choices remain confirmed. |
| Waiting, empty, failure | Keep the screen heading, filters, and top-level action in place; only replace the waiting region. Use `ScreenState` for labelled loading, specific empty results, and a localized problem with a real recovery action. No arbitrary minimum wait, simulated progress or indefinitely pulsing skeletons. Keep any stale work legible while revalidating. |

Review the *same* URL and seeded data before/after at 390px and show failed, empty, loaded and
selected states separately. Add narrow, light, enlarged text and keyboard checks rather than
calling a desktop viewport a phone. A screenshot of an unopened control is not permission,
persistence or interaction proof. Review with a fixed neutral baseline; do not erase saved preferences.

Desktop direction is a separate review against the owner’s recent Codex desktop redesign, not the launch interface. Until date-matched application frames are verified, this is a design direction rather than a fidelity claim: one persistent project/thread list on the left, the active
work in the center, and contextual details where the task needs them. Preserve deep links and
information priority across sizes; don't paste a phone dock onto the laptop or mimic another app's
branding. [The current official Codex page](https://openai.com/codex/) shows recent/pinned tasks, reviewing work and choosing where it runs. Those images are undated, not evidence of a specific December 15 release. A new desktop layout needs its own paired captures and workflow checks.

## Tokens

Shared Tailwind 4 tokens live in `packages/tokens` (`@grid/tokens`), exported as `tokens.css`, `base.css`, and `product.css`. `@grid/ui` re-exports `tokens.css` and `base.css` for the React apps via `packages/ui/src/styles/globals.css`; `product.css` is the console's design system (below).

Current baseline:

- Background: `--background`
- Foreground: `--foreground`
- Primary: `--primary`
- Secondary: `--secondary`
- Muted: `--muted`
- Border: `--border`
- Ring: `--ring`
- Radius: `--radius`
- Charts: `--chart-1` through `--chart-5`
- Sidebar tokens: `--sidebar-*`

When adding a new app, do not invent one-off color systems. Extend the shared token package or
create an app-specific override with a short rationale.

## Product tokens (console)

The console's theme inputs live in `@grid/tokens/product.css`, under the kit (below), which holds
every component. `apps/console/src/styles/tokens.test.ts` fails the build on font sizes outside
the scale, one-off durations, and imports from the React UI package. `/design` shows every piece in
every state.

### Principles

1. **Two colours make everything.** A theme is a `canvas` and one `ink`. Every border, fill,
   hover, selection and secondary text is ink mixed over transparent at a fixed strength. There
   is no grey palette.
2. **Hierarchy through ink, not colour or size.** Importance is how much ink an element carries.
   Most text is secondary; only data and active states get full ink.
3. **Chrome recedes, content leads.** Navigation and controls are low contrast; the user's data
   is the only thing at full contrast.
4. **Dense but breathable on desktop, thumb-sized on phones.** One component, two scales.
5. **Colour is a signal, never decoration.** Accent means focus, active or link; success, danger
   and warning appear only for meaning, as text or a 10% fill — never a large solid fill.
6. **Quiet motion.** Short, ease-out, colour-only on hover; presses scale to 0.97.

### Colour

`--hue` and `--saturation` tint the whole UI (0% is neutral); Settings → Appearance exposes them
as sliders, with the dark canvas lightness. The defaults are the Figma design system (rabtx DS,
file `Dx4ZZ1v693wRzVDKzunhQA`) exactly. Light: canvas 100% (`bg/app` #ffffff), backdrop 96.1%
(`bg/canvas` #f5f5f5), ink 16% (`text/primary` #292929). Dark: canvas 8% (the slider; #141414),
backdrop 2.5% below it (#0e0e0e), ink 92% (#ebebeb). Signals: accent #2d7cf6; success
#30a46c / #4bbe88; warning #f0803c / #f5985c; danger #e5484d / #f0686d; violet #8e5cf0 /
#a382f5 (light / dark). The theme follows the OS; `.light` / `.dark` on `<html>` force one
(`lib/preferences.ts` stores the choice).

| Use | Utility |
|---|---|
| Primary content, values, active labels | `text-ink` |
| Strong secondary (section headings, selected nav) | `text-ink/80` |
| Body secondary, secondary-button labels | `text-ink/70` |
| Default secondary label — the most common | `text-ink/55`, `text-ink/50` |
| Metadata, counts, icons at rest | `text-ink/45`, `text-ink/40` |
| Placeholder, disabled only (never information) | `text-ink/35`, `text-ink/30` |
| Raised card or panel, soft hover | `bg-ink/5` |
| Hover on rows and icon buttons | `bg-ink/8` |
| Pressed, active segment | `bg-ink/10` |
| Selected row or tab | `bg-selection` (a softer ladder in light mode) |
| Control, card and popover border | `border-ink/10`; inputs `border-ink/12` → `/30` on focus |
| Structural dividers only | `border-stroke` (ink 7%) |
| Signals | `text-accent`, `text-success`, `text-danger`, `text-warning`, `text-link` |

Board stages are signals too: waiting stages in low ink, in progress `warning`, review
`accent`, blocked `danger`, done `success` — always drawn as a shape (`StatusIcon`) as well.

The primary button is an ink inversion (white on dark, ink on light) by default. Settings →
Appearance → Accent is the one colour choice: picking a colour there sets the signals (selection,
links, focus) and the primary button's fill together; Automatic keeps blue signals and ink buttons.
The legacy shadcn names (`bg-card`, `text-muted-foreground`, `border-border`…) are mapped onto
this model for older markup; new console code uses the ink utilities.

### Type scale

System font stacks only; no letter-spacing except the uppercase `Caption`. Phones get the larger
scale (inputs stay ≥ 16px so iOS never zooms); from `md:` the desktop scale matches a dense tool.

| Utility | Phone | ≥ md | Use |
|---|---|---|---|
| `text-ui-caption` | 11px | 10px | uppercase group captions |
| `text-ui-xs` | 12px | 11px | metadata, counts, chips, timestamps |
| `text-ui-sm` | 13px | 12px | controls, buttons, descriptions, labels |
| `text-ui` | 15px | 13px | row titles, nav items, card titles |
| `text-ui-input` | 16px | 12px | every input, select and textarea |
| `text-ui-lg` | 16px | 14px | emphasised single values |
| `text-title` | 20px | 20px | the one view title |

Icons are Hugeicons at a 1.5 stroke, `text-ink/55` beside nav labels.

Weights: `font-medium` for titles, active labels and buttons; `font-semibold` for view titles and
captions. Mono for ids, branches, paths and shortcuts.

### Size, density, radius

`h-row` and `h-control` are 28px on desktop (40px on narrow screens), `h-field` 36px (44px);
on any coarse pointer all three stay ≥ 44px. Settings → Appearance → Density
(`data-density="compact | comfortable | spacious"` on `<html>`) scales them through
`--kit-density` (0.88 · 1 · 1.12). Radius by nesting: chips `rounded-sm` (4px), controls `rounded-md`
(6px, the default), cards `rounded-lg` (8px), floating surfaces `rounded-xl` (12px).

**Every corner follows the corner style** (Settings → Appearance → Corners, `data-corners` on
`<html>`), roundest first: **pill** rounds every control — icon tiles and the composer's add,
tools, model chip, mic and send become circles and capsules — and stretches every corner a
quarter; **round** is the design (pill buttons and chips, 8px tiles); **soft** shrinks every corner
a quarter and turns pills and tiles into 6px rounded rectangles; **square** draws no corners at all,
like a terminal. Corners come only from the kit scale — `rounded-kit-2xs`
(2px), `-xs` (4), `-sm` (6), `rounded-kit` (8), `-md` (10), `-lg` (12), `-xl` (14), `-2xl` (16) —
or, in CSS, `var(--radius-kit*)`; the older `--radius-*` names scale too. Buttons, chips, pill
fields, switches, dialog actions and round icon buttons use `rounded-pill` (`--kit-radius-pill`);
icon tiles, the composer's toolbar and dock chips, toolbar and filter chips and select triggers use
`rounded-tile` (`--kit-radius-tile`, 8px in round). Both follow the style; a control never uses
the card scale (`rounded-kit*`) for its own corner, or it would not. Every other one-line control — fields and search
boxes, segmented switches, tabs, menu items, nav, list and tree rows, attachment chips, small
buttons and the icon squares beside rows — uses `rounded-control-*`: the kit size in round, soft
and square, a capsule (or circle) in pill. Cards, panels, lanes and anything taller than a line keep
`rounded-kit-*`; a text area stays a box. `kit-guard.test.ts` fails the build on a one-line
control with a card corner. `rounded-full` is only for circles that are shapes — avatars, status dots, radio marks,
swatches, progress and slider tracks — and stays round. No fixed pixel corners; 0 is no corner. `kit-guard.test.ts` fails the
build on a fixed corner in the kit or the stylesheets.

### Surfaces

Four levels and **no shadows anywhere**, floating layers included: the backdrop (`bg-backdrop`), which the desktop
sidebar sits on; the canvas, the screen itself, drawn on desktop as one panel inset 8px from the
backdrop (`rounded-xl`, `border-ink/8`) and edge to edge on phones; the phone navigation layer
(`glass`: canvas at 85%, blurred); raised cards (`bg-ink/5 border-ink/10 rounded-lg`, flat); floating layers
(sheets, menus, dialogs: solid canvas and a hairline ring). Regions are separated by 1px `stroke`
lines, never gaps or shadows. The kit's shadow utilities (`shadow-float`, `shadow-raise`,
`shadow-lift`, `shadow-knob`, `shadow-page`, `shadow-pane`) keep only their hairline: every
shadow they once cast is scaled by `--kit-shadow-strength`, which is 0. Do not add a shadow.

### Depth and material

Depth is an Appearance choice, **off by default**, even where a Figma frame draws it. When on it
is light, never shadow: a white 1px top edge (6% white in dark) where Figma's `Depth/Card` also
draws an ambient shadow, which Grid leaves out. Settings → Appearance → Material → Depth sets
`data-depth="on"` on the root (saved per device, applied before the first paint). People opt in;
nothing turns it on for them. Off, the
console is the flat look above. On, depth comes from light only. Every rule
below is a `--kit-*` variable that is flat by default and switched in `:root[data-depth="on"]`
in `kit.css`; what a variable cannot switch uses the `depth:` variant (`depth:active:…`). New
depth detailing goes behind the same switch.

- **Lit edges.** Anything raised (cards, outlined controls, the composer, menus, knobs) carries a
  1px inner highlight along its top edge (`--kit-highlight`: strong on light, 6% white on dark).
  It is a line of light, not a shadow, so in-flow cards stay flat.
- **The canvas breathes.** The screen's panel has a faint light at its top (`surface-canvas`), so a
  dark canvas is not a flat void.
- **Pressable primaries.** Ink and accent buttons get `surface-primary`: light on the top edge, the
  fill deepening downward, a 1px nudge down when pressed.
- **Selection is lifted.** The selected sidebar row is a raised pill on the sunken frame
  (`bg-surface` and its hairline), not only a fill.
- **Fading hairlines.** A horizontal `Divider` fades out at its ends (`hairline-fade`).

Keep it small: one highlight, no shadows, no coloured glows beyond the composer's. Those are part
of the composer's design and show whatever the depth setting: it glows in the accent while
focused (`shadow-focus`), and while its agent works it lights up (`ComposerLoader`, ported from
BoardUI's Composer Loader): an iridescent band travels its rim at constant speed, led by a crisp
line with a soft bloom inside, fading in and out with the work. It takes the card's corner, so it
follows the corner style. A working turn's header is the `ThinkingLoader` (a 3×3
dot ripple and what the agent is doing now, in a moving gradient). Every other control keeps the
keyboard-only `focus-ring`.

**An agent's work is a quiet log, not cards** (after T3 Code's work log). Each call is a 24px
line — a muted 16px icon, what it did in secondary ink ("Edited app.ts", "Ran bun test"), its
changed lines, a chevron when it opens — and a run of calls folds into one sentence ("Read 3
files and ran 2 commands") that opens to its lines. The call under way shines
(`kit-live-shine`); a failed one fades its icon to red and ends with a cross. Thoughts,
subagents (a bot, the task, "Done · 31s") and background commands are lines of the same log
(`kit/work-log.tsx`). Beside the thread, the **minimap** (`TimelineMinimap`) is a ladder of 24px
strips in the left gutter, one per message you sent, inked while on screen: pointing at it lifts
the strip under the pointer with a fisheye and previews the message and its reply; clicking
jumps there. It stays shown where the gutter is 48px or wider, and hides on touch.

**The model picker is a list, not cards** (`ModelPicker`, shown on `/design`). The agent, while it
can still change, is a row of named chips across the top (logo and name; a warning dot when it
needs signing in). Under it the search is a line of its own over a hairline, not a box. Each model
is one `h-row` line: a star slot at the start (a favourite's star stays, others show on hover), the
name in full ink, any note in secondary ink, and on the right what tells models apart — a success
`Badge` when it is free, its context size in faint tabular figures — and the accent check on the
chosen one, which is also filled with `bg-selection`. A long list groups models under their
providers' names ("GitHub Copilot", never the id) with a count, pinned while it scrolls. The
reasoning effort sits along the bottom over a hairline.

**A thread's details are one card** (after T3 Code's thread details card, `ThreadDetailsCard`):
small labelled sections — Agent, Workspace, Changes, Usage, Related — divided by hairlines, each a
few quiet 32px rows (an icon, what it is, its value on the right) that fill only under the
pointer. It sits beside the thread from `xl` when the thread is not split; otherwise the header's
details button opens it as a popover, a bottom sheet on phones. Sections with nothing to say are
left out.

**A finished turn folds its work away** (after T3 Code's turn fold, `TurnFold`): one quiet line
over a hairline — "Worked for 1m 12s", what it did, a chevron, when it ended — opens to the calls,
thoughts and subagents behind the reply. What stays open is the reply and what the person must
see: visuals, plans, changed files, notices, steers, dividers, and the approvals and questions they
answered. A live turn stays open. An agent's own HTML page is drawn bare at its height with "Open
full screen" in its corner under the pointer; when the thread is scrolled up, a "Scroll to end"
pill is centred over its end.

**A task opens as a record, not a form** (`DetailColumns`): a wide panel over the board with the
title across the top, then what it is about and the agent work on it (the threads started from it,
each with its agent, and whether it is working, waiting on you or when it last moved) beside a
properties card — status, the assignee picked from the people and agents Grid knows, the branch,
and its key and dates. On phones the properties come right after the title. Its footer starts an
agent on it: a chat opens with the task and the agent picked, and a task nobody has goes to that
agent and moves to In progress.

### Motion

`duration-fast` 120ms (feedback), `duration-base` 160ms (disclosure, reorder), `duration-slow`
260ms (sheets and drawers, with `ease-sheet`); `ease-out-grid` otherwise. Reduced motion collapses
all three. Nothing moves on hover except colour; no bounces, no staggered entrances.

### Interaction

**Standalone icons sit on a tile.** Every icon-only button (`IconButton`, `iconButton()`, the
composer's add, tools and mic, a menu's icon trigger, a dialog's close) has a soft filled square
behind it (`icon-tile`) that deepens on hover and while open. A standalone icon is never drawn as
an empty outline or ring: it gets a fill (`variant="secondary"` is a solid `fill-strong` button for
header actions), and the selected rail item is a fill, not a ring. Icons beside a label (the sidebar's New chat,
Inbox, Board…) are part of that row and have no tile. `variant="bare"` drops the tile only for an icon inside
something that is already a control (a chip). **The button sets its icon's size**, whatever the
icon asks for: 16px in `sm`/`md` buttons, 14px in `xs`, one step larger on touch (`ICON_SIZE`).
Tiles share one corner (`rounded-tile`, 8px in round, a circle in pill) and, beside chips or other controls, their height.
The composer's toolbar is one size (after T3 Code's composer): its add, tools, model chip, mic,
send and stop are all 32px on desktop (40px on touch). Add sits on the left; the model and the mic
sit on the right beside send. The tools are quiet — muted words and icons, filled only while
hovered or open — so the one solid thing is send, a round ink button (`rounded-pill`, the accent
when one is chosen) that lifts a little under the pointer. What waits on the composer is attached
to it (`ComposerBanners`): a strip inset from its sides whose bottom tucks under the card, holding
the agent's approvals, questions and guests' requests (as drawers), a limit wait (a warning
row), the goal, the subagents at work and the queue, one row each. Under the card, a quiet shelf (`DOCK_CHIP`: text until hovered) holds the branch,
role, mode and the context and usage meter, so the toolbar stays short. A tile is never more than
32px: it is drawn centred in its button, so
a 44px touch target keeps its full tap area while the tile stays light and clear of the screen
edge. Empty states use the small button (`size="sm"`); the screen's header keeps the
primary action.

**Small touches every screen gets for free:**

- Icon buttons name themselves on hover (pointers only) in one app-wide tooltip that stays on
  screen (`TooltipLayer`); pass `shortcut` to show the key ("C", "Mod K" for ⌘/Ctrl).
- A pane header keeps its divider while its content scrolls under it (`data-scrolled`); it casts
  no shade.
- A sideways scroller fades out at whichever end has more (`edge-fade` + `attachEdgeFade`).
- Times like "2m" and "in 13 h" stay current: the time helpers read the shared clock (`lib/clock`).
- Switching theme, accent or depth cross-fades the screen; sliders stay instant; reduced motion
  switches without it.
- Choices land with a tiny vibration on phones (`tap()` in switches, segments, option cards,
  swatches and sheets swiped away).
- Toasts carry an icon for their kind (done, failed, info) and swipe away on touch.
- Loading placeholders shimmer (`kit-shimmer`); loading bars run a short bar along their line.
- Shortcuts show as key caps for this device (`shortcutKeys`: "Mod ," is ⌘ , or Ctrl ,) in menus
  and tooltips; a screen still loading shows the bar across the top (`TopLoadingBar`).

**Touch and the installed app.** Row actions (⋯) are hidden on touch, but the container that
holds them stays mounted (`pointer-coarse:pointer-events-none`, never `hidden`): a long press opens
the same menu, and a menu inside a `display: none` parent never shows. On touch the app's chrome is
not selectable, so a long press is the menu, not a text selection; replies, code, the editor, the
terminal and fields stay selectable. The browser never zooms the app (the viewport, `touch-action`,
and Safari's gesture events); Appearance's interface scale is the way to make it bigger. The
installed app offers home-screen shortcuts and shows the Inbox's unread count on its icon.

Focus is keyboard-only (`focus-ring`: a 2px accent outline). Secondary row actions may appear on
hover on pointer devices but are always visible on touch. Empty states are one short sentence;
errors are an inline strip with the concrete reason and a retry.

## Kit (the console rebuild)

The console is built on its design system in `apps/console/src/kit`,
taken closely from the reference designs: light, calm and spacious, with hierarchy from text
colour rather than size. Tokens live in `@grid/tokens/kit.css`, on top of the same hue,
saturation and lightness inputs as above. `/design` shows every piece in every state, with an app
preview composed only of kit parts. Every screen is built from the kit; the old `@/ui` primitives
are gone.

- **Font:** SF Pro (the system face on Apple devices; Inter, self-hosted, elsewhere), tracked
  -0.15px, regular and medium only. The Figma scale on phone and desktop alike: caption 12/16,
  body 13/20 (the base), body-lg 14/20, heading 14/20, headline and display 24/32; fields are 16
  on phones so iOS never zooms.
- **Kit roles at the defaults** (light / dark): `fg-muted` #5d5d5d / #a3a3a3, `fg-subtle`
  #9e9e9e / #7f7f7f, `line` #f2f2f2 / #303030, `line-strong` #e3e3e3 / #3d3d3d, `fill`
  #fafafa / #1b1b1b, `fill-strong` #f5f5f5, `selection` #ebebeb / #292929, raised surface
  #ffffff / #212121 — each still ink over transparent, so tint and dark lightness follow.
- **Buttons** are pills (the Figma Button, Shape: Pill); primary is ink, accent is blue. Icon
  buttons keep the 8px tile corner (`rounded-tile`), which turns round when corners are pill.
- **Text:** `text-fg` strong, `text-fg-muted` default, `text-fg-subtle` metadata and section
  labels, `text-fg-faint` placeholders only.
- **Surfaces:** `bg-surface` content, `bg-surface-sunken` the frame and sidebar,
  `bg-surface-raised` menus and dialogs; `line` / `line-strong` hairlines; `fill` hover,
  `fill-strong` selected.
- **Shape:** rows 30px and controls 32px on desktop (44px on touch); radius 6 chips, 8 controls,
  12 cards, 14 floating surfaces, 18 the composer; floating layers and the composer are
  outlined by a hairline (`shadow-float`, `shadow-raise`), never shadowed.
- **Layout:** the sidebar sits on the sunken frame and the screen sits flush beside it with a
  hairline; open things are tabs along the top. Phones get a top bar and a drawer; every menu
  and dialog is a bottom sheet there.

### Building with the kit

Every visual decision lives in one place, so a tweak is made once:

1. **Tokens** (`kit.css`) hold the values. Four knobs move the whole system live — the corner
   style (`data-corners`, setting `--kit-radius-scale`, `--kit-radius-pill` and
   `--kit-radius-tile`), density
   (`--kit-density`), line strength (`--kit-line-scale`) and the hue/saturation/lightness inputs —
   stored per device with the rest of Appearance and exposed on `/design` under Tweak.
2. **Kit components** turn tokens into recipes, each defined with the `variants()` helper
   (`base` + axes like `size`, `tone`, `variant` + defaults). A new size or tone is one entry.
   Repeated recipes are named utilities: `surface-card`, `surface-well`, `surface-field`,
   `surface-outline`, `surface-primary`, `surface-canvas`, `hairline-fade`, `ring-line`,
   `ring-line-strong`, `shadow-raise`, `shadow-lift`, `shadow-float`, `shadow-focus`,
   `shadow-knob`, `shadow-page`.
3. **Screens compose.** Layout with `Stack`, `Row`, `Grid`, `Page`, `PageHeader`, `Section`,
   `Spacer`, `Divider`; text with `Text` and `Heading`; icons with a `size`. A kit component's
   `class` prop is for layout only (width, flex, grid placement, margin); content goes through
   slots (`icon`, `trailing`, `actions`, `footer`…).

`src/styles/kit-guard.test.ts` enforces this on every screen (each `.tsx` file outside
`src/kit`, tests aside): no `style` attributes, no bracketed one-off values, no hex colours, no
radii or shadows of their own, no raw palette colours, no weights beyond regular and medium, and
no imports from the removed `@/ui`. When something a screen needs is missing, add it to the kit
(and to `/design`) rather than styling it in place.

## Typography

- Use the app's configured sans font for product UI.
- Reserve large display text for true first-viewport marketing or documentation hero sections.
- Use smaller, tighter headings inside dashboards, cards, sidebars, tables, and forms.
- Keep letter spacing at `0` unless a specific brand treatment requires otherwise.

## Components

The repo has a shared web primitive package at `packages/ui` and app-local primitives in
`apps/web/src/components/ui`.

Current rule:

- Use `@grid/ui` for stable shared primitives such as `Button`, `Card`, `Badge`, form fields,
  `Separator`, `Skeleton`, and `Textarea`.
- Keep complex or app-specific composed components inside each app or feature module.
- Promote a component to `packages/ui` only after it is reusable and free of route/auth/data
  coupling.
- Add examples for loading, empty, error, disabled, hover, focus-visible, and selected states.

## AI UI Generation Rules

Before implementing UI, an agent should:

1. Read this `DESIGN.md`.
2. Read the target app's README and existing components.
3. Identify reusable components and tokens.
4. Ask for missing product context if the screen purpose is unclear.
5. Propose an implementation plan before editing.

After implementing UI, an agent should:

1. Run lint/typecheck/tests for the touched app.
2. Capture or inspect rendering at desktop and phone widths where possible.
3. Check long text, empty data, error states, and keyboard focus.
4. List any intentional differences from the design reference.

## Prompt Template

```txt
Use DESIGN.md and the existing app components as the source of truth.

Design/implement [screen/component].

Audience:
[who uses it]

Primary task:
[what the user must complete]

Domain constraints:
[data density, privacy, accessibility, workflow, device context]

Required states:
loading, empty, error, validation, hover, focus-visible, selected, disabled, saving, success

Quality bar:
No generic SaaS layout. No decorative blobs. No nested cards. Use shared tokens, stable spacing,
accessible contrast, responsive behavior, and existing component conventions.

Before coding, return:
1. Components to reuse.
2. New components needed.
3. Token changes if any.
4. Tests or visual checks to run.
```

### The desktop workspace

On a laptop, one named left navigation column owns the workspace, everyday destinations, pinned
tools and access to the same real project/thread tree. When a tool offers a local list (Board
filters, files, notes, review requests, or Settings), switch that list and Projects without
navigating away from the open record. The center is the active work. A split, preview, or review
detail belongs to that work, not an empty third column. Not every screen needs a sidebar inside
its sidebar. Collapsing the left column deliberately gives width back to the work. A narrow
window uses the existing phone navigation without erasing links, drafts or filters.

[Current official product review frame](https://images.ctfassets.net/kftzwdyauwt9/6aDoiGOrFUDvDbUWh8puS8/6965642ac1d08ce92693f65b52ebb845/LP_2.png)
is evidence for keeping review attached to work; [Learn’s sidebar](https://learn.chatgpt.com/images/codex/app/codex-app-basic-dark.webp)
and [work-location chooser](https://learn.chatgpt.com/images/codex/app/modes-dark.webp) illustrate
navigation and environment context. They are undated, one shows an earlier model, and none
establishes a particular December release. Grid uses its own names, permissions, shortcuts and brand.

Linear’s [Workbench announcement](https://linear.app/changelog/2026-12-17-orbit-launches)
illustrates separating work requiring attention from supporting context. In Grid, Today keeps
the actionable inbox and active Board records ahead of schedule/history; each item opens the
existing record, not a duplicate. Search identifies which data source is still loading or
unavailable and keeps results from a healthy source usable. The service origin remains visible
through the public sign-in and setup steps. These are patterns, not a second visual theme.

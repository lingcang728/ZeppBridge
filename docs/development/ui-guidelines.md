# ZeppBridge UI design and interaction constraints

ZeppBridge is a bridge to the user's wearable health data, not a bloated
analytics app.

[简体中文](ui-guidelines.zh-CN.md)

The visual system is **cool grey with olive green**. Dark is the reference
scheme: brand colour `--brand: #7DA33E`, interface base `#0C0E11` (surfaces
`#16191E`). The light scheme keeps the same roles on a warm-white base
(`--brand: #2F6B4F`, base `#EAEDE5`). No ubiquitous purple, no high-saturation
neon. Category colours (heart-rate red, pace blue, sleep violet, activity cyan
and so on) mark data categories only; they are never decoration.

There are **two interface schemes — dark and light — plus a follow-the-system
mode**. See "Dual theme" below.

## Core principles

- **Sync is trustworthy**: the cloud fetch time, the sync status and the device's
  time-series sample times must be expressed as clearly separate things.
- **Truth first**: missing values render as "not provided" / `—` or an explicit
  empty state. Never fake data, zeros or simulated curves. With no samples,
  show empty-state copy (for example "after syncing, real 24-hour heart-rate
  movement appears here") rather than a placeholder curve.
- **No medical conclusions**: the app collects, stores, redacts and exports;
  insights and the weekly report state facts and evidence, and medical or
  training interpretation is left to the AI tool the user chooses.
- **Privacy floor**:
  - exporting to an AI applies irreversible redaction by default
    (`redact_ai_export` strips device_id, MAC, IMEI, precise GPS and similar,
    and writes a `redactions` list back into the JSON); a precise track is
    injected only when the user explicitly ticks `include_precise_route`;
  - a package over 2 MiB (`AI_HANDOFF_INLINE_LIMIT_BYTES`) is written to
    `zeppbridge-ai-handoff.json` on the desktop, and the clipboard gets only the
    drag-in instructions;
  - GPS tracks are drawn locally with inline SVG by default
    (`lib/workoutRoute.ts` + `WorkoutRouteCard.vue`), with no outside requests.
    The online map (OpenStreetMap tiles, `WorkoutRouteMap.vue`) is an optional
    layer: Leaflet and tiles load only after the user switches the route card to
    "Map" and agrees, and it falls back to the local drawing on failure. The tile
    source lives only in `lib/mapTiles.ts`; the CSP allows just that one host.
- **Progressive disclosure**: everyday use shows core metrics and quick export;
  interface scale lives in the "Display and language" settings card; the data
  folder, data health and maintenance live in "Advanced and
  maintenance".

## Design tokens

**The single source of truth is `src/styles/tokens.css`**: `:root` holds the
dark values and `html[data-theme="light"]` overrides the same set. Do not
hardcode synonymous colour values in pages (the gradient backgrounds on hero
and panel are a deliberate local exception).

| Purpose | Token |
| --- | --- |
| Layer backgrounds | `--bg` `#0C0E11` / `--sidebar` `#08090C` / `--canvas` `#0D0F12` / `--surface` `#16191E` / `--surface-raised` `#1D2128` / `--surface-hover` `#262B33` |
| Text | `--ink` `#F2F4EE` / `--muted` `#B4BBC3` / `--subtle` `#949CA5` / `--faint` aliases `--subtle` |
| Strokes | `--line` / `--line-strong` for quiet structure; `--line-control` for interactive boundaries |
| Type scale | `--fs-2xs` 13px / `--fs-xs` 14.5px / `--fs-sm` 15.5px / `--fs-md` 16.5px / `--fs-lg` 17.5px / `--fs-xl` 18.5px / `--fs-2xl` 20px / `--fs-3xl` 22px |
| Brand and actions | `--brand` `#7DA33E` = `--accent`, plus `--accent-hover` `#93B952`, `--accent-soft`, `--accent-ink` `#12170A`, `--action-green` |
| Category colours | `--heart` `#F0616A`, `--pace` / `--cadence` `#4AA8E8`, `--calories` `#F5860B`, `--altitude` `#F5C33B`, `--activity` `#2BB3C0`, `--training` / `--readiness` `#A3CC5C` (light `#4E8A2E`, same family as the brand lime), each with a translucent `*-wash` |
| Sleep stages | `--sleep-deep` `#3F4FB8` / `--sleep-light` `#7C9CF5` / `--sleep-rem` `#2EC4B6` / `--sleep-awake` `#E8833A` |
| Status | `--danger` `#F0616A`, `--warning` `#F5C33B`, `--focus` neutral `rgba(226,234,242,.55)` (never brand green) |
| Route pace spectrum | `--route-neutral` / `-mint` / `-cyan` / `-amber` / `-coral` |
| Spacing / radius | `--space-1…8`, `--radius-sm` 10px / `-md` 14px / `-lg` 18px |

The four bands annotated under the 24-hour heart-rate line on Overview use
**absolute thresholds**, purely as a rough reading scale rather than
personalised zones: rest 0–99 / fat burn 100–139 / aerobic 140–169 / anaerobic
170+ (`HR_ZONES` in `Overview.vue`).

Personalised heart-rate zones are a different matter, living in the selector on
`/training`: three algorithms (max HR / heart-rate reserve / lactate threshold)
and five measured bases, **with no default preset**, each basis labelled with its
source and measurement date. Estimating with formulas such as 220 − age is
forbidden. The provenance of the algorithms and percentages is in the
[architecture summary](../reference/architecture.md).

### Dual theme: dark, light and system

- ZeppBridge v3 ships **dark, light and follow-the-system schemes**. The user's
  choice is persisted in `localStorage` under `zeppbridge-theme`
  (`light` / `dark` / `system`); `src/composables/useTheme.ts` resolves the
  effective scheme and `initializeTheme()` runs in `main.ts` before first
  render, so no opposite-scheme flash.
- The resolved scheme lives on `<html data-theme="light|dark">`
  (`data-theme-preference` keeps the raw choice for debugging) and
  `color-scheme` follows it, so scrollbars and native controls repaint. The
  `theme-color` meta is updated with the scheme.
- **Components consume tokens and never branch on the scheme.** When a
  hardcoded dark value genuinely cannot become a token (rare), add a narrowly
  scoped `html[data-theme="light"] …` override in the patch table at the bottom
  of `tokens.css` — that table is transitional and should shrink to empty.
- Category colours keep their hue across schemes and only shift lightness /
  saturation (light-mode heart red `#C93F49`, brand `#2F6B4F`…). A token keeps
  the same role in both schemes; semantics do not drift.
### Material: restrained glass

- The whole app has **one card material**: a two-stop gradient, a top-edge
  highlight (`inset 0 1px 0`) and two soft shadows. Tokens are the `--mat-*`
  set in `tokens.css` (`--mat-card`, `--mat-line`, `--mat-rim`,
  `--mat-shadow`, raised `--mat-raised*`, inset `--mat-inset*`, floating
  `--mat-glass*`), defined for both schemes. Primitives live in
  `src/styles/material.css`: `.surface-card` / `.mat-card`, `.button`
  variants (sink 1px when pressed), `.mat-inset`, `.mat-field`,
  `.chip`, `.glass`. Switches are one component, `components/GlassSwitch.vue` (Liquid Glass: a white knob at rest that lifts into a refracting lens on press and can be dragged).
- **Real frosted glass (`backdrop-filter`) is only for floating layers**: the
  top bar, the navigation capsule, dropdowns, the date picker and dialogs.
  Ordinary cards are not blurred.
- A category colour only leaves a faint corner glow on a card (about 5% via
  `color-mix`, `--entry-tone` / `--card-tone`); **never hardcode a card
  background**. A card's glyph and its curve share one category colour
  (body = heart red, training = lime, sleep = indigo, activity = cyan).
- Motion uses `--dur-*` / `--ease-*` and honours `prefers-reduced-motion`.
- The capsule control (`SegmentTrack.vue`) draws its labels twice: plain ink
  underneath and "selected" ink on top, clipped to the thumb. The thumb
  position is two registered CSS lengths (`--thumb-l` / `--thumb-w`,
  `@property` in `material.css`) transitioned on the track, so the thumb, the
  top ink's clip and a mask that **hides the plain label under the thumb** move
  in lockstep. (A translucent glass thumb used to show the regular-weight label
  under the bold one — every Latin label ghosted after switching to German.)
  Keyboard focus brightens the thumb (no ring), arrow / Home / End keys work,
  and pressing / dragging lifts the thumb into a glass lens whose size follows
  the item under it (`lib/segmentGlass.ts`). Dragging past either end
  stretches the whole capsule like a rubber band (capped, never out of
  bounds); a hard flick deforms it toward the flick and springs back.
  At rest the thumb is an exact-size plate — nothing is scaled, so its ends
  stay perfectly round.
- **Secondary actions are `.pill-button`** ("Add event", "See all", "Manage",
  "Show 6 more"): the same raised capsule as a selected segment, icon in the
  brand colour; `.pill-button.quiet` has no fill. No bare text links, no
  outlined rectangles.
- **Grids of facts are raised tiles, not flat outlined boxes**: weekly report
  items, the capability board, the coverage ledger and the settings "fact"
  tiles (`settings-base.css` `.s-tile`) are lighter slabs with a rim and a
  soft shadow; an absent item sinks into the groove instead (`.is-sunken`).
- The landing page keeps its own locally scoped dark palette
  (`.landing-page { --site-* }`) — it is brand artwork outside the app shell,
  not a third theme.

### Depth, capsules and motion

- **Radii are generous**: `--radius-sm/md/lg/xl` = 12 / 20 / 26 / 34 px. Cards
  read as slabs with thickness: `--mat-rim` is a top highlight *and* a bottom
  dark line, `--mat-shadow` has a third, far shadow. The canvas carries a fixed,
  faint ambient light (`--ambient`, painted by `.app-body::before`) so frosted
  glass has something to refract; floating glass (`--glass-rim`) has a
  specular top edge and a return light at the bottom.
- **No hard edges on stages**: carousels and wheels fade into the background
  with a horizontal `mask-image` instead of ending at a border.
- **Choices are capsules, not dropdowns — and there is one look.** A groove
  (`--cap-track`) holding a raised capsule (`--cap-thumb`) with the
  selected label in `--cap-ink`; floating on glass (nav, top bar) the capsule
  is a brighter pane of glass (`--cap-glass-thumb`). Two to five options →
  the draggable `SegmentTrack` (also icon-only, e.g. the moon / sun theme).
  Longer lists (language, workout type, AI provider) → `CapsuleWheel.vue`:
  options on a cylinder by their own widths, the selection always centred
  under the lens, neighbours turning away like a conveyor round a corner;
  `loop` wraps first and last so the wheel is never half empty; `lens-icon`
  pins an icon inside the lens (the globe next to the language). Drag with a
  critically damped snap, wheel, arrows, click a neighbour; the value is
  committed only when the wheel settles. `SelectMenu` is gone.
- **Theme is two icon cells, moon and sun**, in the top bar and in Display
  settings alike. It follows the system by default; picking the cell that
  matches the system goes back to following it (`useTheme.pickTheme`). The
  new theme **spreads from the icon that was pressed**: a View Transition
  with a feathered radial mask on the new snapshot (`html[data-theme-morph]`
  in `material.css`), never a hard full-screen cut.
- **Width changes animate.** When a capsule's text changes (sync pill
  "Today 10:30" → "Data ready · hand to AI", the undo pill), `useWidthMorph`
  tweens the width instead of jumping.
- **Page transitions never pass through a blank frame**: old and new page are
  on stage together (no `out-in`). `lib/navigation.ts#pageMotion` picks the
  direction — `forward` focuses into a detail page, `back` backs out. The leaving
  page is pinned at its scroll position so it does not jump to the top.
- **Switching tabs is a plain fade, one page out then the next in**
  (`composables/useTabFade.ts`, layer picking in `lib/motion/tabFade.ts`): this covers
  Overview / Send to AI / Settings and clicking a top tab from any sub-page. The old
  page fades out, then the new page fades in; nothing moves or scales. Don't split
  pages into blocks for a ripple: a per-block `translate` animation overrides the
  blocks' own CSS `translate`, and fill animations left on cached pages blank them.
  Pages fade layer by layer (the
  page root's direct children), never the root itself, so glass inside keeps sampling;
  a full-screen fixed layer (the sheet) is faded one level deeper so its blur does not
  drop out. Every fill animation is cancelled when done. Completion follows the
  animations themselves (explicit `done`), never Vue's wall-clock timeout — that
  timeout used to remove the old page while the frame-steady hold had paused it,
  leaving a blank screen when switching from a scrolled page.
- **Sheets on Send to AI** (saved tasks, pre-send check, round trips) use the same
  window morph as dialogs (`lib/motion/sheet.ts` → `dialogWindowFrames`): the first
  frame is the pill itself (a copy fades out while the real one hides), content
  stays 1:1, and closing lands back on the pill.
- **Card → detail page works like the settings deck** (`composables/usePageMorph.ts`):
  the new page itself is cropped out of the card (`translate` + a
  fixed-radius `clip-path`); the whole screen scales with the window, pinned to
  its top-left corner, so both sides stay visible all the way, and the card copy
  always fits inside the window whole; a copy of the card hands over
  to the page content as soon as the window starts to grow (`OPEN_AT` in
  `lib/motion/pageFlight.ts`), and the
  page it came from blurs behind a veil. The backing surface and the card copy are children
  of the page, so one clip animation carries all three. Card and page contents
  take turns with only a short overlap (no double exposure). Going back is the
  exact reverse and the last frame is the real card. **It reacts at once and
  flies when the content is ready**: the new page
  mounts light (charts as empty shells) and the veil starts blurring on that
  frame; the window waits on the card while charts mount one per frame and the
  frame pace recovers (both capped, `composables/pageMorph/expand.ts`), then
  grows with the real, fully drawn page inside — nothing is redrawn after
  landing. Page chunks and first-screen data are still fetched on hover, press
  and idle (`lib/motion/prefetch.ts`, `lib/pageQueries.ts`, `lib/readCache.ts`)
  and are not waited for. Don't "fly at once and mount charts after landing": an empty plate grows,
  then the charts fade in again on every open. Re-opening the same card while it is
  still collapsing continues from the live window. Small tiles that link
  with `?focus=<metric>` (pinned metrics, the week digest) open a page
  that is already scrolled to that trend card, which gets a brief ring
  (`lib/motion/focusTarget.ts`). Going back from a scrolled page shrinks the
  part you are looking at, so it keeps the same pace. Timing lives in
  `lib/motion/pageFlight.ts` (`PAGE_WINDOW_MS` = 600 ms × `PACE`,
  `cubic-bezier(.3, .1, .15, 1)`: a soft start and a long settle); once it
  has taken off, `lib/motion/budget.ts` holds back late chart mounts and
  skeleton-to-content swaps.
- **Floating top bar** (after iPadOS / macOS 26): the bar sits about
  12 px below the window edge with inset sides; content scrolls under it and a
  fading "scroll edge" mask sits below it. Each control stays its own piece of
  glass, never merged; refraction is only a thin outer ring
  (`lib/glassLens.ts`), the middle is plain blur. A one-off notice that belongs
  to a control (the "cloud has nothing newer yet" tip under the sync pill)
  hangs below the action group as its own glass and never covers page
  controls (`elementFromPoint` check).
- **`.ready-glow`** (rotating brand-gradient ring + breathing outer light) is
  reserved for one moment: "your data is ready — go hand it to the AI". Never
  two glowing things on one screen. Glass controls are stacking contexts, so
  the ring is masked to the edge and the light is an outer `box-shadow`;
  neither may tint the inside of the capsule.

### Motion: one primitive, eight rules

Every "walk somewhere" transition — the settings deck, card ↔ detail page,
dialogs, the letter envelope — is a flight from `lib/motion/flight.ts`: one group
of WAAPI animations on one timeline, a direction, and a list of what it hid and
what it put on stage. The measuring bench and how to read its numbers are in
[`scripts/motion/README.md`](../../scripts/motion/README.md).

1. **It reacts when you press; waiting hides inside the motion.** Something
   visible changes within a frame or two (the veil starts blurring, the
   stand-in appears). Data and code chunks are never waited for (prefetch on
   hover, in parallel). One exception: the card → page window stays on the card
   until the new page's charts have mounted and frames are steady (capped,
   `composables/pageMorph/expand.ts`) — taking off a little later beats growing
   an empty plate and redrawing charts after landing.
2. **An interruption is a turn.** Pressing again, Esc or Back mid-flight flips
   the same group (`turn()`, `updatePlaybackRate(-rate)`): the way back is the
   way in, and going back takes as long as it had run. No freezing, no
   re-measuring into a new path, no swallowed clicks — ten quick toggles end in
   the state of the last one. When the DOM really changes under a flight
   (card → page, Vue re-inserts both pages), the flight turns on the spot in
   the router guard and the return leg continues from the live pose on the
   mirrored curve (`turnedEase`).
3. **No empty plate mid-way.** The stand-in (card copy, envelope) stays until
   the content has painted; the swap happens at a shared handoff point
   (`HANDOFF_EARLIEST` / `HANDOFF_BACK` / `HANDOFF_SPAN`; card → page content is
   drawn before take-off, so its swap is earlier — `OPEN_AT` in
   `pageFlight.ts`), not at a hard-coded percentage per component. Stand-in and
   content take turns; they are never both half-transparent on top of each
   other. When closing, the body stays on the board until the
   board is almost card-sized.
4. **Whatever is hidden has a stand-in.** Hiding the source and showing its
   stand-in happen in the same frame (`cover()`); a stand-in is never cloned
   from a hidden source (`whileShown()`); whoever hid it restores it when the
   flight lands or is disposed.
5. **One primitive, one timing file.** Durations, curves and handoff points
   live only in `lib/motion/timing.ts`. Flights are exempt from the global
   `settleMotion` hurry (Esc / navigation); deck open / close on the same route
   does not trigger it at all.
6. **Landing is a crossfade, never a swap**: the last moment never freezes
   or jumps. On the way back (page → card, big card → small card, dialog →
   button) the real card lights up underneath the still-shrinking window, then
   the whole window fades; by the landing frame only the real card is left.
   **The crossfade only happens after the shape has landed** (see
   rule 8): crossfading while the window still moves leaves the copy a few
   pixels off the real card, a double image. Returns use `BACK_EASE`; the
   content ↔ copy handoff happens while it is still shrinking, not in a dead
   stop. A dialog closes on
   `turnedEase(OPEN_EASE)` played backwards, which reads as a decelerating
   landing; switching between open and close mid-way maps time by where the
   window is (`closeTimeFor` / `openTimeFor`). Page → card waits for the
   staying page to paint steadily first (capped at 64 ms,
   `pageMorph/collapse.ts`). Page → card is a **container morph**:
   the content scales with the window width as one full screen,
   pinned to its top-left corner; the card copy takes the smaller of the two
   ratios (`replicaPlacement` in `window.ts`), so a window flatter than the
   card never cuts its lower half. Opening works the same way. The transform
   origin is an inline style, never a keyframe property (that would move the
   whole animation to the main thread). The hand-off is sequential, never two
   translucent layers of text: the content fades while a card-coloured layer
   covers it, then the copy appears on that layer (`MORPH_HANDOVER` in
   `pageFlight.ts`). A click during the collapse is never lost: inside the
   shrinking window it reverses the flight, outside it reaches whatever lies
   under the dim layer (`passClicks` in `pageMorph/collapse.ts`). Closing a settings card scrolled far
   down no longer rolls back to the top first (that bounced upward): the
   content fades in place, pinned to the window, while the source card lights
   up in the second half (`FAR_*` in `useDeckMorph.ts`).
7. **No full-page repaint mid-flight**. Morphs run on the
   compositor (transform / clip-path / opacity); any main-thread frame that
   re-layerizes or repaints the page drops a frame. Known traps and the rules
   that now cover them:
   - Finish CSS transitions on both pages before take-off
     (`settleTransitions` in `pageFlight.ts`) so they don't compete.
   - During a morph `html[data-motion]` (`lib/motion/budget.ts`) stops the
     moving page from taking the pointer: content sliding under a still
     pointer would swap hover styles row by row and re-layerize every frame
     (measured 14 ms per frame on the sleep list).
   - **Never write `html[attr] *` descendant rules**: toggling an attribute
     on html restyles the whole tree. Scope rules to the classes that change.
   - The comparison bars' flowing stripes are static now
     (`ComparisonBars.vue`): an always-animating background repaints its layer.
   - When a dialog or the letter sheet starts to grow, the GPU rasterizes the
     whole body in the first frames (about 100–150 ms headless at 4K, same
     for all three journal dialogs, unrelated to the body figure). Measured:
     hiding the body removes it; holding at the origin until frames settle,
     pre-drawing the body at 2 % or 100 % opacity, and `will-change` on it do
     not help — raster follows the clip window as it grows. The stall is
     still there; don't retry those routes. The letter sheet's system-font
     fallback / shaping is now pre-laid out at idle
     (`components/letters/paperWarm.ts`), removing the 90 ms main-thread hit.
8. **Land first, then hand off; re-attached DOM rests at its end state**:
   no flash or double image at the end of a return, and re-attached charts do
   not replay their entrance.
   - **Landing hold**: the return's shape (clip, translate, scale) lands within
     the first part of the timeline, still decelerating to zero; in the hold
     that remains, the real element first lights up underneath the window
     (which covers it exactly), then the window fades. One after the other,
     never both half-transparent (that lets the background through — another
     flash). Page → card uses `PAGE_LAND_AT` (`pageFlight.ts`, the shape's
     `endDelay`); dialogs use `LAND_HOLD` (`dialogFlight.ts`, the shape's
     `delay`, which is the post-landing stretch when played backwards; `hold`
     on `flight.add`). Handoffs that follow the shape map through `onShape()`.
   - **Every re-attached or cloned subtree goes through
     `settleCssAnimations()`** (`lib/motion/settle.ts`): a KeepAlive page
     re-inserted, a dialog panel put back on body to shrink home, a cloneNode
     card copy / ghost card / letter print all replay their CSS entrance
     animations. Finish the finite ones the moment they are attached. Any new
     "put it back / copy it" motion must call it.
   - **Hide the source with `data-source-hold`** (`lib/motion/sourceHold.ts`):
     the real element hides in the same frame its copy appears and lights up
     under the window on the way back; no frame ever shows the same element
     twice. Never share the attribute with the page morph's
     `data-morph-source` (the card's morph id).
   - Acceptance: slow-motion strips from `scripts/motion/strip.py`; no double
     image and no replayed animation in the frames around landing.

### Motion language: settling

The eight rules above cover how things fly. This section covers when something
should move at all and what the move looks like. In one line: **things move only
when something really changed; a move first clears the way, then lands, then
develops; once down, nothing bounces.**

Six laws:

1. **Motion is evidence.** If something moves, something real happened: data
   changed, or the user did something. No decorative count-ups on entry, no
   counting from 0 to the target, no idle loops. The only resident glow is
   still the sync capsule's `.ready-glow`.
2. **One window.** Every "A grows into B" uses the clip window in
   `lib/motion/window.ts` with a constant corner radius. New scenes plug into
   it instead of building another morph.
3. **Three clocks.** Clearing the way (dimming the background, old content
   leaving) finishes first, geometry lands in the middle, developing (content
   and data ink) comes last. They are staggered so only one thing happens at a
   time, and two layers are never half-transparent together. `BODY_IN`,
   `veilIn` and `ChartHold` already work this way.
4. **Time runs right.** Motion that expresses time travels on the X axis: the
   past on the left, now pinned to the right edge (`SwapChart`'s
   `transform-origin: right`). Sleep-stage developing, kintsugi healing and
   adjacent-day paging all go left to right.
5. **Containers never overshoot.** Pages, dialogs, sheets, popovers and cards
   never overshoot. Springs with overshoot are only for thumb-sized physical
   controls: the `SegmentTrack` thumb, the `GlassSwitch` knob, checkmark pops
   and playing cards.
6. **Exits stay plain.** Closing is shorter than opening and uses ease-in-out
   (`CLOSE_MS`, `BACK_EASE`), with no return-trip flourish. The reverse of a
   new effect is a fade or a straight return.

Long durations are not slow responses: there is feedback within one frame of a
press and geometry starts moving within 50 ms. Overall pacing still comes from
`PACE`; do not shorten it to feel "snappier".

**Roles.** Find the role first and use its token. Do not add easing curves.

| Role | Used for | Duration | Curve | Token |
|---|---|---|---|---|
| Press feedback | Press, hover lift | 140 ms | `--ease-out` | `--dur-fast` |
| Clear the way | Dim background, siblings step back, old content fades | 160 ms | `ease-out` | `--clock-yield` / `YIELD_MS` |
| Small landing | Popovers, menus, hints | 300 ms | `--ease-enter` | `--dur-base` |
| Medium landing | Dialogs, sheets | 650 / 624 ms | `OPEN_EASE` | `OPEN_MS`, `SHEET_MS` |
| Large landing | Card ↔ page | 780 ms | `PAGE_WINDOW_EASE` | `PAGE_WINDOW_MS` |
| Going home | Every close and back | 572 ms | `BACK_EASE`, `--ease-leave` | `CLOSE_MS` |
| Develop | Data ink from faint to solid | 680 ms | `--ease-leave` | `--clock-develop` / `DEVELOP_MS`, `DEVELOP_EASE` |
| Data change | Digit-by-digit roll | 460 ms | built into `RollingNumber` | `ROLL_MS` |
| Time slide | Adjacent day / period | 550 ms | `--ease-enter` | `--dur-std` |
| Physical bounce | Allow-listed controls | spring | `--ease-spring` / `SPRINGS` | — |

One rule picks the curve: **an opening the user triggers directly uses a curve
with no ease-in (`OPEN_EASE`, `--ease-enter`); anything the system starts, or
anything going back, uses ease-in-out (`--ease-leave`, `BACK_EASE`).**

**Spatial grammar.**

| Relation | Axis | Treatment | Example |
|---|---|---|---|
| Drill in / out | Z | Window morph | Overview card → detail; button → dialog |
| Adjacent in time | X | Slide in the direction of time | Previous / next day |
| Peer destinations | none | Plain fade | Top-bar destinations |
| Change role in place | none | Cross-fade in the same container, width via `useWidthMorph` | Back ↔ brand; sync capsule states |
| Pop out | short Z | Small window grown from its source | Popovers, menus |

**Less motion is not "nothing".** When `lessMotion()` is true: landing / going
home → the target appears directly (an opacity transition under 120 ms); clear
the way → dim directly; develop → final ink directly; data change → the number
is replaced; time slide → cross-fade; physical bounce → straight to rest. No
state change may be conveyed by motion alone: a changed number has text, a
filled gap has colour, a selection has `aria-pressed`.

**Twelve rules for new motion code:**

1. Animate only `transform` and `opacity`. The one exception is a one-off
   `stroke-dashoffset` on an SVG under 120 px.
2. No per-frame animation of `filter`, `backdrop-filter`, `mask` or
   `box-shadow`.
3. Do not drive animation by rewriting CSS variables on an ancestor every frame
   (variables inherit and restyle the whole subtree; see the header of
   `lib/tilt.ts`).
4. No `html[attr] *` descendant selectors.
5. Never set opacity on an ancestor of glass (it changes the
   `backdrop-filter` sampling boundary); dim with a separate overlay instead.
6. Do not mix individual transform properties (`translate` / `scale`) with
   WAAPI `transform` keyframes on the same element.
7. Anything with `fill: 'forwards'` is cleaned up on both finish and cancel
   (`finished.then(done, done)`).
8. Motion triggered by entering a page runs after `afterMotion()`; heavy chart
   work keeps going through `nextSlot()`, one per frame.
9. Check `lessMotion()` when the motion is triggered, not when mounting.
10. Re-entrant: cancel your own previous animation before starting again and
    start from the current computed value (see `RollingNumber.vue`).
11. Every latent state (faint first, solid once triggered) has a safety timeout
    of at most 2 seconds.
12. No new dependencies, no new easing curves. Need a new duration? Check the
    role table first.

### Hard rules: where things come from, how choices look

These four rules apply to every page. A page that breaks one is a bug, not a
style choice.

1. **Anything a click brings up grows out of what was clicked, and shrinks
   back into it.** Secondary pages, dialogs, popovers, menus, detail panes: a
   page goes through a route and `usePageMorph` (mark the source with
   `data-morph-card`; rows and capsules smaller than 140×56 work too), a
   dialog goes through `ModalDialog` + `lib/motion/dialogFlight.ts`, a card
   table through `lib/motion/cards`. Timing is `lib/motion/timing.ts`. An
   interruption turns the flight around (see "Motion: one primitive, eight
   rules" above) — never jump to "fully open" first, never `reverse()` a
   finished animation. Do not write a second morph engine.
2. **Every switch fades with a blur; nothing hard-cuts.** Toggling a panel,
   swapping tab contents, replacing a skeleton: cross-fade plus a short blur
   on a *static* layer (blur is set once, only opacity / transform animate —
   per-frame `filter` / `mask` keeps the fans spinning). Width changes go
   through `useWidthMorph`. Native `<details>` opens instantly, so a fold that
   users open often needs a transition wrapper.
3. **Two to five options are a glass `SegmentTrack`; longer lists are a
   `CapsuleWheel`; numbers are wheel columns (`WheelColumn`,
   `WheelDatePicker`); an on / off choice is a `GlassSwitch`.** Drag,
   keyboard and click all work; the lens follows the finger (`useGlassLens`,
   `lib/segmentGlass.ts`). All three lift into Liquid Glass under the finger.
4. **No dropdowns, no traditional card-style pickers, no bare checkboxes or
   radio buttons.** The one exception is the workout-type correction on the
   workout detail page (`TypePicker`): there are too many types for a wheel.

Check before merging: **any UI change gets checked in all sixteen interface languages**: no overlap, no text on text, no text showing through, no empty gaps in any language. Run `python scripts/verify/text_overlap.py` (sixteen languages × the main pages; any two visible text runs that overlap fail it — the French metric-card header once did); after touching the workout stage, also run `python scripts/verify/stage_menu.py` (sixteen languages × the "•••" menu with 1–4 cards; overflow, wrapping or overlapping text fails it). A new page or layer that neither list covers gets added first, and the screenshots get looked at language by language. A choice that a picture can say (an arrangement, a ratio) gets an icon, not words. Open and close each new layer at 4× CPU throttle and
DPR 2 in headless Chrome (an unthrottled run hides the long tasks) and step
through the frames — no bright frame, no blank frame, no jump at the start.

### Playing cards and the collection box

A day of one metric is a card. Cards are how the user picks *which days* go to
the AI.

- **Motion kit** (`src/lib/motion/cards/`): `dealCards` first **draws a pile
  out** of where it came from (0.12 s, the whole pile together), then fans it
  out (middle first); `stackCards` + `returnStack` (= `stackAndReturn`)
  gather cards the way a real deck is put away; `flipCard` squeezes a card to
  a line and opens it on the other face (2D `scaleX` — a 3D turn rasterises
  the text and it blurs halfway); `shuffleCards` / `cutDeck` say "a different
  deck" / "re-sorted"; `flyCardHome` / `flyFromBox` move the real card in and
  out of the box; `receive` / `landPulse` / `bump` let the origin catch a
  returning pile; `recedeLayer` pushes the camera in; `gatherCards` stacks a
  week and flies it into the watch icon (plan delivery). `pose.ts` turns
  "where on screen, which angle, how big" into the card's own transform
  (cards sit in tilted slots — skip that and a pile lands a few degrees off).
  Springs are sampled into CSS `linear()` once and played by WAAPI on the
  compositor (`spring.ts`). Only transform and opacity move; with reduced
  motion everything becomes a short fade.
- **Putting cards away is three beats**: (1) *stack* — from the current
  computed pose, cards slide from the edges inward into one pile at the
  centre, each tilted 1–4° and offset 1.5 px, fully opaque; (2) *return* —
  the pile travels along an arc back to where it came from: into the button
  (which fans its icon open to catch it, then bumps and glows once) or onto
  the pile that was tapped, matching its position, size and angle on the last
  frame before cross-fading into it; (3) the backdrop blur, header and range
  fade back over exactly the same time as the return. Never shrink cards one
  by one into a point, never let them vanish in mid-air.
- **Drilling in alternates, never overlaps**: the layer's cards gather into
  the tapped pile, that pile shrinks back and dims to 0.35, and only then is
  the next layer drawn out of it. No blurred clone of a layer with text in it
  (it doubled "9/14–9/20" over "9/16"). Switching range: shuffle → stack in
  the centre → deal the new deck from that same pile.
- **Picking a card takes two steps**: the first tap lifts the card (160 ms)
  and turns it to the back ("For AI ✓", neighbours step aside); tapping the
  check sends **the real card** — a ghost placed on exactly the same pose,
  the real one hidden in the same task — along an arc into the box. The box
  counts it only when it lands; a cancelled flight rolls back. The slot keeps
  a dashed outline "In the box"; tapping it flies a card back and turns it
  face up. Piles (week / month) on long-press: the pile sinks, its under-cards
  square up and the metric colour fills the face from the bottom (450 ms, CSS
  transitions; released early it drains back). When full, the pile **stays in
  its slot** — only its top card peels off, lifts and arcs into the box; on
  landing the pile glows once and its badge pops. Taking a full pile back flies
  one card from the box that merges into the pile.
- **Interrupting is a relay, not a lock**: a new click takes effect
  at once. Animations in flight finish from their current computed pose in
  about 120 ms and the new one starts from there (`relay()` in
  `lib/motion/cards/reversible.ts`, built on `animateFromNow`). Never swallow
  a click with a `busy` flag (the range segment once showed "6 months" over a
  7-day table); the only clicks ignored are on the very card that is flying.
  An opposite action reverses from the current computed style — never
  `reverse()` a finished animation, Chromium flashes a frame. Nothing is
  unmounted half-way.
- **Card table** (`components/cards/CardTable.vue`, picking logic in
  `composables/useCardPicking.ts`): 7 days → seven day cards; 1 month → 4–5
  piles by calendar week; 6 months → six month piles (empty piles are dimmed,
  slightly smaller, with a "No record" pill). Card faces: weekday + suit at
  the top left, only the suit and the day number (upside down, like a real
  card) at the bottom right; readings are split into big numbers and small
  units and never wrap (`lib/cards/faceValue.ts`). The range segment always
  has a selection. The "Your past" workout row deals one card per workout
  (key `workout:<id>`, handed over as `workout_ids`).
- **Collection box = a jack-in-the-box** (`components/cards/CollectionBox.vue`,
  lid motion in `lib/motion/cards/box.ts`): a closed little box bottom right with
  the count on its side. A card flying in pops the lid open, is caught, and the
  lid shuts (`catchCard`); opening pops the lid and the cards spring out, then
  fan; closing runs backwards. Empty, it just says "Collection box · empty" (no
  dashed slot); while a card is dragged over it, it lights up "Let go to drop
  it in" and really accepts the drop (rectangle hit test). It slides in with
  the card table and out with it if still empty — never pops up from nowhere.
- **Spread-out hand**: grouped by metric, one row per week aligned to weekdays
  and offset like Spider Solitaire (`lib/cards/hand.ts`), centred between the
  header and the buttons; group labels sit above the cards in a safe area. A
  metric with a whole month picked shows as one month card (dot grid lights the
  picked days); tap it to spread its weeks. Colour is always
  `metricColor(metric)` (`lib/metricTone.ts`), the same as the chart.
- **Taking cards out / dragging**: flick a card up off the screen to take it
  out (velocity threshold in `useHandGestures.ts`; light motion blur and a
  deeper shadow only while moving). On the card table a card can be dragged
  (`useCardDrag.ts`, a drag starts after 6 px so it never fights tap or
  long-press): onto another card to stack them (offset, count badge, can be
  pulled apart), onto the box to drop it in; long-press a stack (450 ms colour
  fill) to send the whole stack. Esc
  undoes the drag.
- **Layered backdrops**: each level deeper, the previous one is swapped for a
  *pre-blurred static* layer and cross-faded — never a per-frame blur.
- The arrow on the open box starts a **new** task with exactly those
  categories × days (`picked_days`). Picks are stored locally and cleared only
  once the task is handed to the AI.
- The keyboard hint lives in `aria-describedby`, not on screen.
- Wherever a picked task is described, say "N picked days", not "last N days"
  (`lib/aiTask/pickedDays.ts` is the single count).

### Interface copy: sixteen languages, never hardcoded

- **Every word on screen needs a translation.** Chinese, English and Spanish
  go in the module that uses them as `defineMessages(zh, en, es)`; large pages
  get a matching `*.i18n.ts`. The other thirteen languages live in
  `src/i18n/locales/`, with untranslated keys listed in a matching
  `*.pending.txt`. Do not build one global dictionary — a
  lazily loaded page's chunk should carry only its own copy.
- `defineMessages` uses `NoInfer` to pin the shape to the Chinese half: a
  missing key in another language, an extra key or a mismatched parameter fails to compile.
  A missed translation goes red at `npm run build`, not after a user sees it.
- **Never branch on a display name.** `label === '骑行'` or
  `seriesName === '阈值配速'` silently stops working when the language changes,
  without raising an error. Branch on a key, an id or an index.
- **Format dates and numbers with `intlLocale()`**, never a literal `'zh-CN'`.
  Do not cache `Intl.*` instances as module-level constants either — that pins
  the language to the moment the module loaded.
- Copy coming from the backend (stream names, actions, sync progress, insight
  reasons, heart-rate zones…) is **always looked up in the interface by the
  stable code or key it provides**. Never display the backend's Chinese
  directly — that copy is for the CLI and MCP, which do not follow the
  interface language.
- `npm run i18n:check` blocks hardcoded Chinese, backend codes without English
  copy, and the interface rendering a backend original where a code exists.
  Places where Chinese is genuinely correct (the bilingual language-switch
  label, for instance) are listed line by line in `ALLOWED` / `ALLOWED_PROSE` in
  `scripts/release/check-i18n.mjs`, each with a reason.

## Type and typography

- Bundled fonts: MiSans (Chinese, 400 / 700 only) and Inter (Latin and digits,
  400 / 500 / 600 / 700), defined in `src/styles/fonts.css`.
- `--font-sans: 'MiSans', 'Segoe UI', 'Microsoft YaHei UI', sans-serif`;
  `--font-mono: 'Cascadia Code', ...` for every numeric value.
- MiSans ships only 400 and 700. Use 400 for body copy and request 600 for
  emphasis roles; font matching resolves 600 to the bundled bold face. Do not
  use 500 because it resolves down to regular and adds no emphasis.
- Numbers are always monospaced with `tabular-nums`, so nothing jumps on
  refresh. The body base is `--fs-md: 16.5px`.

## Page structure

Three main navigation items in the centred pill of the top bar
(`src/components/shell/AppTopBar.vue`): **Overview** (`/`), **Send to AI**
(`/ai`) and **Settings** (`/settings`). Keep it at three — a new page gets an
entry card, not a navigation slot. The top bar also carries the sync-status
pill, the moon / sun theme toggle and the looping language wheel (globe in
its lens); below 760px the pill hides and a bottom tabbar covers the same three
items.

**Back goes where you came from.** The top-left back button and a settings
card's × / Esc use the history entry vue-router keeps in
`history.state.back` (`lib/navigation.ts#backDestination`,
`cardCloseDestination`): Overview → "Manage" → the account card → back lands
on Overview, not on the settings deck. Only a deep link with no origin falls
back to the tab root.

Secondary pages stay out of the main navigation and are reached from
Overview's entry cards and "view all" links: `/body` (body status),
`/training` (training status), the `/sleep` and `/workouts` lists and their
`/sleep/:sleepId`, `/workouts/:workoutId` detail pages, `/heart`,
`/activity`, `/rings` (year rings),
`/devices/:deviceKey`, `/letters` (the letter box), `/health-check` (data
health), and under Send to AI `/ai/memory` (coach notes) and
`/ai/plan/history`. Only pages with their own conventions are described
below; `src/router/index.ts` is the full list.

### 1. Overview (`/`)

- There is **no hero card** in v3; the old hero and its "hide intro" preference
  are gone (Overview clears `zeppbridge.overview.hideHero` on mount). The page
  opens with the weekly report, coverage notice, `SourcesStrip` (device and
  account status, extracted from the v2 sidebar) and then the card grid.
- Cards are modular components under `src/components/overview/`:
  `HeartRateCard` (recent hours), `StepsCard` (today's ring), `SleepCard`
  (last night's structure), two `StatusEntryCard`s (body / training entries)
  and `RecentCard`, laid out on the 12-column `dashboard-grid`.
- **Panels are slabs, not flat boxes** (`overview/panels.css`): 28px radius,
  rim highlight and shadow, no border; the `v-tilt` directive
  (`lib/tilt.ts`) leans a card toward the pointer (a degree or three, less
  on wide cards) with a specular highlight following it. Off for touch and
  reduced motion.
- `RecentCard` is a **horizontal timeline**: the last five sleeps and
  workouts from left (oldest) to right (newest), each a node on one line with
  its time above and title / duration below. Life events at the bottom are a
  **vertical timeline** (category colour + icon per node, ongoing events
  breathe), with an "all / ongoing" capsule and a capsule search field.
- **Fetch time is not sample time.** When the cloud has nothing for the last
  hours, the heart-rate card says so and names the newest reading ("the newest
  reading is from yesterday 22:20 — watch data reaches the cloud through the
  Zepp app first"), never "shows up after a sync" right after a sync. Steps
  say "today's steps haven't reached the cloud yet"; the sources strip shows
  each device's newest data time instead of "has recent data".
- Each entry card carries today's value and a 7-day `Sparkline`, leading to
  `/body` and `/training`. They replaced the old training-load / VO₂ Max mini
  cards — the same number is not shown twice on one screen.
- `Sparkline` draws nothing below two points: one reading is a value, not a
  trend, and drawing it as a flat line claims a stability nobody measured.
- The **week card** (last week, Monday to Sunday) and the daily question share
  one slot; only one is shown at a time. A new week opens with the week card.
  Once seen or closed with ×, it becomes a small pill to the right of the
  "My metrics" heading, the slot goes back to the daily question, and the pill
  expands it again. Only that week's key is stored, valid for the whole week;
  there is no dialog and no red dot (`composables/useSuggestCards.ts`).
- The week card's headline states **one thing**: what changed most against the
  four weeks before. The backend returns fact codes and values, the interface
  writes the sentence (`insight/suggest/week_review.rs`). Each metric is divided
  by its own "step" before comparing; without enough baseline only the value is
  given, and a week with no data at all gets no card.
- When both pills are present the daily question sits left and the week card
  right: the hidden one only holds its place and must not leave a hole beside
  the visible one.
- Every card has its own empty state. Loading uses `SkeletonBlock`; failure
  gives a retryable `EmptyState`.
- Clicking the Z mark at the top left while already on the overview scrolls
  smoothly back to the top (jumps under reduced motion); on any other page it
  still goes to the overview.
- Overview does no interpretation such as recovery scoring or training advice.
  The entry cards give numbers and shapes; interpretation is left to the AI the
  user chose.
- The launch sync reports progress in one place only: the top bar's sync capsule ("Syncing 3/8"). Once the sync the user was waiting for lands it turns into a glowing "data ready · send to AI". Only awaited syncs light it (launch, top bar, tray, settings) — never background auto-sync; failure or a sync that never ran never claim readiness (`lib/dataReady.ts`). Entering `/ai` puts it out. A running sync cannot be cancelled from the UI: stopping halfway leaves some streams updated and others not.

### Letter box (`/letters`)

- Three tabs only: **letters** (the first letter comes first, then the author's
  letter for each version), **my replies** (letters to the author and the
  author's answers) and the **stamp album** (one stamp per version). The weekly
  data review lives in the overview's week card and is no longer sent as a
  letter.
- The addressee line on an envelope never runs under the postmark, and the
  "answered" and "adopted" stamps never overlap. Both wrap within a maximum
  width instead of shrinking the type; check every interface language after a
  change.
- Unopened time capsules have no interface any more. Their table and data stay
  and are included in the full personal export.

### 2. Send to AI (`/ai`)

**A horizontal stage**: the past on the left (the data being handed over), a bridge in the middle (the AI lock), the future on the right (this question and the plan). At most ten cards on the page; every detail is one level down and grows out of what was clicked. The bar strips, the dock and the "Your past" page are gone (`/ai/past*` redirects to the stage).

- **Left: cards** (`components/ai/stage/StageCard.vue`, `composables/ai/useStageCards.ts`): one card per category being sent plus a profile card, eight at most. A card says only its name, how long a span it carries (last N days / N days picked) and how many days have data (`have/total`, same source as the pre-send check, "—" until computed). Cards sit in **staggered columns** (`lib/aiTask/cloud.ts`: columns offset vertically, card height at most 60 % of the pitch) and drift like playing cards (only `translate` / `rotate`; paused when hidden, while sending or under reduced motion). Drag one and it stays where dropped; **flick it up to leave that category out**; a change in the card count re-deals with FLIP springs. Tap = level two: the card back (`StageCardBack.vue`, a 7 / 14 / 30 / 90-day glass segment, leave out) → "Pick specific days" = level three, the card table dealt from that card. "Add a kind" is a capsule under the cards, **not a card and not part of the thread web**.
- **The collection box pours into the cards** (`composables/ai/useBoxPour.ts`): on the stage, whenever the box is closed, no card table is open and nothing is being sent, the box empties itself: a few chips per category fly into that category's card (`pourFromBox`), the category becomes "N days picked" (`mergePicks`, only the categories in the box change) and the box clears. On the stage the box arrow reads "Add to this task".
- **Middle: the bridge** (`BridgeLock.vue`, `ThreadField.vue`, `lib/aiTask/threads.ts`): a round lock on a vertical hairline showing the chosen AI, with a thin readiness ring; under it the Liquid Glass provider wheel (tapping the lens also sends) and an export-only button; under that one line (categories, share of days with data, token estimate) → `/ai/check`. **Threads**: one to three trunks leave the lock and fork in the open space between the cards and the lock; each card gets one branch that bends onto the card's own row and then **runs horizontally through the gaps** to the card's right edge, switching to the nearest free lane if a dragged card is in the way. Branches fade towards the left. On the right there is **a single skein** (three nearly coincident strands) to the right card. Threads are static SVG; only the dragged card's branch is recomputed live.
- **Right: one card's life** (`FutureCard.vue`): the question card (written on directly, templates as a glass segment at its foot: ask freely / sleep / this week / a workout / next week) → the receipt (`ReceiptFace.vue`: the provider's icon, the handed `.md` drawn as a sheet of paper, hold it to drag into the chat, "⋯" reveals it in Explorer; copy the opening line / open the site again; a full-width "Bring back the final plan") → the plan face (`PlanFace.vue`, see "Training plan editor" below). A glass segment at the top of the card switches Ask | Plan (the receipt counts as Ask): question ⇄ receipt is a 2D squash flip, Ask ⇄ Plan cross-dissolves while the card height eases; the card is centred vertically in its box so the skein always meets its midline.
- **Pressing the lock does everything** (`composables/ai/useStageSend.ts` + `composables/ai/useAttachFlight.ts`, pieces in `lib/motion/cards/attach.ts`; the metaphor is **adding attachments in a chat box**, the right-hand card being the chat): the cards set off 70 ms apart in thread order and glide along their own threads into the lock, shrinking as they go and slipping behind the disc; **each thread is dragged in behind its card** (`pathLength=1` + dash offset on the same timeline and curve, routes sampled by arc length), while the backend prepares the file. The lock flashes a ring for every card it takes in, and that card's attachment chip (icon, kind, days) comes out the other side, slides along the right-hand bundle into the tray at the bottom of the chat card, and the tray count ticks up. When every chip has landed and the file is ready, the chips draw together into one `.md` attachment (name · size · about N tokens) as the card turns into the receipt; 0.4 s after it lands the `.md` itself goes onto the system clipboard **as a file** (`src-tauri/src/clipboard_files.rs`: Windows `CF_HDROP`; macOS `NSURL` and Linux `text/uri-list` through arboard) and the site opens — Ctrl+V (⌘V on a Mac) in the chat box attaches it in any browser (Chrome, Edge, Arc, Firefox and Safari all accept pasted files), no extension; where that is not available the opening line is copied and the file is dragged as before. With "Hand off to AI automatically" on (Settings → AI tools, Windows only, off by default) the app waits for the AI page to reach the foreground, then pastes the file, pastes the opening line and presses Enter, checking the foreground window and tab title before every keystroke and confirming each step through the browser's UI Automation tree (`src-tauri/src/web_composer.rs`: focus the page's input, wait for an attachment chip carrying the file name, see the opening line land, keep pressing Enter while the upload blocks sending until the message is out); Esc, switching away or a 45 s timeout stops it and leaves the file on the clipboard (`composables/ai/useAutoHandoff.ts`, progress shown in the receipt's lead line); **the cards do not come back**: handed off is simply `face === 'receipt'` — the card slots stay mounted but hidden, the left threads stay reeled in, the right bundle stays, all as classes rather than lingering animations, so a cached revisit never replays. Only "Edit question" plays the whole thing strictly backwards (the `.md` splits into chips, they go back through the lock, the cards fly out along their threads and the threads grow back behind them). Esc or a second press while the chips are still travelling turns every running animation round on the spot and sends it back the way it came; the card stays on the question (the file still finishes in the background). A failed or blocked prepare does the same and says why on the question. After the `.md` has formed, Esc only stops the site from opening. Reduced motion: the cards fade out and the receipt fades in. The lock is grey while syncing.
- **Drill-downs**: task name → saved tasks (`/ai/tasks`); "N round trips" → the round-trip list (`/ai/exchanges`, each row → `/ai/exchanges/:id`); the line under the lock → pre-send check (`/ai/check`); the plan card → week / day (`/ai/plan`, `/ai/plan/:date`).
- **Plan** (`/ai/plan`, `/ai/plan/:date`): see the next section. Focus and description are required before publishing. A sent plan stays editable except for past days; re-sync pushes every affected 7-day window.
- **Check before sending** (`/ai/check`): what data goes and how complete it is, attachments, detail level, precise route, per-provider subscription, and a read-only preview of the full prompt (tap the user's sentence to edit it in place; it is the same draft as the question card). No "advanced" fold.
- Plan vs actual matches local date and compatible sport only. Demo libraries label every record as synthetic and simulate delivery without watch requests.

### Training plan editor

**Fewer words**: no header intros, no footer notes, no repeated meta in cells; say each thing once. Icons are full two-tone (the watch in `Icon.vue`); rest days show a round-headed figure lying with hands behind its head (`components/plan/RestFigure.vue`, token colours for both themes).

- **Plan face** (right card, `components/ai/stage/PlanFace.vue`): title "Your next step" with a receive icon on the right; below it "N training · N rest" and the status chip; the next 3 days (today counts) as "date / name / duration / training shape" rows, rest rows show the figure; "See the week ›". The whole schedule is the `data-morph-card` entry to `/ai/plan`. No plan yet: one sentence and a large receive button.
- **Status chip** (`components/plan/PlanStatusChip.vue`, logic in `lib/trainingPlan/status.ts`): draft not sent / delivered / partly delivered / unconfirmed / not delivered; the watch pulses while sending. It opens a `GlassPopover`: when it was sent, each week's delivery, discard draft, undo last send, clear watch plan. The ledger caveat lives in the hover title only. The stage and the week view no longer carry a full "last sent" row.
- **Receive the final plan** (`components/ai/bridge/ReceiveCapsule.vue`, variants `icon` / `primary` / `pill`; motion in `lib/motion/paper.ts`): a glass sheet pulls out of the button → once a plan is read it slides over the schedule and the old rows retreat → after saving, the sheet steps aside one row at a time and each row lands only once uncovered (alternating, never two half-transparent layers; down for stacked rows, right for side-by-side cells) → the status chip flashes. On failure the sheet shows why and returns the way it came. Schedule rows carry `data-paper-row`.
- **Week view** (`views/ai/AiPlanWeek.vue` + `components/ai/bridge/BridgeFuture.vue`): the title row holds the title, the status chip and receive (pill). Each cell is a flex column: big date number + weekday (`displayDateTimeFormatter`), training shape or figure, name (two-line clamp), duration; today has a green border and a "Today" tag. Week segment in glass. The footer only holds press-and-hold send; the delivery flight lands on the chip's watch. The new-week fade only plays on page flips, never on first mount (the card ↔ page morph is carrying the page in).
- **Day view** (`views/ai/AiPlanDay.vue` + `components/plan/PlanWorkoutEditor.vue`): header with the title and three round buttons: previous day, next day, "⋯" (delete this day). The strip `PlanStrip.vue` is HTML, 60px high, ticks right under it, fixed font size: width by seconds, height on the same scale as the week shapes (`segmentLevel`), a target band for heart-rate steps, hatching for distance steps; clicking a bar selects that step, scrolls to it and expands it; hovering lights the bar and the step card together, with the readout in a glass tip. Step cards: colour bar, "Warm-up · 1 km", the target right after, ›; open in place to wheel fine-tuning and "Delete this step", with eased height (360 / 300ms). A repeat is one dashed group card with the "×N" capsule (swipe or − / +). At the bottom: "+Warm-up / +Step / +Intervals / +Cool-down" (`addStep` in `lib/trainingPlan/edit.ts`). **No drag-to-edit on the chart.**
- **Consistent glass**: segments on one page share one variant; the lens attaches as soon as the pointer enters (`useGlassLens().prime()`), so a freshly mounted segment is glass on the first drag.

### 3. Record lists and detail (`/sleep`, `/workouts`, `/sleep/:id`, `/workouts/:id`)

- The sleep and workout lists have **three zoom levels: day / month / year**.
  Ctrl + wheel (or a touchpad pinch) moves one level per gesture; the tray in
  the bottom-left corner shows the level, dragging it zooms, and clicking it
  opens the page actions (select, import). Month groups open with a summary
  row (sleep: average duration, score, bedtime, nights, change from the
  previous month, stage ring; workouts: count, distance, duration, change).
  The sleep year view leads with a year analysis card above the heat map; the
  workout year view is the whole journal (shoes, races, injuries, eras and
  life events), so the old `/journal` and `/recent` routes redirect here.
- A sleep row shows duration, score and the bedtime / wake-up dots on a shared
  clock axis. Long lists keep the scrollbar's year marks visible.
- Incomplete records that were filtered out must be announced explicitly —
  "N incomplete records hidden" — never silently disappear.
- Workout detail: a top row with the workout name and page-wide buttons, and
  below it a **stage manager** (next section); the summary (the old hero:
  device, metric matrix) is one of its cards. Heart-rate / pace curves, the local SVG track (mapped onto the
  `--route-*` spectrum by pace) and pause intervals are cards on that stage. No
  track points means no map; no per-point samples means no curve — a card with
  no data simply isn't there, never an empty card.
- Sleep detail: a `StageBar` composition (the four `--sleep-*` colours), a
  collapsible "stage explanation", and a stacked bar chart of the last seven
  nights. Duration, score, source and device are shown as they are, and missing
  means "not provided".

### Workout detail stage manager

Modelled on iPadOS Stage Manager: cards no longer have fixed places. The stage
in the middle holds a group of 1–3 cards; the rest lean in a strip on the left,
and a click brings one onto the stage. **Every card moves, the summary
included** (the old hero: device, evidence, metric tiles) — it is just another
card in the registry.

- **Top row**: the workout name and date · time · duration on the left
  (`#title` slot), page-wide buttons on the right — "correct the sport type",
  the export tools and "Ask AI" (`#actions` slot) — then "N hidden" (only when
  something is hidden; click one to put it back), "All cards / Back to stage",
  and "Reset layout" (stage view only). There is no full-width reset bar any
  more.
- **Layers**: state transitions, the layout solver, gesture decisions and
  per-sport persistence are pure functions with tests (`src/lib/stage/`:
  `state.ts`, `layout.ts`, `gestures.ts`, `prefs.ts`). The UI is
  `components/workout/stage/` (`StageShell`, `StageWindow`, `StageMenu`) plus
  `composables/useWorkoutStage.ts` (state and saving) and `useStageDrag.ts`
  (dragging). Which cards exist, their icons, the default strip order and the
  column each takes in the classic view (`CLASSIC_COLUMNS`) live in the
  registry `components/workout/workoutCards.ts`; `WorkoutDetail.vue` fills
  each card into the slot named after its id.
- **One element per card, always** (`StageWindow`). On the stage, in the strip
  and in the classic columns it is the same element, placed purely by
  `layout.ts`'s Placement → `transformOf()`. Thumbnails are the real card scaled
  down, not copies, so moving a card never replays its animations or redraws
  its charts. **The window draws the frame**: material and inner rim on the
  window's `::before`, the shadow on `::after`; inside a window the card
  component's own background, border, shadow and radius are cleared
  (`:deep()` in `StageWindow.css`), so clipping is always the window's rounded
  corners and a narrowed card never shows a square cut.
- **Strip**: thumbnails lean back to the right by 38° (`TILT`,
  `STRIP_PERSPECTIVE` 280px) and carry no name (a name would sit on the card;
  the accessible name is in `aria-label` / `title`); groups keep a
  fixed gap and never interleave, z-order stepping down. In full screen or a
  narrow window the strip steps aside and a small glass handle on the left edge
  (or the pointer at the edge) brings it back; **when it comes back the
  full-screen card moves right** instead of being covered.
- **Stepless resize** (left / right / bottom edges plus both bottom corners;
  the top edge stays on the stage line). Single card: left and right
  are symmetric (it stays centred), the bottom sets the height, a bottom corner
  does both. A group of two or three: the seam between neighbours drags the
  `ratio`, an outer edge drags the group width (`span`, [.5, 1]), the bottom
  sets that card's height (`heights[id]`, [160, stage height]; a card with a
  pinned height fills the window and its chart takes the extra height).
  Dragging in past 55% tucks the card away; a single card dragged past the
  available width goes full screen. **The live preview is the real layout**: a
  draft state (`useWorkoutStage.draft`) is solved every frame, windows change
  width and height directly, content reflows, neighbours make room, and release
  only commits the same state — no jump, and type never scales with the drag.
  Within ±1.5% of a preset it snaps. The decision is `resizeOutcome()` in
  `gestures.ts` (pure, tested).
- **How several cards are arranged** (snap in `state.ts`, `stageRects` in
  `layout.ts`): two cards split left / right (`ratio` is the left share);
  three have main-left, main-right and main-on-top; **four have a grid
  (`GRID_SNAP`, `ratio` is the left column), one over three (`ROW_SNAP`, the
  two lower seams stored in `splits`, each part at least 20%) and big-left with
  three on the right (`COLUMN_SNAP`, `ratio` is the big card's share, 0.6 by
  default)**; every seam can be dragged. When a card joins or leaves a group the
  default arrangement is picked from its shape (`snapFor`): a **wide card**
  leading (`WIDE_CARDS` in `workoutCards.ts`: summary, insight, set table,
  route, the charts) takes the full-width slot — main-on-top for three, one over
  three for four — rather than being squeezed into a narrow column.
- **Fill the stage height**: every column or row reaches the stage height,
  leaving no empty band below. Within a column, text cards take their content
  height and the remainder goes to the **growable cards** (`GROW_CARDS`: route,
  charts) in proportion. When it does not fit, growable cards shrink back if
  that is enough (shared by how much each can give: charts at most 50px, the
  route 160px, so axes are never cut); if even that is not enough nothing
  shrinks, **text cards are never cut**, the column grows and the page scrolls,
  and a big growable card (big-left / main-left / main-right) reaches down to
  the small cards' bottom line. A card scrolls inside its own window only when
  it alone is taller than the stage. The extra or missing height is the
  Placement's `extra`, handed to the chart or map inside through the CSS
  variable `--fill-extra`; `StageWindow` subtracts it when measuring, so it
  always measures the natural height. Space is left empty only when no card in
  the column can grow.
- **Cards give information by width × height, not by zooming**: a chart header
  is a big number over a small label, separated by rules. Type comes in one set
  per tier (`CHART_TYPE` in `workoutCharts.ts`: numbers 18.5 / 22 / 28px, one
  step smaller for long numbers; axis text never larger than the card's small
  labels), so chart cards in the same tier match; a narrow card collapses to
  three or two columns through container queries. Charts have three tiers by
  width and height (`chartTier(width, height)`: sm is the line and the main
  value; md adds axes, the average line and pause bands; lg adds max / min
  points, heart-rate zone bands with the time-in-zone bar, and the elevation
  gradient bar), always drawing the whole workout. Y-axis ticks thin out by the
  chart's real height (`fitTicks`, at least 34px per step). The climb and
  elevation cards share `ElevationFacts` (total ascent, total descent, biggest
  drop, elevation range, plus the gradient bar; the method is in
  `lib/elevationProfile.ts`).
- **Drag to rearrange**: hold "•••" or a thumbnail. The lifted card only gains a
  shadow (`--mat-shadow-lift`) and a slight lift — no blur behind it, no
  outlined slot. Over a drop target the previewed layout (`outcomeOf` → draft)
  **flies the neighbours out of the way** (the swapped card slides into the
  dragged card's old slot), and they fly back when the pointer leaves. Release
  settles with the slightly springy `SETTLE_EASE`. The dragged card itself never
  goes through Vue (only that window's `translate` / `scale`). ← / → cycle the
  stage; Esc backs out one level (summoned strip → full screen).
- **The "•••" menu keeps only what gets used**: the presets
  (`SegmentTrack`, **drawn as pictograms, no text**: `LayoutGlyph.vue` draws the grid / one-over-three / main-on-left arrangements at the real `layout.ts` proportions, the way ColorOS folders and Windows snap layouts do; the names only go to the tooltip and screen readers; text presets did not fit in longer languages), show only this, full screen / exit
  full screen, move to strip — as icon-plus-label menu rows with a faint in-row
  highlight. The whole menu is one Liquid Glass panel
  (`.glass-control.is-lens-host`) and **the lens is there the moment it
  opens**: when a dragged ratio sits on no preset, the thumb rests on the
  nearest one in an "unselected" style (`SegmentTrack`'s `placeholder`).
  `menuMorph.ts` grows and shrinks it from "•••" by animating the clip-path of
  the glass `::before` and `.menu-inner` — **the panel itself never scales or
  fades** (an opacity / clip-path on an ancestor stops the frosted glass from
  sampling and the background jumps). After a preset is picked the menu closes,
  the cards fly, and the menu grows back at "•••"'s new spot.
- **Two views**: "All cards" switches to the classic two columns (summary and
  insight full width, then a main and a side column; `float` cards go to the
  shorter one; a single column under 900px of canvas), "Back to stage" returns.
  The choice is saved in `zeppbridge-workout-stage:v1:view`. Switching is a FLIP
  of the same windows, with no blur cover: strip cards straighten and fly to
  their columns, column cards fly back to the strip the way they came; cards
  off-screen at both ends don't fly, ones starting off-screen slide in a short
  way from below; the canvas holds the taller of the two heights during the
  flight; going back to the stage scrolls smoothly to its top.
- **Flight** (`lib/motion/stageFlight.ts`): snapshot before the state changes
  (the mid-flight computed style, the drag offset, the visible rect), then fly
  from it once Vue has written the new placement; a change mid-flight continues
  from where it is. Two kinds: **frame flight** (both ends flat: moving or
  resizing on the stage, classic ↔ stage) — the window is laid out at its new
  place, the frame `::before` is temporarily widened to the hull and a
  `clip-path: inset(… round R)` interpolates from the old rect to the new one
  (constant radius), the `::after` shadow follows, and the content layer only
  scales **uniformly** (old width / new width → 1), so the visible area always
  stays between the two slots and never covers a third card (rect maths in
  `lib/stage/flightRect.ts`); **whole-window flight** (one end is a tilted
  thumbnail) — the window scales uniformly, and the start is written as the
  same transform function list as the end (`translate · perspective · rotateY ·
  translate · scale`) so the browser interpolates function by function;
  otherwise it falls back to matrix decomposition and the perspective doubles
  the card mid-way. **Never use a non-uniform scale** (text gets stretched).
  Clean-up listens to both the `finish` event and the `finished` promise:
  changing the playback rate mid-flight (slow-motion debugging) replaces the
  promise, and the frame would stay stuck at the hull as a blank slab.
- **Narrow windows** (stage under 860px): one card on stage, the rest of its
  group become tabs on top; the body map (`PIP_CARDS`) shrinks into a
  picture-in-picture at the front card's bottom-right, and the front card gets
  matching bottom scroll room so its last rows can scroll out from under it
  (top-right covered the stat tiles). The set table drops elapsed / kcal, then
  duration / heart rate, by card width (container queries).
- **Saving**: per sport class in `localStorage`
  (`zeppbridge-workout-stage:v2:<class>`; v2 adds ratios and the summary card,
  v1 saves are discarded), only after the user has changed something; whenever
  the card list changes the saved layout is reconciled — unknown cards are
  dropped, new ones join the end of the strip. Strip groups keep their ratios,
  group width and heights too, and a card this workout lacks keeps its hidden
  state. A failed save (browser storage unavailable) leaves a console warning. Defaults: strength puts the
  summary on top with the set table and body map below; run / ride put the
  summary on top with the route and heart rate below; everything else puts the
  summary on top with heart rate and HR zones below. "Reset layout" clears that
  class.
- **Landing film**: to film a particular card, first dispatch `zb:stage-show`
  on `window` (detail = card id) to bring it on stage, then look it up by class
  (`Director.showCard`).

### 4. Body status (`/body`) and training status (`/training`)

- The two pages share a structure: `PageHeader` carries a 7-day / 1-month /
  6-month `range-switch` on the right, and the body is a responsive
  `minmax(320px, 1fr)` card grid.
- Body status has eight `MetricTrendCard`s: recovery, stress, SpO2, nightly SpO2
  ODI, HRV (SDNN), HRV (RMSSD), respiratory rate and resting heart rate. The
  ones with a measured range (stress, SpO2, HRV, respiratory rate) draw a
  day's min–max shading behind the line; **a day with no measured range draws no
  zero-width shading.**
- Training status: VO₂max / training load / PAI trend cards, a dual-axis lactate
  threshold heart-rate plus pace card (the pace axis is `inverse`, so "faster"
  points up), a load-balance card (7-day load, 28-day weekly average and the
  acute:chronic ratio as three lines), and the `HeartRateZonePicker`.
- Life events appear **once per page** as a capsule row (add / the events in
  range / manage); trend cards no longer repeat "+ Add event · Manage" under
  every chart. Event dots on a chart still open the event.
- **Switching range morphs the lines** instead of clearing and redrawing:
  trend charts update in merge mode (`metricSeries.ts#SMOOTH_CHART_UPDATE`,
  `notMerge: false, replaceMerge: ['series']`) with a 520ms update animation.
- Every card states its coverage: "12 of 30 days have records". **Days without
  data break the line** (`connectNulls: false`) — no interpolation, no zero
  padding. With only one day of data no chart is drawn; it simply says a trend
  cannot be plotted.
- The 6-month range is not decorative: VO₂max and lactate threshold are measured
  only a few times a year, and a 30-day window would show data the database
  already holds as empty.

### 5. Settings (`/settings`)

A **card deck with three forms**, no sidebar. Ten cards
(`views/settings/cards.ts`): account and devices · sync and updates · archive
and storage · data content · hand to AI tools · display and language · Beta
labs · guide · privacy and security · advanced and maintenance. (Writing to the author starts from the top-bar mail button.) The same cards morph between forms
with Web Animations on the real elements (FLIP; geometry in the pure
`lib/deck/morph.ts`, orchestration in `composables/useDeckMorph.ts`) — so
every morph can be **interrupted**: closing a card half-way turns the same
flight around (`turn()` in `lib/motion/flight.ts`), collapsing mid-unbox flies each card back
from where it is on screen. (View Transitions froze input for the duration and
re-rendered blurred snapshots, which stuttered on collapse.)

- `/settings`, default — **coverflow** (`DeckCoverflow.vue`, poses from the
  pure `lib/deck/coverflow.ts`): the centre card stands upright; neighbours
  turn ~46° and stack tightly on both sides, smaller, blurrier and fainter with
  distance; the deck wraps around so both sides are always populated, and the
  stage edges dissolve into the background. Drag (velocity snap via
  `useSpringIndex`), wheel, ←/→, or click a side card to turn it to the centre;
  click the centre card or Enter to open. There are no arrow buttons — dragging
  is flipping. Side cards have no hard edges: their outer half dissolves into
  the background with distance (`coverflowPose().dissolve`).
- **"Show all"** unboxes the deck: cards leave one by one (16ms apart from the
  centre outwards, 420ms each) into a two-column vertical list; a prominent floating
  **"Collapse"** capsule puts them back in reverse order. The choice is
  remembered per viewer.
- `/settings/:card` opens one card: it grows out of its source card (top-left
  aligned scale plus a bottom clip to the source's proportions) while the
  overview recedes around its top centre, blurs and fades; closing lands it
  exactly back on the source. Inside, flip by dragging the header or flinging
  it (a drag interrupts a running flip), ←/→ and PageUp/PageDown, or the dots;
  × / Esc go back where the card was opened from; reduced motion switches
  instantly. No card has a border or a highlight line — edges come from depth.
- Unrelated small tools or facts sit **side by side** as tiles (`.s-tiles`):
  the three privacy facts, and data folder / data health / compaction under
  Advanced.
- Layers: `lib/deck/physics.ts` + `lib/deck/coverflow.ts` + `lib/deck/morph.ts`
  (pure, with vitest) → `composables/useCardDeck.ts` / `useSpringIndex.ts` /
  `useDeckMorph.ts` → `components/deck/`. Card contents live in
  `views/settings/sections/`; shared state is injected through
  `composables/settings/context.ts`.
- Inside a card, rows use `settings-base.css`: label left, control right,
  hairlines between rows.
- History backfill has exactly one entry point, in "archive and storage"
  (long-term archive switch → start date and run → estimated size → coverage
  ledger).

## Components and charts

- No UI framework: every component is in-house, under `src/components/` —
  `BrandMark`, `CapsuleWheel`, `CircularProgress`, `CardDeck` (`deck/`),
  `WheelDatePicker`, `WheelColumn`, `GlassSwitch`, `GlassPopover`, `DeviceMarquee`, `DeviceVisual`, `EmptyState`,
  `GlyphTile`, `HeartRateZonePicker`, `Icon`, `MetricTrendCard`,
  `cards/` (`CardTable`, `PlayingCard`, `CollectionBox`, `PickDaysButton`),
  `ModalDialog`, `PageHeader`, `RecordRow`, `SegmentTrack`, `SkeletonBlock`,
  `Sparkline`, `StageBar`; page-specific pieces live in `components/<page>/`
  (`overview/`, `workout/`, `archive/`, `ai/`, `ask/`, `cards/`, `deck/`, `shell/`,
  `journal/`, `rings/`, `activity/`, `anatomy/`, `plan/`, `letters/`, `feedback/`,
  `coachNotes/`, `tour/`). Check
  here for something reusable before adding one.
- Per-day trends always go through `MetricTrendCard` plus `buildSeriesOption`
  from `lib/metricSeries.ts`; do not write a separate option object per page.
  The single source for the three ranges is `seriesRanges()` in the same file
  (days from `DISPLAY_RANGE_DAYS`).
- Icons: `Icon.vue` is inline linear SVG; large semantic icons use
  `GlyphTile.vue` — a CSS material base plus an `Icon.vue` glyph, coloured by a
  `tone` category token (name → glyph map in `lib/glyphs.ts`), shared by both
  schemes. Do not add PNG 3D icons; only brand artwork (app-icon, brand-mark,
  zepp-cloud) stays as images. Images must be
  imported so Vite emits real files — the desktop CSP allows neither data URLs
  nor external image sources.
- Charts use `vue-echarts` through `src/lib/echartsSetup.ts`, which registers
  both `zeppbridge-dark` and `zeppbridge-light` and exports the reactive
  `CHART_THEME` / `chartPalette`. Every `VChart` binds `:theme="CHART_THEME"`
  **and** `:key="CHART_THEME"` so the chart is rebuilt on a scheme switch
  (except `SwapChart`, which manages its own swaps and binds only `:theme`), and
  every chart `option` is a `computed` that reads chrome colours (axis labels,
  grid lines, tooltip, marks, series semantics) from `chartPalette.value` —
  never a literal hex. The palette's colour values mirror `tokens.css` because
  CSS variables cannot reach canvas. Do not redefine the palette per page.
- Chart chrome follows the glass material: tooltips are rounded, blurred glass
  panes; the axis pointer is a thin dashed line, and bar charts do not draw the
  grey shadow box (the sleep chart turned it off entirely). Line series carry a
  soft gradient under the line unless a measured range is shaded.
- **Overview never loads ECharts.** Its heart-rate curve is
  `components/overview/HrMiniChart.vue` (SVG, geometry in `lib/miniChart.ts`)
  and the entry cards use `Sparkline`. The chart engine is 580 KB and belongs to
  the interactive charts on detail pages; a `VChart` on Overview makes every cold
  start parse it again.

## Interaction and accessibility

- A "skip to main content" link sits at the top; navigation and radio groups are
  annotated with `role` / `aria-*` / `aria-pressed`; charts carry `role="img"`
  and a localised `aria-label`.
- Focus is a uniform `:focus-visible` 2px `--focus` outline in a neutral grey —
  no green outlines anywhere, and selected chips are shown by fill, not by a
  brand-coloured stroke. `outline: none` on its own is forbidden (capsules and
  wheels brighten their thumb instead).
- Hover tips and help popovers that can sit near an edge carry `v-edge-safe`
  (`lib/edgeSafe.ts`): when shown they are nudged (and narrowed if needed) to
  stay inside the window and every ancestor that clips them.
- Touch targets are at least 44px (the mobile menu button, the bottom
  navigation, `RecordRow`).
- The main breakpoint is 760px: the top bar's pill navigation hides and a
  bottom tabbar covers the same three items. Overview additionally drops
  columns at 1180 and 820.
- Interface scale is 80 / 90 / 100 / 110 / 125% (`UI_SCALES`), reachable from
  the "Display and language" settings card, with Ctrl + / Ctrl - / Ctrl 0, persisted
  in localStorage.
- Check that `Date.getTime()` is valid before formatting a time. Error messages
  keep actionable content rather than collapsing into "failed to load".

## Maintaining this document

Page structure follows `src/router/index.ts` and `TAB_ORDER` in
`src/lib/navigation.ts`; design tokens follow `src/styles/tokens.css`. Update this
page when you change navigation, the palette or theme state. **Where it
conflicts with the source, the source wins** — and fix this page while you are
there. Engineering gates are in the [development guide](development.md); product
boundaries are in the
[architecture summary](../reference/architecture.md).


### Readability follow-up

- Template titles/descriptions and select options wrap instead of hiding meaningful text behind ellipses. Prompt editing and dialog prose use `--fs-md`; supporting copy uses the existing smaller tokens.
- Do not fade explanatory text with container opacity. Missing-data cards keep readable text and use a dashed border for distinction; disabled actions can still be dimmed.
- Capsule choices are a `role="radiogroup"` (`SegmentTrack`) or a `role="slider"` (`CapsuleWheel`, with `aria-valuetext` naming the current item); arrows and Home/End work.
- Settings uses `ModalDialog` for privacy and release notes: named dialog, contained Tab/Shift+Tab navigation, Escape dismissal, focus restoration and a scrolling viewport. Keep close buttons labelled in both languages.
- Search/editor wrappers use `:focus-within` when their inner fields suppress the native outline.

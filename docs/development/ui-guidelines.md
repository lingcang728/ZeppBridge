# ZeppBridge UI Guidelines

[简体中文](ui-guidelines.zh-CN.md)

Token source of truth: `src/styles/tokens.css`. Reusable controls: `src/components/`. Mechanical guards for theme tokens, VChart bindings, Overview ECharts isolation, keyframes and universal selectors, and `intlLocale()` run in `npm run test:functions`. Appearance conventions such as focus rings, native controls, and chart colors are checked by looking at the screen.

## Irreducible Product & Visual Rules

- **Truth first**: missing values render as `—` or an explicit empty state, never `0`. Daily trend lines break across missing days (`connectNulls: false` / `calendarAxis: true`); never plot a trend with `< 2` points; never draw zero-width min–max shading when spread is absent.
- **Sync time ≠ sample time**: keep cloud fetch timestamps separate from health measurement timestamps.
- **No medical conclusions**: show facts, coverage ("M of N days have records"), and evidence only—never invent composite recovery verdicts or medical/training prescriptions.
- **Controls**: 2–5 choices use `SegmentTrack`; longer lists use `CapsuleWheel`; on/off uses `GlassSwitch`; numbers/dates use `WheelColumn` / `WheelDatePicker` (only `TypePicker` is exempt for large sport lists).
- **Typography**: MiSans ships only weights 400 and 700—use 400 for body and 600/700 for emphasis, never 500. Set health readouts in `--font-num` with `.tabular-nums` (`font-variant-numeric: tabular-nums`) so a value looks the same on Overview and its detail page; keep `--font-mono` for code, barcodes, and identifiers.
- **Dual theme & material**: consume `tokens.css` variables (`.surface-card`, `--mat-*`) and reactive `chartPalette.value`; never hardcode hex colors or branch component logic on theme. Do not hardcode black shadows: write `rgb(var(--drop) / calc(X * var(--drop-k)))`, which turns lighter and warmer in the light theme, and tint the shadow with the card color where there is one. Reserve `backdrop-filter` for floating layers and `.ready-glow` exclusively for the sync-ready capsule.
- **Navigation, dates & popovers**: keep top-level nav to 3 tabs (Overview, Send to AI, Settings); secondary views open via entry cards. Attach `v-edge-safe` to popovers near viewport edges. Format dates/numbers via `formatDate` / `formatMetric` (check `Date.getTime()` before formatting).
- **Charts**: reuse `MetricTrendCard` + `buildSeriesOption` + `cleanSeriesPoints` for daily trends; Overview stays ECharts-free (`HrMiniChart` / `Sparkline`). Draw cumulative totals as bars from zero, and several readings a day as a min–max bar with an average dot; smooth curves with `lib/monotonePath.ts` so they never overshoot measured values.
- **Motion**: animate only compositor properties (`transform`, `opacity`); reuse `lib/motion/flight.ts` & `timing.ts`; check `lessMotion()` at trigger time; settle re-attached/cloned DOM with `settleCssAnimations()`; never `reverse()` a finished WAAPI animation.
- **Object art & lists**: object images live in `src/assets/objects/` and sit on `ArtTile` in lists. Pick sport art by type through `lib/sportArt.ts` only; sports without their own drawing use the stopwatch, never a similar item. Lists use `RecordRow` directly on one card, not cards inside a card.
- **Four states**: every page needs loading (`SkeletonBlock`, shaped like the real content), empty, error (`EmptyState` with a retry), and normal. Never say "no records" before the first read has finished.
- **Long text & narrow widths**: wrap names before truncating them, and truncate only past two lines. At 390 px wide, readouts are never cut off and art never covers text.
- **Privacy & localization**: AI exports redact identifiers/precise GPS by default; GPS tracks render as local SVG unless OSM map tiles are explicitly enabled. Write zh + en (+ optional es) via `defineMessages`, run `npm run i18n:check -- --write-pending`, verify across all 16 locales (`scripts/verify/text_overlap.py`), and never branch on localized text.

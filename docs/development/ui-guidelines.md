# ZeppBridge UI Guidelines

[简体中文](ui-guidelines.zh-CN.md)

Token source of truth: `src/styles/tokens.css`. Reusable controls: `src/components/`. Mechanical guards for theme tokens, VChart bindings, Overview ECharts isolation, keyframes and universal selectors, and `intlLocale()` run in `npm run test:functions`. Appearance conventions such as focus rings, native controls, and chart colors are checked by looking at the screen.

## Irreducible Product & Visual Rules

- **Truth first**: missing values render as `—` or an explicit empty state, never `0`. Daily trend lines break across missing days (`connectNulls: false` / `calendarAxis: true`); never plot a trend with `< 2` points; never draw zero-width min–max shading when spread is absent.
- **Sync time ≠ sample time**: keep cloud fetch timestamps separate from health measurement timestamps.
- **No medical conclusions**: show facts, coverage ("M of N days have records"), and evidence only—never invent composite recovery verdicts or medical/training prescriptions.
- **Controls**: 2–5 choices use `SegmentTrack`; longer lists use `CapsuleWheel`; on/off uses `GlassSwitch`; numbers/dates use `WheelColumn` / `WheelDatePicker` (only `TypePicker` is exempt for large sport lists).
- **Typography**: MiSans ships only weights 400 and 700—use 400 for body and 600/700 for emphasis, never 500. Apply `.tabular-nums` (`font-variant-numeric: tabular-nums`) and `--font-mono` to numeric readouts.
- **Dual theme & material**: consume `tokens.css` variables (`.surface-card`, `--mat-*`) and reactive `chartPalette.value`; never hardcode hex colors or branch component logic on theme. Reserve `backdrop-filter` for floating layers and `.ready-glow` exclusively for the sync-ready capsule.
- **Navigation, dates & popovers**: keep top-level nav to 3 tabs (Overview, Send to AI, Settings); secondary views open via entry cards. Attach `v-edge-safe` to popovers near viewport edges. Format dates/numbers via `formatDate` / `formatMetric` (check `Date.getTime()` before formatting).
- **Charts**: reuse `MetricTrendCard` + `buildSeriesOption` + `cleanSeriesPoints` for daily trends; Overview stays ECharts-free (`HrMiniChart` / `Sparkline`).
- **Motion**: animate only compositor properties (`transform`, `opacity`); reuse `lib/motion/flight.ts` & `timing.ts`; check `lessMotion()` at trigger time; settle re-attached/cloned DOM with `settleCssAnimations()`; never `reverse()` a finished WAAPI animation.
- **Privacy & localization**: AI exports redact identifiers/precise GPS by default; GPS tracks render as local SVG unless OSM map tiles are explicitly enabled. Write zh + en (+ optional es) via `defineMessages`, run `npm run i18n:check -- --write-pending`, verify across all 16 locales (`scripts/verify/text_overlap.py`), and never branch on localized text.

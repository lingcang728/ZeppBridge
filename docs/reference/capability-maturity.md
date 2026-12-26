# Capability maturity (v3.3)

[简体中文](capability-maturity.zh-CN.md)

> How far each capability is wired through core / desktop / CLI / MCP / local
> REST, whether the task scope (MCP `--scope task`) governs it, which platforms
> it has been verified on, and its known limits. The "verified" column lists
> only what has actually been run, never what is inferred.

## At a glance

| Capability | core | Desktop | CLI | MCP | Local REST | Task scope |
|---|---|---|---|---|---|---|
| Advanced data sync / history backfill | ✓ | ✓ manual, automatic, 180 days after first connect | ✓ `sync` | ✓ `sync_now` (runs the CLI sync) | — | refused |
| Official open-platform authorization and pulls | ✓ | ✓ authorization relayed through Cloudflare | ✓ pulls and refresh with desktop-issued credentials: `sync`, `sleep-history`, `workout-details` | `sync_now` via CLI | — | n/a |
| Imports (GPX with track segments, FIT with individual sessions and strength sets, Strava bundle, Apple Health) | ✓ | ✓ | ✗ | — | — | n/a |
| 训记 (Xunji) strength import (Open API, original names, primary and secondary muscles, timed sets, bodyweight sets and individual sets within supersets and drop sets; re-importing updates earlier imports; optionally adds sets to an overlapping watch workout; this machine only, undoable as one batch) | ✓ | ✓ key pasted under Workouts → Import | ✓ `import-xunji` | ✓ `import_xunji` (runs the CLI) | — | refused |
| Manual weight / body composition, deleting wrong weigh-ins (this machine only; a deleted synced weigh-in stays out after replays and can be restored) | ✓ | ✓ Weigh-ins on the Body page | — | — | — | n/a |
| Local reprocessing | ✓ | ✓ automatic at startup by revision, manual in Settings | ✓ `reprocess` | — | — | n/a |
| Data export (JSON / CSV with wake-day sleep and mean heart rate / segmented GPX / FIT with strength sets; per-workout sheet CSV with summary and weather, km splits with stride, and interval details, which can also be saved alone; CSV by period from Settings; every workout as one zip of FIT files; "take everything with you") | ✓ | ✓ | ✓ `export` (JSON / CSV / GPX / FIT) | ✓ `export_data` (JSON, at most 366 days) | — | refused |
| Local corrections: replace a workout with a corrected FIT (sets from the file or the cloud), trim a workout's start and end, hide a misdetected nap; every one can be undone, stored records stay untouched | ✓ | ✓ | ✓ `fit-override` (the whole file); `export --include-hidden` | read through the same corrections | read through the same corrections | n/a |
| Send to AI (single `.md` task bundle with sleep heart rate and measured minutes; selected workouts carry weather and the course name, interval sessions their fast reps with recovery and every session of the same course; a range over 120 days is summarised by week, over 730 days by month, the last 14 days stay day by day) | ✓ | ✓ | ✗ | shares the task definition for task scope | — | it is the source |
| Read-only queries: workouts / metrics / sleep / food / life events / data health / baselines | ✓ | ✓ per page | `status` gives an overview only | ✓ 16 tools | partial: `/health`, `/workouts/{id}/series` | MCP only |
| Journal writes: injuries, life events, races, shoes, workout feelings, workout type | ✓ | ✓ read/write | ✓ `shoes`, `races`, `set-type`, `hide`, `restore` | ✓ six write tools, each recorded under Recent AI changes and undoable | — | refused |
| Write back to Zepp: a workout's RPE and note (advanced-channel workouts only; the workout is fetched again afterwards to confirm); custom workout names and notes set in Zepp are read back | ✓ | ✓ workout detail, How it felt | ✗ | — | — | n/a |
| Backup, verify, queued restore | ✓ | ✓ | ✗ | — | — | n/a |
| Training plan drafting / sending to the watch | ✓ | ✓ paste the AI reply, week view, per-day tuning; walking, skiing and other types the watch refuses stay on this computer and still show | ✗ | ✓ drafting; publishing needs "Let AI publish training plans directly" | — | refused |
| Post-workout rating | ✓ | ✓ overview card, plan archive | ✗ | ✓ read in `get_training_plan` (`recentFeedback`); written with `annotate_workout` | — | refused |
| Today's journal: caffeine, water, bedtime tags, mood, sick / recovering, period ([how it works](daily-insights.md)) | ✓ kept on this computer, included in backups and "my records" | ✓ journal card on Overview | ✗ | ✗ | — | n/a |
| Off-your-usual card, links, effort %, sleep needed tonight ([how it works](daily-insights.md)) | ✓ compared only with your own usual; says what is missing | ✓ Overview, Body, Training, sleep detail, journal | ✗ | ✗ | — | n/a |
| Year in review: a deck of cards and one image to save; the map only uses cells of about 3° | ✓ | ✓ invitation on Overview (mid-December to end of January), Rings page | ✗ | ✗ | — | n/a |
| Move to a new computer: whole library, food photos and interface preferences in one package (not encrypted, no sign-in details) | ✓ checked before restoring | ✓ Settings, storage | ✗ | — | — | n/a |
| Ready-made questions for AI (MCP prompts) | ✓ | the same questions as today's cards | — | ✓ ten, data selected by the card rules and fetched through the existing tools | — | lists only the workout review and recent sessions, shared workouts only |
| Coach notes (AI memory) | ✓ | ✓ edit / delete / export Markdown; included in the AI handoff `.md` | ✗ | ✓ `propose_coach_note` (takes effect at once, undoable under Recent AI changes) | — | refused |
| Strength progress: per-exercise curves, personal records, weekly sets and volume per muscle group, local exercise names / merges / muscle corrections | ✓ counts only sessions with set records and lists the ones without | ✓ the Strength progress card on the Training page, "same exercise" in Question of the day | ✓ `analyze strength` | ✓ `get_strength_progress` (read-only) | — | refused |
| Analysis: same-route comparison, weekly heart-rate zones, two date ranges | ✓ every metric has source, unit, window and coverage | partial: weekly zones on the Training page, "same route" in Question of the day | ✓ `analyze route` / `zones` / `compare` | ✓ `get_route_comparison`, `get_heart_rate_zone_weeks`, `get_period_comparison` | — | refused |
| Body Age (six habits converted to an age) and blood-test age | ✓ no number without a profile or with too little data | ✓ the Body Age page | ✓ `analyze age` | ✓ `get_body_age` (read-only) | — | refused |
| Bedtime journal and wake-up mood (same entries as the Zepp App) | ✓ pulled in full on sync; entries made here stay on this computer | ✓ morning check-in on Overview, "last night" in Question of the day, bedtime factors on the Sleep page, edit a night from the sleep list | ✗ | ✓ read in `get_sleep_detail` (`bedtimeJournal`) | — | left out |
| Account ownership (one account per library) | ✓ | ✓ | ✓ checked before sync | — | — | n/a |

Legend: ✓ wired; ✗ not wired, use the desktop app; — not done by design.

## Task scope (MCP `--scope task`)

This applies only to an MCP server started with `--scope task` (the desktop app
adds it when **Only shared tasks** is on). The default `full-readonly` scope is
not narrowed by task switches, and the local REST API does not look at tasks at
all. The rules are in the "Access scope" section of
[Command line and MCP](cli-and-mcp.md); this table only lists how each tool is
handled:

| Tool | Inside task scope |
|---|---|
| `list_workouts`, `get_workout_insight`, `get_workout_detail` | Only granted workouts; excluded fields never leave (`get_workout_detail` also drops what could be derived back, such as heart-rate zones and stride); insight baselines are recomputed over the granted set |
| `get_workout_series` | Never returns precise tracks; for a workout where the task excluded any field, per-point series are refused entirely |
| `get_metric_series`, `get_metric_records`, `list_sleep_sessions`, `get_sleep_detail` | Clipped to the granted date window; excluded metrics are refused and excluded fields omitted; metrics that fit no category are refused |
| `get_food_data` | Daily intake totals only (counted as body data), no individual food entries; nothing when the task leaves food out |
| `list_available_metrics`, `list_life_events`, `get_data_health`, `get_baselines` | Whole-library views, refused entirely |
| `get_strength_progress`, `get_route_comparison`, `get_heart_rate_zone_weeks`, `get_period_comparison`, `get_body_age` | Cross-day aggregates that would not be the same conclusion when clipped, refused entirely |
| `get_training_context`, `get_athlete_profile`, `get_training_plan`, `draft_training_plan`, `publish_training_plan`, `propose_coach_note` | Cross-category, cross-date or training-plan ledger, refused entirely |
| Write and action tools (`save_*`, `annotate_workout`, `set_workout_type`, `sync_now`, `export_data`) | Refused entirely |

A task with no workouts selected ("the last N days") has a window that ends
today; export and MCP compute it with the same function
(`ai_tasks::coverage::task_window`).

## Platforms

| Platform | Verified as far as |
|---|---|
| Windows 10 / 11 | Daily use on the maintainer's own account; CI checks and the full test suite |
| macOS (Apple Silicon) | CI on `macos-latest`: format, check, Clippy and all tests pass, and the dmg / app.tar.gz build. The maintainer has no Mac; real-machine behaviour relies on contributors' reports |
| Linux (x86_64) | CI verifies builds and tests. Releases provide deb / rpm / AppImage / Flatpak, and the Docker image has an offline self-check. Arch x86_64 can install `zeppbridge-git` from the AUR. Rendering, sign-in, sync and data display were verified on an Arch/Wayland desktop. See the [Linux guide](../guides/linux.md) |

Only real hardware can settle these, and they have not been checked
systematically: frosted glass in the macOS / Linux WebViews; dragging a file
into an AI chat under Wayland (the drag plugin uses X11 on Linux); "Show in
Explorer" should read "Finder" on macOS and "File Manager" on Linux. Windows MSI
rejects prerelease versions such as `3.0.0-beta.N`, and the CI Windows packaging
job builds NSIS and MSI together, so it only succeeds with a plain version such
as `3.0.0`.

## Known limits

- **Official open platform**: stress, SpO₂, menstrual data, scales and AFib
  have to be requested separately from Zepp; long date ranges are silently
  truncated, so pulls are chunked to ≤90 days; official hourly steps are
  incomplete, so the Advanced data channel's per-minute data stays primary.
  Details in [official API facts](official-api-facts.md).
- **Switching accounts**: one `data` folder holds one account. **Start fresh
  with another account** in Settings moves the current `data` folder aside to
  `data-before-<time>`. When both channels are on with different accounts, the
  desktop logs the official supplementary sync error and the CLI reports it
  under the official channel.
- **Official workout details**: when one is permanently unavailable it is set
  aside and retried later.
- **Workouts edited in the Zepp app**: advanced-data details are fetched once.
  For workouts from the last 30 days, a changed update time in the workout list
  fetches that workout's details again (at most 5 per sync; a failed or
  incomplete response keeps the stored details). Details stored before this
  tracking existed are fetched once more when the workout changed after they
  were stored. Older, hidden and imported workouts are not refetched
  automatically; **Fetch again from the cloud** on a workout's source card
  refetches that one workout, however old. Official-channel details are not
  refetched.
- **Training load balance**: the 7-day, 28-day and acute:chronic values appear
  only when the workout list is complete for every day involved and every
  workout has a load; today is still running and does not count. An older
  library gets this record from its stored workout lists during one local
  reprocess; days whose lists were cleaned up stay blank.
- **Self-update**: silent. The app checks on launch, after each sync (unless it checked in the
  last 10 minutes) and hourly otherwise, and downloads a new version
  in the background (signature-checked); a ring around the top-left logo shows
  progress and glows once it is ready, and it is replaced when the user
  clicks **Update**, which first waits for any sync or backfill to finish. If nobody
  clicks, the update is installed when the app quits, or on the next launch when
  there was no time at exit (macOS waits for the next quit). It is not installed
  unattended when automatic updates are off, the program folder is not writable,
  or the same version was already tried twice. The
  installer build updates through NSIS (passive), the portable build swaps its
  own exe in place, Apple-silicon macOS replaces the `.app`. Linux is left to
  the package manager or a manual download. The portable path needs each release to carry the
  `windows-x86_64-portable` package (`scripts/release/package-portable.ps1`).
- **Upgrades**: one-way; there is no going back. Returning to 2.x only works
  from the pre-upgrade snapshot, and that snapshot is deleted automatically once
  the library is confirmed intact.

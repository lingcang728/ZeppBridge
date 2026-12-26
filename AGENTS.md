# ZeppBridge

Repository engineering rules for `lingcang728/ZeppBridge`. Local maintainer paths, real libraries, and private notes live outside the repository in `../ZeppBridge-private/` when present (read alongside this file; keep working notes there, never inside the repo).

## Workflow & Release Safety

- Develop on `main` (`v3` is frozen; 2.x is EOL). Run `git pull --rebase origin main` before starting and run local gates (`npm run preflight`) before pushing.
- Pushing to `main`, tagging `v*` (triggers CI multi-platform builds and public GitHub Release), and publishing require explicit maintainer approval.
- Parallel worktrees/checkouts MUST use separate `CARGO_TARGET_DIR` paths to avoid build-fingerprint collisions. `cfg(not(windows))` branches are verified only on Linux/macOS CI.
- Executable IPC, theme-token, VChart, keyframe/selector performance, `intlLocale()`, version, doc-link, CLI/MCP contract, and migration guards run in `npm run test:functions`, `npm test`, and `cargo test --workspace --locked` (always pass `--workspace`).
- Add tests for data safety, privacy, interface contracts, migrations, and fixed bugs. Do not add tests that assert copy, style values, or motion parameters.
- The browser preview (`?demo=1`) must look, move, and perform exactly like the desktop build; only the data is synthetic. Demo handlers run on the main thread, so answer within 8 ms (the runtime logs `demo: … blocked the page` when one does not), and never fix or excuse a problem as "preview only". Judge motion and speed on a production build (`vite build` + `vite preview`), not on the dev server.
- While iterating, run only the tests related to the change; leave clippy and the full gates for the finished batch.

## Privacy & Public Hygiene

- Never commit or log tokens, cookies, HARs, precise GPS, real health readings, or Zepp partner PDFs/credentials. Use synthetic test fixtures only.
- Commit messages, public docs, code comments, releases, and issue/PR replies describe only what changed and why in product/code terms—no maintainer-discussion transcripts, internal plan IDs, or local host paths (enforced by `npm run privacy:scan`).
- Never reintroduce removed 2.x LAN capture / MITM flows (`start_capture`, `stop_capture`, `mitm_proxy`).

## Domain Guides (Read Before Editing These Areas)

- **UI / Vue / Design System / i18n**: read [`docs/development/ui-guidelines.zh-CN.md`](docs/development/ui-guidelines.zh-CN.md) ([English](docs/development/ui-guidelines.md)) before adding or modifying screens and components.
- **Zepp Open Platform / Official Channel / Training Plans**: read [`docs/reference/official-api-facts.zh-CN.md`](docs/reference/official-api-facts.zh-CN.md) ([English](docs/reference/official-api-facts.md)) before touching official fetchers, normalizers, or plan publishers.
- **Architecture & Non-Obvious Dev Notes**: [`docs/reference/architecture.zh-CN.md`](docs/reference/architecture.zh-CN.md) ([English](docs/reference/architecture.md)) · [`docs/development/development.zh-CN.md`](docs/development/development.zh-CN.md) ([English](docs/development/development.md)).

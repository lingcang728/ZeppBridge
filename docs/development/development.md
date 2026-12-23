# Developing ZeppBridge

[简体中文](development.zh-CN.md)

Everyday npm scripts live in `package.json`; full local and CI gates live in `scripts/release/preflight.ps1` and `.github/workflows/ci.yml`.

## Non-Obvious Engineering Notes

- **Scoped external styles**: `npm ci` runs `scripts/dev/patch-vue-external-styles.mjs` to patch `@vitejs/plugin-vue` for `<style scoped src="…">`. Re-verify with `npm run test:dev` after upgrading the plugin.
- **Local REST boundary**: desktop `local_api` binds `127.0.0.1` only (`LOCAL_API_ADDRESS`), read-only, no CORS, bearer token required. Only headless `zeppbridge-cli serve` may bind beyond loopback when configured with `ZEPPBRIDGE_LISTEN` and `pull-token`, and `zeppbridge-cli web` when configured with `ZEPPBRIDGE_WEB_LISTEN`; `web` always requires `ZEPPBRIDGE_WEB_TOKEN`.
- **Backend copy contract**: Rust emits stable codes (`err.*`, `ui.*`) plus Chinese fallbacks; the desktop UI renders from codes via `src/i18n/errors.ts` and `src/i18n/backendText.ts` rather than displaying raw backend text.
- **Write coordination**: cross-process SQLite writes take `storage::write_lock`; syncs hold a sync lease across network I/O and acquire the write lock only around DB commits; read-only queries never take the write lock.
- **Derived replay**: changing derived normalizer logic requires bumping `NORMALIZER_REVISION` in `src-tauri/crates/core/src/storage/mod.rs` so existing raw payloads replay.
- **Bundle budget**: `npm run budget:check` guards first-screen critical-path size (`bundle-budget.json`); update only with explicit justification.
- **Silent updater end-to-end check**: test auto-updates against a signed local/release `latest.json` before shipping Windows/macOS updates (see [Code signing](code-signing.md) and [Releases](../releases/README.md)).

# ZeppBridge 开发说明

[English](development.md)

日常脚本见 `package.json`，完整本地与 CI 门禁见 `scripts/release/preflight.ps1` 与 `.github/workflows/ci.yml`。

## 非显而易见的工程约定

- **外部 scoped 样式**：`npm ci` 会跑 `scripts/dev/patch-vue-external-styles.mjs` 修补 `@vitejs/plugin-vue` 对 `<style scoped src="…">` 的支持；升级插件后跑 `npm run test:dev` 验证。
- **本机 REST 边界**：桌面端 `local_api` 仅监听 `127.0.0.1`（只读、无 CORS、Bearer 鉴权）；仅无头 `zeppbridge-cli serve` 可在显式配置 `ZEPPBRIDGE_LISTEN` 与 `pull-token` 后对外监听，`zeppbridge-cli web` 可在显式配置 `ZEPPBRIDGE_WEB_LISTEN` 后对外监听；`web` 始终要求 `ZEPPBRIDGE_WEB_TOKEN`。
- **后端文案契约**：Rust 只发稳定码（`err.*`、`ui.*`）和中文兜底；界面按码渲染（`src/i18n/errors.ts`、`src/i18n/backendText.ts`），不直接展示后端中文原文。
- **跨进程写锁**：跨进程 SQLite 写操作持 `storage::write_lock`；同步全程持 sync lease、仅落库时持写锁；只读查询不拿写锁。
- **派生重放**：改动派生归一化逻辑必须递增 `src-tauri/crates/core/src/storage/mod.rs` 中的 `NORMALIZER_REVISION`，触发已有原始报文重放。
- **首屏预算**：`npm run budget:check` 守首屏关键路径体积（`bundle-budget.json`），确需调整时说明原因。
- **发版与更新验证**：见[代码签名](code-signing.md)与[更新说明规范](../releases/README.md)。

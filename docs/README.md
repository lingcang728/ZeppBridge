# ZeppBridge Documentation / 文档索引

[English](#english) · [简体中文](#简体中文)

---

## English

### Guides

- [Connection guide](guides/connection.md) — Official Zepp authorization vs. Advanced data, first sync, and switching accounts.
- [FAQ](guides/faq.md) — Common questions on sync, macOS first launch, credentials, and troubleshooting.
- [AI & training plans](guides/ai.md) — Hand to AI task bundles, local MCP, and sending plans to your watch.
- [Backup & restore](guides/backup-and-restore.md) — Local snapshots, verification, and queued restore.
- [Life events](guides/life-events.md) — Annotating trips, illnesses, and training blocks alongside health records.
- [Linux guide](guides/linux.md) — deb, rpm, AppImage, Flatpak, AUR, and keyring notes.
- [macOS credentials](guides/macos-credentials.md) — Keychain access and signing notes on macOS.
- [Docker & headless sync](guides/docker.md) — Running `zeppbridge-cli` and `zeppbridge-mcp` without a desktop environment.
- [Self-hosted pull API](guides/self-hosted-pull.md) — Pulling records from a headless instance with `serve` and `pull-token`.
- [SparkyFitness integration](guides/sparkyfitness.md) — Connecting ZeppBridge with SparkyFitness.

### Reference

- [CLI & MCP](reference/cli-and-mcp.md) — `zeppbridge-cli` commands, exit codes, scheduling, and `zeppbridge-mcp` tools and scopes.
- [Security & privacy](reference/security-and-privacy.md) — Data boundaries, local storage, network connections, and redaction rules.
- [Capability maturity](reference/capability-maturity.md) — Feature matrix across core, desktop, CLI, MCP, local REST, and platforms.
- [Architecture](reference/architecture.md) — Workspace crates, database schema, and frontend structure.
- [Device catalog](reference/device-catalog.md) — Supported Amazfit / Zepp device models and recognition rules.
- [Official API facts](reference/official-api-facts.md) — Observed behavior and limits of the Zepp Open Platform API.
- [AI provider assets](reference/ai-provider-assets.md) — Icon and branding notes for AI handoff targets.

### Development & Releases

- [Development guide](development/development.md) — Building, testing, gates, and release workflow.
- [UI guidelines](development/ui-guidelines.md) — Visual tokens, typography, and layout conventions.
- [Code signing](development/code-signing.md) · [Linux packaging](development/linux-packaging.md) · [Motion performance](development/motion-performance-notes.md) · [unstrap mapping](development/unstrap-mapping.md) · [Icon system](design/zeppbridge-icon-system.md)
- [Website deployment](website-deployment.md) — Building and publishing `zeppbridge.com`.
- [Releases & author letters](releases/README.md) — Release notes format and letter archive structure.
- [Archive](archive/minimal-diagnostics-115-137.md) — Historical issue-specific diagnostic notes.

---

## 简体中文

### 使用指南

- [连接指南](guides/connection.zh-CN.md) — Zepp 官方授权与高级数据的区别、首次同步与切换账号。
- [常见问题（FAQ）](guides/faq.zh-CN.md) — 同步、macOS 首次打开、凭据与排查说明。
- [交给 AI 与训练计划](guides/ai.zh-CN.md) — `.md` 任务包、本地 MCP 与训练计划推送到手表。
- [备份与恢复](guides/backup-and-restore.zh-CN.md) — 本地快照、校验与排队恢复。
- [生活事件](guides/life-events.zh-CN.md) — 在睡眠和运动时间线上记录出差、生病与备赛节点。
- [Linux 指南](guides/linux.zh-CN.md) — deb、rpm、AppImage、Flatpak、AUR 与密钥环说明。
- [macOS 凭据说明](guides/macos-credentials.zh-CN.md) — macOS 钥匙串授权与签名注意事项。
- [Docker 与无桌面同步](guides/docker.zh-CN.md) — 在服务器和容器里运行 `zeppbridge-cli` 与 `zeppbridge-mcp`。
- [自托管拉取接口](guides/self-hosted-pull.zh-CN.md) — 使用 `serve` 与 `pull-token` 从无头实例拉取记录。
- [对接 SparkyFitness](guides/sparkyfitness.zh-CN.md) — 与 SparkyFitness 配合使用。

### 技术参考

- [CLI 与 MCP](reference/cli-and-mcp.zh-CN.md) — `zeppbridge-cli` 子命令、退出码、定时任务，以及 `zeppbridge-mcp` 工具与访问范围。
- [安全与隐私](reference/security-and-privacy.zh-CN.md) — 数据边界、本地存储、联网清单与脱敏规则。
- [能力成熟度清单](reference/capability-maturity.zh-CN.md) — 各能力在 core、桌面、CLI、MCP、本机 REST 与各平台上的完成度。
- [架构说明](reference/architecture.zh-CN.md) — Cargo workspace 分层、数据库结构与前端模块。
- [设备目录](reference/device-catalog.zh-CN.md) — 已收录的 Amazfit / Zepp 设备型号与识别规则。
- [官方开放平台接口事实](reference/official-api-facts.zh-CN.md) — Zepp 开放平台实测行为与已知限制。
- [AI 平台图标说明](reference/ai-provider-assets.md) — 交给 AI 入口图标与品牌说明。

### 开发与发版

- [开发文档](development/development.zh-CN.md) — 构建、测试、本地门禁与发版流程。
- [界面规范](development/ui-guidelines.zh-CN.md) — 视觉样式、排版与多语言布局规范。
- [代码签名](development/code-signing.md) · [Linux 打包](development/linux-packaging.md) · [动效性能记录](development/motion-performance-notes.md) · [unstrap 字段映射](development/unstrap-mapping.md) · [图标体系](design/zeppbridge-icon-system.md)
- [官网部署](website-deployment.zh-CN.md) — 构建与发布 `zeppbridge.com`。
- [版本说明与作者来信](releases/README.md) — 发版说明与来信归档目录约定。
- [归档资料](archive/minimal-diagnostics-115-137.md) — 历史特定 issue 的最小诊断说明。

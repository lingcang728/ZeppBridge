<div align="center">
  <img src="src-tauri/icons/icon.png" width="92" height="92" alt="ZeppBridge">
  <h1>ZeppBridge</h1>
  <p><strong>腕上所记，尽归于你。</strong></p>
  <p>把 Amazfit / Zepp 健康数据同步到自己的电脑：离线浏览趋势、整理好交给 AI 讨论，再把训练计划发回手表。</p>

  [![CI](https://github.com/lingcang728/ZeppBridge/actions/workflows/ci.yml/badge.svg)](https://github.com/lingcang728/ZeppBridge/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/github/license/lingcang728/ZeppBridge?color=69b48b)](LICENSE)
  [![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows11&logoColor=white)](#下载安装)
  [![macOS](https://img.shields.io/badge/macOS_Apple_Silicon-preview-999999?logo=apple&logoColor=white)](#下载安装)
  [![Linux](https://img.shields.io/badge/Linux-preview-E95420?logo=linux&logoColor=white)](docs/guides/linux.zh-CN.md)
  [![Version](https://img.shields.io/github/v/release/lingcang728/ZeppBridge?color=8FB348&label=version)](https://github.com/lingcang728/ZeppBridge/releases)

  <p>
    <a href="#下载安装">下载安装</a> ·
    <a href="https://zeppbridge.com/">在线试玩演示</a> ·
    <a href="docs/README.md#简体中文">文档索引</a> ·
    <a href="README.md">English</a>
  </p>
</div>

> [!IMPORTANT]
> ZeppBridge 是独立开源项目，参与 Zepp 开发者合作伙伴项目，并非 Zepp 官方产品。请仅用于你有权访问的账号和数据。

<table>
  <tr>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/overview-zh.png" alt="概览：固定指标、心率、步数与睡眠"></a><br>
      <sub><b>概览</b> · 自选趋势、心率、步数与昨晚睡眠</sub>
    </td>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/sleep-zh.png" alt="睡眠详情：分期与夜间多轨"></a><br>
      <sub><b>睡眠与夜间多轨</b> · 分期、心率、HRV 与血氧同轴对照</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/ai-zh.png" alt="交给 AI：选择数据类别、日期与提问"></a><br>
      <sub><b>交给 AI</b> · 按类别挑日期、查覆盖范围再交接</sub>
    </td>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/plan-zh.png" alt="训练计划周视图：拖动排期与发到手表"></a><br>
      <sub><b>训练计划</b> · 周视图拖动排期，一键发回手表</sub>
    </td>
  </tr>
</table>

<p align="center"><sub>点击任意截图前往 <a href="https://zeppbridge.com/">zeppbridge.com 在线试玩交互演示或观看短片</a>。截图均使用虚构示例数据；内置 16 种界面语言与深浅主题。</sub></p>

## 核心功能

- **本地优先的健康档案。** 手表经手机 Zepp App 上传后，ZeppBridge 将可获取的记录同步到本机 SQLite 数据库，支持离线查看、分批补拉历史与整库校验备份。未测得的时段如实留白，绝不补零。
- **睡眠、恢复与运动深度查看。** 睡眠分期搭配夜间心率 / HRV / 血氧 / 呼吸率多轨同轴展示；运动详情支持泳池逐趟明细、力量逐组与动作进步曲线、徒步爬坡段、结束后心率回落与心率漂移、饮食记录及个人生活事件。
- **今日日记、身体年龄与年度回顾。** 记咖啡因、饮水、饮食、力量训练、睡前习惯、心情和经期，记够天数后可对照睡眠与 HRV；按睡眠、步数、有氧、力量、最大摄氧量和静息心率估算身体年龄（非医学诊断）；年底把一年做成一叠可翻的牌和一张可分享的海报。
- **结构化交给 AI 与本地 MCP。** 按需勾选日期与类别，生成带单位和覆盖说明的脱敏 Markdown 任务包给 ChatGPT / Claude / DeepSeek 等；也可通过随附的本地 stdio MCP 服务（`zeppbridge-mcp`）直接接入 Claude Desktop、Claude Code、Codex 等 AI 工具。
- **把讨论变成手表里的训练计划。** 将 AI 回复或 `.zwo` / `.fit` 训练文件排成周视图，自由拖动调期、细调热身与间歇，确认后将兼容的跑步、骑行、游泳计划直接发到手表。
- **自由导出与生态对接。** 支持导出 JSON、Excel 友好的 CSV（含按时段导出与单次运动每公里分段 / 计圈表格）、分段 GPX 与 FIT，并支持本地裁剪运动与 `.fit` 修正；另可通过自托管拉取接口对接 [SparkyFitness](docs/guides/sparkyfitness.zh-CN.md)（`v1.13.0+`）。

## 开始使用

### 下载安装

从 [GitHub Releases](https://github.com/lingcang728/ZeppBridge/releases) 或 [zeppbridge.com](https://zeppbridge.com/) 获取最新安装包与更新说明。

| 平台 | 安装方式 | 说明 |
| --- | --- | --- |
| Windows 10/11 · x64 | `-Setup.exe`、`.msi` 或便携版 `.zip` | 主要开发与日常使用平台 |
| macOS · Apple Silicon | 打开 `.dmg` 拖入「应用程序」 | 首次打开见下方 [macOS 首次打开](#macos-首次打开) |
| Linux · x86_64 | `.deb`、`.rpm`、AppImage、Flatpak 或 AUR（`paru -S zeppbridge-git`） | 已在 Arch/Wayland 验证，详见 [Linux 指南](docs/guides/linux.zh-CN.md) |
| 服务器 / 无桌面 | `zeppbridge-tools-*.zip`（CLI + MCP）或 Docker | 见下方[没有桌面](#没有桌面服务器与-ai-智能体) |

安装包暂未代码签名，Windows SmartScreen 或浏览器可能提示未知发布者，处理方法及 `SHA256SUMS.txt` 校验见 [常见问题](docs/guides/faq.zh-CN.md#windows-warning)。从旧版 2.x 升级见 [FAQ：从 2.x 升级](docs/guides/faq.zh-CN.md#upgrade-from-2x)；源码构建见 [开发文档](docs/development/development.zh-CN.md)。

### macOS 首次打开

从 [本仓库 Releases](https://github.com/lingcang728/ZeppBridge/releases) 下载 `.dmg` 并拖入「应用程序」后，如系统提示「已损坏，无法打开」，在「终端」执行一次：

```sh
xattr -dr com.apple.quarantine /Applications/ZeppBridge.app
```

该命令仅移除 ZeppBridge 的隔离标记，执行后重新打开应用即可。

### 第一次连接

1. 首次启动可直接用内置示例数据熟悉界面。
2. 在「设置 → 账号与设备」点「连接」，在浏览器中完成 Zepp 官方授权。
3. 回到应用等待首次同步完成。
4. 如需 HRV、压力、血氧、全部运动类型、饮食记录、设备识别与更早历史，再用同一 Zepp 账号的邮箱 / 手机号和密码连接「高级数据」。详见 [连接指南](docs/guides/connection.zh-CN.md)。

### 数据放在哪里

在设置中点「打开数据文件夹」即可直达当前库目录。默认位置：Windows 为 `ZeppBridge.exe` 旁的 `data`，macOS 为 `~/Library/Application Support/com.zeppbridge.ZeppBridge/data`，Linux 通常为 `~/.local/share/zeppbridge/data`（Flatpak / AppImage 见 [Linux 指南](docs/guides/linux.zh-CN.md)）。

### 没有桌面：服务器与 AI 智能体

NAS、服务器或后台 AI 智能体可使用随附或独立打包的 `zeppbridge-cli`、`zeppbridge-mcp`（`zeppbridge-tools-*.zip`），或用 `packaging/docker` 构建无界面镜像。在任意电脑桌面端完成一次登录后迁入凭据即可，详见 [CLI 与 MCP](docs/reference/cli-and-mcp.zh-CN.md)（含 JSON / YAML 配置示例）与 [Docker 指南](docs/guides/docker.zh-CN.md)。

## 隐私与连接

- **本地 SQLite 存储**：健康记录保存在本机数据库，默认不加密。
- **清晰的网络边界**：同步直连 Zepp；官方 OAuth 登录与刷新经由项目授权中转服务，健康数据不经过中转服务器。
- **AI 隐私保护**：交给 AI 前移除账号与设备标识，默认排除精确 GPS；你主动发送给 AI 或经 MCP 客户端查询的数据适用对应服务商条款。
- **离线轨迹优先**：默认在本地画布绘制运动轨迹，仅在你主动开启在线地图时请求 OpenStreetMap 瓦片。
- **零自动遥测**：无后台统计或自动崩溃上报；诊断报告与作者来信均须由你逐项确认后才发送。

完整说明见 [安全与隐私](docs/reference/security-and-privacy.zh-CN.md)；如发现安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告。

## 文档与反馈

- [文档总索引](docs/README.md#简体中文) — 全部使用指南、技术参考与架构说明
- [常见问题](docs/guides/faq.zh-CN.md) · [连接指南](docs/guides/connection.zh-CN.md) · [交给 AI 指南](docs/guides/ai.zh-CN.md) · [备份与恢复](docs/guides/backup-and-restore.zh-CN.md)
- [CLI 与 MCP](docs/reference/cli-and-mcp.zh-CN.md) · [Docker](docs/guides/docker.zh-CN.md) · [自托管拉取](docs/guides/self-hosted-pull.zh-CN.md) · [对接 SparkyFitness](docs/guides/sparkyfitness.zh-CN.md)
- [开发文档](docs/development/development.zh-CN.md) · [参与贡献](CONTRIBUTING.md) · [更新日志](https://zeppbridge.com/changelog/zh.html) · [作者来信](https://zeppbridge.com/letters/)
- [反馈问题或提出建议](https://github.com/lingcang728/ZeppBridge/issues)

## 致谢与许可证

接口研究参考了 [m4ary/zepp-health-cli](https://github.com/m4ary/zepp-health-cli) 与 [Thejuampi/icu](https://github.com/Thejuampi/icu)；运动明细解码参考了 [H3llK33p3r/zepp-fit-extractor](https://github.com/H3llK33p3r/zepp-fit-extractor)。

本项目采用 [MIT License](LICENSE)。第三方代码与素材署名见 [NOTICE](NOTICE)，相关商标归各自权利人所有。

## Star History

<a href="https://www.star-history.com/#lingcang728/ZeppBridge&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date" />
 </picture>
</a>

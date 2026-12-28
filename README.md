<div align="center">
  <img src="src-tauri/icons/icon.png" width="92" height="92" alt="ZeppBridge">
  <h1>ZeppBridge</h1>
  <p><strong>Your watch records. Your own archive.</strong></p>
  <p>Sync Amazfit &amp; Zepp health data to your computer, explore trends offline, hand curated context to AI, and send training plans back to your watch.</p>

  [![CI](https://github.com/lingcang728/ZeppBridge/actions/workflows/ci.yml/badge.svg)](https://github.com/lingcang728/ZeppBridge/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/github/license/lingcang728/ZeppBridge?color=69b48b)](LICENSE)
  [![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows11&logoColor=white)](#download-and-install)
  [![macOS](https://img.shields.io/badge/macOS_Apple_Silicon-preview-999999?logo=apple&logoColor=white)](#download-and-install)
  [![Linux](https://img.shields.io/badge/Linux-preview-E95420?logo=linux&logoColor=white)](docs/guides/linux.md)
  [![Version](https://img.shields.io/github/v/release/lingcang728/ZeppBridge?color=8FB348&label=version)](https://github.com/lingcang728/ZeppBridge/releases)

  <p>
    <a href="#download-and-install">Download</a> ·
    <a href="https://zeppbridge.com/">Try Interactive Demo</a> ·
    <a href="docs/README.md">Documentation</a> ·
    <a href="README.zh-CN.md">简体中文</a>
  </p>
</div>

> [!IMPORTANT]
> ZeppBridge is an independent open-source project participating in the Zepp Developer Partner program, not an official Zepp product. Use it only with accounts and data you are entitled to access.

<table>
  <tr>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/overview-en.png" alt="Overview: pinned metrics, heart rate, steps and sleep"></a><br>
      <sub><b>Overview</b> · Pinned trends, heart rate, steps &amp; sleep</sub>
    </td>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/sleep-en.png" alt="Sleep detail: stages and synced night tracks"></a><br>
      <sub><b>Sleep &amp; Night Tracks</b> · Stages, HR, HRV &amp; SpO₂</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/ai-en.png" alt="Send to AI: pick data categories, dates and prompt"></a><br>
      <sub><b>Send to AI</b> · Pick ranges, inspect coverage &amp; hand off</sub>
    </td>
    <td width="50%" align="center">
      <a href="https://zeppbridge.com/"><img src="docs/assets/readme/plan-en.png" alt="Training plan week view: workouts and watch delivery"></a><br>
      <sub><b>Training Plans</b> · Drag-and-drop week view to your watch</sub>
    </td>
  </tr>
</table>

<p align="center"><sub>Click any screenshot to <a href="https://zeppbridge.com/">try the live interactive demo or watch the short film</a>. All screenshots use synthetic sample data; 16 interface languages and dark/light themes are built in.</sub></p>

## What ZeppBridge does

- **Local-first health archive.** Sync your Amazfit / Zepp records (via the Zepp phone app) into a local SQLite database for offline browsing, long-term history backfill, and full snapshots with integrity verification. Unmeasured periods stay blank—missing metrics are never zero-filled.
- **Deep sleep, recovery & workout inspection.** View sleep stages with synced night tracks (HR, HRV, SpO₂, respiration), pool swimming length tables, strength set progression, hiking climbs, heart-rate recovery and drift, daily vitals, diet intake, and personal life events.
- **Daily journal, body age & year in review.** Log caffeine, water, meals, strength training, bedtime habits, mood, and menstrual cycles, then compare them with sleep and HRV once enough days are recorded; estimate a body age from sleep, steps, cardio, strength, VO₂ max, and resting heart rate (not a medical diagnosis); and flip through your year as a deck of cards that ends in a shareable poster.
- **Curated AI handoff & local MCP.** Build redacted Markdown task bundles with units and coverage notes for ChatGPT, Claude, DeepSeek, Gemini, and more—or connect Claude Desktop, Claude Code, Codex, and other MCP clients directly to the bundled local stdio MCP server (`zeppbridge-mcp`).
- **Training plans back to your watch.** Turn AI replies or imported `.zwo` / `.fit` workouts into a weekly schedule, fine-tune intervals and rest days, and publish compatible running, cycling, and swimming plans directly to your watch.
- **Export freely & connect your ecosystem.** Export JSON, Excel-ready CSV (both date-range tables and single-workout per-km splits / laps), segmented GPX, or FIT; trim workouts or apply local FIT corrections without touching the cloud. Also integrates with [SparkyFitness](docs/guides/sparkyfitness.md) (`v1.13.0+`) via self-hosted pull.

## Get started

### Download and install

Grab the latest installers and release notes from [GitHub Releases](https://github.com/lingcang728/ZeppBridge/releases) or [zeppbridge.com](https://zeppbridge.com/).

| Platform | How to install | Notes |
| --- | --- | --- |
| Windows 10/11 · x64 | `-Setup.exe`, `.msi`, or portable `.zip` | Primary daily-use platform |
| macOS · Apple Silicon | Open `.dmg` and drag to **Applications** | See [macOS first launch](#macos-first-launch) below |
| Linux · x86_64 | `.deb`, `.rpm`, AppImage, Flatpak, or AUR (`paru -S zeppbridge-git`) | Verified on Arch/Wayland; see [Linux guide](docs/guides/linux.md) |
| Server / Headless | `zeppbridge-tools-*.zip` (CLI + MCP) or Docker | See [Without a desktop](#without-a-desktop-servers-and-ai-agents) |

Installers are not code-signed yet, so Windows SmartScreen or browsers may show an unknown-publisher prompt—see [FAQ: download warnings](docs/guides/faq.md#windows-warning) and verify hashes against `SHA256SUMS.txt`. Upgrading from 2.x? See [FAQ: upgrading from 2.x](docs/guides/faq.md#upgrade-from-2x). Building from source? See [Development](docs/development/development.md).

### macOS first launch

If macOS reports *"ZeppBridge is damaged and can't be opened"* after dragging the app from [Releases](https://github.com/lingcang728/ZeppBridge/releases) into **Applications**, run once in **Terminal**:

```sh
xattr -dr com.apple.quarantine /Applications/ZeppBridge.app
```

This removes the quarantine flag for ZeppBridge only, then open the app again.

### First connection

1. Launch ZeppBridge—you can explore sample data before connecting anything.
2. Open **Settings → Account and devices**, click **Connect**, and finish official Zepp authorization in your browser.
3. Wait for the first sync to populate your overview.
4. For additional metrics (HRV, stress, SpO₂, full workout types, food logs, device recognition, and older history), also connect **Advanced data** with the same Zepp account's email/phone and password. See the [Connection guide](docs/guides/connection.md).

### Where your data lives

Use **Open the data folder** in Settings to jump straight to your library. Default paths: `data` next to `ZeppBridge.exe` on Windows, `~/Library/Application Support/com.zeppbridge.ZeppBridge/data` on macOS, and `~/.local/share/zeppbridge/data` on Linux (Flatpak/AppImage details in the [Linux guide](docs/guides/linux.md)).

### Without a desktop: servers and AI agents

For a NAS, server, or headless AI agent, use `zeppbridge-cli` and `zeppbridge-mcp` (shipped alongside the desktop app or as `zeppbridge-tools-*.zip`) or run the Docker image in `packaging/docker`. Sign in once in the desktop app on any machine, then move credentials over—see [CLI and MCP](docs/reference/cli-and-mcp.md) (including JSON and YAML examples) and the [Docker guide](docs/guides/docker.md).

## Privacy and connections

- **Local SQLite storage:** Health records stay on your machine (not encrypted by default).
- **Explicit network paths:** Syncing talks to Zepp; official OAuth sign-in and token refresh pass through the project's authorization relay (health data never passes through the relay).
- **AI privacy controls:** Account and device identifiers are stripped and precise GPS is excluded by default before AI handoff. Any data you choose to send to an AI provider or query through an MCP client follows that provider's terms.
- **Offline maps by default:** Workout tracks render on a local canvas; OpenStreetMap tiles are fetched only if you explicitly opt in.
- **No automatic telemetry:** No background analytics or crash reporting—problem reports and letters to the author are sent only when you review and confirm them.

Full details in [Security and privacy](docs/reference/security-and-privacy.md). Please report vulnerabilities privately per [SECURITY.md](SECURITY.md).

## Docs and feedback

- [Documentation index](docs/README.md) — Complete map of guides, reference docs, and architecture
- [FAQ](docs/guides/faq.md) · [Connection guide](docs/guides/connection.md) · [Handing your data to AI](docs/guides/ai.md) · [Backup & restore](docs/guides/backup-and-restore.md)
- [CLI and MCP](docs/reference/cli-and-mcp.md) · [Docker](docs/guides/docker.md) · [Self-hosted pull](docs/guides/self-hosted-pull.md) · [SparkyFitness](docs/guides/sparkyfitness.md)
- [Development](docs/development/development.md) · [Contributing](CONTRIBUTING.md) · [Changelog](https://zeppbridge.com/changelog/) · [Author letters](https://zeppbridge.com/letters/)
- [Report an issue or suggest a feature](https://github.com/lingcang728/ZeppBridge/issues)

## Acknowledgements and license

API research draws on [m4ary/zepp-health-cli](https://github.com/m4ary/zepp-health-cli) and [Thejuampi/icu](https://github.com/Thejuampi/icu); workout detail decoding draws on [H3llK33p3r/zepp-fit-extractor](https://github.com/H3llK33p3r/zepp-fit-extractor).

Released under the [MIT License](LICENSE). Third-party code and assets are attributed in [NOTICE](NOTICE); trademarks belong to their respective owners.

## Star History

<a href="https://www.star-history.com/#lingcang728/ZeppBridge&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=lingcang728/ZeppBridge&type=Date" />
 </picture>
</a>

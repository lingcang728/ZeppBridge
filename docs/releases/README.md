# 更新说明规范

应用内「已更新到 vX」弹窗（`src/components/shell/UpdateNotice.vue`）显示的就是这里的文件，每一版都按这份规范写。更新清单的渲染只有一份，在 `src/components/shell/ReleaseNotesList.vue`；改样式只改它，所有版本一起生效。

## 发版第一步：先写信

每一版（补丁版也算，[紧急修复](#紧急修复)除外）都要有一封作者来信。信写什么都行，不限于更新；更新说明是单独一张信纸。写信是发版流程，不是界面功能：信装在应用里的信封里寄出，同时归档到官网 `zeppbridge.com/letters`。**信不进 GitHub Release 页**，发布页只写这一版的改动。

- 原稿：`docs/releases/letters/<版本>/zh.md`，作者本人用中文写；`en.md` 由作者审定。其余语言照原稿翻译。
- 格式：普通段落，段与段之间空一行；只认 `**加粗**`，不要标题、列表、链接、HTML。最后一段单独一行写落款（以 `——` 或 `—` 开头），界面会把它排成签名。
- 检查：`npm run letter:check [-- <版本>]`（`scripts/release/check-letter.mjs`）。它不在 CI 里，是发版约定：缺任何一种语言的信都不打 tag。`npm run package:release` 只提醒，自测包可以先打。
- Release 正文只有标题加英文更新说明（`release-core.mjs` 的 `tagMessage`），不接信。

### 读回信、写「上期回音」

用户在信封最后一张信纸上回信（上限 5000 字，最多 3 张截图），存在 D1 的 `letter_replies` 表。维护者用 `scripts/letters/replies.mjs` 操作（需本机 wrangler 已登录；子命令、参数和 `--dry-run` 见脚本源码 / `--help`）：

- **导出与留底**：`export` 导出目录必须在仓库外，回信原文绝不进仓库；执行 `prune`（清理已结案满 180 天的回信，需维护者手动触发）前先 `export` 留底。
- **状态与回执**：`fixed` / `declined` 视为已结案，回执文案会随用户信匣展示。
- **「上期回音」**（`docs/releases/letters/<版本>/echo/zh.md`，可选）：导语为普通段落，每条一行 `- next|later|asking #id: **标题**：一句话`。前缀不翻译，`#id` 小写且全局固定，信纸只渲染 `next` / `later`（`asking` 不显示）。只有允许匿名引用的回信才可以引用原话；写了回音就所有语言都需齐全且 `#id` 顺序一致（`check-letter.mjs` 校验）。

### 一对一回复某一封回信

不用等发版，随时可通过 `replies.mjs show <id>` / `reply <id> --file <仓库外文件>` 回复（上限 2000 字；空文件 = 撤回；先 `--dry-run` 核对 SQL）：

- 非中英文来信须将译文回译给作者过目，确认后再发。
- 回复里**不写对方的个人信息**（名字、邮箱、地点）：持有该设备 install id 的人都能读到作者回复。

### 这一版的邮票（可选）

每一版信封右上角贴一枚邮票，信匣集邮册里收一枚。票面图每版画一张，放 `docs/releases/letters/<版本>/stamp.jpg`（也认 `.webp` / `.png`）；没放就贴默认那枚（海拔山形，`src/components/letters/StampArt.vue`），面值照样印这一版的版本号。

- **只要画**：横版 5:4，至少 1000 × 800，jpg / webp 压到 300 KB 以内。
- **不要**字、面值、边框、齿孔、邮戳：齿孔白边、右上角面值（版本号）、邮戳都由界面画（`PostageStamp.vue` / `Postmark.vue`），每版版式一致。
- 右上角留一块不太花的地方，面值压在那里。

## 文件

- 一版一个目录：`docs/releases/<版本>/<locale>.md`，16 种界面语言各一份（zh、en、es、nl、pt-BR、pt-PT、de、ru、hi-IN、fr、it、pl、ko、ca、ja、zh-TW；繁体 zh-TW 从 3.1.1 起，韩语 ko 从 3.2.1 起（界面从 3.3.0 起），加泰罗尼亚语 ca 与日语 ja 从 3.4.0 起；之前的版本是 12 至 14 种）。
- 官网更新日志 `zeppbridge.com/changelog/` 也从这些文件生成（`scripts/site/changelog.mjs`，部署时由 `finish-dist.mjs` 写出），**只收已经打了 `v<版本>` 标签的版本**。3.0.1 是单文件旧格式 `docs/releases/3.0.1.md`，按 `## 中文` / `## English` 分段。3.0.1 以前的历史在仓库根目录的 `CHANGELOG.md`（已冻结）。
- 发版时把 `src/services/updateNotice.ts` 里的 `BUNDLED_VERSION` 和 glob 目录一起改成新版本；`updateNotice.test.ts` 会检查各语言齐全（繁体缺了回落简体）、和应用版本一致。
- 开发时先写 `zh.md` 和 `en.md`，其余语言照中文翻译。缺语言时弹窗回落英文，但测试会挂，所以打 tag 前要翻齐。

## 紧急修复

登录、同步、数据安全这类等不起的问题走这条：只放这一个修复，免写信，更新说明只写中英，应用自动安装。新功能和一般修复不走。

1. 从最近的正式版拉分支：`git switch -c hotfix/3.5.1 v3.5.0`，只放这一处修复。
2. `node scripts/release/prepare-hotfix.mjs 3.5.1 "为什么紧急"`：改版本号（含两个锁文件和 Flatpak 日期），写 `docs/releases/3.5.1/urgent.txt` 和中英说明底稿。
3. 写完 `zh.md`、`en.md`，重切字体（`python scripts/assets/subset-fonts.py`，说明里可能有新字），跑门禁，本地打包自测。测试和签名一步都不省。
4. 维护者同意后打附注标签并推送：`node scripts/release/tag-message.mjs 3.5.1 | git tag -a v3.5.1 --cleanup=verbatim -F -`。CI 看到 `urgent.txt`，会在 `latest.json` 写上 `urgent: true`。
5. 把分支合回 `main`，免得下一版又带着同一个问题。

应用一侧（`src-tauri/src/updates/urgent.rs`）：每小时查一次；下好后等窗口收进托盘或最小化满 3 分钟、没有同步在跑、没有打开的弹窗和没写完的字，就自己装，重启后仍留在托盘或最小化。下面几种情况照旧等用户点：关了自动更新、程序目录要管理员权限（MSI 等）、这次运行已经自动装过一次没成。Linux 不自己更新。

`urgent` 只对当前最新的那一版有效：紧急版之后又发了普通版，还没更新的人看到的是普通版。

## 每一行怎么写

```markdown
- 修复：**一句话说清改了什么（#136）**：后面补一两句细节。
- 改进：**……**。……
- 新增：**……**。
```

- **一条一行**，以 `- ` 开头，前缀固定：`新增：` / `改进：` / `修复：`（英文 `Added:` / `Improved:` / `Fixed:`；其他语言照 `releaseRows` 认得的词写，认不出的归到「更新」组）。弹窗按「新增 → 改进 → 修复」分组显示，文件里的顺序就是组内顺序。
- **开头一小段用 `**加粗**`**：读者扫一眼加粗就知道这条讲什么。每条只加粗一处，别整句加粗。
- 加粗之后最多两句，写用户看得到的变化，不写实现。issue 编号放在加粗里或句末。
- 只支持 `**加粗**`；不支持链接、图片、表格、HTML（更新清单里的文字永远按纯文本渲染，见 `emphasis()`）。`##` 标题行会被忽略，不要用来分段。
- 不夸大、不承诺：说「会」之前先确认已经做到；涉及官方接口的措辞对照 [`official-api-facts`](../reference/official-api-facts.zh-CN.md)。

## 弹窗的样式约定

- 弹窗不描外框；`ModalDialog` 面板自身不显示焦点框（启动时弹出会被当成键盘聚焦）。字号与颜色见 `ReleaseNotesList.vue`（MiSans 只打包 400 / 700，层次靠字号和颜色）。
- 中文行里加粗段别以「」或括号收尾再接冒号（会排成「」：」）；用逗号或句号接后文。
- 需要先讲一件事再看改动时，用 `leadsWithWhyHalfData` 这类开关加一页，正文组件用卡片 / 小标签，不要写成大段文字。

## 怎么发

1. 版本号统一（`node scripts/release/check-version-consistency.mjs <版本>`），切 `updateNotice.ts` 的 `BUNDLED_VERSION` 和 glob，所有语言的更新说明和信齐全（`check-letter.mjs` 过），`npm run preflight` 全绿。
2. `npm run package:release` 打本地 Windows 包自测（只出 NSIS 安装包和便携 exe）。
3. 提交、`git push origin main`，等 main 的 CI 绿。改到打包相关文件（依赖、tauri 配置、`rust-toolchain.toml`、`packaging/`、发版脚本、工作流）时，这一次 CI 会顺带把三平台安装包实际打一遍，打包有问题在这里就暴露，不必等到打标签。
4. 打附注标签并推送。CI 随即构建 Windows（NSIS、MSI、便携 zip）、macOS（Apple Silicon dmg）、Linux（deb、rpm、AppImage）和 Flatpak，外加 CLI / MCP 工具包、`SHA256SUMS.txt` 和构建来源证明，创建 GitHub Release 并签 `latest.json`，已装用户随即收到更新：

   ```bash
   node scripts/release/tag-message.mjs 3.1.1 | git tag -a v3.1.1 --cleanup=verbatim -F -
   git push origin v3.1.1
   ```

## GitHub Release / tag 说明

tag 说明用英文（它随安装包发出去），内容就是标题加 `en.md`（`tag-message.mjs` 生成），同样一条一行、开头加粗；第一行是应用内更新提示；**不接作者来信**。正文里有 `##` 标题，所以要加 `git tag --cleanup=verbatim`。合入了外部 PR 的版本，正文末尾加一节 Contributors 列出作者。

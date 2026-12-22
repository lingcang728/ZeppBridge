# 能力成熟度清单（v3.3）

[English](capability-maturity.md)

> 每项能力在 core / 桌面 / CLI / MCP / 本机 REST 里接通到哪一步、任务范围（MCP `--scope task`）管不管得到、在哪些平台上验过、还有什么已知限制。「验证」一栏只写真跑过的，推断的不写。

## 一览

| 能力 | core | 桌面 | CLI | MCP | 本机 REST | 任务范围 |
|---|---|---|---|---|---|---|
| 高级数据同步 / 历史补拉 | ✓ | ✓ 手动、自动、首连后补 180 天 | ✓ `sync` | ✓ `sync_now`（调用 CLI 同步） | — | 拒绝 |
| 官方开放平台授权与拉取 | ✓ | ✓ 授权经 Cloudflare 中转 | ✓ 使用桌面授权同步和续期：`sync`、`sleep-history`、`workout-details` | `sync_now` 走 CLI | — | 不适用 |
| 导入（保留轨迹分段的 GPX、包含多场运动或力量组的 FIT、Strava 导出包、Apple 健康；Beta 实验室里的 unstrap 备份，手动或从关联的文件夹自动导入） | ✓ | ✓ | ✗ | — | — | 不适用 |
| 训记力量训练导入（Open API，保留原名，按变式标注主辅肌群，含计时组、自重组和组合训练子组；重导就地更新，可选把组补进重叠的手表运动；只进本机，可整批撤销） | ✓ | ✓ 运动页「导入」里填 Key | ✓ `import-xunji` | ✓ `import_xunji`（调用 CLI） | — | 拒绝 |
| 手动录入体重 / 体成分、删掉错误称重（只改本机，删掉的同步称重重放后也不回来，可恢复） | ✓ | ✓ 身体页「称重」 | — | — | — | 不适用 |
| 本地重解析 | ✓ | ✓ 启动时按修订号自动、设置里手动 | ✓ `reprocess` | — | — | 不适用 |
| 数据导出（JSON / CSV 的睡眠按醒来日筛选，含实测分钟平均心率 / 带分段的 GPX / 含力量组的 FIT；单次运动表格 CSV（摘要与天气、公里详情含步幅、间歇详情，间歇也能单独导出）；设置页按时段导出 CSV；「带走我的一切」；Beta 实验室里的 unstrap zip） | ✓ | ✓ | ✓ `export`（JSON / CSV / GPX / FIT） | ✓ `export_data`（JSON，最多 366 天） | — | 拒绝 |
| 本地修正：用改好的 FIT 替换一场运动（逐组可选用文件或云端的）、裁掉运动的头尾、隐藏误判的小睡；都能撤销，入库的记录不动 | ✓ | ✓ | ✓ `fit-override`（整份文件）；`export --include-hidden` | 读到的就是修正后的 | 读到的就是修正后的 | 不适用 |
| 交给 AI（单个 `.md` 任务包，睡眠会话含平均心率与采样分钟数；选中的运动带天气、课程名，间歇课带快段与恢复和同一课程的历次；范围超过 120 天按周汇总、超过 730 天按月，最后 14 天仍逐条） | ✓ | ✓ | ✗ | 和任务范围共享任务定义 | — | 是它的来源 |
| 只读查询：运动 / 指标 / 睡眠 / 饮食 / 生活事件 / 数据健康 / 基线 | ✓ | ✓ 各页面 | `status` 只给概况 | ✓ 16 个工具 | 部分：`/health`、`/workouts/{id}/series` | 只管 MCP |
| 履历写入：伤病、生活事件、比赛、跑鞋、运动感受、运动类型 | ✓ | ✓ 读写 | ✓ `shoes`、`races`、`set-type`、`hide`、`restore` | ✓ 六个写工具，每一次都记进「AI 最近的改动」、可撤销 | — | 拒绝 |
| 写回 Zepp：运动的 RPE 和备注（只限高级通道同步来的运动；写完从云端重取这一场确认）；Zepp 里改过的运动名和备注会读回来 | ✓ | ✓ 运动详情「你的感受」 | ✗ | — | — | 不适用 |
| 备份、校验、排队恢复 | ✓ | ✓ | ✗ | — | — | 不适用 |
| 训练计划起草 / 发到手表 | ✓ | ✓ 粘贴 AI 回复、周视图、单天精调；走路、滑雪这类手表收不下的只存本机、照常显示 | ✗ | ✓ 起草；发布要打开「允许 AI 直接发布训练计划」 | — | 拒绝 |
| 跑后打分 | ✓ | ✓ 概览小卡、计划留档 | ✗ | ✓ `get_training_plan` 里读（`recentFeedback`），`annotate_workout` 写 | — | 拒绝 |
| 力量进步：单动作曲线、个人纪录、每周肌群组数与容量、动作本地名 / 归并 / 肌群修正 | ✓ 只算有逐组记录的场次，缺的列出来 | ✓ 训练页「力量进步」卡，今日一问「力量同动作」 | ✓ `analyze strength` | ✓ `get_strength_progress`（只读） | — | 拒绝 |
| 分析：同路线对比、心率区间周分布、两段时间对比 | ✓ 每项带来源、单位、时间窗、覆盖 | 部分：训练页的周区间、今日一问「同一路线」 | ✓ `analyze route` / `zones` / `compare` | ✓ `get_route_comparison`、`get_heart_rate_zone_weeks`、`get_period_comparison` | — | 拒绝 |
| 年龄魔方（六项习惯换算成年龄）与血检年龄 | ✓ 没填资料或数据不够就不出数 | ✓ 年龄魔方页 | ✓ `analyze age` | ✓ `get_body_age`（只读） | — | 拒绝 |
| 睡前日志与睡醒心情（Zepp App 同一份） | ✓ 同步时拉回全部；在这里记的只存本机 | ✓ 首页早安打卡、今日一问「昨晚」、睡眠页睡前因素、睡眠列表上改一晚 | ✗ | ✓ `get_sleep_detail` 里读（`bedtimeJournal`） | — | 不带 |
| 交给 AI 的提问模板（MCP prompts） | ✓ | 同题的「今日一问」 | — | ✓ 十个，数据按发牌规则挑好，经现有工具取 | — | 只列复盘这次和近几次对比，只看授权的运动 |
| 教练笔记（AI 记忆） | ✓ | ✓ 改 / 删 / 导出 Markdown；交给 AI 的 `.md` 自动带上 | ✗ | ✓ `propose_coach_note`（立即生效，可在「AI 最近的改动」里撤销） | — | 拒绝 |
| 账号归属（一个库一个账号） | ✓ | ✓ | ✓ 同步前核对 | — | — | 不适用 |

图例：✓ 已接通；✗ 没接、要用得去桌面；— 按设计不做。

## 任务范围（MCP `--scope task`）

只对以 `--scope task` 启动的 MCP 生效（桌面打开「只给共享任务」时会加上它）。默认的 `full-readonly` 不受任务开关收窄，本机 REST 也不看任务。细则见[命令行与 MCP](cli-and-mcp.zh-CN.md) 的「访问范围」一节，这里只列每个工具的处理方式：

| 工具 | 任务范围里 |
|---|---|
| `list_workouts`、`get_workout_insight`、`get_workout_detail` | 只看授权的运动；排除的字段不出去（`get_workout_detail` 连心率区间、步幅这类能算回来的也去掉）；洞察基线按授权集重算 |
| `get_workout_series` | 精确轨迹一律不给；任务排除了任一字段的运动，逐点序列整个拒绝 |
| `get_metric_series`、`get_metric_records`、`list_sleep_sessions`、`get_sleep_detail` | 裁到授权日期窗；排除的指标拒绝、排除的字段不出现；归不进任何类别的指标拒绝 |
| `get_food_data` | 只给按天摄入合计（归身体类），不给逐条饮食；任务关掉饮食就都不给 |
| `list_available_metrics`、`list_life_events`、`get_data_health`、`get_baselines` | 整库视角，整体拒绝 |
| `get_strength_progress`、`get_route_comparison`、`get_heart_rate_zone_weeks`、`get_period_comparison`、`get_body_age` | 跨日聚合，裁到授权日期就不是同一个结论，整体拒绝 |
| `get_training_context`、`get_athlete_profile`、`get_training_plan`、`draft_training_plan`、`publish_training_plan`、`propose_coach_note` | 跨类别、跨日期或训练计划账本，整体拒绝 |
| 写入和动作工具（`save_*`、`annotate_workout`、`set_workout_type`、`sync_now`、`export_data`） | 整体拒绝 |

没选运动的任务（「最近 N 天」）窗口截止到今天，导出和 MCP 用同一个函数算（`ai_tasks::coverage::task_window`）。

## 平台

| 平台 | 验证到哪一步 |
|---|---|
| Windows 10 / 11 | 维护者本人账号日常使用；CI 检查与全部测试 |
| macOS（Apple 芯片） | CI 的 `macos-latest`：格式、检查、Clippy、全部测试通过，dmg / app.tar.gz 能打出来。维护者没有 Mac，真机表现靠贡献者反馈 |
| Linux（x86_64） | CI 验证编译和测试，发布提供 deb / rpm / AppImage / Flatpak，Docker 镜像有离线自检。Arch x86_64 可从 AUR 安装 `zeppbridge-git`；已在 Arch/Wayland 真机验证界面渲染、登录、同步与数据显示。见 [Linux 指南](../guides/linux.zh-CN.md) |

只有真机才验得出、还没系统验过的：Mac / Linux WebView 里的毛玻璃效果；Wayland 下把文件拖进 AI 对话框（拖文件插件在 Linux 走 X11）；「在资源管理器里显示」在 Mac 应叫「访达」、Linux 应叫「文件管理器」。Windows 的 MSI 不接受 `3.0.0-beta.N` 这种预发布版本号，而 CI 的 Windows 打包一次同时出 NSIS 和 MSI，所以只有 `3.0.0` 这种纯数字版本号才打得过。

## 已知限制

- **官方开放平台**：压力、血氧、经期、体重秤、房颤要另外向 Zepp 申请；长日期范围会被静默截断，所以按 ≤90 天分块拉；官方的每小时步数不全，以高级数据的逐分钟数据为主。详见[官方接口事实](official-api-facts.zh-CN.md)。
- **换账号**：一个 `data` 只装一个账号。设置里的「换个账号从头开始」会把当前 `data` 挪到 `data-before-时间`。两条渠道配置成不同账号时，桌面端将官方补充同步错误写入日志，CLI 在官方渠道结果中报告。
- **官方运动明细**：某条永久拿不到时会先放下，隔段时间再试。
- **在 Zepp App 里改过的运动**：高级数据的明细存过一次后不再拉；最近 30 天的运动，列表里的修改时间变了就重拉那一场（每轮同步最多 5 场，拉不到或不完整就留着原来的）。记账之前就存下的明细，修改时间晚于拉取时间的也重拉一次。更早的、隐藏的、导入的不自动重拉；运动详情的「来源信息」里有「从云端重取」，点一下只重拉这一场，早于 30 天的也行。官方通道的明细不重拉。
- **运动负荷平衡**：7 天、28 天和急慢比只在那几天的运动列表都拉全、每场都有负荷值时才出；今天还没过完，不算。旧库在一次本地重解析时从留存的运动列表补出这份记录，列表已经清掉的日子补不出。
- **自更新**：静默——打开就查，有新版本就在后台下载（验签），左上角标志外圈画进度、下好后亮一圈；用户点「更新」才替换，替换前先等同步 / 补拉结束。安装版走 NSIS（passive），便携版原地换 exe，Apple 芯片的 macOS 换 `.app`；Linux 交给包管理器或手动下载。便携版要求每次发版都带 `windows-x86_64-portable` 包（`scripts/release/package-portable.ps1`）。
- **升级**：单向，升上去回不去；回 2.x 只能用升级前快照，而快照在库确认完好后会自动删掉。

# unstrap 备份 → 本机库的映射

Beta 实验室「从 unstrap 导入」读的是 unstrap（Helio Strap 的开源伴侣应用）的备份 zip：一张表一个 CSV，按**列名**读，表头之外的列顺序不重要，缺列就是没有。本页是逐表的口径，改导入代码之前先改这里。

代码：运动在 `src-tauri/crates/core/src/import/unstrap.rs`，健康样本在 `import/unstrap_health.rs`，落库在 `storage/imports.rs` 和 `storage/import_health.rs`。

## 总规矩

- **只补空档，Zepp 为准。** 同一分钟本机已经有这个指标的样本（不管哪台设备）、同一天已经有这个日指标、时间上和本机已有的睡眠 / 运动重叠——都不收，算「本机已有」。所以导入永远不会改掉一条从 Zepp 同步来的数据，重复导入同一份备份也不会多出东西。
- **来源标记**：设备号写 `unstrap`，`source_scope` 是 `device`；运动另在 `workout_imports` 里记来源。
- **一次导入一批**（`import_batches`，来源 `unstrap`）。健康样本行带 `import_batch_id`（迁移 v51），运动页「导入记录」里撤销这一批时，运动和健康样本一起删。
- **保留期清理不删导入的数据**（和导入的运动一样：那是用户自己带进来的）。重放只按 `raw_record_id` 删，导入的行没有报文，重放不碰。
- **导入的不算「云端拉到哪了」**：各流的「最新样本」（`stream_freshness`）跳过 `import_batch_id` 非空的行。同步前的探测拿本机最新心率去问云端有没有更新的；备份里比 Zepp 新的心率要是算进去，同步会被误判成「云端没有新数据」。
- **时间**：CSV 里的 `epoch` 是 UTC 秒；按天的表用它自己的 `date` 列（unstrap 记下的本地日），**没有 `date` 列的老备份那张表整张跳过**，不拿时区去猜是哪一天。逐分钟步数是例外：合计是本机自己加出来的，归日按本机时区，和界面上的逐分钟样本一个口径。
- **不编数据**：空格子是没有；超出生理范围的值丢掉（心率 25–250 bpm、血氧 50–100%）；读不懂的行照实计入「读不出」。
- **三条禁令照守**：官方 / 第三方的 HRV 分不清统计量就不进 SDNN / RMSSD 列；Charge / 准备度这类分数不拿别的东西顶；不从稀疏血氧反算 ODI。unstrap 自己算的分数一律不导入，不顶替 Zepp 的。

## 关联备份文件夹

unstrap 的自动备份每天写一份 `unstrap-backup-<日期>.zip`；用 Syncthing 之类把那个文件夹同步到电脑，在 Beta 实验室里关联它，之后自动导入。代码在 `storage/unstrap_folder.rs`（认文件、记状态）和 `src-tauri/src/unstrap_folder.rs`（定时看一眼）。

- 只看文件夹这一层里名字对得上、最新的一份（按修改时间，一样就按名字）；最近 30 秒里改过的先不读，同步软件可能还在写。只读，不改、不删里面的任何文件。
- 同名、同大小、同修改时间算同一份，不重读；读不了的也记下，等它变了或者来了新的一份再试。
- 合并就是手动导入那一套，没有另外的规则；什么都没补进来时不留批次。
- **撤销它导入的任何一批就停下**，要手动继续：下一份备份里还是那些数据，接着导等于撤不掉。
- 状态记在 `app_meta` 的 `unstrap_folder`（路径、上次那一份的结果、自动导入的批次号），路径不出本机。

## 收的表

| 表 | 用到的列 | 进哪里 | 口径 |
|---|---|---|---|
| `workout.csv` + `workout_hr.csv` | `start_epoch` `end_epoch` `sport_type` `exercise_seconds` `calories` `avg_hr` `max_hr`；心率 `epoch` `bpm` | `workouts` + 逐点心率 | 心率带自己记的运动。`workout_deleted.csv` 里的（用户在 unstrap 里删的）不导。训练效果、训练负荷、VO₂max 是带子 / unstrap 的算法结果，不收。 |
| `app_workout.csv` + `app_workout_hr.csv` + `app_workout_route.csv` | 起止、`sport_type`、`pauses`（`起-止` 秒对，逗号分隔）、`avg_hr` `max_hr`、`distance_m` + `distance_from_steps`、`total_kcal`；轨迹 `epoch` `lat` `lon` `altitude_m` | `workouts` + 逐点心率 / 轨迹 / 暂停 | 手机上开始的运动。和带子那条起点两分钟内的并成一条，以手机为准、缺的从带子补。心率和轨迹同一秒的并成一个样本点（不拆成一行只有心率、一行只有坐标）。按步数估出来的距离（`distance_from_steps = true`）不要。 |
| `heart_rate.csv` | `epoch` `bpm` `source` | `metric_samples`：`heart_rate`，bpm | 只收 `source = 0`（带子存的历史，一分钟一条）；`1` 是运动时手机实时收到的，运动导入已经带了。 |
| `spo2.csv` | `epoch` `percent` | `metric_samples`：`spo2`，% | 带子测的单点血氧。夜间连续血氧 `sleep_spo2.csv` 不收（见下）。 |
| `hrv.csv` | `epoch` `milliseconds` | `metric_samples`：`hrv_rmssd`，ms | 夜间 HRV。unstrap 的 `hrv` 表只从带子的 RMSSD 记录（GDSP 类型 73）写入，SDNN 另在 `hrv_sdnn.csv`，所以统计量是确定的 RMSSD，和云端夜间 RMSSD 是同一个指标。有效范围 1–400 ms，和解码云端的口径一致。 |
| `activity_minute.csv` | `epoch` `steps` | `metric_samples`：`steps_hourly`，steps（记在那个小时开头）；`daily_metrics`：`steps`，steps | 带子的逐分钟记录和 Zepp 旧通道明细是同一种硬件记录（每分钟 8 字节、第 3 字节是步数），本机的每小时步数本来就是那份明细按小时加出来的、逐日等于当天总步数，所以加总是同一个口径，不是派生。按本机时区归小时、归日（和界面上所有逐分钟样本一样）。255 是带子还没写的分钟（填充值），算读不出。只收落在数据首尾之间的整天：备份第一条之前、最后一条之后带子可能还在记，半截的合计落库后会被「本机已有就不收」永远钉住；每小时只收这些整天里的。合计是 0 的小时 / 天不收（没戴不等于没走）。哪天本机已经有步数（Zepp 的），那天的总数和每小时都不收，每小时加起来才和当天总数对得上。 |
| `resting_hr.csv` | `date` `bpm` | `daily_metrics`：`resting_hr`，bpm | 按 `date` 列落本地日。 |
| `sleep_session.csv` + `sleep_stage.csv` + `sleep_edit.csv` | 起止、`nap`、`deep_min` `light_min` `rem_min` `awake_min` `wake_count`；阶段 `session_start_epoch` `start` `end` `stage`（0 清醒 1 浅 2 深 3 REM） | `sleep_sessions` + `sleep_stages`，id `unstrap:<起点秒>` | 小睡（`nap = true`）不收：本机小睡另有一套，一期不接。`score` 不收（不顶替 Zepp 的睡眠分）。用户在 unstrap 里删掉的（`sleep_edit.deleted`）不收，改过起止的用改过的。分钟数照表里的，空就是没有；阶段条按表里的顺序，不按总量拼。 |

## 不收的表（及原因）

| 表 | 原因 |
|---|---|
| `hrv_sdnn.csv` | 是 SDNN，但本机的 `hrv` 是 Zepp 自己的口径；带子的 SDNN 塞进去会和它混成一条线。 |
| `stress.csv` | 本机的全天压力是按天的最小 / 平均 / 最大，逐条压力没有对应的列；从逐条值算日均是派生，不做。 |
| `breath_rate.csv` | 本机呼吸率是按晚的一个值，逐条均值是派生。 |
| `skin_temperature.csv` | 不写。Zepp 只给每晚相对基线的偏移（`skin_temp_deviation`），没有 unstrap 要的逐条皮温读数。 |
| `activity_extended.csv` | 逐分钟热量、距离、站立等；没核对过和 Zepp 的日热量、日距离是不是同一个口径，加总当派生，不做。 |
| `pai.csv` | 分数，不顶替 Zepp 的 PAI。 |
| `sleep_spo2.csv` / `osa_result.csv` / `osa_event.csv` | 禁令：不从稀疏血氧反算 ODI；OSA 结果是 unstrap / 带子的算法分数。 |
| `strap_readiness.csv` / `night_metrics.csv` / `habit_age_week.csv` / `daily_energy.csv` / `sport_effect.csv` / `recovery_hr.csv` | unstrap 自己算的。 |
| `daily_max_hr.csv` / `health_alert.csv` / `wear_event.csv` | 本机没有对应的表。 |
| `check_in.csv` / `day_tag.csv` / `badge.csv` / `week_result.csv` / `personal_best.csv` / `saved_workout.csv` / `exercise.csv` / `app_workout_set.csv` / `app_workout_round.csv` / `app_workout_dismissed.csv` / `settings.json` | unstrap 应用自己的记录和设置。 |

## 导出给 unstrap

反方向（`export_unstrap/`）写成 unstrap「恢复」能直接吃的包：它只补手机上没有的行，导几次都一样。没有的格子留空，不填 0；同一时刻 / 同一天几台设备都有时只写一条（unstrap 按时刻 / 日为键），日值取总览显示的那条。按天的表写 `date` 列，零点那一列按本机时区。

| 表 | 来自 | 口径 |
|---|---|---|
| `workout.csv` + `workout_hr.csv` | 运动 | 起止、运动类型（按 unstrap 的编号，认不出写通用「活动」223）、运动时长、热量、平均 / 最大 / 最低心率、步数、逐秒心率。Zepp 的训练负荷、VO₂max、训练效果不写——那几列在 unstrap 里是带子自己的算法结果。 |
| `heart_rate.csv` | `heart_rate` 样本 | `source = 0`（带子存的历史）。 |
| `hrv.csv` / `hrv_sdnn.csv` | `hrv_rmssd` / `hrv` 样本 | RMSSD 进 `hrv`（unstrap 的恢复用它），SDNN 进 `hrv_sdnn`，两种统计量不混。 |
| `stress.csv` / `spo2.csv` | `stress` / `spo2` 样本 | 原值。 |
| `activity_minute.csv` | 旧通道逐分钟明细（`band_data:detail` 报文） | 和带子的类型 1 是同一种 8 字节记录，原样换列：步数、强度、类型（低 4 位）、心率（30–220 以外留空）。全 0xFF 的填充分钟跳过。几块表同一天都有时取戴着的分钟最多的那块。 |
| `resting_hr.csv` / `daily_max_hr.csv` | `resting_hr` / `device_max_hr` 日值 | |
| `sleep_session.csv` + `sleep_stage.csv` | 睡眠和分期、小睡分期 | 同一晚几条重叠时留最长的那条（unstrap 也不收重叠的）。小睡是主睡上挂的小睡分期，间隔不到 5 分钟的并成一次，各阶段分钟数从分期加。主睡算醒来那天，小睡算开始那天。 |
| `breath_rate.csv` | `respiratory_rate` 日值 | Zepp 一晚一个值；unstrap 取睡眠里的样本求平均，所以记在那晚主睡的正中间。 |
| `pai.csv` | `pai_daily` `pai_total` `device_resting_hr` `device_max_hr` | 过完的天记在最后一分钟（unstrap 取一天里最后一条）；今天记在今天最新一个心率样本的时刻，今天还没有心率就不写。四个值缺一个就不写。 |
| `strap_readiness.csv` | `readiness` 和四项分（HRV / 静息心率 / 皮温 / 呼吸紊乱）、`sleep_hrv` `sleep_rhr` | Zepp 的准备度就是带子自己那套，正好对上 unstrap 留给带子准备度的表；`algorithm_version` 写 `zepp`。 |

`resting_hr` / `daily_max_hr` / `strap_readiness` 在 unstrap 里一天一条、有了就不再改，所以还没过完的今天不写，免得把半天的值钉死；它们第二天随下一份包补上。

### 推送里的增量包

推送目标打开 `unstrap` 时，每轮多传一个 `unstrap/recent.json`：最近 7 天（含今天，从首日本机零点起）的同一批表，`{ "format": 1, "from": 首日, "files": { 表名: CSV } }`。手机上的 unstrap 从站点的 `/v1/unstrap` 读它、当成恢复包导入；7 天是为了手机隔几天没打开也接得上，重叠的行 unstrap 不会重复收。内容没变就不重发。站点还是旧模板、这条路径回 404 时只跳过这一个对象，下轮再试。

## 还没用真实备份核对的

这份映射按 unstrap 源码（`CsvTables.kt` / `CsvImporter.kt`）定的，测试用的是合成数据。拿到一份真实的 `unstrap-backup-*.zip` 后要核对：`heart_rate.csv` 的 `source` 取值分布、`resting_hr.csv` 是否总有 `date` 列、睡眠阶段的边界是否和会话起止对齐。

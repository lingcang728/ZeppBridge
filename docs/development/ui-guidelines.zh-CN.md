# ZeppBridge 界面规范

[English](ui-guidelines.md)

视觉 token 以 `src/styles/tokens.css` 为唯一来源，通用组件在 `src/components/`。深浅主题 token 对齐、VChart 绑定、首页零 ECharts、关键帧与通配选择器、`intlLocale()` 由 `npm run test:functions` 自动校验；焦点环、原生控件和图表取色等外观约定靠看界面把关。

## 不可约的产品与界面准则

- **真实优先**：缺失值显示 `—` 或明确空态，绝不填 `0`；缺测日断开折线（`connectNulls: false` / `calendarAxis: true`）；少于 2 个点不画趋势；无实测区间不画零宽阴影带。
- **同步时间 ≠ 样本时间**：云端拉取时间与设备测量时间分开表达。
- **不下医疗结论**：只给事实、覆盖率（N 天中 M 天有记录）与证据，不编造综合恢复结论或医疗/训练处方。
- **控件统一**：2–5 项用 `SegmentTrack`，长列表用 `CapsuleWheel`，开关用 `GlassSwitch`，数字/日期用 `WheelColumn` / `WheelDatePicker`（仅运动类型 `TypePicker` 例外）。
- **字体与数字**：MiSans 仅打包 400 / 700，强调写 600 / 700，不用 500；健康读数用 `--font-num` 并加 `.tabular-nums`（`font-variant-numeric: tabular-nums`），同一个数在概览和二级页长得一样；`--font-mono` 只留给代码、条码和编号。
- **双主题与材质**：只消费 `tokens.css` 变量（`.surface-card`、`--mat-*`）与响应式 `chartPalette.value`，不写死 hex 或按主题分叉；影子不写死黑色，用 `rgb(var(--drop) / calc(X * var(--drop-k)))`，浅色自动变淡变暖，有卡片色的地方影子带卡片色；`backdrop-filter` 仅用于浮层；`.ready-glow` 仅用于就绪同步胶囊。
- **导航、日期与边界**：主导航保持三项（概览、交给 AI、设置）；贴边弹层挂 `v-edge-safe`；日期/数字走 `formatDate` / `formatMetric`（格式化日期前校验 `Date.getTime()`）。
- **图表与动效**：日趋势复用 `MetricTrendCard` + `buildSeriesOption` + `cleanSeriesPoints`；首页不引 ECharts（`HrMiniChart` / `Sparkline`）；累计量用柱且从 0 起，一天多次的测量画最低到最高的竖条加平均点；曲线用单调平滑（`lib/monotonePath.ts`），不冲出测到的值；动效只动 `transform` / `opacity`，复用 `lib/motion/flight.ts` 与 `timing.ts`，触发时查 `lessMotion()`，不 `reverse()` 已结束动画。
- **实物图与列表**：实物图放 `src/assets/objects/`，列表里用 `ArtTile` 托底；运动图只经 `lib/sportArt.ts` 按类型取，没有专门画过的项目用秒表，不拿相近器材顶替。列表行用 `RecordRow`，直接排在一张卡上，不再卡里套卡。
- **四种状态**：每一页都要有加载（`SkeletonBlock`，形状接近真内容）、空、出错（`EmptyState`，带重试）和正常的样子；还没读到时不写「没有记录」。
- **长文字与窄宽度**：名字放不下先折行，两行仍放不下才省略；390 宽下读数不截断、图不压字。
- **隐私与多语言**：AI 导出默认脱敏；轨迹默认本地 SVG；文案经 `defineMessages` 写中英（可选西），跑 `npm run i18n:check -- --write-pending`，改界面核对全部 16 种语言（`scripts/verify/text_overlap.py`），不按展示文案做分支。

import type {
  HourlySteps,
  WorkoutWriteBack,
  LifeEvent, LifeEventInput,
  PlanDocument, PlanDraftPreview, PlanPublishAction, PlanPublishResult, TrainingPlanState,
  AppStatus,
  DailyHeartRateExtreme,
  Page,
  AiHandoffResult,
  CapabilityOverview,
  CapabilityProbe,
  ExportResult,
  ExportSelection,
  HealthOverview,
  HeartRatePoint,
  StressPoint,
  HeartRateZoneOptions,
  HeartRateZonePreference,
  LoginStatus,
  OfficialStatus,
  MetricSeries,
  BackupManifest,
  BackupVerification,
  CoverageLedger,
  DataHealth,
  PendingRestore,
  RestorePreview,
  WeeklyReport,
  WorkoutInsight,
  IntegrityCheckResult,
  LocalApiStatus,
  SportOption,
  WorkoutCodeLabel,
  ReprocessResult,
  DeviceProfile,
  DeviceProfilesResult,
  FeedbackSubmissionResult,
  SleepSession,
  NightTrack,
  SleepStageSlice,
  RawPayloadCompaction,
  StorageEstimate,
  SyncReport,
  TrainingBalancePoint,
  UserPrefs,
  Workout,
  WorkoutFitOverride,
  WorkoutFitSets,
  WorkoutTrim,
  HiddenSleep,
  SleepVersion,
  WorkoutSeries,
  CourseSession,
  StrengthActionLocal,
  StrengthCatalogResult,
  StrengthOverview,
  BodyAgeOverview,
  BodyAgeSettings,
  LabValues,
} from '../../types';

export type UnlistenFn = () => void;

/** 全部运动打包成 zip 的结果（后端 core::export_fit::archive 的 FitArchive），三个数加起来是运动总数。 */
export interface FitArchiveResult {
  exported: number;
  /** 本机没有逐秒明细，写不出 FIT。 */
  without_detail: number;
  failed: number;
}

/* ---------- Beta1 分析任务（A7 P1–P3） ----------
 *
 * 新 `ai_task*` 类型两侧一律 snake_case（A7 命名裁决）：与 `ExportResult`/
 * `Workout` 保持一致，Rust 侧 serde 默认即可，不用 rename。
 *
 * `AiTaskAttachmentRef.path` 只用于本机（stat、重新选择）；任何导出 JSON 或
 * MCP 输出只许出现 `AiTaskAttachmentPublicRef` 那三个字段。
 */
export type AiTaskCategory =
  | 'workout'
  | 'sleep'
  | 'recovery'
  | 'resting_hr'
  | 'heart_rate'
  | 'training'
  | 'body'
  | 'personal_note'
  | 'attachment';

export type AiTaskDetailLevel = 'summary' | 'standard' | 'detailed';

export interface AiTaskCategoryRange {
  category: AiTaskCategory;
  enabled: boolean;
  /** 默认 14；每次运动独立按其开始日回溯。 */
  days_before: number;
  /** 默认 true；false 时窗口右端是运动开始日的前一日。 */
  include_workout_day: boolean;
  /** 单独拖出去、不交给 AI 的指标名（或运动/睡眠的字段名）。 */
  excluded_metrics?: string[];
  /** 收集箱挑出来的具体日子（YYYY-MM-DD）。非空时这一类只交这几天，days_before 只剩 MCP 授权在用。 */
  picked_days?: string[];
}

/** 收集箱里的一张牌：哪一项（指标名，或 `cat:<类别>` 表示整类）、属于哪一类、哪一天。 */
export interface CardPick {
  key: string;
  category: AiTaskCategory;
  date: string;
}

/** 存储形态：带本机绝对路径。绝不出现在导出/MCP 输出里。 */
export interface AiTaskAttachmentRef {
  id: string;
  path: string;
  display_name: string;
  kind: 'pdf' | 'image';
  /** 添加时的字节数基线；预览/准备时拿来判定 `changed`。 */
  byte_len: number | null;
  added_at: string;
}

/** 公开形态：唯一能离开本机的附件描述。 */
export interface AiTaskAttachmentPublicRef {
  display_name: string;
  kind: 'pdf' | 'image';
  byte_len: number | null;
}

export interface AiTask {
  schema_version: 1;
  /** 空串 = 尚未保存的草稿，后端在 `ai_task_save` 时分配。 */
  id: string;
  title: string;
  template_id: string | null;
  /** 1..N，允许为空（尚未选择）。 */
  workout_ids: string[];
  categories: AiTaskCategoryRange[];
  detail_level: AiTaskDetailLevel;
  /** 用户可编辑；模板只提供初稿。 */
  prompt: string;
  personal_note: string;
  attachments: AiTaskAttachmentRef[];
  /** 默认 false：精确 GPS 坐标不进数据包，除非用户显式打开。 */
  include_precise_gps: boolean;
  /** 默认 false；true = 开放给任务限定范围的 MCP。 */
  mcp_shared: boolean;
  /** RFC3339，后端写。 */
  created_at: string;
  updated_at: string;
}

/** `ai_task_prepare` 的可选段：本地化好的任务说明、手改的最终提示词、两个文件主名。 */
export interface AiTaskPrepareOptions {
  provider?: string;
  briefText?: string | null;
  promptOverride?: string | null;
  dataFileStem?: string | null;
  promptFileStem?: string | null;
  /** 给了就交付成单个 `.md`（批次 ⑦）：预算决定曲线取几秒平均；guide 是「这份文件怎么读」。 */
  tokenBudget?: number | null;
  markdownGuide?: string | null;
}

/** 单个 `.md` 的体量与降级情况（批次 ⑦）。 */
export interface AiTaskMarkdownEstimate {
  approx_tokens: number;
  byte_len: number;
  /** 运动曲线按多少秒取了平均；没有曲线时为 null。 */
  curve_average_seconds: number | null;
  /** 为进预算只留了概要行的运动（最旧的先让）。 */
  summarized_workouts: string[];
  /** 降到最后一档仍超预算：提示缩短范围。 */
  over_budget: boolean;
  token_budget: number;
}

export interface AiTaskTemplate {
  schema_version: 1;
  id: string;
  builtin: boolean;
  name: string;
  /** 内置模板用 `ui.ai_template.<id>.name` 取界面语言的名字。 */
  name_code: string | null;
  categories: AiTaskCategoryRange[];
  detail_level: AiTaskDetailLevel;
  prompt_template: string;
  /** 内置模板的提示词初稿按 `ui.ai_template.<id>.prompt` 取本地化文本。 */
  prompt_code: string | null;
  default_summaries: string[];
  required_series: string[];
  created_at: string;
  updated_at: string;
}

/** `ai_task_list` 的轻量行：不带载荷。 */
/** 「比平时高 / 低」：和用户自己最新读数之前 28 天比（core insight::anomaly）。少于 14 天不给。 */
export interface MetricBaseline {
  metric: string;
  latest_date: string;
  latest: number;
  /** 前 28 天的中位数。 */
  median: number;
  spread: number;
  /** 基线里有读数的天数。 */
  days: number;
  direction: 'above' | 'below' | 'usual';
  /** 最新读数 − 中位数。 */
  delta: number;
  message_code: 'ui.metric_baseline.above' | 'ui.metric_baseline.below' | 'ui.metric_baseline.usual';
  /** 常态带（3.1）：最新读数之前 90 天第 10 / 第 90 百分位。天数不够为 null；旧后端没有。 */
  usual_low?: number | null;
  usual_high?: number | null;
  usual_days?: number;
  /** 长期常态：最新读数之前全部历史（最多十年）中间八成与逐年拆分；不满一年为 null。旧后端没有。 */
  long_term?: LongTermNorm | null;
}

export interface LongTermNorm {
  since: string;
  days: number;
  median: number;
  low: number;
  high: number;
  years: { year: number; days: number; median: number; low: number; high: number }[];
}

export interface AiTaskSummary {
  id: string;
  title: string;
  template_id: string | null;
  workout_count: number;
  updated_at: string;
  mcp_shared: boolean;
  /** 置顶的排在最前，也不会因为久没动收进「更早」。 */
  pinned?: boolean;
  /** 启用的数据类别（Prompt 库按它筛）。 */
  categories?: string[];
}

/** 一个任务以前用过的提示词（`ai_prompt_versions`）。 */
export interface AiPromptVersion {
  id: number;
  prompt: string;
  replaced_at: string;
}

/** `ai_task_preview` 的运动摘要行；字段与 Rust `AiTaskWorkoutBrief` 一一对应。 */
export interface AiTaskWorkoutBrief {
  workout_id: string;
  /** `effective_type`：用户改过的名字优先于归一化类型。 */
  workout_type: string;
  /** RFC3339 UTC。 */
  start_time: string;
  end_time: string;
  /** 本地开始日——窗口锚点。 */
  start_date: string;
  distance_meters: number | null;
  calories: number | null;
  avg_hr: number | null;
  max_hr: number | null;
}

/* ---------- 预览 / 准备结果（A7 P2） ---------- */

export interface AiTaskCoverage {
  category: AiTaskCategory;
  /** null = 与运动无关的全局窗口。 */
  workout_id: string | null;
  start_date: string;
  end_date: string;
  days_in_range: number;
  days_with_data: number;
  /** 有数据的本地日 `YYYY-MM-DD`，升序；旧载荷没有这个字段。 */
  covered_dates?: string[];
  sources: string[];
  /** 指标 → 单位。 */
  units: Record<string, string>;
  /** 指标 → 有数据的天数（含被排除的指标）。 */
  metric_days?: Record<string, number>;
  missing: boolean;
  /** 挑日子交的：挑了哪几天（升序）；连续窗口时没有这个字段。 */
  picked_dates?: string[];
}

export type AiTaskAttachmentState = 'ok' | 'missing' | 'changed';

export interface AiTaskAttachmentStatus {
  id: string;
  status: AiTaskAttachmentState;
  byte_len: number | null;
}

/** `ai_task_attachment_stat` 的单文件结果：exists/byte_len/mtime 都如实回传。 */
export interface AiTaskAttachmentStat {
  path: string;
  exists: boolean;
  byte_len: number | null;
  mtime: string | null;
}

/**
 * `warnings` / `blocked` 的元素：状态不是异常，所以码走 `ui.ai_task.*`
 * （A7 定稿），`message` 是后端中文原文兜底——界面先按 `code` 取文案。
 */
export interface AiTaskIssue {
  code: string;
  message: string;
  params?: Record<string, unknown> | null;
}

export interface AiTaskPreview {
  task_id: string;
  workouts: AiTaskWorkoutBrief[];
  coverage: AiTaskCoverage[];
  attachments: AiTaskAttachmentStatus[];
  estimated_bytes: number;
  warnings: AiTaskIssue[];
  /** 按预算估的单个 `.md`；预览没带预算时为 null。 */
  markdown?: AiTaskMarkdownEstimate | null;
}

export interface AiTaskPrepareResult {
  status: 'ready' | 'blocked';
  task_id: string;
  /** 桌面 `ZeppBridge AI/<任务名>_<时间>/`（取不到桌面时在 data 目录下）。 */
  output_dir: string;
  json_path: string | null;
  prompt_path: string | null;
  /** 完整提示词全文（分析方向 + 问题 + 覆盖说明段），供剪贴板复制。 */
  prompt_text: string;
  byte_len: number;
  /** 复制进 `attachments/` 的附件原件个数。 */
  copied_attachments?: number;
  /** 交付成单个 `.md` 时它的路径（此时 json_path / prompt_path 为 null）。 */
  md_path?: string | null;
  markdown?: AiTaskMarkdownEstimate | null;
  attachments: AiTaskAttachmentStatus[];
  /** 非空即 `status='blocked'`：附件缺失等必须先处理。 */
  blocked: AiTaskIssue[];
}

export interface BridgeBackend {
  listLifeEvents(start?: string, end?: string): Promise<LifeEvent[]>;
  saveLifeEvent(input: LifeEventInput): Promise<number>;
  deleteLifeEvent(id: number): Promise<void>;

  /** 训练计划：草稿 → 预览 → 发到手表 / 撤销 / 清空。见 core `training_plan`。 */
  readClipboardText(): Promise<string>;
  aiTaskDayStrip(daysBefore: number, end?: string): Promise<import('../../types/timeBridge').DayStripRow[]>;
  aiExchangeList(limit?: number): Promise<import('../../types/timeBridge').AiExchange[]>;
  /** 给一条往返记录起名（空白 = 回到当时的问题）；返回这条是否还在。 */
  aiExchangeRename(id: string, title: string): Promise<boolean>;
  /** 删掉一条往返记录；返回是否真的删到了。 */
  aiExchangeDelete(id: string): Promise<boolean>;
  aiProfileSave(note: string): Promise<void>;
  trainingPlanAdherence(from: string, to: string): Promise<import('../../types/timeBridge').AdherenceDay[]>;
  trainingPlanUpdateDraft(id: string, document: PlanDocument): Promise<boolean>;
  /** 推过的每一份计划（留档），新的在前。 */
  trainingPlanHistory(limit?: number): Promise<import('../../types/feedback').PlanHistoryEntry[]>;
  /** 跑后打分：现在该问哪一条（最多一条，48 小时内、对得上计划、没打过）。 */
  workoutFeedbackPrompt(): Promise<import('../../types/feedback').FeedbackPrompt | null>;
  /** 有一条该发系统通知的打分：令牌 + 卡片内容（每条运动只给一次）。 */
  workoutFeedbackToastDue(): Promise<import('../../types/feedback').FeedbackToastDue | null>;
  /** 发系统通知：Windows 带五档按钮，其他平台是普通通知。文案由界面组好。 */
  workoutFeedbackToastShow(text: import('../../types/feedback').FeedbackToastText): Promise<void>;
  workoutFeedbackGet(workoutId: string): Promise<import('../../types/feedback').WorkoutFeedback | null>;
  workoutFeedbackSave(input: import('../../types/feedback').FeedbackInput): Promise<void>;
  workoutFeedbackDismiss(workoutId: string): Promise<void>;
  /** 「这周别问」：返回到哪天为止（下周一）。 */
  workoutFeedbackSnooze(): Promise<string>;
  workoutFeedbackAdjusted(workoutId: string, adjustment: import('../../types/feedback').FeedbackAdjustment): Promise<void>;
  /** 睡前日志：首页现在该不该问「昨晚」（今天醒来的主睡眠、18 小时内、还没记）。 */
  /** 今日日记里自己写下的：喝的（多给前一天）、心情、状态。 */
  dailyLog(from: string, to: string): Promise<import('../../types/dailyLog').DailyLog>;
  drinkSave(input: import('../../types/dailyLog').DrinkInput): Promise<number>;
  drinkDelete(id: number): Promise<void>;
  /** 心情 1–5 和一句话；两样都是 null 就是清掉。 */
  dayNoteSave(date: string, mood: number | null, note: string | null): Promise<void>;
  /** 只改给了的那项。 */
  dailySettingsSave(changed: { halfLifeHours?: number; waterGoalMl?: number; waterCupsMl?: number[] }): Promise<void>;
  stateModeSet(mode: import('../../types/dailyLog').StateModeKind | null): Promise<void>;
  deviationStatus(): Promise<import('../../types/dailyLog').DeviationStatus>;
  deviationFeedback(verdict: import('../../types/dailyLog').DeviationVerdict | null): Promise<void>;
  effortReport(): Promise<import('../../types/dailyLog').EffortReport>;
  sleepNeed(): Promise<import('../../types/dailyLog').SleepNeed>;
  cycleLog(): Promise<import('../../types/dailyLog').CycleLog>;
  cycleDaySet(date: string, on: boolean): Promise<void>;
  dayLinks(): Promise<import('../../types/dailyLog').DayLinks>;
  sleepJournalPrompt(): Promise<import('../../types/sleepJournal').SleepJournalPrompt | null>;
  /** 一段日期里记过的晚上（醒来那天，含两端），新的在前。 */
  sleepJournalList(from: string, to: string): Promise<import('../../types/sleepJournal').SleepJournalEntry[]>;
  /** 这一晚喝的、吃的、运动记录里已经有的睡前事项。只读，不存。 */
  sleepJournalAuto(date: string): Promise<import('../../types/sleepJournal').BedtimeCode[]>;
  /** 记一晚：只存本机，不写回 Zepp。 */
  sleepJournalSave(input: import('../../types/sleepJournal').SleepJournalInput): Promise<import('../../types/sleepJournal').SleepJournalEntry>;
  sleepJournalDismiss(): Promise<void>;
  /** 「这周别问」：返回到哪天为止（下周一）。 */
  sleepJournalSnooze(): Promise<string>;
  /** 睡前因素：往回一年里记过的晚上，按标签比评分、深睡、夜醒。 */
  sleepJournalFactors(): Promise<import('../../types/sleepJournal').SleepFactors>;
  /** 教练档案（AI 记忆收件箱）：记住的 + 等确认的。 */
  coachNotesList(): Promise<import('../../types/coachNotes').CoachNotes>;
  coachNoteAdd(text: string): Promise<number>;
  /** 记住 / 不要一条 AI 的提议。已经处理过的报 `err.coach_notes.stale`。 */
  coachNoteDecide(id: number, accept: boolean): Promise<void>;
  coachNoteEdit(id: number, text: string): Promise<void>;
  coachNoteDelete(id: number): Promise<void>;
  /** 把界面排好的 Markdown 存到桌面「ZeppBridge AI」文件夹，返回文件路径。 */
  coachNotesExport(fileStem: string, markdown: string): Promise<string>;
  /** 履历：登记的鞋（累计里程、退役提醒）+ Zepp 里记过还没登记的鞋编号。 */
  shoesOverview(): Promise<import('../../types/logbook').ShoeOverview>;
  /** 存一双鞋；Zepp 鞋编号已认到别的鞋时报 `err.logbook.gear_taken`。 */
  shoeSave(input: import('../../types/logbook').ShoeInput): Promise<number>;
  shoeDelete(id: number): Promise<void>;
  /** 运动详情「你的感受」：自己的 RPE、酸痛部位、这次算哪双鞋。 */
  workoutFeelGet(workoutId: string): Promise<import('../../types/logbook').WorkoutFeel | null>;
  workoutFeelSave(input: import('../../types/logbook').WorkoutFeelInput): Promise<void>;
  injuriesList(): Promise<import('../../types/logbook').Injury[]>;
  injurySave(input: import('../../types/logbook').InjuryInput): Promise<number>;
  injuryDelete(id: number): Promise<void>;
  /** 比赛，按日期排；过了比赛日没成绩的带一个候选运动。 */
  racesList(): Promise<import('../../types/logbook').Race[]>;
  raceSave(input: import('../../types/logbook').RaceInput): Promise<number>;
  raceDelete(id: number): Promise<void>;
  /** PB 墙：5K / 10K / 半马 / 全马，本机现算。 */
  personalRecords(): Promise<import('../../types/logbook').PersonalRecords>;
  /** 年轮年度回顾：从有数据的第一年到今年，每年一圈。 */
  annualRings(): Promise<import('../../types/rings').AnnualRings>;
  /** 年度回顾：一年的运动、地点、作息汇总；那一年没有数据是 null。 */
  yearRecap(year: number): Promise<import('../../types/recap').YearRecap | null>;
  /** 把画好的年轮 PNG 存到「图片\ZeppBridge」，返回完整路径。 */
  ringsSaveImage(fileStem: string, png: number[]): Promise<string>;
  trainingPlanState(): Promise<TrainingPlanState>;
  trainingPlanSaveDraft(document: PlanDocument, pasted: boolean): Promise<string>;
  trainingPlanPreview(id: string): Promise<PlanDraftPreview>;
  trainingPlanDiscard(id: string): Promise<boolean>;
  trainingPlanSetAiPublish(allowed: boolean): Promise<boolean>;
  /** 安装包附带的 zeppbridge-mcp 在哪；没附带时 path 为空。 */
  getMcpSidecar(): Promise<McpSidecar>;
  /** 把 Claude Desktop 的 ZeppBridge.mcpb 写进 directory，返回完整路径。 */
  saveMcpBundle(directory: string): Promise<string>;
  /** 本地 AI 最近的改动（MCP 写工具的账本，新的在前，含已撤销的）。 */
  mcpWritesList(): Promise<McpWrite[]>;
  /** 撤销一条；之后又被改过的回 err.mcp_writes.stale。返回刷新后的列表。 */
  mcpWriteUndo(id: number): Promise<McpWrite[]>;
  /** 「只给共享任务」：开着时生成的配置带 --scope task。返回存下的值。 */
  setMcpTaskOnly(on: boolean): Promise<boolean>;
  /** `locale`：界面语言，手表描述第一行的子类型按它写。 */
  trainingPlanPublish(action: PlanPublishAction, confirmClear: boolean, locale?: string): Promise<PlanPublishResult>;
  getAppStatus(): Promise<AppStatus>;
  verifyAuth(): Promise<AppStatus>;
  clearAuth(): Promise<AppStatus>;
  /** 两条通道都退出、排队把数据文件夹挪到一边，然后重启应用；旧数据不删。 */
  startFreshLibrary(): Promise<void>;
  manualAuth(appToken: string, userId: string, regionHost: string): Promise<AppStatus>;

  /** 登录窗标题跟随界面语言，后端认十种界面语言标记（认不出回落英文）。 */
  startWebLogin(locale: string): Promise<LoginStatus>;
  cancelWebLogin(): Promise<LoginStatus>;
  getLoginStatus(): Promise<LoginStatus>;
  recoverAdvancedCredentials(storage: 'system' | 'file'): Promise<LoginStatus>;

  /** Zepp 官方授权：系统浏览器里授权，桌面端自己去中转站领令牌。 */
  startOfficialLogin(): Promise<OfficialStatus>;
  cancelOfficialLogin(): Promise<OfficialStatus>;
  recoverOfficialCredentials(storage: 'system' | 'file'): Promise<OfficialStatus>;
  /** 「我已在网页授权，立即检查」：叫醒等待中的那次轮询，结果经 official://status 送回。 */
  checkOfficialLoginNow(): Promise<OfficialStatus>;
  getOfficialStatus(): Promise<OfficialStatus>;
  /** 撤销官方授权并删掉本机令牌；不动任何健康数据。 */
  disconnectOfficial(): Promise<OfficialStatus>;

  startHistorySync(days: number): Promise<SyncReport>;
  /** `quick`：静默的定时同步，只拉最近几天（整窗刷新到期时照旧整窗）。 */
  /** `skipProbe`：不先探云端新不新（「云端还没有新数据」提示里的「再试」）。 */
  startIncrementalSync(quick?: boolean, skipProbe?: boolean): Promise<SyncReport>;
  cancelSync(): Promise<void>;
  probeDataCapabilities(): Promise<CapabilityProbe[]>;
  getCapabilityOverview(): Promise<CapabilityOverview>;

  getHealthOverview(): Promise<HealthOverview>;
  getHeartRateSeries(hours?: number): Promise<HeartRatePoint[]>;
  getStressSeries(hours?: number): Promise<StressPoint[]>;
  getMetricSeries(metrics: string[], days: number): Promise<MetricSeries[]>;
  /** 某个本地日（YYYY-MM-DD）的每小时步数；没有官方数据时是空数组。 */
  /** 一段本地日（含首尾）的逐日每小时步数。 */
  getHourlySteps(start: string, end: string): Promise<HourlySteps[]>;
  getTrainingBalance(days: number): Promise<TrainingBalancePoint[]>;
  getHeartRateZones(days: number): Promise<HeartRateZoneOptions>;
  setHeartRateZonePreference(
    preference: HeartRateZonePreference,
    days: number,
  ): Promise<HeartRateZoneOptions>;
  getStorageEstimate(days: number): Promise<StorageEstimate>;
  setUserPrefs(retentionDays: number, historySyncDays: number, archiveEnabled?: boolean): Promise<UserPrefs>;
  getUserPrefs(): Promise<UserPrefs>;
  /** 新手引导看到第几版（0 = 没看过）；给了 `seen` 就先记下，只进不退。 */
  tourProgress(seen?: number): Promise<number>;
  /** 哪一版的更新来信点过「知道了」；给了 `seen` 就先记下。 */
  updateNoticeSeen(seen?: string): Promise<string | null>;

  getDailyHeartRateExtremes(days: number): Promise<DailyHeartRateExtreme[]>;
  getRecentSleep(limit?: number): Promise<SleepSession[]>;
  getSleepPage(limit: number, offset: number): Promise<Page<SleepSession>>;
  getSleepDetail(sleepId: string): Promise<SleepSession | null>;
  /** 同一天的小睡阶段片（只有官方授权通道给），没有就是空数组。 */
  getSleepNapStages(sleepId: string): Promise<SleepStageSlice[]>;
  /** 这条睡眠起止之间的逐点读数（心率、HRV、血氧、呼吸率），没有的不出现。 */
  getNightTracks(sleepId: string): Promise<NightTrack[]>;
  getRecentWorkouts(limit?: number): Promise<Workout[]>;
  getWorkoutPage(limit: number, offset: number): Promise<Page<Workout>>;
  getWorkoutDetail(workoutId: string): Promise<Workout | null>;
  getWorkoutSeries(workoutId: string): Promise<WorkoutSeries>;
  getWorkoutCourseHistory(workoutId: string): Promise<CourseSession[]>;
  /** 力量动作目录：本机缓存优先，过期才问 Zepp；拉不到时返回旧缓存或空目录，不抛错。 */
  getStrengthCatalog(locale: string, refresh?: boolean): Promise<StrengthCatalogResult>;
  /** 力量进步：曲线、纪录、每周肌群。`days` 为 null = 全部历史。 */
  strengthOverview(days: number | null): Promise<StrengthOverview>;
  /** 存一个动作的本地名 / 归并 / 肌群修正；三项都空就是去掉。 */
  strengthActionSave(input: StrengthActionLocal): Promise<void>;
  /** 手工录入力量训练：能选的动作和最近练过的。 */
  strengthPicker(): Promise<import('../../types/strengthLog').StrengthPicker>;
  /** 那一天录过的训练，和手表、导入来的力量训练。 */
  strengthLogDay(date: string): Promise<import('../../types/strengthLog').StrengthLogDay>;
  strengthLogSave(input: import('../../types/strengthLog').StrengthLogInput): Promise<import('../../types/strengthLog').StrengthLog>;
  strengthLogDelete(id: number): Promise<boolean>;
  strengthTemplates(): Promise<import('../../types/strengthLog').StrengthTemplate[]>;
  /** 返回模板编号；`id` 为 null = 新建。 */
  strengthTemplateSave(id: number | null, name: string, exercises: import('../../types/strengthLog').StrengthTemplateExercise[]): Promise<number>;
  strengthTemplateDelete(id: number): Promise<boolean>;
  /** 身体年龄：六项、设置和血检一次给齐。 */
  bodyAgeOverview(): Promise<BodyAgeOverview>;
  /** 存设置，并从今天起按新设置重算。 */
  bodyAgeSaveSettings(settings: BodyAgeSettings): Promise<void>;
  /** 记一次血检；同一天已经有就改那一次。 */
  bloodTestSave(drawnOn: string, values: LabValues): Promise<void>;
  bloodTestDelete(id: number): Promise<boolean>;
  setWorkoutTypeOverride(workoutId: string, userOverride?: string | null): Promise<Workout>;
  editWorkouts(workoutIds: string[], changeType: boolean, workoutType: string | null, hidden: boolean | null): Promise<{ id: string; changed: number }>;
  undoWorkoutEdit(id: string): Promise<number>;
  getHiddenWorkoutPage(limit: number, offset: number): Promise<Page<Workout>>;
  getWorkoutDetailCoverage(channel?: WorkoutDetailChannel): Promise<WorkoutDetailCoverage>;
  /** 从云端重取这一场；kept = 云端给的不如手里的全，明细没换。 */
  refetchWorkout(workoutId: string): Promise<'updated' | 'kept'>;
  writeBackWorkout(workoutId: string, rpe: number | null, memo: string | null): Promise<WorkoutWriteBack>;
  startWorkoutDetailBackfill(maxRecords: number, retryFailed: boolean, channel?: WorkoutDetailChannel): Promise<WorkoutDetailCoverage>;
  /** #140：本机用修正过的 .fit 顶替这条运动；`path` 是用户在对话框里选的文件。 */
  getWorkoutFitOverride(workoutId: string): Promise<WorkoutFitOverride | null>;
  importWorkoutFit(workoutId: string, path: string): Promise<WorkoutFitOverride>;
  /** 返回 false 表示本来就没有修正。 */
  removeWorkoutFit(workoutId: string): Promise<boolean>;
  /** 文件和云端各有几组、现在用哪一份；没有修正时是 null。 */
  getWorkoutFitSets(workoutId: string): Promise<WorkoutFitSets | null>;
  setWorkoutFitSets(workoutId: string, fromFile: boolean): Promise<WorkoutFitSets | null>;
  /** 裁掉头尾：只在本机，原始记录不动。 */
  trimWorkout(workoutId: string, start: string, end: string): Promise<WorkoutTrim>;
  removeWorkoutTrim(workoutId: string): Promise<boolean>;
  /** 隐藏误判的小睡。`napStart` 给了只管当晚名下那一段，null 是整条记录。 */
  setSleepHidden(sleepId: string, napStart: string | null, hidden: boolean): Promise<void>;
  listHiddenSleep(): Promise<HiddenSleep[]>;
  listSleepVersions(sleepId: string): Promise<SleepVersion[]>;
  /** 换成某一版，返回换完以后这条睡眠的编号。 */
  chooseSleepVersion(versionId: number): Promise<string>;
  getWorkoutTypeOptions(): Promise<SportOption[]>;
  getUnknownWorkoutCodes(): Promise<WorkoutCodeLabel[]>;
  setWorkoutCodeLabel(zeppType: number, label: string | null): Promise<WorkoutCodeLabel[]>;
  setDeviceModelOverride(deviceKey: string, catalogId: string | null): Promise<void>;
  /** 隐藏 / 恢复一台设备。只藏列表，数据照旧。 */
  setDeviceHidden(deviceKey: string, hidden: boolean): Promise<void>;
  getLocalApiStatus(): Promise<LocalApiStatus>;
  setLocalApiEnabled(enabled: boolean): Promise<LocalApiStatus>;
  revealLocalApiToken(): Promise<string>;
  rotateLocalApiToken(): Promise<string>;
  getDeviceProfile(query?: { deviceId?: string; sourceScope?: string }): Promise<DeviceProfile>;
  getDeviceProfiles(refresh?: boolean): Promise<DeviceProfilesResult>;

  reprocessLocalData(): Promise<ReprocessResult>;
  getWorkoutInsight(workoutId: string): Promise<WorkoutInsight>;
  getWeeklyReport(): Promise<WeeklyReport>;
  getDataHealth(windowDays?: number): Promise<DataHealth>;
  startHistoryBackfill(fromDate: string, maxChunks?: number): Promise<CoverageLedger>;
  getCoverageLedger(): Promise<CoverageLedger>;
  resetCoverageLedger(): Promise<CoverageLedger>;
  retryFailedBackfillChunks(): Promise<CoverageLedger>;
  setTrayLocale(locale: string): Promise<void>;
  /** 把自动同步的开关和间隔抄给后端：窗口不可见时由后端闹钟接手。 */
  setAutoSyncPrefs(enabled: boolean, intervalMinutes: number): Promise<void>;
  /** 操作系统的区域格式（如 `pt-PT`），日期顺序与 12/24 小时制跟它走；取不到为 null。 */
  systemRegionLocale(): Promise<string | null>;
  /** 开机自启：登记着且指向现在这个程序才算开；登记的路径失效时 stale 为真、开关显示为关。 */
  autostartState(): Promise<AutostartState>;
  setAutostart(enabled: boolean, trayOnly: boolean): Promise<AutostartState>;
  listBackups(): Promise<BackupManifest[]>;
  createManualBackup(): Promise<BackupManifest>;
  verifyBackup(backupId: string): Promise<BackupVerification>;
  setBackupPinned(backupId: string, pinned: boolean): Promise<BackupManifest>;
  getRestorePreview(backupId: string): Promise<RestorePreview>;
  stageRestore(backupId: string): Promise<PendingRestore>;
  getPendingRestore(): Promise<PendingRestore | null>;
  cancelPendingRestore(): Promise<void>;
  runDatabaseIntegrityCheck(): Promise<IntegrityCheckResult>;
  /** `note` 是用户自己写的一句说明；后端会脱敏并截断，空白等同于没填。 */
  /** 把存量原始报文压缩掉，返回压缩前后的字节数。耗时随库大小增长。 */
  compactRawPayloads(): Promise<RawPayloadCompaction>;
  submitDiagnosticReport(note?: string, category?: string): Promise<FeedbackSubmissionResult>;
  /** 信匣：本机的待寄出、已寄出和上次取回的回执（不联网）。 */
  lettersState(): Promise<import('../../types/letters').LetterBoxView>;
  /** 寄一封回信；连不上就放进待寄出，返回 queued。 */
  lettersSendReply(input: import('../../types/letters').LetterReplyInput): Promise<import('../../types/letters').LetterSendResult>;
  /** 补寄待寄出、再取一次回执；连不上就原样返回本机的。 */
  lettersSync(): Promise<import('../../types/letters').LetterBoxView>;
  /** 一次运动的结构样本（不给编号取最近一次）；这次运动没存原始报文时为 null。 */
  workoutStructureSample(workoutId?: string | null): Promise<import('../../types/letters').StructureSample | null>;
  /** 信匣里由应用自己写的信：第一封来信该寄就先寄，再读出来。 */
  dataLettersState(): Promise<import('../../types/letters').DataLettersView>;
  /** 来信提醒要看的状态：第一封来信的 id（该寄就顺手寄出）。 */
  dataLettersMailStatus(): Promise<import('../../types/letters').DataLetterMailStatus>;
  /** 带走我的一切：自己写下、整理的记录导出成一份 JSON，返回条数。 */
  exportMyRecords(path: string): Promise<number>;
  /** 换机包会带走多少东西。 */
  getTransferSummary(): Promise<import('../../types').TransferSummary>;
  /** 写出换机包，返回字节数。`preferences` 为 null 就不带界面偏好。 */
  exportTransfer(path: string, preferences: Record<string, string> | null): Promise<number>;
  /** 核对一个换机包（只读）。 */
  inspectTransfer(path: string): Promise<import('../../types').TransferPreview>;
  /** 解包、校验并排队恢复；下次启动时替换。 */
  stageTransfer(path: string): Promise<import('../../types').StagedTransfer>;
  /** 有排队的恢复时重启应用。 */
  restartForRestore(): Promise<void>;
  /** 导入一种来源的一个或多个文件，合成一批。 */
  importWorkouts(source: import('../../types/imports').ImportSourceKey, paths: string[]): Promise<import('../../types/imports').ImportReport>;
  /** 全部导入批次，新的在前。 */
  importBatches(): Promise<import('../../types/imports').ImportBatch[]>;
  /** 整批撤销，返回删掉的运动条数。 */
  undoImportBatch(batchId: number): Promise<number>;
  /** 导入的运动各自的来源（workout_id → 来源）。 */
  workoutImportSources(): Promise<Record<string, import('../../types/imports').ImportSourceKey>>;
  /** 训记的 Key 存没存（不回 Key 本身）。 */
  xunjiState(): Promise<import('../../types/imports').XunjiState>;
  /** 存训记的 Key（系统凭据库）。 */
  xunjiSaveKey(key: string): Promise<void>;
  xunjiForgetKey(): Promise<void>;
  /** 拉训记最近 days 天（含今天）的训练，作为一批导入。 */
  importXunji(days: number, fillWatch: boolean): Promise<import('../../types/imports').ImportReport>;
  /** 最近的称重（新的在前），本机删掉的也在里面。 */
  bodyWeighIns(limit?: number): Promise<import('../../types/bodyEntries').WeighIn[]>;
  /** 记一次称重（at 是 RFC 3339），返回这一次的编号。 */
  bodyEntryAdd(at: string, readings: { metric: string; value: number }[]): Promise<number>;
  bodyEntryDelete(batchId: number): Promise<boolean>;
  /** 本机删掉同步来的一次称重（重新同步也不会回来）。 */
  bodyWeighInHide(timestamp: string): Promise<number>;
  bodyWeighInRestore(timestamp: string): Promise<number>;
  /** 记一餐：一天的条目与合计、存 / 改 / 删 / 撤销、常用、照片、条码查询、交给 AI。见 core `storage::food_local`。 */
  foodDay(date: string): Promise<import('../../types/food').FoodDay>;
  foodSave(entries: import('../../types/food').FoodEntryInput[], photo: import('../../types/food').FoodPhotoInput | null): Promise<import('../../types/food').FoodSaved>;
  foodUpdate(id: number, entry: import('../../types/food').FoodEntryInput): Promise<boolean>;
  foodDelete(id: number): Promise<boolean>;
  foodUndoBatch(batchId: number): Promise<boolean>;
  foodSetHidden(date: string, key: string, hidden: boolean): Promise<boolean>;
  foodQuickList(): Promise<import('../../types/food').FoodQuickList>;
  foodFavoriteSave(profile: import('../../types/food').FoodProfile): Promise<number>;
  foodFavoriteDelete(id: number): Promise<boolean>;
  foodPhoto(id: string, review?: boolean): Promise<import('../../types/food').FoodPhotoData | null>;
  /** 这个条码自己以前记过没有；不联网。 */
  foodKnownBarcode(barcode: string): Promise<import('../../types/food').FoodProfile | null>;
  foodBarcodeLookup(barcode: string): Promise<import('../../types/food').FoodProduct>;
  foodHandoffCopy(prompt: string, image: { review?: string; photoId?: string }): Promise<void>;
  /** 相册视图：按本地月份汇总的运动 / 睡眠，最新的月份在前。 */
  getWorkoutMonths(): Promise<import('../../types/album').WorkoutMonth[]>;
  getSleepMonths(): Promise<import('../../types/album').SleepMonth[]>;
  /** 列表行上的小图：运动轨迹的轮廓（没有轨迹的不在结果里）、一晚的分期条。 */
  getWorkoutRouteShapes(workoutIds: string[]): Promise<import('../../types/album').RouteShape[]>;
  getSleepStageStrips(sleepIds: string[]): Promise<import('../../types/album').SleepStrip[]>;
  copyWorkoutGpx(workoutId: string): Promise<void>;
  /** FIT 一次运动一个文件，所以收的是目录而不是文件路径。 */
  saveFitExport(selection: ExportSelection, directory: string): Promise<ExportResult>;
  /** 全部运动打包成一个 zip，一次运动一个 .fit；`path` 是保存对话框给的 .zip 文件。 */
  saveFitArchive(path: string): Promise<FitArchiveResult>;
  /** 按时段导出 CSV（设置页「导出表格」），`path` 是保存对话框给的 .csv 文件。 */
  saveCsvExport(selection: ExportSelection, path: string): Promise<ExportResult>;
  /** 导出单次运动的每公里分段与计圈/逐趟 CSV（UTF-8 BOM，Excel 直接打开）。 */
  saveWorkoutSplitsCsv(workoutId: string, path: string, intervalsOnly?: boolean): Promise<ExportResult>;
  prepareAiHandoff(
    selection: ExportSelection,
    prompt: string,
    includePreciseRoute?: boolean,
  ): Promise<AiHandoffResult>;
  /** 用系统浏览器打开 https 链接；AppImage 里会先剥掉运行时注入的库路径（Rust 侧 external_open.rs）。 */
  openExternalUrl(url: string): Promise<void>;

  /* ---------- Beta1 分析任务命令（A7 P3；Rust 侧 `commands/ai_tasks.rs`） ---------- */

  aiTaskList(): Promise<AiTaskSummary[]>;
  aiTaskGet(id: string): Promise<AiTask>;
  /** 后端填 id/created_at/updated_at；`mcp_shared` 开关也走这里。 */
  aiTaskSave(task: AiTask): Promise<AiTask>;
  /** 只删任务记录，不删任何附件原件。 */
  aiTaskDelete(id: string): Promise<void>;
  /** 批量删除（一个事务）；返回删掉的那几份，撤销时交给 `aiTaskRestore`。 */
  aiTaskDeleteMany(ids: string[]): Promise<Array<{ task: AiTask; pinned: boolean }>>;
  /** 撤销删除：原样放回去，更新时间和置顶都是删除前的样子。 */
  aiTaskRestore(items: Array<{ task: AiTask; pinned: boolean }>): Promise<void>;
  /** 这几项指标「比平时高 / 低」的结论（数据不够的不返回）。 */
  getMetricBaselines(metrics: string[]): Promise<MetricBaseline[]>;
  /** 用户排除的指标（不参与比较、不交给 AI / MCP；数据不删）。 */
  metricExclusions(): Promise<string[]>;
  setMetricExcluded(metric: string, excluded: boolean): Promise<string[]>;
  /** 置顶 / 取消置顶一个已保存的任务（不改 updated_at）。 */
  aiTaskSetPinned(id: string, pinned: boolean): Promise<void>;
  /** Prompt 库：一个任务以前用过的提示词，新的在前。 */
  aiPromptVersions(id: string): Promise<AiPromptVersion[]>;
  /** 把任务导出成 `.zbprompt`（桌面「ZeppBridge AI」），返回路径。 */
  aiPromptExport(id: string): Promise<string>;
  /** 导入一份 `.zbprompt`，存成已保存的任务。 */
  aiPromptImport(path: string): Promise<AiTask>;
  cardCollectionGet(): Promise<CardPick[]>;
  cardCollectionSet(picks: CardPick[]): Promise<CardPick[]>;
  aiTemplateList(): Promise<AiTaskTemplate[]>;
  aiTemplateSave(template: AiTaskTemplate): Promise<AiTaskTemplate>;
  aiTemplateDelete(id: string): Promise<void>;
  /** 收完整 task 对象：未保存的草稿也能预览。 */
  aiTaskPreview(task: AiTask, tokenBudget?: number | null): Promise<AiTaskPreview>;
  /**
   * `coverageNote` 是前端按界面语言提供的「数据范围与缺失说明」段开头文本
   * （码 `ui.ai_task.prompt.coverage_note`）；`directionText` 是本地化好的
   * 「分析方向」段（模板）。后端只拼接，不产界面文案。
   */
  aiTaskPrepare(task: AiTask, coverageNote: string, directionText?: string | null, options?: AiTaskPrepareOptions): Promise<AiTaskPrepareResult>;
  aiTaskAttachmentStat(paths: string[]): Promise<AiTaskAttachmentStat[]>;
  /** 交出去的 `.md` 以「文件」放进系统剪贴板（任何浏览器里 Ctrl+V 就附上）；只有 Windows 实现。 */
  aiHandoffCopyFile(mdPath: string): Promise<void>;
  /** 全自动：文件进剪贴板，等 AI 网页到前台后替用户粘贴、回车。返回这一次的编号，进度走 `ai-handoff://auto`。 */
  aiHandoffAutopaste(request: { provider: string; mdPath: string; kickoff: string; send: boolean }): Promise<number>;
  aiHandoffCancel(): Promise<void>;

  cleanupOldData(days: number): Promise<Record<string, unknown>>;
  openDataFolder(): Promise<void>;
  /** 云端组件（ZeppBridge-Cloud）在本机的状态。只在 Beta 实验室开了「推给云端」后才调。 */
  cloudCompanionState(): Promise<CloudCompanionState>;
  /** 改它的 config.json（不含密钥）；校验不过不写。返回刷新后的状态。 */
  cloudCompanionSaveConfig(input: CloudConfigInput): Promise<CloudCompanionState>;
  /** 让组件现在上传一次（不先同步）。结果看返回状态里的 last_run。 */
  cloudCompanionUpload(): Promise<CloudCompanionState>;
  /** 组件 setup.ps1 里放给界面的几条；密钥由组件自己放进剪贴板，不经过这里。 */
  cloudCompanionSetup(command: CloudSetupCommand, label?: string): Promise<CloudSetupOutcome>;
  cloudCompanionOpen(target: 'site' | 'logs' | 'folder'): Promise<void>;
  /** 推送到你自己的服务器（设置 › 数据）：状态里只有「有没有密钥」，没有密钥本身。 */
  pushState(): Promise<PushState>;
  /** 填站点和连接码；连接码留空 = 不换密钥。地址和连接码都对才落盘。 */
  pushSave(input: PushSaveInput): Promise<PushState>;
  pushSetEnabled(enabled: boolean): Promise<PushState>;
  /** 把本机 ZeppBridge Cloud 组件的站点和上传密钥接过来（不删组件的东西）。 */
  pushImportCompanion(): Promise<PushState>;
  /** 立即推一轮；推送失败记在 last 里，不当成命令失败。 */
  pushRun(): Promise<PushState>;
  /** 移除推送目标（配置、密钥、记录）。站点上的东西不动。 */
  pushRemove(): Promise<PushState>;
  /** 首页建议卡：今天该出哪几张（触发码 + 事实）。 */
  suggestionCards(): Promise<import('../../types/hands').Suggestion[]>;
  /** 发牌用的事实：最近 `days` 天的每次运动和每一晚。 */
  cardHandFacts(days: number): Promise<import('../../types/hands').HandFacts>;
  /** 几次运动的小图（轨迹缩略、心率小线）。 */
  cardHandLines(workoutIds: string[]): Promise<import('../../types/hands').HandLines[]>;

  listen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn>;
}

/** 云端组件 config.json 里界面管的那几项（密钥不在这个文件里）。 */
export interface CloudConfig {
  /** 用户填的原样：域名或完整 https 网址。 */
  site: string;
  bin_dir: string | null;
  data_dir: string | null;
  sync: boolean;
  retention_days: number;
  summary_days: number;
  full_resolution_workouts: boolean;
}

export interface CloudConfigInput extends CloudConfig {
  /** 组件的 uploader 文件夹；不传就不改已经记下的。 */
  uploader_dir: string | null;
}

export interface CloudLastRun {
  at: string;
  mode: string;
  /** 组件给的结果码（ok / skipped_unchanged / skipped_busy / skipped_locked / config_error / version_mismatch / failed）。 */
  result: string;
  exit_code: number;
  /** 组件日志里的那一行原文：只当诊断原文折叠着给看，界面说话按 result。 */
  log_line: string;
}

export interface CloudReader {
  label: string;
  created_at: string | null;
}

export interface CloudCompanionState {
  supported: boolean;
  configured: boolean;
  config_unreadable: boolean;
  state_dir: string | null;
  uploader_dir: string | null;
  config: CloudConfig | null;
  site_url: string | null;
  last_run: CloudLastRun | null;
  readers: CloudReader[];
  task_follow: boolean;
  task_upload: boolean;
  running: boolean;
  default_bin_dir: string | null;
}

/** 上一轮推送（push/<目标>.status.json）。 */
export interface PushLast {
  /** ok / unchanged / skipped_locked / failed */
  result: string;
  stats: { objects: number; deleted: number; unchanged: number; bytes_sent: number };
  error_code: string | null;
  at: string;
}

export interface PushState {
  configured: boolean;
  enabled: boolean;
  site: string | null;
  site_url: string | null;
  has_secrets: boolean;
  credential_store_ok: boolean;
  last: PushLast | null;
  running: boolean;
  config_error_code: string | null;
  /** 本机装过 ZeppBridge Cloud、能一键接过来时它的站点地址。 */
  companion_site_url: string | null;
  /** 组件的计划任务还在（接过来以后会重复上传）。 */
  companion_tasks: boolean;
}

export interface PushSaveInput {
  site: string;
  connection_code: string | null;
  enabled: boolean;
}

export type CloudSetupCommand = 'init' | 'task-commands' | 'add-reader' | 'copy-reader' | 'revoke-reader';

export interface CloudSetupOutcome {
  state: CloudCompanionState;
  /** 只有 task-commands 有：登记计划任务的命令（不含密钥）。 */
  output: string | null;
}

/** `get_mcp_sidecar`：data_dir_env 不为空时配置里要带 ZEPPBRIDGE_DATA_DIR。 */
export interface McpSidecar {
  path: string | null;
  data_dir_env: string | null;
  /** 正从 AppImage 里运行：挂载路径每次启动都变，不给路径（界面指向单独的工具包）。 */
  appimage?: boolean;
  /** 本机 AI 客户端里登记了另一份 zeppbridge-mcp 的（多半是 2.x 的旧版，读不了升级后的库）。 */
  stale_clients?: McpClientId[];
  /** 附带的 zeppbridge-cli 的绝对路径（3.1.1 起）；旧安装包、开发构建、AppImage 里为空。 */
  cli_path?: string | null;
  /** 登记的是这一份、但读取范围和「只给共享任务」对不上的客户端（3.1.2）。 */
  scope_stale_clients?: McpClientId[];
  /** 「只给共享任务」开着（生成的配置带 --scope task）。 */
  task_only?: boolean;
  /** 应用旁边那份 zeppbridge-mcp 比应用旧（更新时被 AI 客户端占着、没换掉）。 */
  outdated?: boolean;
}
export type McpClientId = 'claude_desktop' | 'claude_code' | 'codex' | 'opencode' | 'grok' | 'factory' | 'qwen';

/** 本地 AI 的一次写入（设置 › 本地 AI › AI 最近的改动）。 */
export interface McpWrite {
  id: number;
  tool: string;
  kind: 'injury' | 'life_event' | 'race' | 'shoe' | 'workout_feel' | 'workout_type' | 'coach_note' | 'food_entry';
  target_id: string;
  /** 记录的标题 / 名字 / 那句话（用户或 AI 写的数据，原样显示）。 */
  label: string;
  action: 'created' | 'updated';
  source_name: string | null;
  created_at: string;
  undone_at: string | null;
}

export type WorkoutDetailChannel = 'advanced' | 'official';

export interface WorkoutDetailCoverage {
  pending: number; persisted: number; empty_from_cloud: number; request_failed: number;
  parse_failed: number; unavailable: number; ready: number;
}

/** 开机自启的状态（commands/autostart.rs）。 */
export interface AutostartState { enabled: boolean; stale: boolean; tray_only: boolean }

import { invoke, listen } from './ipc';
import { DesktopUnavailableError } from './errors';
import { sharedCall, stateChanged } from './sharedReads';
import type {
  AiTask,
  AiTaskAttachmentStat,
  AiTaskPrepareOptions,
  MetricBaseline,
  CardPick,
  AiTaskPrepareResult,
  AiTaskPreview,
  AiTaskSummary,
  AiTaskTemplate,
  BridgeBackend,
  CloudCompanionState,
  CloudSetupOutcome,
  PushState,
  McpSidecar,
  McpWrite,
  UnlistenFn,
  WorkoutDetailCoverage,
  WorkoutDetailChannel,
  AutostartState,
} from './types';
import type {
  WorkoutWriteBack,
  HourlySteps,
  LifeEvent,
  PlanDraftPreview,
  PlanPublishResult,
  TrainingPlanState,
  DailyHeartRateExtreme,
  Page,
  AppStatus,
  AiHandoffResult,
  CapabilityOverview,
  CapabilityProbe,
  DeviceProfile,
  DeviceProfilesResult,
  FeedbackSubmissionResult,
  ExportResult,
  ExportSelection,
  HealthOverview,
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
  RawPayloadCompaction,
  RestorePreview,
  WeeklyReport,
  WorkoutInsight,
  IntegrityCheckResult,
  LocalApiStatus,
  SportOption,
  WorkoutCodeLabel,
  ReprocessResult,
  SleepSession,
  NightTrack,
  SleepStageSlice,
  StressPoint,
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

type UnknownRecord = Record<string, unknown>;

/** 是否跑在 Tauri 里。整个 bridge 只有这一份判断（`index.ts` 的 isDesktop 就是它）。 */
export const isTauriRuntime = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  return Boolean(host.__TAURI_INTERNALS__ || host.__TAURI__);
};

/* 后端就绪门。

   `AppState::new`（含大库迁移前的整库快照）跑在 `app-init` 工作线程上，
   事件循环先把窗口画出来——页面到达时后端可能还没就绪，那时发出去的命令
   拿不到 `AppState`，会以「state not managed」一类的错直接失败。

   先注册 `app://ready` 监听，注册完再问一次 `app_is_ready`：后端是「先立旗
   再广播」，所以要么这一问看到旗，要么之后收到事件，没有漏掉的缝隙，也不用
   轮询 IPC。就绪以后 `ready` 置真，之后的命令直接 invoke，不再排队等 promise。

   60 秒兜底只防死等，**不放行**：以前超时就把 `ready` 置真、撤掉监听，大库恢复 /
   迁移超过一分钟时，之后每个命令都撞上英文的「state not managed」，而且再也等不到
   就绪——不重启不恢复。现在超时只让排着的命令带一个有码的「还在准备」错误返回，
   门继续开着等 `app://ready`；真就绪时 `backendLate()` 为真，外壳据此让各页重读。 */
let ready = false;
let late = false;
let backendReady: Promise<void> | null = null;
const READY_WAIT_MS = 60_000;

/** 就绪来得比兜底晚：期间有命令以「还在准备」失败过，页面需要重读。 */
export const backendLate = (): boolean => late;

// message 只是占位：toUserMessage 按 code 取当前语言的说法（i18n/errors.ts）。
const startingError = () => ({ code: 'err.app.starting', message: 'backend starting' });

export const whenBackendReady = (): Promise<void> => {
  if (ready || !isTauriRuntime()) return Promise.resolve();
  if (backendReady) return backendReady;
  backendReady = new Promise<void>((resolve) => {
    let unlisten: UnlistenFn | null = null;
    const finish = () => {
      if (ready) return;
      ready = true;
      resolve();
      // 退订失败不影响放行，放在 resolve 之后。
      try { unlisten?.(); } catch { /* ignore */ }
    };
    void listen('app://ready', finish)
      .then((stop) => {
        if (ready) { try { stop(); } catch { /* ignore */ } }
        else unlisten = stop;
      })
      // 监听注册失败也不要紧：下面这一问和 60 秒兜底都还在。
      .catch(() => undefined)
      .then(() => invoke<boolean>('app_is_ready'))
      .then((isReady) => { if (isReady) finish(); })
      .catch(() => undefined);
  });
  return backendReady;
};

/* 后端还没把 AppState 挂上时 Tauri 回的是这句英文。它不是用户能看懂的错，换成有码的。 */
const isStateNotManaged = (error: unknown): boolean => /state not managed/i.test(String(error));

/** 同一时刻同参数的只读查询合成一次；写命令完成就作废之前读的（sharedReads.ts）。 */
const call = <T>(command: string, args?: UnknownRecord): Promise<T> => sharedCall(command, args, () => send<T>(command, args));

const send = <T>(command: string, args?: UnknownRecord): Promise<T> => {
  if (ready) return invoke<T>(command, args);
  if (!isTauriRuntime()) return Promise.reject(new DesktopUnavailableError());
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      late = true;
      reject(startingError());
    }, READY_WAIT_MS);
    void whenBackendReady().then(() => {
      window.clearTimeout(timer);
      invoke<T>(command, args).then(resolve, (error: unknown) => {
        reject(isStateNotManaged(error) ? startingError() : error);
      });
    });
  });
};

export const tauriBackend: BridgeBackend = {
  listLifeEvents(start, end) { return call<LifeEvent[]>('list_life_events', { start: start ?? null, end: end ?? null }); },
  saveLifeEvent(input) { return call<number>('save_life_event', { input }); },
  deleteLifeEvent(id) { return call<void>('delete_life_event', { id }); },
  readClipboardText() { return call<string>('plugin:clipboard-manager|read_text'); },
  aiTaskDayStrip(daysBefore, end) { return call('ai_task_day_strip', { daysBefore, end }); },
  aiExchangeList(limit = 30) { return call('ai_exchange_list', { limit }); },
  aiExchangeRename(id, title) { return call<boolean>('ai_exchange_rename', { id, title }); },
  aiExchangeDelete(id) { return call<boolean>('ai_exchange_delete', { id }); },
  aiProfileSave(note) { return call('ai_profile_save', { note }); },
  trainingPlanAdherence(from, to) { return call('training_plan_adherence', { from, to }); },
  trainingPlanUpdateDraft(id, document) { return call('training_plan_update_draft', { id, document }); },
  trainingPlanHistory(limit) { return call('training_plan_history', { limit: limit ?? null }); },
  workoutFeedbackPrompt() { return call('workout_feedback_prompt'); },
  workoutFeedbackToastDue() { return call('workout_feedback_toast_due'); },
  workoutFeedbackToastShow(text: import('../../types/feedback').FeedbackToastText) { return call<void>('workout_feedback_toast_show', { text }); },
  workoutFeedbackGet(workoutId) { return call('workout_feedback_get', { workoutId }); },
  workoutFeedbackSave(input) { return call<void>('workout_feedback_save', { input }); },
  workoutFeedbackDismiss(workoutId) { return call<void>('workout_feedback_dismiss', { workoutId }); },
  workoutFeedbackSnooze() { return call<string>('workout_feedback_snooze'); },
  workoutFeedbackAdjusted(workoutId, adjustment) { return call<void>('workout_feedback_adjusted', { workoutId, adjustment }); },
  dailyLog(from, to) { return call('daily_log', { from, to }); },
  drinkSave(input) { return call<number>('drink_save', { input }); },
  drinkDelete(id) { return call<void>('drink_delete', { id }); },
  dayNoteSave(date, mood, note) { return call<void>('day_note_save', { date, mood, note }); },
  dailySettingsSave({ halfLifeHours = null, waterGoalMl = null, waterCupsMl = null }) { return call<void>('daily_settings_save', { halfLifeHours, waterGoalMl, waterCupsMl }); },
  stateModeSet(mode) { return call<void>('state_mode_set', { mode }); },
  deviationStatus() { return call('deviation_status'); },
  deviationFeedback(verdict) { return call<void>('deviation_feedback', { verdict }); },
  effortReport() { return call('effort_report'); },
  sleepNeed() { return call('sleep_need'); },
  cycleLog() { return call('cycle_log'); },
  cycleDaySet(date, on) { return call<void>('cycle_day_set', { date, on }); },
  dayLinks() { return call('day_links'); },
  sleepJournalPrompt() { return call('sleep_journal_prompt'); },
  sleepJournalList(from, to) { return call('sleep_journal_list', { from, to }); },
  sleepJournalAuto(date) { return call('sleep_journal_auto', { date }); },
  sleepJournalSave(input) { return call('sleep_journal_save', { input }); },
  sleepJournalDismiss() { return call<void>('sleep_journal_dismiss'); },
  sleepJournalSnooze() { return call<string>('sleep_journal_snooze'); },
  sleepJournalFactors() { return call('sleep_journal_factors'); },
  coachNotesList() { return call('coach_notes_list'); },
  coachNoteAdd(text) { return call<number>('coach_note_add', { text }); },
  coachNoteDecide(id, accept) { return call<void>('coach_note_decide', { id, accept }); },
  coachNoteEdit(id, text) { return call<void>('coach_note_edit', { id, text }); },
  coachNoteDelete(id) { return call<void>('coach_note_delete', { id }); },
  coachNotesExport(fileStem, markdown) { return call<string>('coach_notes_export', { fileStem, markdown }); },
  shoesOverview() { return call('shoes_overview'); },
  shoeSave(input) { return call<number>('shoe_save', { input }); },
  shoeDelete(id) { return call<void>('shoe_delete', { id }); },
  workoutFeelGet(workoutId) { return call('workout_feel_get', { workoutId }); },
  workoutFeelSave(input) { return call<void>('workout_feel_save', { input }); },
  injuriesList() { return call('injuries_list'); },
  injurySave(input) { return call<number>('injury_save', { input }); },
  injuryDelete(id) { return call<void>('injury_delete', { id }); },
  racesList() { return call('races_list'); },
  raceSave(input) { return call<number>('race_save', { input }); },
  raceDelete(id) { return call<void>('race_delete', { id }); },
  personalRecords() { return call('personal_records'); },
  annualRings() { return call('annual_rings'); },
  yearRecap(year) { return call('year_recap', { year }); },
  ringsSaveImage(fileStem, png) { return call('rings_save_image', { fileStem, png }); },
  trainingPlanState() { return call<TrainingPlanState>('training_plan_state'); },
  trainingPlanSaveDraft(document, pasted) { return call<string>('training_plan_save_draft', { document, pasted }); },
  trainingPlanPreview(id) { return call<PlanDraftPreview>('training_plan_preview', { id }); },
  trainingPlanDiscard(id) { return call<boolean>('training_plan_discard', { id }); },
  trainingPlanSetAiPublish(allowed) { return call<boolean>('training_plan_set_ai_publish', { allowed }); },
  getMcpSidecar() { return call<McpSidecar>('get_mcp_sidecar'); },
  cloudCompanionState() { return call<CloudCompanionState>('cloud_companion_state'); },
  cloudCompanionSaveConfig(input) { return call<CloudCompanionState>('cloud_companion_save_config', { input }); },
  cloudCompanionUpload() { return call<CloudCompanionState>('cloud_companion_upload'); },
  cloudCompanionSetup(command, label) { return call<CloudSetupOutcome>('cloud_companion_setup', { command, label: label ?? null }); },
  pushState() { return call<PushState>('push_state'); },
  pushSave(input) { return call<PushState>('push_save', { input }); },
  pushSetEnabled(enabled) { return call<PushState>('push_set_enabled', { enabled }); },
  pushImportCompanion() { return call<PushState>('push_import_companion'); },
  pushRun() { return call<PushState>('push_run'); },
  pushRemove() { return call<PushState>('push_remove'); },
  cloudCompanionOpen(target) { return call<void>('cloud_companion_open', { target }); },
  saveMcpBundle(directory) { return call<string>('save_mcp_bundle', { directory }); },
  mcpWritesList() { return call<McpWrite[]>('mcp_writes_list'); },
  mcpWriteUndo(id) { return call<McpWrite[]>('mcp_write_undo', { id }); },
  setMcpTaskOnly(on) { return call<boolean>('set_mcp_task_only', { on }); },
  trainingPlanPublish(action, confirmClear, locale) {
    return call<PlanPublishResult>('training_plan_publish', { action, confirmClear, locale: locale ?? null });
  },
  getAppStatus() {
    return call<AppStatus>('get_app_status');
  },

  verifyAuth() {
    return call<AppStatus>('verify_auth');
  },

  clearAuth() {
    return call<AppStatus>('clear_auth');
  },

  startFreshLibrary() {
    return call<void>('start_fresh_library');
  },


  manualAuth(appToken: string, userId: string, regionHost: string) {
    return call<AppStatus>('manual_auth', { appToken, userId, regionHost });
  },

  startWebLogin(locale: string) {
    return call<LoginStatus>('start_web_login', { locale });
  },

  cancelWebLogin() {
    return call<LoginStatus>('cancel_web_login');
  },

  startOfficialLogin() {
    return call<OfficialStatus>('start_official_login');
  },

  cancelOfficialLogin() {
    return call<OfficialStatus>('cancel_official_login');
  },

  recoverOfficialCredentials(storage: 'system' | 'file') {
    return call<OfficialStatus>('recover_official_credentials', { storage });
  },

  checkOfficialLoginNow() {
    return call<OfficialStatus>('check_official_login_now');
  },

  getOfficialStatus() {
    return call<OfficialStatus>('get_official_status');
  },

  disconnectOfficial() {
    return call<OfficialStatus>('disconnect_official');
  },

  recoverAdvancedCredentials(storage: 'system' | 'file') {
    return call<LoginStatus>('recover_advanced_credentials', { storage });
  },

  getLoginStatus() {
    return call<LoginStatus>('get_login_status');
  },

  startHistorySync(days: number) {
    return call<SyncReport>('start_history_sync', { days });
  },

  startIncrementalSync(quick = false, skipProbe = false) {
    return call<SyncReport>('start_incremental_sync', { quick, skipProbe });
  },

  cancelSync() {
    return call<void>('cancel_sync');
  },

  probeDataCapabilities() {
    return call<CapabilityProbe[]>('probe_data_capabilities');
  },

  getCapabilityOverview() {
    return call<CapabilityOverview>('get_capability_overview');
  },

  getHealthOverview() {
    return call<HealthOverview>('get_health_overview');
  },

  getHeartRateSeries(hours = 24) {
    return call('get_heart_rate_series', { hours });
  },

  /** 全天压力曲线。默认 24 小时，和心率那条同一个口径。 */
  getStressSeries(hours = 24) {
    return call<StressPoint[]>('get_stress_series', { hours });
  },

  /** 按天的原始心率极值 + 样本数。见 `DailyHeartRateExtreme` 的说明。 */
  getDailyHeartRateExtremes(days: number) {
    return call<DailyHeartRateExtreme[]>('get_daily_heart_rate_extremes', { days });
  },

  getMetricSeries(metrics: string[], days: number) {
    return call<MetricSeries[]>('get_metric_series', { metrics, days });
  },

  getHourlySteps(start: string, end: string) {
    return call<HourlySteps[]>('get_hourly_steps', { start, end });
  },

  getTrainingBalance(days: number) {
    return call<TrainingBalancePoint[]>('get_training_balance', { days });
  },

  getHeartRateZones(days: number) {
    return call<HeartRateZoneOptions>('get_heart_rate_zones', { days });
  },

  setHeartRateZonePreference(preference: HeartRateZonePreference, days: number) {
    // Every slot is nullable on purpose: clearing the choice has to survive a
    // round trip, because "not decided yet" is a state the picker returns to.
    return call<HeartRateZoneOptions>('set_heart_rate_zone_preference', {
      model: preference.model ?? null,
      maxBasis: preference.maxBasis ?? null,
      restingBasis: preference.restingBasis ?? null,
      thresholdBasis: preference.thresholdBasis ?? null,
      days,
    });
  },

  getStorageEstimate(days: number) {
    return call('get_storage_estimate', { days });
  },

  setUserPrefs(retentionDays: number, historySyncDays: number, archiveEnabled?: boolean) {
    return call<UserPrefs>('set_user_prefs', { retentionDays, historySyncDays, archiveEnabled });
  },

  tourProgress(seen?: number) {
    return call<number>('tour_progress', { seen: seen ?? null });
  },

  updateNoticeSeen(seen?: string) {
    return call<string | null>('update_notice_seen', { seen: seen ?? null });
  },

  getUserPrefs() {
    return call<UserPrefs>('get_user_prefs');
  },

  getRecentSleep(limit = 500) {
    return call<SleepSession[]>('get_recent_sleep', { limit });
  },

  /** 一页睡眠记录 + 本机总条数。单页上限 500，`offset` 不设上限。 */
  getSleepPage(limit: number, offset: number) {
    return call<Page<SleepSession>>('get_sleep_page', { limit, offset });
  },

  getSleepDetail(sleepId: string) {
    return call<SleepSession | null>('get_sleep_detail', { sleepId });
  },

  getSleepNapStages(sleepId: string) {
    return call<SleepStageSlice[]>('get_sleep_nap_stages', { sleepId });
  },

  getNightTracks(sleepId: string) {
    return call<NightTrack[]>('get_night_tracks', { sleepId });
  },

  getRecentWorkouts(limit = 500) {
    return call<Workout[]>('get_recent_workouts', { limit });
  },

  /** 一页运动记录 + 本机总条数。 */
  getWorkoutPage(limit: number, offset: number) {
    return call<Page<Workout>>('get_workout_page', { limit, offset });
  },

  getWorkoutDetail(workoutId: string) {
    return call<Workout | null>('get_workout_detail', { workoutId });
  },

  getWorkoutSeries(workoutId: string) {
    return call<WorkoutSeries>('get_workout_series', { workoutId });
  },

  getWorkoutCourseHistory(workoutId: string) {
    return call<CourseSession[]>('get_workout_course_history', { workoutId });
  },

  getStrengthCatalog(locale: string, refresh?: boolean) {
    return call<StrengthCatalogResult>('get_strength_catalog', { locale, refresh });
  },

  strengthOverview(days: number | null) {
    return call<StrengthOverview>('strength_overview', { days });
  },

  strengthActionSave(input: StrengthActionLocal) {
    return call<void>('strength_action_save', { input });
  },

  strengthPicker() {
    return call<import('../../types/strengthLog').StrengthPicker>('strength_picker');
  },
  strengthLogDay(date: string) {
    return call<import('../../types/strengthLog').StrengthLogDay>('strength_log_day', { date });
  },
  strengthLogSave(input: import('../../types/strengthLog').StrengthLogInput) {
    return call<import('../../types/strengthLog').StrengthLog>('strength_log_save', { input });
  },
  strengthLogDelete(id: number) {
    return call<boolean>('strength_log_delete', { id });
  },
  strengthTemplates() {
    return call<import('../../types/strengthLog').StrengthTemplate[]>('strength_templates');
  },
  strengthTemplateSave(id: number | null, name: string, exercises: import('../../types/strengthLog').StrengthTemplateExercise[]) {
    return call<number>('strength_template_save', { id, name, exercises });
  },
  strengthTemplateDelete(id: number) {
    return call<boolean>('strength_template_delete', { id });
  },

  bodyAgeOverview() {
    return call<BodyAgeOverview>('body_age_overview');
  },

  bodyAgeSaveSettings(settings: BodyAgeSettings) {
    return call<void>('body_age_save_settings', { settings });
  },

  bloodTestSave(drawnOn: string, values: LabValues) {
    return call<void>('blood_test_save', { drawnOn, values });
  },

  bloodTestDelete(id: number) {
    return call<boolean>('blood_test_delete', { id });
  },

  setWorkoutTypeOverride(workoutId: string, userOverride?: string | null) {
    return call<Workout>('set_workout_type_override', {
      workoutId,
      userOverride: userOverride || null,
    });
  },

  editWorkouts(workoutIds: string[], changeType: boolean, workoutType: string | null, hidden: boolean | null) {
    return call<{ id: string; changed: number }>('edit_workouts', { workoutIds, changeType, workoutType, hidden });
  },
  undoWorkoutEdit(id: string) { return call<number>('undo_workout_edit', { id }); },
  getHiddenWorkoutPage(limit: number, offset: number) { return call<Page<Workout>>('get_hidden_workout_page', { limit, offset }); },
  getWorkoutDetailCoverage(channel?: WorkoutDetailChannel) { return call<WorkoutDetailCoverage>('get_workout_detail_coverage', { channel: channel ?? null }); },
  refetchWorkout(workoutId: string) { return call<'updated' | 'kept'>('refetch_workout', { workoutId }); },
  writeBackWorkout(workoutId: string, rpe: number | null, memo: string | null) { return call<WorkoutWriteBack>('write_back_workout', { workoutId, rpe, memo }); },
  startWorkoutDetailBackfill(maxRecords: number, retryFailed: boolean, channel?: WorkoutDetailChannel) { return call<WorkoutDetailCoverage>('start_workout_detail_backfill', { maxRecords, retryFailed, channel: channel ?? null }); },

  getWorkoutFitOverride(workoutId: string) {
    return call<WorkoutFitOverride | null>('get_workout_fit_override', { workoutId });
  },
  importWorkoutFit(workoutId: string, path: string) {
    return call<WorkoutFitOverride>('import_workout_fit', { workoutId, path });
  },
  removeWorkoutFit(workoutId: string) {
    return call<boolean>('remove_workout_fit', { workoutId });
  },
  getWorkoutFitSets(workoutId: string) { return call<WorkoutFitSets | null>('get_workout_fit_sets', { workoutId }); },
  setWorkoutFitSets(workoutId: string, fromFile: boolean) { return call<WorkoutFitSets | null>('set_workout_fit_sets', { workoutId, fromFile }); },
  trimWorkout(workoutId: string, start: string, end: string) { return call<WorkoutTrim>('trim_workout', { workoutId, start, end }); },
  removeWorkoutTrim(workoutId: string) { return call<boolean>('remove_workout_trim', { workoutId }); },
  setSleepHidden(sleepId: string, napStart: string | null, hidden: boolean) { return call<void>('set_sleep_hidden', { sleepId, napStart, hidden }); },
  listHiddenSleep() { return call<HiddenSleep[]>('list_hidden_sleep'); },
  listSleepVersions(sleepId: string) { return call<SleepVersion[]>('list_sleep_versions', { sleepId }); },
  chooseSleepVersion(versionId: number) { return call<string>('choose_sleep_version', { versionId }); },

  getWorkoutTypeOptions() {
    return call<SportOption[]>('get_workout_type_options');
  },
  getUnknownWorkoutCodes() {
    return call<WorkoutCodeLabel[]>('get_unknown_workout_codes');
  },
  setWorkoutCodeLabel(zeppType: number, label: string | null) {
    return call<WorkoutCodeLabel[]>('set_workout_code_label', { zeppType, label });
  },
  setDeviceModelOverride(deviceKey: string, catalogId: string | null) {
    return call<void>('set_device_model_override', { deviceKey, catalogId });
  },
  setDeviceHidden(deviceKey: string, hidden: boolean) {
    return call<void>('set_device_hidden', { deviceKey, hidden });
  },
  getLocalApiStatus() {
    return call<LocalApiStatus>('get_local_api_status');
  },
  setLocalApiEnabled(enabled: boolean) {
    return call<LocalApiStatus>('set_local_api_enabled', { enabled });
  },
  revealLocalApiToken() {
    return call<string>('reveal_local_api_token');
  },
  rotateLocalApiToken() {
    return call<string>('rotate_local_api_token');
  },

  getDeviceProfile(query?: { deviceId?: string; sourceScope?: string }) {
    return call<DeviceProfile>('get_device_profile', {
      deviceId: query?.deviceId,
      sourceScope: query?.sourceScope,
    });
  },

  getDeviceProfiles(refresh = false) {
    return call<DeviceProfilesResult>('get_device_profiles', { refresh });
  },

  reprocessLocalData() {
    return call<ReprocessResult>('reprocess_local_data');
  },

  getWorkoutInsight(workoutId: string) {
    return call<WorkoutInsight>('get_workout_insight', { workoutId });
  },
  getWeeklyReport() {
    return call<WeeklyReport>('get_weekly_report');
  },
  startHistoryBackfill(fromDate: string, maxChunks?: number) {
    return call<CoverageLedger>('start_history_backfill', { fromDate, maxChunks });
  },
  getCoverageLedger() {
    return call<CoverageLedger>('get_coverage_ledger');
  },
  resetCoverageLedger() {
    return call<CoverageLedger>('reset_coverage_ledger');
  },
  retryFailedBackfillChunks() {
    return call<CoverageLedger>('retry_failed_backfill_chunks');
  },
  setTrayLocale(locale: string) {
    return call<void>('set_tray_locale', { locale });
  },
  setAutoSyncPrefs(enabled: boolean, intervalMinutes: number) {
    return call<void>('set_auto_sync_prefs', { enabled, intervalMinutes });
  },
  systemRegionLocale() {
    return call<string | null>('system_region_locale');
  },
  autostartState() {
    return call<AutostartState>('autostart_state');
  },
  setAutostart(enabled: boolean, trayOnly: boolean) {
    return call<AutostartState>('set_autostart', { enabled, trayOnly });
  },
  listBackups() {
    return call<BackupManifest[]>('list_backups');
  },
  createManualBackup() {
    return call<BackupManifest>('create_manual_backup');
  },
  verifyBackup(backupId: string) {
    return call<BackupVerification>('verify_backup', { backupId });
  },
  setBackupPinned(backupId: string, pinned: boolean) {
    return call<BackupManifest>('set_backup_pinned', { backupId, pinned });
  },
  getRestorePreview(backupId: string) {
    return call<RestorePreview>('get_restore_preview', { backupId });
  },
  stageRestore(backupId: string) {
    return call<PendingRestore>('stage_restore', { backupId });
  },
  getPendingRestore() {
    return call<PendingRestore | null>('get_pending_restore');
  },
  cancelPendingRestore() {
    return call<void>('cancel_pending_restore');
  },
  getDataHealth(windowDays?: number) {
    return call<DataHealth>('get_data_health', { windowDays });
  },
  runDatabaseIntegrityCheck() {
    return call<IntegrityCheckResult>('run_database_integrity_check');
  },
  compactRawPayloads() {
    return call<RawPayloadCompaction>('compact_raw_payloads');
  },
  lettersState() {
    return call<import('../../types/letters').LetterBoxView>('letters_state');
  },
  lettersSendReply(input: import('../../types/letters').LetterReplyInput) {
    return call<import('../../types/letters').LetterSendResult>('letters_send_reply', { ...input });
  },
  lettersSync() {
    return call<import('../../types/letters').LetterBoxView>('letters_sync');
  },
  workoutStructureSample(workoutId?: string | null) {
    return call<import('../../types/letters').StructureSample | null>('workout_structure_sample', { workoutId: workoutId ?? null });
  },
  dataLettersState() {
    return call<import('../../types/letters').DataLettersView>('data_letters_state');
  },
  dataLettersMailStatus() {
    return call<import('../../types/letters').DataLetterMailStatus>('data_letters_mail_status');
  },
  exportMyRecords(path: string) {
    return call<number>('export_my_records', { path });
  },
  getTransferSummary() {
    return call<import('../../types').TransferSummary>('get_transfer_summary');
  },
  exportTransfer(path: string, preferences: Record<string, string> | null) {
    return call<number>('export_transfer', { path, preferences });
  },
  inspectTransfer(path: string) {
    return call<import('../../types').TransferPreview>('inspect_transfer', { path });
  },
  stageTransfer(path: string) {
    return call<import('../../types').StagedTransfer>('stage_transfer', { path });
  },
  restartForRestore() {
    return call<void>('restart_for_restore');
  },
  importWorkouts(source: import('../../types/imports').ImportSourceKey, paths: string[]) {
    return call<import('../../types/imports').ImportReport>('import_workouts', { source, paths });
  },
  importBatches() {
    return call<import('../../types/imports').ImportBatch[]>('import_batches');
  },
  undoImportBatch(batchId: number) {
    return call<number>('undo_import_batch', { batchId });
  },
  workoutImportSources() {
    return call<Record<string, import('../../types/imports').ImportSourceKey>>('workout_import_sources');
  },
  xunjiState() {
    return call<import('../../types/imports').XunjiState>('xunji_state');
  },
  xunjiSaveKey(key: string) {
    return call<void>('xunji_save_key', { key });
  },
  xunjiForgetKey() {
    return call<void>('xunji_forget_key');
  },
  importXunji(days: number, fillWatch: boolean) {
    return call<import('../../types/imports').ImportReport>('import_xunji', { days, fillWatch });
  },
  bodyWeighIns(limit?: number) {
    return call<import('../../types/bodyEntries').WeighIn[]>('body_weigh_ins', { limit: limit ?? null });
  },
  bodyEntryAdd(at: string, readings: { metric: string; value: number }[]) {
    return call<number>('body_entry_add', { at, readings });
  },
  bodyEntryDelete(batchId: number) {
    return call<boolean>('body_entry_delete', { batchId });
  },
  bodyWeighInHide(timestamp: string) {
    return call<number>('body_weigh_in_hide', { timestamp });
  },
  bodyWeighInRestore(timestamp: string) {
    return call<number>('body_weigh_in_restore', { timestamp });
  },
  foodDay(date: string) {
    return call<import('../../types/food').FoodDay>('food_day', { date });
  },
  foodSave(entries: import('../../types/food').FoodEntryInput[], photo: import('../../types/food').FoodPhotoInput | null) {
    return call<import('../../types/food').FoodSaved>('food_save', { entries, photo });
  },
  foodUpdate(id: number, entry: import('../../types/food').FoodEntryInput) {
    return call<boolean>('food_update', { id, entry });
  },
  foodDelete(id: number) {
    return call<boolean>('food_delete', { id });
  },
  foodUndoBatch(batchId: number) {
    return call<boolean>('food_undo_batch', { batchId });
  },
  foodSetHidden(date: string, key: string, hidden: boolean) {
    return call<boolean>('food_set_hidden', { date, key, hidden });
  },
  foodQuickList() {
    return call<import('../../types/food').FoodQuickList>('food_quick_list');
  },
  foodFavoriteSave(profile: import('../../types/food').FoodProfile) {
    return call<number>('food_favorite_save', { profile });
  },
  foodFavoriteDelete(id: number) {
    return call<boolean>('food_favorite_delete', { id });
  },
  foodPhoto(id: string, review = false) {
    return call<import('../../types/food').FoodPhotoData | null>('food_photo', { id, review });
  },
  foodKnownBarcode(barcode: string) {
    return call<import('../../types/food').FoodProfile | null>('food_known_barcode', { barcode });
  },
  foodBarcodeLookup(barcode: string) {
    return call<import('../../types/food').FoodProduct>('food_barcode_lookup', { barcode });
  },
  foodHandoffCopy(prompt: string, image: { review?: string; photoId?: string }) {
    return call<void>('food_handoff_copy', { prompt, review: image.review ?? null, photoId: image.photoId ?? null });
  },

  getWorkoutMonths() {
    return call<import('../../types/album').WorkoutMonth[]>('get_workout_months');
  },

  getSleepMonths() {
    return call<import('../../types/album').SleepMonth[]>('get_sleep_months');
  },

  getWorkoutRouteShapes(workoutIds: string[]) {
    return call<import('../../types/album').RouteShape[]>('get_workout_route_shapes', { workoutIds });
  },

  getSleepStageStrips(sleepIds: string[]) {
    return call<import('../../types/album').SleepStrip[]>('get_sleep_stage_strips', { sleepIds });
  },
  submitDiagnosticReport(note?: string, category?: string) {
    return call<FeedbackSubmissionResult>('submit_diagnostic_report', {
      note: note ?? null,
      category: category ?? null,
    });
  },

  copyWorkoutGpx(workoutId: string) {
    return call<void>('copy_workout_gpx', { workoutId });
  },

  saveFitExport(selection: ExportSelection, directory: string) {
    return call<ExportResult>('save_fit_export', { selection, directory });
  },

  saveFitArchive(path: string) {
    return call<import('./types').FitArchiveResult>('save_fit_archive', { path });
  },
  saveCsvExport(selection: ExportSelection, path: string) {
    return call<ExportResult>('save_csv_export', { selection, path });
  },

  saveWorkoutSplitsCsv(workoutId: string, path: string, intervalsOnly = false) {
    return call<ExportResult>('save_workout_splits_csv', { workoutId, path, intervalsOnly });
  },

  openExternalUrl(url: string) {
    return call<void>('open_external_url', { url });
  },

  prepareAiHandoff(selection: ExportSelection, prompt: string, includePreciseRoute = false) {
    return call<AiHandoffResult>('prepare_ai_handoff', {
      selection,
      prompt,
      includePreciseRoute,
    });
  },

  /* ---------- Beta1 分析任务（契约见 types.ts 同名单元） ---------- */

  aiTaskList() {
    return call<AiTaskSummary[]>('ai_task_list');
  },
  aiTaskGet(id: string) {
    return call<AiTask>('ai_task_get', { id });
  },
  aiTaskSave(task: AiTask) {
    return call<AiTask>('ai_task_save', { task });
  },
  aiTaskDeleteMany(ids: string[]) {
    return call<Array<{ task: AiTask; pinned: boolean }>>('ai_task_delete_many', { ids });
  },
  aiTaskRestore(items: Array<{ task: AiTask; pinned: boolean }>) {
    return call<void>('ai_task_restore', { items });
  },
  aiTaskDelete(id: string) {
    return call<void>('ai_task_delete', { id });
  },
  getMetricBaselines(metrics: string[]) {
    return call<MetricBaseline[]>('get_metric_baselines', { metrics });
  },
  metricExclusions() {
    return call<string[]>('metric_exclusions');
  },
  setMetricExcluded(metric: string, excluded: boolean) {
    return call<string[]>('set_metric_excluded', { metric, excluded });
  },
  aiTaskSetPinned(id: string, pinned: boolean) {
    return call<void>('ai_task_set_pinned', { id, pinned });
  },
  aiPromptVersions(id: string) {
    return call<import('./types').AiPromptVersion[]>('ai_prompt_versions', { id });
  },
  aiPromptExport(id: string) {
    return call<string>('ai_prompt_export', { id });
  },
  aiPromptImport(path: string) {
    return call<import('./types').AiTask>('ai_prompt_import', { path });
  },
  cardCollectionGet() {
    return call<CardPick[]>('card_collection_get');
  },
  cardCollectionSet(picks: CardPick[]) {
    return call<CardPick[]>('card_collection_set', { picks });
  },
  aiTemplateList() {
    return call<AiTaskTemplate[]>('ai_template_list');
  },
  aiTemplateSave(template: AiTaskTemplate) {
    return call<AiTaskTemplate>('ai_template_save', { template });
  },
  aiTemplateDelete(id: string) {
    return call<void>('ai_template_delete', { id });
  },
  aiTaskPreview(task: AiTask, tokenBudget?: number | null) {
    return call<AiTaskPreview>('ai_task_preview', { task, tokenBudget: tokenBudget ?? null });
  },
  aiTaskPrepare(task: AiTask, coverageNote: string, directionText?: string | null, options?: AiTaskPrepareOptions) {
    return call<AiTaskPrepareResult>('ai_task_prepare', { task, coverageNote, directionText: directionText || null, options: options ?? null });
  },
  aiTaskAttachmentStat(paths: string[]) {
    return call<AiTaskAttachmentStat[]>('ai_task_attachment_stat', { paths });
  },
  aiHandoffCopyFile(mdPath: string) {
    return call<void>('ai_handoff_copy_file', { mdPath });
  },
  aiHandoffAutopaste(request) {
    return call<number>('ai_handoff_autopaste', { request });
  },
  aiHandoffCancel() {
    return call<void>('ai_handoff_cancel');
  },

  cleanupOldData(days: number) {
    return call<Record<string, unknown>>('cleanup_old_data', { days });
  },

  openDataFolder() {
    return call<void>('open_data_folder');
  },

  suggestionCards() {
    return call<import('../../types/hands').Suggestion[]>('suggestion_cards');
  },
  cardHandFacts(days: number) {
    return call<import('../../types/hands').HandFacts>('card_hand_facts', { days });
  },
  cardHandLines(workoutIds: string[]) {
    return call<import('../../types/hands').HandLines[]>('card_hand_lines', { workoutIds });
  },

  async listen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) throw new DesktopUnavailableError();
    return listen<T>(event, (eventPayload) => {
      // 后端主动发来的事件都意味着它那边的状态动过了（同步、补拉、登录……）。
      stateChanged();
      handler(eventPayload.payload);
    });
  },
};

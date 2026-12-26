/**
 * 演示运行时：在页面加载最早期装一层假的 Tauri `__TAURI_INTERNALS__`，让**同一份**应用代码
 * 在浏览器里跑起来，数据全是合成的（见 dataset.ts）。
 *
 * 为什么是这一层、不是另写一个后端：应用里所有「命令」都经 `invoke`，页面不知道也不该知道
 * 自己是否跑在桌面里。在 `invoke` 这一层换掉实现，应用代码一行不分叉——落地页上看到的
 * 就是真应用，不是长得像的仿制品，交互、动效、转场都是本体的。
 *
 * 只有这个文件和它引用的 demo/ 下的模块会被打进演示用的 chunk；普通访问（落地页、桌面应用）
 * 一个字节都不下载。
 *
 * 安全边界：演示里不碰真实文件、不开网站、不写剪贴板；「交给 ChatGPT」只通知外层页面，
 * 由落地页演一遍动画。
 */
import { buildDemoData, nightTracks, sleepStageSlices, metricSeries, type DemoData } from './dataset';
import { demoPrepare, demoPreview, demoTaskList, demoTemplates } from './ai';
import { createDemoPlan } from './plan';
import { demoDayStrip } from './bridge';
import { demoCapabilities, demoDevices, demoLedger, demoLocalApi, demoOverview, demoPrefs, demoStatus, demoWeeklyReport } from './facts';
import { connectData, connectStatus, demoConnect } from './connect';
import { dayKey } from './rng';
import { hostPost } from './host';
import { recapYear } from '../lib/recap/season';
import { demoText } from './texts';
import sportCatalog from '../assets/workouts/catalog.json';
import { demoCloudSummary, demoHeartRateRecovery, demoSwimSummary, demoZeppNotes } from './sports';
import { demoCourseHistory } from './intervals';
import { FALLBACK_APP_VERSION } from '../lib/appVersion';
import type { AiTask } from '../lib/bridge/types';
import type { PlanPublishAction } from '../types/trainingPlan';
import { demoBaselines, demoHeartExtremes, demoHourlySteps, demoInsight, demoTrainingBalance, demoWorkoutSeries, demoZones } from './details';
import { createDemoOperations } from './operations';
import { createDemoWorkoutEdits } from './workoutEdits';
import { createDemoImports } from './imports';
import { createDemoFood, demoClipboardReply } from './food';
import { createDemoLogbook } from './logbook';
import { createDemoDataLetters } from './dataLetters';
import { createDemoExtras } from './extras';
import { createDemoOverlays } from './overlays';
import { createDemoHands } from './hands';
import { createDemoStrength } from './strengthProgress';
import { createDemoBodyAge } from './bodyAge';
import { createDemoAlbum } from './album';
import { createDemoDailyLog } from './dailyLog';
import type { FoodDay } from '../types/food';
import type { BodyAgeOverview } from '../types/bodyAge';
import { createDemoSleepJournal } from './sleepJournal';
import { createDemoStrengthLog } from './strengthLog';
import { demoPlanHistory } from './plan';
import type { HeartRateZonePreference, SleepStageSlice, StrengthWorkoutDetail, Workout, WorkoutWriteBack } from '../types';

type Handler = (args: Record<string, unknown>) => unknown;
type Callback = (event: { event: string; id: number; payload: unknown }) => void;

const STREAMS = ['heart_rate', 'daily_summary', 'sleep', 'hrv', 'wellness', 'workouts', 'workout_detail', 'weight'];
/** 演示数据现算一次最多占主线程这么久（毫秒），再多就会让页面掉帧。 */
const SLOW_ANSWER_MS = 8;
const sleep = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

export const installDemoRuntime = (now: Date = new Date()): DemoData => {
  const data = buildDemoData(now);
  const connect = demoConnect();
  connectData(data, connect);
  const plan = createDemoPlan(now);
  // A disposable website scene: measured low readiness + intervals scheduled today.
  // Never changes the visitor's library or the normal interactive demo dataset.
  if (window.__ZB_DEMO__?.showcase && window.__ZB_DEMO__.scene === 'easy') {
    const today = dayKey(now);
    const document = structuredClone(plan.state().drafts[0]!.document);
    const workout = document.workouts.find(item => item.steps.some(step => 'repeat' in step));
    if (workout) { workout.date = today; document.from = today; plan.saveDraft(document); }
    const reading = data.metrics.readiness.find(point => point.date === today);
    if (reading) reading.value = 48;
    else data.metrics.readiness.push({ date: today, value: 48 });
  }
  const operations = createDemoOperations(data, plan);
  let zonePreference: HeartRateZonePreference = { model: 'max_hr', maxBasis: 'workout_max' };
  let clipboard = JSON.stringify(plan.state().drafts[0].document, null, 2);
  const calls: string[] = [], missing: string[] = [];
  const slow: { command: string; ms: number }[] = [];
  const callbacks = new Map<number, Callback>();
  const listeners = new Map<string, number[]>();
  let nextId = 1;
  let status = connectStatus(demoStatus(data), connect);
  let excludedMetrics: string[] = [];
  let demoPicks: unknown[] = [];
  const feedbackDone = new Set<string>();
  const zeppNotes = demoZeppNotes(data.workouts);
  const zeppMemoOverrides = new Map<string, string | null>();
  const decorateWorkout = (w: Workout, detail: boolean): Workout => {
    const notes = zeppNotes(w.workout_id);
    const memo = zeppMemoOverrides.has(w.workout_id) ? (zeppMemoOverrides.get(w.workout_id) ?? undefined) : notes.memo;
    const cloudSummary = demoCloudSummary(w);
    const base: Workout = {
      ...w,
      ...(notes.sport_title ? { sport_title: notes.sport_title } : {}),
      ...(!detail && cloudSummary?.weather ? { cloud_summary: { weather: cloudSummary.weather } } : {}),
    };
    if (!detail) return base;
    const swim = demoSwimSummary(w);
    const heartRateRecovery = demoHeartRateRecovery(w);
    return {
      ...base,
      ...(memo != null ? { memo } : {}),
      ...(swim ? { swim } : {}),
      ...(heartRateRecovery ? { heart_rate_recovery: heartRateRecovery } : {}),
      ...(cloudSummary ? { cloud_summary: cloudSummary } : {}),
    };
  };
  /* 教练档案：演示里收件箱有一条 AI 的提议、档案里有一条自己写的。 */
  const coachNotes: import('../types/coachNotes').CoachNote[] = [
    { id: 1, text: demoText().noteMine, state: 'accepted', source: 'user', source_name: null, created_at: '2026-10-12T12:00:00Z', updated_at: '2026-10-12T12:00:00Z', decided_at: '2026-10-12T12:00:00Z' },
    { id: 2, text: demoText().noteProposed, state: 'proposed', source: 'mcp', source_name: 'Claude', created_at: '2026-10-21T09:00:00Z', updated_at: '2026-10-21T09:00:00Z', decided_at: null },
  ];

  const emit = (event: string, payload: unknown) => {
    for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id: 0, payload });
  };

  /* 同步：逐条流走一遍进度，结束时刷新「上次同步」。慢一点，访客才看得清顶栏那枚胶囊在动。 */
  let syncing = false;
  const simulateSync = async () => {
    if (syncing) return { success: true, outcome: 'no_new_data' };
    syncing = true;
    for (let index = 1; index <= STREAMS.length; index += 1) {
      emit('sync://progress', { stream: STREAMS[index - 1], current: index, total: STREAMS.length, message: '', code: 'syncing', completed: false });
      await sleep(260);
    }
    const stamp = new Date().toISOString();
    status = { ...status, last_sync: stamp, last_cloud_sync_at: stamp };
    syncing = false;
    return { success: true, outcome: 'updated', started_at: stamp, finished_at: stamp, last_cloud_sync_at: stamp, total_records: 312, streams: [] };
  };

  const hoursOf = (hours: number) => {
    // 时间戳都是同一种 UTC 写法，直接按字比先后；最近的在末尾，从后往前找。
    const from = new Date(data.now.getTime() - hours * 3_600_000).toISOString();
    let first = data.heart.length;
    while (first > 0 && data.heart[first - 1]!.timestamp >= from) first -= 1;
    return data.heart.slice(first);
  };
  const page = <T,>(all: T[], args: Record<string, unknown>) => {
    const offset = Number(args.offset ?? 0);
    const limit = Number(args.limit ?? 200);
    return { items: all.slice(offset, offset + limit), total: all.length };
  };

  const openUrl = (url: unknown) => {
    hostPost('open-url', { url: String(url ?? '') });
    // 单独打开的演示没有外层替它开链接。
    if (window.parent === window) window.open(String(url ?? ''), '_blank', 'noopener');
    // 示例对话演的是排训练计划；记一餐也会打开 AI，那时不演。
    if (/chatgpt|claude|kimi|gemini|deepseek|qwen/i.test(String(url)) && !document.querySelector('.meal')) window.dispatchEvent(new Event('demo-handoff'));
    return null;
  };

  const handlers: Record<string, Handler> = {
    app_is_ready: () => true,
    'plugin:app|version': () => FALLBACK_APP_VERSION,
    'plugin:event|listen': (args) => {
      const id = Number(args.handler);
      listeners.set(String(args.event), [...(listeners.get(String(args.event)) ?? []), id]);
      return nextId++;
    },
    'plugin:event|unlisten': () => null,
    // 浏览器没有 webview 缩放：窄窗的预览套在一层框里，由框来缩（demo/zoomFrame.ts）。
    'plugin:webview|set_webview_zoom': (args) => {
      // 桌面里的示例沙盒：照样缩真的那个窗口。
      const real = (window as { __TAURI_INTERNALS__?: { __zbDemo?: boolean; invoke: (command: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      if (real && !real.__zbDemo) return real.invoke('plugin:webview|set_webview_zoom', args) as never;
      try { (window.parent as { __zbZoom?: (factor: number) => void }).__zbZoom?.(Number(args.value)); } catch { /* 嵌在别的站里 */ }
      return null;
    },
    'plugin:opener|open_url': (args) => openUrl(args.url),
    // 交给 AI 打开网站走自家命令（AppImage 要先剥库路径），演示里同样只转给宿主页。
    open_external_url: (args) => openUrl(args.url),
    'plugin:opener|reveal_item_in_dir': () => null,
    'plugin:drag|start_drag': () => null,
    set_tray_locale: () => null,
    set_auto_sync_prefs: () => null,
    self_update_supported: () => false,

    get_app_status: () => status,
    verify_auth: () => status,
    get_login_status: () => ({ state: connect === 'none' || connect === 'official' ? 'idle' : 'connected', message: '', page_url: '' }),
    get_official_status: () => connect === 'none' || connect === 'advanced'
      ? { state: 'idle', message_code: null, message: null, user_id_masked: null, nickname: null, connected_at: null, authorize_url: null }
      : ({ state: 'connected', message_code: null, message: null, user_id_masked: '****0000', nickname: demoText().nickname, connected_at: Math.floor(data.now.getTime() / 1000) - 86_400 * 40, authorize_url: null }),
    get_user_prefs: () => demoPrefs(),
    tour_progress: () => 0,
    update_notice_seen: () => null,
    get_local_api_status: () => demoLocalApi(),
    get_device_profiles: () => demoDevices(data),
    get_capability_overview: () => demoCapabilities(data),
    get_coverage_ledger: () => demoLedger(data),
    get_pending_restore: () => null,

    get_health_overview: () => demoOverview(data),
    get_heart_rate_series: (args) => hoursOf(Number(args.hours ?? 24)),
    get_stress_series: (args) => {
      const from = data.now.getTime() - Number(args.hours ?? 24) * 3_600_000;
      return data.stress.filter((point) => new Date(point.timestamp).getTime() >= from);
    },
    get_metric_series: (args) => {
      const names = (args.metrics as string[] | null) ?? null;
      const series = metricSeries(data, Number(args.days ?? 7), names);
      // 示例数据里夜间静息心率和全天的是同一份。
      return names?.includes('sleep_rhr') ? [...series, ...metricSeries(data, Number(args.days ?? 7), ['resting_hr']).map((one) => ({ ...one, metric: 'sleep_rhr' }))] : series;
    },
    get_metric_baselines: a => demoBaselines(data, (a.metrics as string[]).filter(m => !excludedMetrics.includes(m))),
    metric_exclusions: () => [...excludedMetrics],
    set_metric_excluded: a => {
      excludedMetrics = excludedMetrics.filter(m => m !== a.metric);
      if (a.excluded) excludedMetrics = [...excludedMetrics, String(a.metric)].sort();
      return [...excludedMetrics];
    },
    get_daily_heart_rate_extremes: a => demoHeartExtremes(data, Number(a.days ?? 30)),
    get_hourly_steps: a => demoHourlySteps(data, String(a.start), String(a.end)),
    get_training_balance: a => demoTrainingBalance(data, Number(a.days ?? 90)),
    get_heart_rate_zones: a => demoZones(data, zonePreference, Number(a.days ?? 30)),
    set_heart_rate_zone_preference: a => { zonePreference = { model: a.model as string | null, maxBasis: a.maxBasis as string | null, restingBasis: a.restingBasis as string | null, thresholdBasis: a.thresholdBasis as string | null }; return demoZones(data, zonePreference, Number(a.days ?? 30)); },
    get_recent_sleep: (args) => data.sleeps.slice(0, Number(args.limit ?? 20)),
    get_sleep_page: (args) => page(data.sleeps, args),
    get_sleep_detail: (args) => {
      const found = data.sleeps.find((item) => item.sleep_id === args.sleepId);
      return found ? { ...found, stages: sleepStageSlices(found) } : null;
    },
    get_night_tracks: (args) => {
      const found = data.sleeps.find((item) => item.sleep_id === args.sleepId);
      return found ? nightTracks(found, data.now) : [];
    },
    get_recent_workouts: (args) => data.workouts.slice(0, Number(args.limit ?? 20)).map(w => decorateWorkout(w, false)),
    get_workout_page: (args) => {
      const paged = page(data.workouts, args);
      return { items: paged.items.map(w => decorateWorkout(w, false)), total: paged.total };
    },
    get_workout_detail: a => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      return w ? decorateWorkout(w, true) : null;
    },
    get_workout_series: a => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' });
      const series = demoWorkoutSeries(w);
      if (w.effective_type === 'strength') {
        const fileStrength = extras.__demo_file_strength({ workoutId: w.workout_id }) as StrengthWorkoutDetail | null;
        if (fileStrength) return { ...series, strength: fileStrength };
      }
      return series;
    },
    get_workout_course_history: a => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      return w && demoCloudSummary(w)?.course_title ? demoCourseHistory(data.workouts, demoWorkoutSeries) : [];
    },
    write_back_workout: (a): WorkoutWriteBack => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' });
      const rpe = a.rpe == null ? null : Number(a.rpe);
      const memo = a.memo == null ? null : String(a.memo);
      if (rpe != null) w.rpe = rpe;
      if (memo != null) zeppMemoOverrides.set(w.workout_id, memo || null);
      const currentMemo = zeppMemoOverrides.has(w.workout_id) ? zeppMemoOverrides.get(w.workout_id) ?? null : (zeppNotes(w.workout_id).memo ?? null);
      return { refetch: 'updated', rpe: w.rpe ?? null, memo: currentMemo, rpe_confirmed: true, memo_confirmed: true };
    },
    copy_workout_gpx: a => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' });
      const series = demoWorkoutSeries(w);
      const pts = series.route.slice(0, 60).map(p => `<trkpt lat="${p.latitude.toFixed(5)}" lon="${p.longitude.toFixed(5)}"><time>${p.timestamp}</time></trkpt>`).join('');
      clipboard = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="ZeppBridge Demo"><trk><name>${w.effective_type}</name><trkseg>${pts}</trkseg></trk></gpx>`;
      return null;
    },
    get_workout_insight: a => { const w = data.workouts.find(w => w.workout_id === a.workoutId); if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' }); return demoInsight(data, w); },
    set_workout_type_override: a => { const w = data.workouts.find(w => w.workout_id === a.workoutId); if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' }); w.user_override = a.userOverride as string | null; w.effective_type = w.user_override || w.normalized_type; return w; },
    get_weekly_report: () => demoWeeklyReport(data),

    start_incremental_sync: () => simulateSync(),
    start_history_sync: () => simulateSync(),

    ai_task_list: () => demoTaskList(data),
    ai_task_day_strip: (args) => demoDayStrip(data,Number(args.daysBefore ?? 14),String(args.end ?? dayKey(data.now))),
    training_plan_adherence: a => data.workouts.filter(w => w.start_time.slice(0, 10) >= String(a.from) && w.start_time.slice(0, 10) <= String(a.to)).map(w => ({ date: dayKey(new Date(w.start_time)), planned: { name: w.effective_type, sport: w.effective_type, seconds: w.moving_seconds, hr_low: 130, hr_high: 150 }, actual: [{ workout_id: w.workout_id, seconds: w.moving_seconds, avg_hr: w.avg_hr, sport: w.effective_type, compatible: true }], verdict: 'done' })),
    training_plan_update_draft: (args) => plan.updateDraft(args.document as import('../types/trainingPlan').PlanDocument),
    /* 跑后打分：演示里拿最近一次跑步当「练完了计划」，打分 / 关掉 / 这周别问后不再问。 */
    workout_feedback_prompt: () => {
      const run = data.workouts.find(w => w.effective_type.includes('running'));
      if (!run || feedbackDone.has(run.workout_id)) return null;
      const seconds = run.moving_seconds ?? 1800;
      return { date: dayKey(new Date(run.start_time)), planned: { plan_workout_id: 1, name: 'Tempo 6×800m', sport: 'running', seconds: Math.round(seconds / 0.92 / 60) * 60, meters: null, hr_low: 145, hr_high: 160 },
        actual: { workout_id: run.workout_id, sport: run.effective_type, start_time: run.start_time, end_time: run.end_time, seconds, meters: run.distance_meters ?? null, avg_hr: run.avg_hr ?? null },
        completion: 0.92, completion_basis: 'duration', expires_at: new Date(Date.parse(run.end_time) + 48 * 3600e3).toISOString() };
    },
    workout_feedback_get: () => null,
    workout_feedback_save: a => { feedbackDone.add(String((a.input as { workout_id: string }).workout_id)); },
    workout_feedback_dismiss: a => { feedbackDone.add(String(a.workoutId)); },
    workout_feedback_snooze: () => { data.workouts.forEach(w => feedbackDone.add(w.workout_id)); return dayKey(new Date(data.now.getTime() + 7 * 864e5)); },
    workout_feedback_adjusted: () => null,
    training_plan_history: () => demoPlanHistory(data.now, plan.state(), data.workouts),
    coach_notes_list: () => ({ accepted: coachNotes.filter(n => n.state === 'accepted'), proposed: coachNotes.filter(n => n.state === 'proposed').reverse() }),
    coach_note_add: a => { const id = coachNotes.length + 1; const now = new Date().toISOString(); coachNotes.push({ id, text: String(a.text).trim(), state: 'accepted', source: 'user', source_name: null, created_at: now, updated_at: now, decided_at: now }); return id; },
    coach_note_decide: a => { const note = coachNotes.find(n => n.id === Number(a.id)); if (note) { note.state = a.accept ? 'accepted' : 'rejected'; note.decided_at = new Date().toISOString(); } },
    coach_note_edit: a => { const note = coachNotes.find(n => n.id === Number(a.id)); if (note) note.text = String(a.text).trim(); },
    coach_note_delete: a => { const at = coachNotes.findIndex(n => n.id === Number(a.id)); if (at >= 0) coachNotes.splice(at, 1); },
    coach_notes_export: a => `C:/Users/demo/Desktop/ZeppBridge AI/${String(a.fileStem)}.md`,
    'plugin:clipboard-manager|read_text': () => demoClipboardReply(clipboard),
    'plugin:clipboard-manager|write_text': a => { clipboard = String(a.text ?? ''); },
    ai_template_list: () => demoTemplates(),
    ai_task_save: (args) => ({ ...(args.task as AiTask), id: (args.task as AiTask)?.id || 'demo-task-1', updated_at: new Date().toISOString() }),
    ai_task_delete: () => null,
    ai_task_set_pinned: () => null,
    card_collection_get: () => demoPicks,
    card_collection_set: (args) => { demoPicks = (args.picks as unknown[]) ?? []; return demoPicks; },
    ai_task_preview: (args) => demoPreview(data, args.task as AiTask),
    ai_task_prepare: (args) => {
      const task = args.task as AiTask;
      operations.exchanges.unshift({ ...operations.exchanges[0], id: `demo-exchange-${operations.exchanges.length + 1}`, task_id: task.id, question: task.prompt || task.title, categories: task.categories, workout_ids: task.workout_ids, sent_at: now.toISOString(), plan_draft_id: null, document: null, received_at: null, plan: null });
      return demoPrepare(data, args.task as AiTask, String(args.coverageNote ?? ''));
    },

    training_plan_state: () => plan.state(),
    training_plan_preview: () => plan.preview(),
    training_plan_save_draft: a => plan.saveDraft(a.document as import('../types/trainingPlan').PlanDocument),
    training_plan_discard: () => plan.discard(),
    training_plan_set_ai_publish: a => plan.setAiPublish(!!a.allowed),
    training_plan_publish: (args) => plan.publish(args.action as PlanPublishAction, Boolean(args.confirmClear)),
  };
  const extras = createDemoExtras(data);
  Object.assign(handlers, operations.handlers, createDemoLogbook(data), createDemoDataLetters(data), createDemoWorkoutEdits(data), createDemoImports(data), createDemoFood(data, (text) => { clipboard = text; }), extras,
    createDemoOverlays(data, (sleepId) => extras.get_sleep_nap_stages({ sleepId }) as SleepStageSlice[]), createDemoHands(data), createDemoStrength(data), createDemoAlbum(data), createDemoSleepJournal(data), createDemoDailyLog(data, (date) => handlers.food_day!({ date }) as FoodDay,
      // 和正式版一样：身体年龄里填了男性，就没有经期这一格。
      () => (handlers.body_age_overview!({}) as BodyAgeOverview).settings.sex !== 'male'), createDemoBodyAge(data), createDemoStrengthLog(data), {
    // 演示里不发系统通知。
    workout_feedback_toast_due: () => null, workout_feedback_toast_show: () => null,
    export_my_records: () => 128,
    save_fit_archive: () => ({ exported: data.workouts.length, without_detail: 0, failed: 0 }),
    save_csv_export: () => ({ path: 'ZeppBridge.csv', record_count: 2480, bytes: 196000, generated_at: new Date().toISOString() }),
    save_workout_splits_csv: (a: Record<string, unknown>) => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      const s = w ? demoWorkoutSeries(w) : null;
      const intervals = s?.laps.filter(lap => lap.stats?.kind).length ?? 0;
      const rows = a.intervalsOnly ? intervals : (s?.splits.length ?? 0) + (s?.laps.length ?? 0);
      return { path: String(a.path || 'ZeppBridge-splits.csv'), record_count: Math.max(rows, 1), bytes: Math.max(rows, 1) * 96 + 180, generated_at: new Date().toISOString() };
    },
    clear_auth: () => { status = { ...status, configured: false, connection_state: 'not_configured' }; return status; },
    manual_auth: () => { status = demoStatus(data); return status; },
    recover_advanced_credentials: () => handlers.get_login_status({}),
    start_web_login: () => { status = demoStatus(data); return { state: 'connected', message: '', page_url: '' }; },
    cancel_web_login: () => ({ state: 'idle', message: '', page_url: '' }),
    start_official_login: () => handlers.get_official_status({}), recover_official_credentials: () => handlers.get_official_status({}), cancel_official_login: () => handlers.get_official_status({}),
    check_official_login_now: () => handlers.get_official_status({}),
    disconnect_official: () => ({ state: 'disconnected', message: null, message_code: null, user_id_masked: null, nickname: null, connected_at: null, authorize_url: null }),
    cancel_sync: () => null,
    // 和桌面版读同一份目录（sport_catalog::options）：去掉重复的编号，按中文名排。
    get_workout_type_options: () => [...new Map(sportCatalog.sports.map((s) => [s.key, { key: s.key, label: s.label_zh }])).values()].sort((a, b) => (a.label < b.label ? -1 : 1)),
    'plugin:dialog|open': () => 'Demo/ZeppBridge', 'plugin:dialog|save': (a: Record<string, unknown>) => String((a.options as { defaultPath?: string } | undefined)?.defaultPath || a.defaultPath || 'Demo/ZeppBridge.md'),
    'plugin:dialog|message': () => true, 'plugin:process|restart': () => null,
    'plugin:window|is_maximized': () => false, 'plugin:window|is_focused': () => true,
  });
  Object.assign(window, { __ZB_DEMO_API__: { calls, missing, slow, commands: Object.keys(handlers), data, plan,
    receivePlan: () => { plan.saveDraft(); const exchange = operations.exchanges[0]; exchange.plan_draft_id = 'demo-draft'; exchange.document = plan.state().drafts[0].document; exchange.received_at = now.toISOString(); exchange.plan = plan.preview().check; clipboard = JSON.stringify(exchange.document, null, 2); },
  } });

  /* 概览顶部「我的指标」：预置四项，演示里一进来就是满的（访客自己改过的不覆盖）。 */
  try {
    if (!window.localStorage.getItem('zeppbridge-overview-pins')) {
      window.localStorage.setItem('zeppbridge-overview-pins', JSON.stringify(['resting_hr', 'hrv_rmssd', 'sleep_score', 'steps']));
    }
    /* 身体年龄当作以前揭晓过：概览直接有数字。 */
    if (!window.localStorage.getItem('zeppbridge.recap.kept')) window.localStorage.setItem('zeppbridge.recap.kept', JSON.stringify([recapYear(dayKey(new Date()))]));
    if (!window.localStorage.getItem('zeppbridge-body-age-played')) window.localStorage.setItem('zeppbridge-body-age-played', 'demo');
  } catch { /* 存不了就让访客自己固定 */ }

  /* 演示里不往访客的剪贴板写东西，也不让浏览器弹「是否允许访问剪贴板」。 */
  try {
    // 图片没有演示替身，照正式版写进真的剪贴板。
    const native = navigator.clipboard as Clipboard | undefined;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: (items: ClipboardItems) => (native?.write ? native.write(items) : Promise.reject(new Error('clipboard'))), writeText: async (text: string) => { clipboard = text; }, readText: async () => clipboard } });
  } catch { /* 改不了就算了，最多多一次权限提示 */ }

  const internals = {
    /** 认得出这是演示运行时：引导沙盒挂载前要核对真的换上了它（main.ts）。 */
    __zbDemo: true,
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    transformCallback(callback: Callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id: number) => { callbacks.delete(id); },
    convertFileSrc: (path: string) => path,
    async invoke(command: string, args: Record<string, unknown> = {}) {
      await sleep(18);
      calls.push(command);
      const handler = handlers[command];
      // Native IPC serializes Vue proxies. Keep the same boundary in the browser.
      if (handler) {
        const began = performance.now();
        const answer = handler(JSON.parse(JSON.stringify(args)));
        const spent = performance.now() - began;
        // 桌面版读库在后台线程，界面不停；这里在主线程上现算，超过一帧就是只有演示才有的卡顿。
        if (spent > SLOW_ANSWER_MS) { slow.push({ command, ms: Math.round(spent) }); console.warn(`demo: ${command} blocked the page for ${Math.round(spent)} ms`); }
        const result = await answer;
        return result == null ? null : JSON.parse(JSON.stringify(result));
      }
      missing.push(command);
      throw new Error(`demo: no data for ${command}`);
    },
  };
  /* bridge 认的是这一份（lib/bridge/ipc.ts）：桌面里 Tauri 的 __TAURI_INTERNALS__ 是定死的、盖不掉。
     定成不可改，页面里别的脚本也换不回真的后端。 */
  Object.defineProperty(window, '__ZB_IPC__', { configurable: false, writable: false, value: internals });
  /* 浏览器里（落地页演示）顺带盖掉 Tauri 的全局，让 isDesktop()、插件自带的调用也落到这里；
     桌面里这两步会抛错，忽略即可。 */
  try { Object.assign(window, { __TAURI_INTERNALS__: internals }); } catch { /* 桌面：Tauri 已定死 */ }
  try { Object.assign(window, { __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined } }); } catch { /* 同上 */ }
  return data;
};

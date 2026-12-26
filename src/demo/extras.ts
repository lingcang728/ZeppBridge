/**
 * 演示里补齐的那些「平时不常见、但应用得演得出来」的场景：
 * 未识别的 Zepp 运动编号（一个起了名、一个还没起）、周末的小睡、导入过 FIT 纠正距离的一次跑步、
 * 力量动作目录、信匣里寄出的回信和作者的回复、Beta 实验室的 Personal Agent（云端组件）。
 *
 * 和 dataset.ts 一样不碰随机序列：这里只往已经生成好的数据上加东西，跑步、睡眠、心率逐字不变。
 * 故意留着的缺口：编号 123 没人起名；周六傍晚那段小睡没有深睡（显示「—」，不写 0）。
 */
import type { DemoData } from './dataset';
import type { DemoHandler } from './operations';
import { demoStrengthCatalog, demoStrengthDetail } from './strength';
import { DEMO_ZEPP_SOURCE } from './sports';
import { createDemoPush } from './push';
import { demoText } from './texts';
import { at, dayKey, iso } from './rng';
import { letterVersions } from '../services/letters';
import type { AutostartState, CloudCompanionState, CloudConfigInput, CloudSetupCommand } from '../lib/bridge/types';
import type { SleepStageSlice, StrengthWorkoutDetail, Workout, WorkoutCodeLabel, WorkoutFitOverride, WorkoutFitSets } from '../types';
import type { LetterBoxView, LetterReplyInput, StructureSample } from '../types/letters';

const unknownWorkout = (now: Date, back: number, hour: number, code: number, minutes: number, avg: number): Workout => {
  const start = at(now, -back, hour, 30);
  const end = new Date(start.getTime() + minutes * 60_000);
  return {
    workout_id: String(Math.floor(start.getTime() / 1000)), workout_type: `unknown:${code}`, normalized_type: `unknown:${code}`,
    type_source: 'unknown_code', user_override: null, effective_type: `unknown:${code}`, custom_label: null, zepp_type: code, zepp_source: DEMO_ZEPP_SOURCE,
    start_time: iso(start), end_time: iso(end), moving_seconds: minutes * 60, calories: Math.round(minutes * 7.4),
    avg_hr: avg, max_hr: avg + 31, min_hr: avg - 34, elevation_gain_m: null, elevation_loss_m: null,
    training_load: Math.round(minutes * 1.1), training_effect: 2.6, anaerobic_training_effect: 1.2, rpe: null,
    avg_cadence_spm: null, max_cadence_spm: null, avg_stride_cm: null, total_steps: null,
    gps_available: false, sample_count: minutes * 6 + 1, source_scope: 'device', device_id: 'DEMO0000BAND01',
    synced_at: iso(new Date(end.getTime() + 12 * 60_000)), hr_zones: [],
  };
};

/** 周末午后的小睡：周日一段带深睡和 REM；周六还有傍晚一段只有浅睡（深睡缺着，阶段条显示「—」）。 */
const napSlices = (wake: Date, now: Date): SleepStageSlice[] => {
  const day = wake.getDay();
  if (day !== 0 && day !== 6) return [];
  const naps: Array<[hour: number, minute: number, stages: Array<[string, number]>]> = [
    [13, 40, day === 0 ? [['light', 7], ['deep', 9], ['light', 6], ['rem', 4], ['awake', 2]] : [['light', 9], ['deep', 6], ['light', 5], ['awake', 1]]],
  ];
  if (day === 6) naps.push([17, 25, [['light', 14], ['awake', 2]]]);
  const out: SleepStageSlice[] = [];
  for (const [hour, minute, stages] of naps) {
    let cursor = at(wake, 0, hour, minute).getTime();
    const slices = stages.map(([stage, minutes]) => {
      const slice = { stage, start_time: new Date(cursor).toISOString(), end_time: new Date(cursor + minutes * 60_000).toISOString() };
      cursor += minutes * 60_000;
      return slice;
    });
    if (cursor <= now.getTime()) out.push(...slices);
  }
  return out;
};

export const createDemoExtras = (data: DemoData): Record<string, DemoHandler> => {
  const now = data.now;

  /* 未识别编号：227 用户起过名（三次），123 还没人起名（一次）。 */
  const labels = new Map<number, { label: string; updatedAt: string }>([[227, { label: demoText().codeLabel, updatedAt: iso(at(now, -30, 21)) }]]);
  for (const [back, hour, code, minutes, avg] of [[12, 16, 227, 58, 128], [33, 16, 227, 64, 131], [61, 10, 227, 52, 126], [26, 15, 123, 41, 118]] as const) {
    const workout = unknownWorkout(now, back, hour, code, minutes, avg);
    data.workouts.push(workout);
    data.workoutDays.add(dayKey(new Date(workout.start_time)));
  }
  /* 手表自己识别、一天记下好几段的活动：列表里同一天同类型的压成一条。 */
  for (const [back, parts] of [[2, [[8, 12, 96], [12, 18, 102], [15, 9, 94], [18, 24, 108], [20, 11, 98]]], [9, [[12, 14, 99], [17, 21, 105]]], [23, [[9, 16, 97], [13, 10, 95], [19, 19, 104]]]] as const) {
    for (const [hour, minutes, avg] of parts) {
      const workout: Workout = { ...unknownWorkout(now, back, hour, 223, minutes, avg), workout_type: 'activity', normalized_type: 'activity', effective_type: 'activity', type_source: 'numeric_mapped' };
      workout.hr_zones = [[0, 114, .62], [1, 133, .3], [2, 152, .08]].map(([index, upper, share]) => ({ index: index!, upper_bound_bpm: upper!, seconds: Math.round(minutes * 60 * share!) }));
      if (Date.parse(workout.end_time!) > now.getTime()) continue;
      data.workouts.push(workout);
      data.workoutDays.add(dayKey(new Date(workout.start_time)));
    }
  }
  data.workouts.sort((a, b) => b.start_time.localeCompare(a.start_time));
  const applyLabels = () => {
    for (const w of data.workouts) if (w.workout_type.startsWith('unknown:')) w.custom_label = labels.get(w.zepp_type ?? -1)?.label ?? null;
  };
  applyLabels();
  const unknownCodes = (): WorkoutCodeLabel[] => {
    const counts = new Map<number, number>();
    for (const w of data.workouts) if (w.workout_type.startsWith('unknown:') && w.zepp_type != null) counts.set(w.zepp_type, (counts.get(w.zepp_type) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([code, records]) => ({ zeppType: code, label: labels.get(code)?.label ?? '', records, updatedAt: labels.get(code)?.updatedAt ?? '' }));
  };

  /* FIT 纠正：一次没 GPS 的跑步用 FIT 改准了距离；一次力量训练也导入了 FIT，支持在云端 / 文件逐组明细间切换。 */
  const fits = new Map<string, WorkoutFitOverride>();
  const fitSetsMode = new Map<string, boolean>();
  const importFit = (workout: Workout, fileName: string, importedAt: string): WorkoutFitOverride => {
    const previous = fits.get(workout.workout_id);
    const originalDistanceM = previous ? previous.originalDistanceM : workout.distance_meters ?? null;
    const originalMovingSeconds = previous ? previous.originalMovingSeconds : workout.moving_seconds ?? null;
    const distanceM = originalDistanceM == null ? null : Math.round(originalDistanceM * 1.031);
    const override: WorkoutFitOverride = { workoutId: workout.workout_id, fileName, sha256: 'f'.repeat(64), byteLen: 48_213, importedAt,
      distanceM, movingSeconds: originalMovingSeconds, originalDistanceM, originalMovingSeconds };
    if (distanceM != null) workout.distance_meters = distanceM;
    fits.set(workout.workout_id, override);
    if (workout.effective_type === 'strength' && !fitSetsMode.has(workout.workout_id)) fitSetsMode.set(workout.workout_id, false);
    return override;
  };
  const fitTarget = data.workouts.find(w => w.effective_type === 'running' && !w.gps_available && Date.parse(w.start_time) < at(now, -20).getTime());
  if (fitTarget) importFit(fitTarget, 'phone-run.fit', iso(at(now, -18, 22, 6)));
  const strengthFitTarget = data.workouts.find(w => w.effective_type === 'strength' && demoStrengthDetail(w).sets.length > 0);
  if (strengthFitTarget) importFit(strengthFitTarget, 'watch-strength.fit', iso(at(now, -4, 21, 18)));
  const fitSetsOf = (workout: Workout): WorkoutFitSets | null => {
    if (!fits.has(workout.workout_id) || workout.effective_type !== 'strength') return null;
    const cloud = demoStrengthDetail(workout);
    if (!cloud.sets.length) return null;
    return { cloudSets: cloud.sets.length, fileSets: cloud.sets.length + 1, fromFile: fitSetsMode.get(workout.workout_id) ?? false };
  };
  const fileStrengthOf = (workout: Workout): StrengthWorkoutDetail | null => {
    const state = fitSetsOf(workout);
    if (!state?.fromFile) return null;
    const cloud = demoStrengthDetail(workout);
    const last = cloud.sets[0];
    if (!last) return null;
    const extra = { ...last, set_index: cloud.sets.length + 1, reps: Math.max(6, last.reps - 2) };
    const sets = [...cloud.sets, extra];
    const volume = sets.reduce((sum, s) => sum + (s.weight_kg ?? 0) * s.reps, 0);
    return {
      ...cloud,
      total_sets: sets.length,
      total_reps: sets.reduce((sum, s) => sum + s.reps, 0),
      total_volume_kg: Math.round(volume * 10) / 10,
      sets,
      exercise_groups: cloud.exercise_groups.map((g, idx) => (idx === 0 ? { ...g, sets: g.sets + 1, total_reps: g.total_reps + extra.reps } : g)),
    };
  };
  const findWorkout = (id: unknown) => {
    const w = data.workouts.find(item => item.workout_id === id);
    if (!w) throw Object.assign(new Error('Unknown sample workout'), { code: 'err.workout.not_found' });
    return w;
  };

  /* 信匣：前两封信各回过一次；更早那封作者回了话、标了「已修」。 */
  const versions = letterVersions();
  const letters: LetterBoxView = { outbox: [], sent: [], receipts: [], receipts_checked_at: iso(new Date(now.getTime() - 2 * 3_600_000)) };
  const reply = (version: string | undefined, index: number, text: string, author: string | null, status: string, back: number) => {
    if (!version) return;
    const id = `demo-reply-${index}`, sentAt = iso(at(now, -back, 22, 14)), repliedAt = author ? iso(at(now, -back + 3, 9, 30)) : null;
    letters.sent.push({ reply_id: id, local_id: `demo-local-${index}`, letter_version: version, text, also_hit: [], sent_at: sentAt, author_reply: author, author_reply_at: repliedAt });
    letters.receipts.push({ replyId: id, letterVersion: version, receivedAt: sentAt, readAt: iso(at(now, -back + 1, 8)), category: null, status,
      fixedIn: status === 'fixed' ? versions[0] ?? null : null, authorReply: author, authorReplyAt: repliedAt });
  };
  reply(versions[1], 1, demoText().letterReplyNaps, demoText().authorReplyNaps, 'fixed', 16);
  reply(versions[2], 2, demoText().letterReplyDates, null, 'later', 40);

  /* Personal Agent（Beta 实验室里的云端组件）：已经配好、每天上传一次，给教练开了一个只读账号。 */
  let cloud: CloudCompanionState = {
    supported: true, configured: true, config_unreadable: false,
    state_dir: 'C:/Users/demo/AppData/Local/ZeppBridge-Cloud', uploader_dir: 'C:/Users/demo/ZeppBridge-Cloud/uploader',
    config: { site: 'health.example.com', bin_dir: null, data_dir: null, sync: true, retention_days: 90, summary_days: 30, full_resolution_workouts: false },
    site_url: 'https://health.example.com',
    last_run: { at: iso(at(now, 0, 6, 52)), mode: 'scheduled', result: 'ok', exit_code: 0, log_line: 'upload ok: 14 days, 9 workouts' },
    readers: [{ label: 'Coach', created_at: iso(at(now, -21, 20)) }],
    task_follow: true, task_upload: true, running: false, default_bin_dir: 'C:/Users/demo/ZeppBridge',
  };
  const cloudCopy = () => structuredClone(cloud);
  const autostart: AutostartState = { enabled: false, stale: false, tray_only: false };

  return {
    system_region_locale: () => navigator.language || null,
    start_fresh_library: () => null,
    // 替用户按键只在桌面版的 Windows 上做；演示里如实说做不了，界面退回「拖文件」那条路。
    ai_handoff_autopaste: () => { throw new Error('demo: auto paste only runs in the desktop app'); },
    ai_handoff_cancel: () => null,

    get_strength_catalog: a => demoStrengthCatalog(String(a.locale ?? 'en'), now),

    get_sleep_nap_stages: a => {
      const sleep = data.sleeps.find(s => s.sleep_id === a.sleepId);
      return sleep ? napSlices(new Date(sleep.end_time), now) : [];
    },

    get_unknown_workout_codes: () => unknownCodes(),
    set_workout_code_label: a => {
      const code = Number(a.zeppType), label = String(a.label ?? '').trim();
      if (label) labels.set(code, { label, updatedAt: new Date().toISOString() }); else labels.delete(code);
      applyLabels();
      return unknownCodes();
    },

    get_workout_fit_override: a => fits.get(String(a.workoutId)) ?? null,
    get_workout_fit_sets: a => {
      const w = data.workouts.find(item => item.workout_id === a.workoutId);
      return w ? fitSetsOf(w) : null;
    },
    set_workout_fit_sets: a => {
      const w = findWorkout(a.workoutId);
      if (!fits.has(w.workout_id) || w.effective_type !== 'strength') return null;
      fitSetsMode.set(w.workout_id, Boolean(a.fromFile));
      return fitSetsOf(w);
    },
    __demo_file_strength: a => fileStrengthOf(findWorkout(a.workoutId)),
    import_workout_fit: a => importFit(findWorkout(a.workoutId), String(a.path ?? 'workout.fit').split(/[\\/]/).pop() || 'workout.fit', new Date().toISOString()),
    remove_workout_fit: a => {
      const fit = fits.get(String(a.workoutId));
      if (!fit) return false;
      const w = findWorkout(a.workoutId);
      w.distance_meters = fit.originalDistanceM ?? undefined;
      w.moving_seconds = fit.originalMovingSeconds;
      fits.delete(w.workout_id);
      fitSetsMode.delete(w.workout_id);
      return true;
    },

    // 演示里的开机自启：只记在这一页里，不碰访客的系统。
    autostart_state: () => ({ ...autostart }),
    set_autostart: a => {
      autostart.enabled = Boolean(a.enabled);
      autostart.tray_only = Boolean(a.trayOnly);
      return { ...autostart };
    },

    // 演示里的结构样本：和后端同样的外形，字段都是虚构的占位值。
    workout_structure_sample: (a): StructureSample | null => {
      const w = typeof a.workoutId === 'string' ? data.workouts.find(item => item.workout_id === a.workoutId) : data.workouts[0];
      if (!w) return null;
      const document = {
        format: 'zeppbridge.workout-structure-sample.v1', appVersion: 'demo',
        workout: { workoutType: w.workout_type, zeppType: w.zepp_type ?? null }, timeBase: '2000-01-01T00:00:00Z',
        redactions: { droppedFields: ['summary.location', 'summary.deviceid', 'detail.data.longitude_latitude'], maskedValues: 42, shiftedTimes: 4 },
        parts: [
          { part: 'summary', channel: 'legacy', payload: { trackid: '946684800', type: w.zepp_type ?? 1, dis: String(Math.round(w.distance_meters ?? 0)), run_time: String(w.moving_seconds ?? 0), avg_heart_rate: '0', calorie: '0' } },
          { part: 'detail', channel: 'legacy', payload: { code: 1, message: 'success', data: { trackid: 946684800, heart_rate: '0,0;1,0;1,0', time: '0;1;1', lap: '' } } },
        ],
      };
      const json = JSON.stringify(document, null, 2);
      return { workout_id: w.workout_id, start_time: w.start_time, workout_type: w.workout_type, json, bytes: json.length, parts: ['summary', 'detail'], dropped_fields: document.redactions.droppedFields, masked_values: 42, shifted_times: 4 };
    },
    letters_state: () => letters,
    letters_sync: () => { letters.receipts_checked_at = new Date().toISOString(); return letters; },
    letters_send_reply: a => {
      const input = a as unknown as LetterReplyInput, stamp = new Date().toISOString(), id = `demo-reply-${letters.sent.length + 1}`;
      letters.sent.unshift({ reply_id: id, local_id: input.localId, letter_version: input.letterVersion, text: input.text, also_hit: input.alsoHit ?? [], sent_at: stamp, author_reply: null, author_reply_at: null });
      letters.receipts.unshift({ replyId: id, letterVersion: input.letterVersion, receivedAt: stamp, readAt: null, category: null, status: null, fixedIn: null });
      return { status: 'sent', reply_id: id, view: letters };
    },

    cloud_companion_state: () => cloudCopy(),
    cloud_companion_save_config: a => {
      const { uploader_dir, ...config } = a.input as CloudConfigInput;
      cloud = { ...cloud, config, uploader_dir: uploader_dir ?? cloud.uploader_dir, site_url: `https://${config.site.replace(/^https?:\/\//, '').replace(/\/+$/, '')}` };
      return cloudCopy();
    },
    cloud_companion_upload: () => {
      cloud = { ...cloud, last_run: { at: new Date().toISOString(), mode: 'manual', result: 'ok', exit_code: 0, log_line: 'upload ok: 14 days, 9 workouts' } };
      return cloudCopy();
    },
    cloud_companion_setup: a => {
      const command = a.command as CloudSetupCommand, label = String(a.label ?? '').trim();
      if (command === 'add-reader' && label) cloud = { ...cloud, readers: [...cloud.readers, { label, created_at: new Date().toISOString() }] };
      if (command === 'revoke-reader') cloud = { ...cloud, readers: cloud.readers.filter(r => r.label !== label) };
      const output = command === 'task-commands' ? 'schtasks /Create /SC DAILY /ST 06:50 /TN "ZeppBridge Cloud upload" /TR "<uploader>\\upload.cmd"' : null;
      return { state: cloudCopy(), output };
    },
    cloud_companion_open: () => null,
    ...createDemoPush(),
  };
};

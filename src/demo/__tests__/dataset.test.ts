import { describe, expect, it } from 'vitest';
import { buildDemoData, DAYS, metricSeries, sleepStageSlices } from '../dataset';
import { demoInsight, demoWorkoutSeries, demoTrainingBalance } from '../details';
import { demoCapabilities, demoDevices, demoLedger } from '../facts';
import { demoPreview, demoTemplates } from '../ai';
import { demoHeartRateRecovery, demoPoolLaps, demoSwimSummary, demoZeppNotes } from '../sports';
import { createDemoPlan } from '../plan';
import { dayKey, at } from '../rng';
import { newTaskDraft } from '../../lib/aiTask/draft';
import { FOOD_EXCLUSION } from '../../lib/aiTask/categories';
import { demoDayStrip } from '../bridge';
import { createDemoOperations } from '../operations';
import { createDemoExtras } from '../extras';
import { createDemoOverlays } from '../overlays';
import { createDemoStrength } from '../strengthProgress';
import type { SleepStageSlice } from '../../types';

const NOW = new Date(2026, 9, 2, 12, 0, 0);

describe('演示数据集', () => {
  it('handles the native AI file-copy step inside the demo sandbox', () => {
    const { handlers } = createDemoOperations(buildDemoData(NOW), createDemoPlan(NOW));
    expect(handlers.ai_handoff_copy_file({ mdPath: 'Demo/ZeppBridge.md' })).toBeNull();
  });

  it('日条带和桌面命令一样给到 186 天：牌桌 6 个月不能只剩前 90 天', () => {
    const data = buildDemoData(NOW);
    const rows = demoDayStrip(data, 184, dayKey(NOW));
    const sleep = rows.find(r => r.category === 'sleep')!;
    expect(sleep.cells).toHaveLength(184);
    expect(sleep.cells[sleep.cells.length - 1]!.date).toBe(dayKey(NOW));
    expect(sleep.cells.slice(-30).some(c => c.has)).toBe(true);
  });

  it('血压 mock 保持成对趋势、稀疏日期和可选脉搏', () => {
    const data = buildDemoData(NOW);
    const series = metricSeries(data, 30, ['blood_pressure_systolic', 'blood_pressure_diastolic', 'blood_pressure_pulse']);
    expect(series).toHaveLength(3);
    expect(series[0].points.map(p => p.date)).toEqual(series[1].points.map(p => p.date));
    expect(series[0].days_with_data).toBeLessThan(30);
    expect(series[2].days_with_data).toBeLessThan(series[0].days_with_data);
    expect(series.every(s => s.source === 'metric_samples')).toBe(true);
    // 收缩压始终高过舒张压；三档范围看到的读数不一样多。
    expect(series[0].minimum!).toBeGreaterThan(series[1].maximum!);
    const counts = [7, 30, 180].map((days) => metricSeries(data, days, ['blood_pressure_systolic'])[0].days_with_data);
    expect(counts[0]).toBeLessThan(counts[1]!);
    expect(counts[1]).toBeLessThan(counts[2]!);
    expect(demoCapabilities(data).items.find(i => i.stream === 'blood_pressure')?.ingested).toBe(true);
  });
  const data = buildDemoData(NOW);

  it('同一个"今天"永远生成同一份数据（落地页每次打开、每次截图都一样）', () => {
    const again = buildDemoData(NOW);
    expect(again.sleeps.map((s) => s.sleep_id)).toEqual(data.sleeps.map((s) => s.sleep_id));
    expect(again.workouts[0].workout_id).toBe(data.workouts[0].workout_id);
    expect(again.heart.length).toBe(data.heart.length);
  });

  it('睡眠：几晚没戴表如实缺着；各期之和等于总时长；最新一晚在今天醒来', () => {
    expect(data.sleeps.length).toBe(DAYS - 6);
    expect(data.sleepDays.has(dayKey(at(NOW, -3)))).toBe(false);
    for (const s of data.sleeps) {
      const sum = (s.deep_minutes ?? 0) + (s.light_minutes ?? 0) + (s.rem_minutes ?? 0) + (s.awake_minutes ?? 0);
      expect(sum).toBe(s.duration_minutes);
      expect(s.score).toBeGreaterThanOrEqual(61);
      expect(s.score).toBeLessThanOrEqual(94);
    }
    expect(dayKey(new Date(data.sleeps[0].end_time))).toBe(dayKey(NOW));
  });

  it('分期序列首尾相接，从入睡那一刻开始', () => {
    const slices = sleepStageSlices(data.sleeps[1]);
    expect(slices.length).toBeGreaterThan(4);
    for (let i = 1; i < slices.length; i += 1) expect(slices[i].start_time).toBe(slices[i - 1].end_time);
    expect(slices[0].start_time).toBe(data.sleeps[1].start_time);
    expect(slices[slices.length - 1].end_time).toBe(data.sleeps[1].end_time);
    for (const stage of ['deep', 'light', 'rem', 'awake'] as const) {
      const minutes = slices.filter(s => s.stage === stage).reduce((sum, s) => sum + (Date.parse(s.end_time) - Date.parse(s.start_time)) / 60000, 0);
      expect(minutes).toBe(data.sleeps[1][`${stage}_minutes`]);
    }
  });

  it('运动：没有未来的，最新在前，既有合成轨迹也有真实的缺测示例', () => {
    expect(data.workouts.length).toBeGreaterThan(20);
    for (const w of data.workouts) {
      expect(new Date(w.end_time).getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
    const starts = data.workouts.map((w) => w.start_time);
    expect([...starts].sort().reverse()).toEqual(starts);
    expect(data.workouts.some(w => w.gps_available)).toBe(true);
    expect(data.workouts.some(w => !w.gps_available)).toBe(true);
  });

  it('心率：昨天下午有一段没戴表（缺口不补）', () => {
    const gap = data.heart.filter((p) => {
      const t = new Date(p.timestamp);
      return dayKey(t) === dayKey(at(NOW, -1)) && t.getHours() === 15;
    });
    expect(gap).toHaveLength(0);
    expect(data.heart.length).toBeGreaterThan(1000);
  });

  it('日指标：身体记录有数据，缺测日不补 0', () => {
    const series = metricSeries(data, 30, ['sleep_score', 'weight']);
    expect(series.map((s) => s.metric)).toEqual(['sleep_score', 'weight']);
    const [score] = series;
    expect(score.days_with_data).toBe(score.points.length);
    expect(score.days_with_data).toBeLessThanOrEqual(30);
    expect(score.points.every((p) => p.value > 0)).toBe(true);
  });

  it('力量训练：每周二一练，逐组明细与汇总一致，没有距离和分段', () => {
    const strength = data.workouts.filter(w => w.effective_type === 'strength');
    expect(strength.length).toBeGreaterThan(30);
    for (const w of strength.slice(0, 4)) {
      expect(new Date(w.start_time).getDay()).toBe(2);
      const series = demoWorkoutSeries(w);
      const detail = series.strength!;
      expect(series.splits).toHaveLength(0);
      expect(series.samples.length).toBe(w.sample_count);
      expect(detail.total_sets).toBe(detail.sets.length);
      expect(detail.total_reps).toBe(detail.sets.reduce((s, x) => s + x.reps, 0));
      expect(detail.total_volume_kg).toBeCloseTo(detail.sets.reduce((s, x) => s + (x.weight_kg ?? 0) * x.reps, 0), 1);
      expect(detail.exercise_groups.reduce((s, g) => s + g.sets, 0)).toBe(detail.total_sets);
    }
  });

  it('运动详情分段累计与总距离和总时长相符，步幅对应总步数', () => {
    const withDistance = data.workouts.filter(w => w.distance_meters && w.effective_type !== 'pool_swimming');
    expect(withDistance.length).toBeGreaterThanOrEqual(12);
    for (const workout of withDistance.slice(0, 12)) {
      const series = demoWorkoutSeries(workout);
      expect(series.splits.reduce((s, split) => s + split.distance_m, 0)).toBe(workout.distance_meters);
      // 停过的公里 duration_seconds 含暂停；和运动时长对账的是运动中用时。
      expect(series.splits.reduce((s, split) => s + (split.moving_seconds ?? split.duration_seconds), 0)).toBeCloseTo(workout.moving_seconds!, 0);
      if (workout.total_steps && workout.avg_stride_cm) expect(workout.avg_stride_cm * workout.total_steps / 100).toBeCloseTo(workout.distance_meters!, -1);
      expect(series.samples.length).toBe(workout.sample_count);
      expect(series.route.length > 0).toBe(workout.gps_available);
    }
  });

  it('补齐运动种类：泳池游泳逐趟合计等于总距离，徒步有爬坡段，无距离运动只有心率', () => {
    const types = new Set(data.workouts.map(w => w.effective_type));
    for (const kind of ['pool_swimming', 'hiking', 'yoga', 'padel', 'free_training', 'indoor_cycling', 'treadmill', 'elliptical', 'jump_rope']) {
      expect(types.has(kind)).toBe(true);
    }
    const swims = data.workouts.filter(w => w.effective_type === 'pool_swimming');
    expect(swims.length).toBeGreaterThan(20);
    for (const swim of swims.slice(0, 6)) {
      const summary = demoSwimSummary(swim)!;
      const laps = demoPoolLaps(swim);
      const series = demoWorkoutSeries(swim);
      expect(summary.lengths).toBe(laps.length);
      expect(laps.reduce((sum, lap) => sum + lap.distance_m, 0)).toBe(swim.distance_meters);
      const lapTotal = laps.reduce((sum, lap) => sum + lap.duration_seconds + (lap.pool?.rest_after_seconds ?? 0), 0);
      expect(Math.round(lapTotal)).toBe(swim.moving_seconds);
      expect(series.splits).toHaveLength(0);
      expect(series.route).toHaveLength(0);
      expect(series.laps).toHaveLength(laps.length);
    }
    const hike = data.workouts.find(w => w.effective_type === 'hiking')!;
    const hikeSeries = demoWorkoutSeries(hike);
    expect(hikeSeries.route.length).toBeGreaterThan(10);
    expect(hikeSeries.climbs?.segments.length).toBeGreaterThanOrEqual(2);
    for (const kind of ['yoga', 'padel', 'free_training', 'elliptical', 'jump_rope']) {
      const w = data.workouts.find(item => item.effective_type === kind)!;
      const s = demoWorkoutSeries(w);
      expect(s.splits).toHaveLength(0);
      expect(s.route).toHaveLength(0);
      expect(s.samples.every(sample => sample.heart_rate != null && sample.pace == null)).toBe(true);
    }
  });

  it('心率回落有缺口、心率漂移仅稳态长跑给、标题备注按四类代表运动挂上', () => {
    const recoveries = data.workouts.map(w => demoHeartRateRecovery(w));
    expect(recoveries.some(Boolean)).toBe(true);
    expect(recoveries.some(r => r === undefined)).toBe(true);
    const steadyRun = data.workouts.find(w => w.effective_type === 'running' && (w.moving_seconds ?? 0) >= 1800 && (w.distance_meters ?? 0) >= 5000)!;
    const insight = demoInsight(data, steadyRun);
    expect(insight.heart_rate_drift).not.toBeNull();
    expect(insight.heart_rate_drift!.drift_percent).toBeLessThan(0);
    const notes = demoZeppNotes(data.workouts);
    const noted = data.workouts.map(w => notes(w.workout_id)).filter(n => n.sport_title || n.memo);
    expect(noted.length).toBe(4);
    expect(data.workouts.every(w => w.zepp_source === 'run.66.huami.com')).toBe(true);
  });

  it('饮食四项、夜间缺氧指数、旧设备与隐藏设备以及演示满血状态均就绪', () => {
    const food = metricSeries(data, 180, ['intake_calories', 'intake_protein_g', 'intake_fat_g', 'intake_carbs_g']);
    expect(food.every(s => s.days_with_data > 60 && s.days_with_data < 120)).toBe(true);
    expect(demoCapabilities(data).items.find(i => i.stream === 'food')?.status).toBe('available');
    const odi = metricSeries(data, 30, ['spo2_odi'])[0]!;
    expect(odi.days_with_data).toBeGreaterThan(20);
    expect(odi.points.every(p => p.value >= 0.5 && p.value <= 4.0)).toBe(true);

    const devices = demoDevices(data);
    expect(devices.profiles.some(d => d.legacy)).toBe(true);
    expect(devices.hidden_profiles).toHaveLength(1);

    const clone = buildDemoData(NOW);
    const extras = createDemoExtras(clone);
    const overlays = createDemoOverlays(clone, (sleepId) => extras.get_sleep_nap_stages({ sleepId }) as SleepStageSlice[]);
    expect((overlays.list_hidden_sleep({}) as unknown[]).length).toBeGreaterThan(0);
    const revisedNight = clone.sleeps.find(s => (overlays.list_sleep_versions({ sleepId: s.sleep_id }) as unknown[]).length > 0)!;
    const minutesBefore = revisedNight.duration_minutes;
    overlays.choose_sleep_version({ versionId: 1 });
    expect(revisedNight.duration_minutes).not.toBe(minutesBefore);
    expect(overlays.list_sleep_versions({ sleepId: revisedNight.sleep_id })).toMatchObject([{ latest: true, durationMinutes: minutesBefore }]);
    expect(clone.workouts.some(w => w.local_trim != null)).toBe(true);
    const strengthWithFit = clone.workouts.find(w => w.effective_type === 'strength' && extras.get_workout_fit_override({ workoutId: w.workout_id }))!;
    expect(strengthWithFit).toBeDefined();
    const setsBefore = extras.get_workout_fit_sets({ workoutId: strengthWithFit.workout_id }) as { fromFile: boolean; fileSets: number; cloudSets: number };
    expect(setsBefore.fromFile).toBe(false);
    expect(setsBefore.fileSets).toBe(setsBefore.cloudSets + 1);
    const setsAfter = extras.set_workout_fit_sets({ workoutId: strengthWithFit.workout_id, fromFile: true }) as { fromFile: boolean };
    expect(setsAfter.fromFile).toBe(true);

    const strengthHandlers = createDemoStrength(clone);
    const overview = strengthHandlers.strength_overview({ days: null }) as { locals: unknown[] };
    expect(overview.locals.length).toBeGreaterThan(0);

    const { handlers: ops } = createDemoOperations(clone, createDemoPlan(NOW));
    const writes = ops.mcp_writes_list({}) as Array<{ id: number; undone_at: string | null }>;
    expect(writes.length).toBeGreaterThanOrEqual(2);
    const undone = ops.mcp_write_undo({ id: writes[0]!.id }) as Array<{ id: number; undone_at: string | null }>;
    expect(undone[0]!.undone_at).not.toBeNull();
  });

  it('训练负荷的日值为七天滚动和，平衡报告从运动记录计算且不重复累计', () => {
    const report = demoTrainingBalance(data, 7);
    for (const day of report) {
      const expected = data.workouts.filter(w => { const diff = (new Date(day.date + 'T12:00:00').getTime() - new Date(dayKey(new Date(w.start_time)) + 'T12:00:00').getTime()) / 86400000; return diff >= 0 && diff < 7; }).reduce((s,w) => s + w.training_load!, 0);
      expect(day.acute_7d).toBe(expected);
      expect(data.metrics.training_load.find(p => p.date === day.date)?.value).toBe(expected);
    }
  });

  it('概览「我的指标」预置的四项都有数据可取', () => {
    const names = metricSeries(data, 30, ['resting_hr', 'hrv_rmssd', 'sleep_score', 'steps']).map((s) => s.metric);
    expect(names.sort()).toEqual(['hrv_rmssd', 'resting_hr', 'sleep_score', 'steps']);
  });

  it('数据能力与同步账本从同一份记录计算，保持数量一致', () => {
    const sleep = demoCapabilities(data).items.find(item => item.stream === 'sleep')!;
    expect(sleep.records).toBe(data.sleeps.filter(s => dayKey(new Date(s.end_time)) >= dayKey(at(NOW, -29))).length);
    const ledger = demoLedger(data);
    expect(ledger.requested_from).toBe(dayKey(at(NOW, 1 - DAYS)));
    expect(ledger.streams.find(s => s.stream === 'heart_rate')?.records).toBe(data.heart.length);
    expect(ledger.streams.find(s => s.stream === 'workouts')?.records).toBe(data.workouts.length);
  });
});

describe('演示的 AI 预览', () => {
  const data = buildDemoData(NOW);

  it('覆盖是真数出来的：关掉一类，它的数据包就不在了；身体状态有部分采样', () => {
    const task = newTaskDraft();
    const full = demoPreview(data, task);
    const body = full.coverage.find((row) => row.category === 'body');
    expect(body?.days_with_data).toBeGreaterThan(0);
    expect(body?.covered_dates?.length).toBe(body?.days_with_data);
    const sleepRow = full.coverage.find((row) => row.category === 'sleep');
    expect(sleepRow?.covered_dates?.length).toBe(sleepRow?.days_with_data);
    const off = demoPreview(data, { ...task, categories: task.categories.map((c) => (c.category === 'sleep' ? { ...c, enabled: false } : c)) });
    expect(off.coverage.some((row) => row.category === 'sleep')).toBe(false);
    expect(off.estimated_bytes).toBeLessThan(full.estimated_bytes);
    const noFood = demoPreview(data, { ...task, categories: task.categories.map((c) => (c.category === 'body' ? { ...c, excluded_metrics: [FOOD_EXCLUSION] } : c)) });
    expect(noFood.estimated_bytes).toBeLessThan(full.estimated_bytes);
    expect(noFood.coverage.find((row) => row.category === 'body')?.units).not.toHaveProperty('intake_calories');
    expect(full.coverage.find((row) => row.category === 'body')?.units).toHaveProperty('intake_calories');
  });

  it('内置方向齐全，ID 与界面分组一致', () => {
    expect(demoTemplates().map((t) => t.id)).toEqual(
      expect.arrayContaining(['sleep_review', 'recovery_trend', 'week_review', 'next_week', 'food_recovery', 'recovery_run', 'long_run_compare', 'hr_drift']),
    );
  });
});

describe('演示的训练计划', () => {
  it('修改后的计划能够保存、发布、撤回，清空前需要确认', () => {
    const plan = createDemoPlan(NOW), original = structuredClone(plan.state().sent);
    const document = structuredClone(plan.state().drafts[0].document);
    document.workouts[0].name = 'Edited workout';
    document.workouts[0].steps = [{ kind: 'active', duration: '20min', target: 'hr 120-140' }];
    plan.updateDraft(document);
    expect(plan.preview().check.workouts[0].steps[0]).toMatchObject({ length: { type: 'time', seconds: 1200 } });
    plan.publish({ kind: 'draft', id: 'demo-draft' }, false);
    expect(plan.state().sent[0].name).toBe('Edited workout');
    plan.publish({ kind: 'undo' }, false);
    expect(plan.state().sent).toEqual(original);
    expect(plan.publish({ kind: 'clear' }, false).outcome.outcome).toBe('needs_clear_confirmation');
    expect(plan.state().sent).toEqual(original);
    plan.publish({ kind: 'clear' }, true);
    expect(plan.state().sent).toEqual([]);
    expect(createDemoPlan(NOW).state().sent).toEqual(original);
  });
  it('草稿预览里有新增 / 替换 / 删除 / 不变，窗口外还有一天；发出去以后草稿关闭、账本更新', () => {
    const plan = createDemoPlan(NOW);
    const kinds = new Set(plan.preview().days.map((d) => d.change));
    expect(kinds).toEqual(new Set(['rest', 'unchanged', 'added', 'replaced', 'removed']));
    expect(plan.state().drafts).toHaveLength(1);
    const result = plan.publish({ kind: 'draft', id: 'demo-draft' }, false);
    expect(result.record?.state).toBe('sent');
    expect(plan.state().drafts).toHaveLength(0);
    expect(plan.state().sent.length).toBeGreaterThan(3);
  });
});

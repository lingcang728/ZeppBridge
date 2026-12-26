/** 演示的「数据健康」：流、节奏、覆盖和建议动作都照后端 storage/provenance/health.rs 的样子给，只有数字是合成的。 */
import type { DemoData } from './dataset';
import { DAYS } from './dataset';
import { at, dayKey, iso } from './rng';
import type { DataHealth, HealthAction, IntegrityCheckResult, StreamHealth } from '../types';

const MAX_GAPS = 12;

export const createDemoDataHealth = (data: DemoData) => {
  let integrity: IntegrityCheckResult | null = null;
  let replayedAt = iso(at(data.now, -6, 21, 4));
  let manualAt: string | null = null;
  const stamp = () => new Date().toISOString();

  const health = (args: Record<string, unknown>): DataHealth => {
    const window = Math.min(DAYS, Math.max(7, Number(args.windowDays ?? 90)));
    const days = Array.from({ length: window }, (_, back) => dayKey(at(data.now, back + 1 - window)));
    const cutoff = days[0]!;
    const stage = { state: 'ok', at: iso(data.now), last_ok_at: iso(data.now) };
    const row = (stream: string, cadence: StreamHealth['cadence'], raw: number, records: number, observed: string[]): StreamHealth => {
      const gapped = ['continuous', 'daily', 'nightly'].includes(cadence);
      const seen = new Set(observed), first = observed[0] ?? null, latest = observed[observed.length - 1] ?? null;
      const gaps = gapped && first && latest ? days.filter(day => day > first && day < latest && !seen.has(day)) : [];
      return { stream, label: stream, cadence, fetch: stage, parse: stage, write: stage, raw_records: raw, canonical_records: records,
        last_written_records: 0, sources: records ? [{ source: 'device', records }] : [],
        coverage: { kind: gapped ? 'gaps' : 'observations', window_days: window, observed_days: observed.length, gap_dates: gaps.slice(0, MAX_GAPS),
          gap_total: gaps.length, first_observed_at: first, latest_observed_at: latest, note: '' } };
    };
    const inWindow = (source: Iterable<string>) => [...new Set(source)].filter(day => day >= cutoff).sort();
    const metricDays = (name: string) => inWindow((data.metrics[name] ?? []).map(point => point.date.slice(0, 10)));
    const count = (...names: string[]) => names.reduce((sum, name) => sum + (data.metrics[name]?.length ?? 0), 0);
    const nights = inWindow(data.sleepDays), workoutDays = inWindow(data.workoutDays), workouts = data.workouts.length;
    const daily = Object.values(data.metrics).reduce((sum, points) => sum + points.length, 0);
    const wellness = count('stress', 'spo2', 'readiness');
    const occasional = (name: string): StreamHealth => {
      const never = { state: 'never' };
      // 演示的最大摄氧量每天都有一个点；手表只在它变了的那天给一次。
      const points = (data.metrics[name] ?? []).filter((point, i, all) => i === 0 || Math.round(point.value) !== Math.round(all[i - 1]!.value));
      return { ...row(name, 'occasional', 0, points.length, inWindow(points.map(point => point.date.slice(0, 10)))), fetch: never, parse: never, write: never };
    };
    const action = (id: string): HealthAction => ({ id, code: id, label: id, reason: '', destructive: false });
    return {
      generated_at: stamp(),
      database: { schema_version: 35, normalizer_revision: 'demo-1', stored_normalizer_revision: 'demo-1', normalizer_replay_pending: false,
        replay_in_progress: false, database_bytes: 28_431_360, raw_records: DAYS * 9 + workouts * 2,
        canonical_records: data.heart.length + daily + data.sleeps.length + workouts, pending_normalization: 0, last_integrity_check: integrity },
      timings: { last_cloud_sync_at: iso(data.now), last_cloud_sync_outcome: 'updated', last_local_replay_at: replayedAt, last_manual_reprocess_at: manualAt,
        newest_sample_at: data.heart[data.heart.length - 1]?.timestamp ?? iso(data.now) },
      streams: [
        row('heart_rate', 'continuous', DAYS, data.heart.length, days),
        row('daily_summary', 'daily', DAYS, daily - wellness, days),
        row('sleep', 'nightly', DAYS, data.sleeps.length, nights),
        row('hrv', 'nightly', DAYS, count('hrv'), nights),
        row('wellness', 'daily', DAYS * 4, wellness, days),
        row('workouts', 'per_event', workouts, workouts, workoutDays),
        row('workout_detail', 'per_event', workouts, workouts, workoutDays),
        row('weight', 'occasional', DAYS, count('weight'), metricDays('weight')),
      ],
      occasional_metrics: ['blood_pressure_diastolic', 'blood_pressure_systolic', 'vo2max'].filter(name => data.metrics[name]?.length).map(occasional),
      actions: [action('integrity_check'), action('open_data_folder')],
    };
  };

  return {
    health,
    checkIntegrity: () => (integrity = { checked_at: stamp(), ok: true, detail: null }),
    replayed: () => { replayedAt = manualAt = stamp(); },
  };
};

/**
 * 演示里信匣的第一封来信。
 * 数据全是合成的，沿用 dataset 的指标；没有一年前数据的项就不给，和真实现一样不编 0。
 */
import { DAYS, type DemoData } from './dataset';
import { sportOf } from '../lib/cards/hands';
import { demoConnect } from './connect';
import { at, dayKey, iso, round } from './rng';
import type { DataLetter } from '../types/letters';

type DemoHandler = (args: Record<string, unknown>) => unknown;

export const createDemoDataLetters = (data: DemoData): Record<string, DemoHandler> => {
  const day = (offset: number) => dayKey(at(data.now, offset));
  const mean = (values: number[]) => (values.length ? round(values.reduce((s, v) => s + v, 0) / values.length, 1) : null);
  /* 第一封来信：写在数据到齐那天，只有合成数据里真有的项；只连官方时没有 HRV、静息心率那一组对照。 */
  const first = (): DataLetter => {
    const from = day(-27), today = day(0);
    const advanced = demoConnect() !== 'official';
    const workouts = data.workouts.filter(w => advanced || ['run', 'hike'].includes(sportOf(w.effective_type)));
    const types = [...new Set(workouts.map(w => w.effective_type))];
    const nights = data.sleeps.filter(s => dayKey(new Date(s.end_time)) >= from).map(s => s.duration_minutes);
    const last = [...workouts].sort((a, b) => b.start_time.localeCompare(a.start_time))[0];
    const compared = [['resting_hr', 'bpm'], ['hrv', 'ms']] as const;
    const changes = (advanced ? compared : []).flatMap(([metric, unit]) => {
      const points = data.metrics[metric] ?? [];
      const recent = points.filter(p => p.date >= from && p.date <= today).map(p => p.value);
      const earlier = points.filter(p => p.date < from).map(p => p.value);
      return recent.length < 7 || earlier.length < 7 ? []
        : [{ metric, unit, recent: mean(recent)!, recent_days: recent.length, earlier: mean(earlier)!, earlier_days: earlier.length }];
    });
    const rowOf = (type: string) => {
      const rows = workouts.filter(w => w.effective_type === type);
      const meters = rows.reduce((sum, w) => sum + (w.distance_meters ?? 0), 0);
      return { workout_type: type, count: rows.length, distance_m: meters > 0 ? meters : null,
        duration_s: rows.reduce((sum, w) => sum + (w.moving_seconds ?? 0), 0), last_start: rows.map(w => w.start_time).sort().pop() ?? '' };
    };
    return { id: 20, kind: 'first', written_at: iso(at(data.now, 0, 8)),
      first: { today, earliest_day: day(1 - DAYS), covered_days: DAYS, official_only: !advanced,
        sports: types.map(rowOf).sort((a, b) => b.count - a.count),
        sleep: nights.length ? { average_min: mean(nights)!, nights: nights.length } : null,
        changes,
        last_workout: last ? { workout_id: last.workout_id, workout_type: last.effective_type, date: dayKey(new Date(last.start_time)), distance_m: last.distance_meters ?? null, duration_s: last.moving_seconds ?? 0 } : null } };
  };
  return {
    data_letters_state: () => ({ letters: [first()] }),
    data_letters_mail_status: () => ({ first_letter_id: 20 }),
  };
};

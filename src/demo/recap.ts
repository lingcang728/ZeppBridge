/** 演示里的年度回顾：从演示数据集汇总，口径和后端 `storage/recap.rs` 一致；地点用几座虚构的粗格。 */
import { shapeOf } from './album';
import type { DemoData } from './dataset';
import { demoWorkoutSeries } from './details';
import { dayKey } from './rng';
import type { RecapKind, RecapWorkout, YearRecap } from '../types/recap';

export const demoYearRecap = (data: DemoData, year: number): YearRecap | null => {
  const today = dayKey(data.now);
  const in_progress = year >= data.now.getFullYear();
  const mine = data.workouts.filter((w) => dayKey(new Date(w.start_time)).startsWith(`${year}-`))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (!mine.length) return null;
  const items = mine.map((w) => ({
    workout_id: w.workout_id, date: dayKey(new Date(w.start_time)), kind: w.effective_type, distance_m: w.distance_meters || null,
    seconds: Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 1000) || null, ascent_m: w.elevation_gain_m || null,
    calories: w.calories ?? 0, hour: new Date(w.start_time).getHours(),
  }));
  type Item = (typeof items)[number];
  const clean = ({ calories: _calories, hour: _hour, ...workout }: Item): RecapWorkout => workout;
  const most = (value: (w: Item) => number | null) => {
    const best = items.reduce((a, b) => ((value(b) ?? 0) > (value(a) ?? 0) ? b : a));
    return value(best) ? clean(best) : null;
  };
  const sum = (value: (w: Item) => number | null) => items.reduce((total, w) => total + (value(w) ?? 0), 0);
  const kinds = new Map<string, RecapKind>();
  const days = new Map<string, Item[]>();
  for (const w of items) {
    const kind = kinds.get(w.kind) ?? { kind: w.kind, count: 0, seconds: 0, distance_m: 0, longest: null };
    kind.count += 1; kind.seconds += w.seconds ?? 0; kind.distance_m += w.distance_m ?? 0;
    if (w.distance_m && w.distance_m > (kind.longest?.distance_m ?? 0)) kind.longest = clean(w);
    kinds.set(w.kind, kind);
    days.set(w.date, [...(days.get(w.date) ?? []), w]);
  }
  const daily = (key: string) => (data.metrics[key] ?? []).filter((p) => p.date.startsWith(`${year}-`) && p.value > 0);
  const steps = daily('steps');
  const resting = daily('resting_hr');
  const nights = data.sleeps.filter((s) => dayKey(new Date(s.end_time)).startsWith(`${year}-`));
  const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
  const tracked = mine.filter((w) => w.gps_available).sort((a, b) => (b.distance_meters ?? 0) - (a.distance_meters ?? 0))
    .flatMap((w) => { const shape = shapeOf(w.workout_id, demoWorkoutSeries(w).route); return shape ? [shape] : []; });
  const cells = [[100, 19, 0.62], [104, 18, 0.14], [106, 17, 0.09], [97, 21, 0.07], [60, 14, 0.05], [79, 23, 0.03]]
    .map(([column, row, share]) => ({ column, row, count: Math.max(1, Math.round(tracked.length * share)) }));
  const best = steps.reduce<(typeof steps)[number] | null>((a, b) => (!a || b.value > a.value ? b : a), null);
  return {
    year, in_progress, from: `${year}-01-01`, to: in_progress ? today : `${year}-12-31`,
    data_days: new Set([...steps.map((p) => p.date.slice(0, 10)), ...days.keys()]).size,
    workouts: items.length, active_days: days.size, seconds: sum((w) => w.seconds),
    distance_m: sum((w) => w.distance_m), ascent_m: sum((w) => w.ascent_m), calories: sum((w) => w.calories),
    kinds: [...kinds.values()].sort((a, b) => b.count - a.count),
    days: [...days].map(([date, list]) => ({
      date, kind: list.reduce((a, b) => ((b.seconds ?? 0) > (a.seconds ?? 0) ? b : a)).kind, count: list.length, seconds: list.reduce((total, w) => total + (w.seconds ?? 0), 0),
    })),
    places: { tracks: tracked.length, places: 12, cells, shapes: tracked.slice(0, 48) },
    longest_time: most((w) => w.seconds), most_ascent: most((w) => w.ascent_m),
    steps_total: steps.length ? Math.round(steps.reduce((total, p) => total + p.value, 0)) : null,
    best_steps: best ? { date: best.date.slice(0, 10), value: Math.round(best.value) } : null,
    sleep_avg_minutes: mean(nights.map((s) => s.duration_minutes)), sleep_nights: nights.length,
    resting_hr_avg: mean(resting.map((p) => p.value)),
    start_hours: Array.from({ length: 24 }, (_, hour) => items.filter((w) => w.hour === hour).length),
  };
};

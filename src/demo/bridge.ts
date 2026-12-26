import type { DemoData } from './dataset';
import type { AiTaskCategory } from '../lib/bridge/types';
import type { DayStripRow } from '../types/timeBridge';
import { addDays } from '../lib/aiTask/bridgeScale';
import { dayKey } from './rng';

/** Browser demo adapter: derive the same seven rows from its existing synthetic dataset.
    Same window as the desktop command (clamp 1..186): the card table's six months need up to 184 days. */
export const demoDayStrip = (data: DemoData, count: number, end: string): DayStripRow[] => {
  const specs: [AiTaskCategory, string, string][] = [
    ['sleep','duration_minutes','min'], ['recovery','readiness','score'],
    ['resting_hr','resting_hr','bpm'], ['heart_rate','heart_rate','bpm'], ['workout','moving_seconds','min'],
    ['training','training_load','load'], ['body','weight','kg'],
  ];
  const byDay = <T,>(items: T[], day: (item: T) => string) => {
    const map = new Map<string, T[]>();
    for (const item of items) { const key = day(item), list = map.get(key); if (list) list.push(item); else map.set(key, [item]); }
    return map;
  };
  const workoutsOn = byDay(data.workouts, w => dayKey(new Date(w.start_time)));
  const sleepsOn = byDay(data.sleeps, s => dayKey(new Date(s.end_time)));
  const total = Math.min(3700, Math.max(1, count));
  const dates = Array.from({ length: total }, (_, i) => addDays(end, 1 - total + i));
  return specs.map(([category,metric,unit]) => ({ category, metric, cells: (() => { const readings = byDay(data.metrics[metric] ?? [], p => p.date); return dates.map(date => {
    const workouts = workoutsOn.get(date) ?? [];
    const sleeps = sleepsOn.get(date) ?? [];
    const reading = readings.get(date)?.[0];
    const value = category === 'sleep' ? sleeps.length ? sleeps.reduce((n,s) => n + (s.duration_minutes ?? 0),0) : null
      : category === 'workout' ? workouts.length && workouts.every(w => w.moving_seconds != null) ? workouts.reduce((n,w) => n + w.moving_seconds! / 60,0) : null
      : reading?.value ?? null;
    return { date, has: category === 'workout' ? workouts.length > 0 : category === 'sleep' ? sleeps.length > 0 : reading != null, value, unit: value === null ? null : unit, workout_ids: category === 'workout' ? workouts.map(w => w.workout_id) : [] };
  }); })() }));
};

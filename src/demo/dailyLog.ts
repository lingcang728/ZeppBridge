/* 演示里的今日日记：最近一个月零散记过的咖啡、水、心情（全部虚构），能照常增删。
   偏离提醒从同一份日指标里算（和指标卡的「比平时高 / 低」同一个函数），两处说的永远是同一个数；
   看关联给现成的结果，算法在后端 insight/{deviation,day_links}.rs。 */
import type { DemoData } from './dataset';
import { demoBaselines } from './details';
import { dayKey } from './rng';
import { demoText } from './texts';
import { drinkCaffeine } from '../lib/caffeine';
import type { FoodDay } from '../types/food';
import type { BedtimeCode } from '../types/sleepJournal';
import type { CycleLog, DailyLog, DayLinks, DayNote, DeviationStatus, DeviationVerdict, Drink, DrinkInput, EffortReport, SleepNeed, StateMode, StateModeKind } from '../types/dailyLog';

export const createDemoDailyLog = (data: DemoData, foodDay: (date: string) => FoodDay, showCycle: () => boolean) => {
  let nextId = 1;
  const drinks: Drink[] = [];
  const notes = new Map<string, DayNote>();
  let halfLife = 5;
  let goal: number | null = null;
  let cups: number[] | null = null;
  let state: StateMode | null = null;
  let verdict: DeviationVerdict | null = null;

  const add = (at: Date, kind: DrinkInput['kind'], ml: number) => {
    if (at > data.now) return;
    drinks.push({ id: nextId, date: dayKey(at), drunk_at: at.toISOString(), kind, name: null, volume_ml: ml, caffeine_mg: drinkCaffeine(kind, ml) });
    nextId += 1;
  };
  /* 演示自带的那几句跟着界面语言走，读的时候才取。 */
  const seeded = new Map<string, 'noteRun' | 'noteTired' | 'noteSlept'>();
  const lines = ['noteRun', null, 'noteTired', null, 'noteSlept', null] as const;
  for (let back = 29; back >= 0; back -= 1) {
    const at = (hour: number, minute = 0) => new Date(data.now.getFullYear(), data.now.getMonth(), data.now.getDate() - back, hour, minute);
    if (back % 5 !== 3) add(at(8, 10), back % 3 ? 'americano' : 'latte', back % 3 ? 250 : 300);
    if (back % 4 === 1) add(at(15, 20), back % 8 === 1 ? 'milk_tea' : 'tea', back % 8 === 1 ? 500 : 250);
    if (back % 3 !== 2) for (const hour of [9, 12, 16, 20]) add(at(hour, 30), 'water', hour === 12 ? 500 : 330);
    if (back % 2 && back !== 1) {
      const date = dayKey(at(0));
      const line = lines[(back >> 1) % lines.length];
      notes.set(date, { date, mood: 2 + (back % 4), note: null });
      if (line) seeded.set(date, line);
    }
  }

  const links: DayLinks = {
    min_days: 5,
    links: [
      { tag: 'late_caffeine', days_with: 8, days_without: 17, outcomes: [
        { metric: 'sleep_score', delta: -5.2, low: -8.9, high: -1.6, clear: true }, { metric: 'sleep_hrv', delta: -1.8, low: -5, high: 1.6, clear: false },
        { metric: 'sleep_rhr', delta: 1.9, low: 0.6, high: 3.2, clear: true }, { metric: 'readiness', delta: -2.1, low: -6, high: 1.9, clear: false }] },
      { tag: 'bedtime_2', days_with: 12, days_without: 19, outcomes: [
        { metric: 'sleep_score', delta: 6.4, low: 2.8, high: 9.7, clear: true }, { metric: 'sleep_hrv', delta: 2.3, low: -0.9, high: 5.6, clear: false },
        { metric: 'sleep_rhr', delta: -1.4, low: -2.6, high: -0.3, clear: true }, { metric: 'readiness', delta: 3.2, low: -0.8, high: 7.1, clear: false }] },
      { tag: 'strength', days_with: 26, days_without: 118, outcomes: [
        { metric: 'sleep_score', delta: 0.4, low: -1.7, high: 2.6, clear: false }, { metric: 'sleep_hrv', delta: -3.1, low: -5.4, high: -0.8, clear: true },
        { metric: 'sleep_rhr', delta: 0.7, low: -0.4, high: 1.8, clear: false }, { metric: 'readiness', delta: -2.6, low: -5.9, high: 0.7, clear: false }] },
      { tag: 'bedtime_1', days_with: 4, days_without: 27, outcomes: [] },
    ],
  };

  /* 每 28 天一次、每次五天；下一次照后端的口径：最近一次开始 + 28 天，前后各两天。 */
  const cycleDays = new Set<string>();
  const daysAgo = (back: number) => dayKey(new Date(data.now.getFullYear(), data.now.getMonth(), data.now.getDate() - back));
  for (const start of [95, 67, 39, 11]) for (let step = 0; step < 5; step += 1) cycleDays.add(daysAgo(start - step));

  /** 前一天的负荷在最近 28 天里排在前一成（和后端同一条线）。 */
  const heavyEve = () => {
    const byDay = new Map<string, number>();
    for (const w of data.workouts) { const day = dayKey(new Date(w.start_time)); byDay.set(day, (byDay.get(day) ?? 0) + (w.training_load ?? 0)); }
    const loads = Array.from({ length: 28 }, (_, back) => byDay.get(daysAgo(back + 1)) ?? 0);
    return loads[0]! > 0 && loads.filter((load) => load < loads[0]!).length >= 0.9 * (loads.length - 1);
  };

  return {
    /* 和后端 storage/sleep_journal.rs 的 sleep_journal_auto 同一套线：下午两点后的咖啡因，睡前两小时吃的、三小时内练完的、一小时内喝的水。 */
    sleep_journal_auto: (args: Record<string, unknown>): BedtimeCode[] => {
      const date = String(args.date);
      const night = data.sleeps.filter((s) => dayKey(new Date(s.end_time)) === date && s.duration_minutes >= 180).sort((a, b) => b.duration_minutes - a.duration_minutes)[0];
      if (!night) return [];
      const asleep = Date.parse(night.start_time);
      const noon = new Date(`${date}T14:00:00`);
      const eve = noon.setDate(noon.getDate() - 1);
      const within = (at: string, hours: number) => Date.parse(at) < asleep && Date.parse(at) >= asleep - hours * 36e5;
      const eaten = [dayKey(new Date(eve)), date].flatMap((day) => foodDay(day).items);
      const known: [BedtimeCode, boolean][] = [
        ['4', data.workouts.some((w) => within(w.end_time, 3))],
        ['5', eaten.some((item) => !item.hidden && !!item.entry.mealtime && within(item.entry.mealtime, 2))],
        ['12', drinks.some((d) => d.caffeine_mg > 0 && Date.parse(d.drunk_at) >= eve && Date.parse(d.drunk_at) < asleep)],
        ['17', drinks.some((d) => d.kind === 'water' && within(d.drunk_at, 1))],
      ];
      return known.flatMap(([code, on]) => (on ? [code] : []));
    },
    effort_report: (): EffortReport => {
      const byDay = new Map<string, number>();
      for (const w of data.workouts) byDay.set(dayKey(new Date(w.start_time)), (byDay.get(dayKey(new Date(w.start_time))) ?? 0) + (w.training_load ?? 0));
      const recent = Array.from({ length: 90 }, (_, back) => byDay.get(daysAgo(back)) ?? 0).filter((load) => load > 0).sort((a, b) => a - b);
      const top = recent[Math.floor((recent.length - 1) * 0.95)] ?? 1;
      return {
        days: Array.from({ length: 14 }, (_, i) => {
          const date = daysAgo(13 - i);
          const trimp = Math.round(byDay.get(date) ?? 0);
          return { date, trimp, percent: Math.min(100, Math.round((100 * Math.log1p(trimp)) / Math.log1p(top))) };
        }),
        training_days: recent.length, needed_days: 10, no_heart_rate_basis: false,
      };
    },
    sleep_need: (): SleepNeed => ({ nights: 28, needed_nights: 7, baseline_minutes: 445, debt_minutes: 25, load_minutes: 0, total_minutes: 470 }),
    cycle_log: (): CycleLog => ({
      days: [...cycleDays].sort(), periods: 4, needed_periods: 3, usual_cycle_days: 28, usual_period_days: 5, cycle_day: 12, next: { from: daysAgo(-15), to: daysAgo(-19) },
    }),
    cycle_day_set: (args: Record<string, unknown>) => { if (args.on) cycleDays.add(String(args.date)); else cycleDays.delete(String(args.date)); },
    daily_log: (args: Record<string, unknown>): DailyLog => {
      const from = String(args.from);
      const to = String(args.to);
      const [year, month, day] = from.split('-').map(Number);
      const first = dayKey(new Date(year, month - 1, day - 1));
      const lifted = new Map<string, number>();
      for (const w of data.workouts) {
        const date = dayKey(new Date(w.start_time));
        if (w.effective_type.includes('strength') && date >= from && date <= to) lifted.set(date, (lifted.get(date) ?? 0) + (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60_000);
      }
      return {
        drinks: drinks.filter((d) => d.date >= first && d.date <= to).sort((a, b) => a.drunk_at.localeCompare(b.drunk_at)),
        notes: [...notes.values()].filter((n) => n.date >= from && n.date <= to).map((n) => ({ ...n, note: n.note ?? (seeded.has(n.date) ? demoText()[seeded.get(n.date)!] : null) })),
        intake_kcal: (data.metrics.intake_calories ?? []).map((p) => ({ date: p.date.slice(0, 10), value: p.value })).filter((p) => p.date >= from && p.date <= to && p.value > 0),
        strength_minutes: [...lifted].map(([date, value]) => ({ date, value })),
        half_life_hours: halfLife, water_goal_ml: goal, water_goal_default_ml: 2000, water_cups_ml: cups, show_cycle: showCycle(), usual_bedtime_minutes: 23 * 60 + 20, state,
      };
    },
    drink_save: (args: Record<string, unknown>) => {
      const input = args.input as DrinkInput;
      drinks.push({ ...input, id: nextId, date: dayKey(new Date(input.drunk_at)) });
      nextId += 1;
      return nextId - 1;
    },
    drink_delete: (args: Record<string, unknown>) => { const at = drinks.findIndex((d) => d.id === args.id); if (at >= 0) drinks.splice(at, 1); },
    day_note_save: (args: Record<string, unknown>) => {
      const note = args as unknown as DayNote;
      seeded.delete(note.date);
      if (note.mood === null && !note.note) notes.delete(note.date);
      else notes.set(note.date, { date: note.date, mood: note.mood, note: note.note });
    },
    daily_settings_save: (args: Record<string, unknown>) => {
      if (typeof args.halfLifeHours === 'number') halfLife = args.halfLifeHours;
      if (typeof args.waterGoalMl === 'number') goal = args.waterGoalMl;
      if (Array.isArray(args.waterCupsMl)) cups = args.waterCupsMl as number[];
    },
    state_mode_set: (args: Record<string, unknown>) => {
      state = args.mode ? { mode: args.mode as StateModeKind, start_date: dayKey(data.now), end_date: null } : null;
    },
    deviation_status: (): DeviationStatus => {
      const before: DemoData = { ...data, metrics: { ...data.metrics, resting_hr: data.metrics.resting_hr.slice(0, -1) } };
      const [last, previous] = [demoBaselines(data, ['resting_hr'])[0], demoBaselines(before, ['resting_hr'])[0]];
      const signals = ([['sleep_rhr', 'resting_hr', 'above'], ['sleep_hrv', 'sleep_hrv', 'below'], ['respiratory_rate', 'respiratory_rate', 'above']] as const).flatMap(([metric, name, side]) => {
        const one = name === 'resting_hr' ? last : demoBaselines(data, [name])[0];
        if (!one) return [];
        const off = one.direction === side;
        return [{ metric, main: true, value: one.latest, usual: one.median, z: Math.abs(one.delta) / one.spread, off, two_nights: off && name === 'resting_hr' && previous?.direction === side }];
      });
      return {
        level: signals.some((signal) => signal.off) ? 'watch' : 'usual', date: dayKey(data.now), baseline_nights: 28, needed_nights: 14, reasons: heavyEve() ? ['training_load'] : [], signals,
        quiet: state?.mode === 'sick', feedback: verdict, false_alarms_this_month: verdict === 'fine' ? 2 : 1,
      };
    },
    deviation_feedback: (args: Record<string, unknown>) => { verdict = (args.verdict as DeviationVerdict | null) ?? null; },
    day_links: () => links,
  };
};

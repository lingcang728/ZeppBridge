/**
 * 发牌桌一张牌的牌面：一次运动是「距离（或时长）+ 配速（或心率）+ 轨迹缩略 / 心率小线」，
 * 一晚是「睡了多久 + 哪里不对（HRV 低、静息心率高…）或 HRV」。左上角写这张牌在这手里的角色（这次 / PR / 前一天…）。
 */
import type { IconName } from '../Icon.vue';
import { AI_TASK_CATEGORY_META } from '../../lib/aiTask/categories';
import { formatDistance, formatDuration, formatNumber } from '../../lib/format';
import { distanceIsCredible } from '../../lib/workoutTiming';
import { metricColor } from '../../lib/metricTone';
import { kgIn } from '../../lib/strengthFormat';
import { formatPaceSeconds } from '../../lib/metricSeries';
import { paceUnitLabel } from '../../lib/units';
import { familyOf, paceOf, sportOf, type HandCard, type HandLift, type Sport } from '../../lib/cards/hands';
import { routeSketch, sparkPath } from '../../lib/cards/faceValue';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import type { HandLines } from '../../types/hands';
import type { useHandsText } from './hands.i18n';

type HandsText = ReturnType<typeof useHandsText>['value'];

export interface HandFace {
  top: string;
  title: string;
  value: string | null;
  /** 第二行读数。 */
  aside: string | null;
  sketch: { kind: 'route' | 'line'; d: string } | null;
  icon: IconName;
  tint: string;
  /** 读屏用：日期 + 读数。 */
  label: string;
}

const md = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));
/** 牌面图标按运动大类（lib/cards/hands/sport.ts）。 */
const ICON: Partial<Record<Sport, IconName>> = { run: 'run', ride: 'bike', swim: 'swim', hike: 'mountain', strength: 'training-load' };

/** 「力量同动作」的牌面：这场这个动作的最高重量 × 次数；没录重量的写单组最多次数。 */
const liftFace = (lift: HandLift, top: string, title: string, seconds: number): HandFace => {
  const unit = lift.weight_unit ?? 'kg';
  const weight = lift.top_weight_kg === null ? null : `${formatNumber(kgIn(lift.top_weight_kg, unit), { maximumFractionDigits: 1 })} ${unit}`;
  const reps = `× ${lift.top_weight_reps ?? lift.max_reps}`;
  const value = weight ?? reps;
  const aside = weight ? reps : formatDuration(seconds / 60);
  return {
    top, title, value, aside, sketch: null, icon: ICON.strength!, tint: metricColor('strength_top_weight'),
    label: [top, title, value, aside].join(', '),
  };
};

export const handFace = (card: HandCard, t: HandsText, lines?: HandLines | null): HandFace => {
  const top = t.role[card.role];
  const title = md(card.date);
  if (card.kind === 'night') {
    const n = card.night;
    const value = n.duration_min !== null ? formatDuration(n.duration_min) : null;
    const note = card.flags?.length ? card.flags.map((flag) => t.flag[flag]).join(' · ') : n.hrv !== null ? t.hrvNote(Math.round(n.hrv)) : null;
    return { top, title, value, aside: note, sketch: null, icon: 'moon', tint: AI_TASK_CATEGORY_META.sleep.tint, label: [title, value, note].filter(Boolean).join(', ') };
  }
  const w = card.workout;
  if (card.lift) return liftFace(card.lift, top, title, w.duration_s);
  const family = familyOf(w.workout_type);
  const hasDistance = distanceIsCredible(w.distance_m, w.duration_s / 60);
  const value = hasDistance ? formatDistance(w.distance_m ?? undefined) : formatDuration(w.duration_s / 60);
  const pace = family === 'run' ? paceOf(w) : null;
  const note = pace !== null ? `${formatPaceSeconds(pace)}${paceUnitLabel()}`
    : w.avg_hr !== null ? `${Math.round(w.avg_hr)} bpm`
      : hasDistance ? formatDuration(w.duration_s / 60) : null;
  const route = lines?.route.length ? routeSketch(lines.route) : null;
  const hr = !route && lines?.hr.length ? sparkPath(lines.hr) : null;
  const sketch = route ? { kind: 'route' as const, d: route } : hr ? { kind: 'line' as const, d: hr } : null;
  return {
    top, title, value, aside: note, sketch, icon: ICON[sportOf(w.workout_type)] ?? 'activity', tint: AI_TASK_CATEGORY_META.workout.tint,
    label: [top, title, value, note].filter(Boolean).join(', '),
  };
};

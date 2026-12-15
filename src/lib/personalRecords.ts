import { formatDistance, isFiniteNumber } from './format';
import { elevationUnitLabel, toElevation } from './units';

/**
 * 运动历史摘要 `pb` 里的个人纪录 → 界面上的一行行「名字 · 成绩」。
 *
 * 键原样来自云端，单位在键名里：`run_5_km` / `ride_10_mi` 是这段距离的用时（秒），
 * `run_half_marathon` 也是用时，`*_furthest_km` 是公里，`*_longest_time` 是秒，
 * `climb_longest_climbing_m` 是爬坡路段的长度（米），`climb_most_up_m` / `climb_most_down_m`
 * 是爬升 / 下降的高度（米）。认不出的键不显示——不猜它是什么。
 */
export interface RecordNames {
  half: string;
  full: string;
  furthest: string;
  longest: string;
  longestClimb: string;
  mostUp: string;
  mostDown: string;
}

export interface RecordRow {
  key: string;
  label: string;
  value: string;
}

const clock = (seconds: number): string => {
  const whole = Math.round(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const elevation = (meters: number): string => `${Math.round(toElevation(meters))} ${elevationUnitLabel()}`;

export const personalRecordRows = (records: Record<string, number> | undefined, names: RecordNames): RecordRow[] => {
  const rows: RecordRow[] = [];
  for (const [key, value] of Object.entries(records ?? {})) {
    if (!isFiniteNumber(value) || value <= 0) continue;
    const split = /^[a-z]+_(\d+(?:\.\d+)?)_(km|mi)$/.exec(key);
    if (split) rows.push({ key, label: `${split[1]} ${split[2]}`, value: clock(value) });
    else if (key.endsWith('_half_marathon')) rows.push({ key, label: names.half, value: clock(value) });
    else if (key.endsWith('_full_marathon') || key.endsWith('_marathon')) rows.push({ key, label: names.full, value: clock(value) });
    else if (key.endsWith('_furthest_km')) rows.push({ key, label: names.furthest, value: formatDistance(value * 1000) });
    else if (key.endsWith('_longest_time')) rows.push({ key, label: names.longest, value: clock(value) });
    else if (key === 'climb_longest_climbing_m') rows.push({ key, label: names.longestClimb, value: formatDistance(value) });
    else if (key === 'climb_most_up_m') rows.push({ key, label: names.mostUp, value: elevation(value) });
    else if (key === 'climb_most_down_m') rows.push({ key, label: names.mostDown, value: elevation(value) });
  }
  return rows;
};

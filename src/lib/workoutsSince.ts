import type { Workout } from '../types';
import { dayKey } from './aiTask/bridgeScale';
import { backend } from './bridge';

const PAGE = 100;
/** 最多翻这么多页，免得一份日期写坏的旧计划把整个库读一遍。 */
const MAX_PAGES = 40;

/**
 * 从 `from`（本地日 YYYY-MM-DD）那天起的全部运动，新的在前。
 * 计划对账用：只取最近几十条的话，更早的计划练过也会被写成没练。
 */
export const workoutsSince = async (from: string): Promise<Workout[]> => {
  const out: Workout[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { items, total } = await backend.getWorkoutPage(PAGE, page * PAGE);
    out.push(...items);
    const oldest = items[items.length - 1];
    if (!oldest || out.length >= total || dayKey(new Date(oldest.start_time)) < from) break;
  }
  return out;
};

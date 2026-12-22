/**
 * 某天记过哪几类（咖啡因、饮食、力量……）：概览的今日日记卡、日记弹层的日期彩点都读这一份。
 *
 * 每一类各自登记怎么读（`CATEGORY_SOURCES`）：给一段日期，返回哪几天记过。一类读失败只当它没读到，
 * 不影响别的类。写过一笔（useDayJournal.revision）或同步落库后由使用处重读。
 */
import { shallowRef } from 'vue';
import { backend, isDesktop } from '../lib/bridge';

export type DayCategory = 'caffeine' | 'food' | 'strength' | 'water' | 'bedtime' | 'mood';
/** 界面上的固定顺序。 */
export const DAY_CATEGORIES: readonly DayCategory[] = ['caffeine', 'food', 'strength', 'water', 'bedtime', 'mood'];

type Days = Iterable<string>;
type Source = { categories: readonly DayCategory[]; load: (from: string, to: string) => Promise<Partial<Record<DayCategory, Days>>> };

export const CATEGORY_SOURCES: Source[] = [
  {
    categories: ['bedtime', 'mood'],
    load: async (from, to) => {
      const list = await backend.sleepJournalList(from, to);
      return {
        bedtime: list.filter((entry) => entry.behaviors.length).map((entry) => entry.date),
        mood: list.filter((entry) => entry.mood).map((entry) => entry.date),
      };
    },
  },
];

export const useDayCategories = () => {
  /** 日期 → 记过的类别。读到之前是 null。 */
  const days = shallowRef<Map<string, Set<DayCategory>> | null>(null);
  let seq = 0;
  const load = async (from: string, to: string) => {
    if (!isDesktop()) return;
    const mine = ++seq;
    const results = await Promise.allSettled(CATEGORY_SOURCES.map((source) => source.load(from, to)));
    if (mine !== seq) return;
    const next = new Map<string, Set<DayCategory>>();
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      for (const [category, dates] of Object.entries(result.value) as [DayCategory, Days][]) {
        for (const date of dates) next.set(date, (next.get(date) ?? new Set<DayCategory>()).add(category));
      }
    }
    days.value = next;
  };
  return { days, load };
};

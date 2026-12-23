/* 看过的年度回顾收进信匣：只记哪几年，内容每次从本机数据重新算。 */
import { ref } from 'vue';

const STORAGE_KEY = 'zeppbridge.recap.kept';
const isYear = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 1970 && Number(value) < 10_000;
/** 新的在前；坏掉的内容当作没有。 */
export const parseKept = (raw: string | null): number[] => {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? [...new Set(value.filter(isYear))].sort((a, b) => b - a) : [];
  } catch { return []; }
};
const read = () => { try { return parseKept(window.localStorage.getItem(STORAGE_KEY)); } catch { return []; } };
export const keptRecaps = ref<number[]>(read());

export const keepRecap = (year: number) => {
  if (keptRecaps.value.includes(year)) return;
  const next = JSON.stringify([...keptRecaps.value, year]);
  keptRecaps.value = parseKept(next);
  try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* 存不了就只在这次打开里 */ }
};

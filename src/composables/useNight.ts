/**
 * 一晚的睡前日志，给能改它的几处用（日记面板、今日一问那一条、睡眠列表和睡眠详情的浮层）：同一份、点一下就存。
 *
 * 这一晚还没动过时，喝的、吃的、运动记录里已经知道的那几样先亮着（`sleep_journal_auto`），
 * 头一次点什么就连它们一起存；自己点掉的不会再亮回来。只看不点就不写库。
 */
import { computed, shallowReactive } from 'vue';
import { backend, isDesktop } from '../lib/bridge';
import { sortCodes } from '../components/sleepJournal/journalCodes';
import type { BedtimeCode, WakeMood } from '../types/sleepJournal';
import { isBlank, useSleepJournal } from './useSleepJournal';

const autos = shallowReactive(new Map<string, BedtimeCode[]>());

/** 读这一晚别处已经知道的几样；读不到就当没有。 */
export const loadAuto = async (date: string): Promise<BedtimeCode[]> => {
  if (!isDesktop()) return [];
  const found = await backend.sleepJournalAuto(date).catch(() => []);
  autos.set(date, found);
  return found;
};

export const useNight = (date: () => string) => {
  const store = useSleepJournal();
  const entry = computed(() => store.entry(date()));
  const mood = computed(() => entry.value?.mood ?? null);
  const tags = computed(() => {
    const untouched = isBlank(entry.value) && entry.value?.source !== 'local';
    return untouched ? autos.get(date()) ?? [] : entry.value!.behaviors;
  });
  const load = async () => {
    const day = date();
    // 先知道记没记过，再决定要不要亮：不会亮一下又灭掉。
    await store.loadRange(day, day);
    if (isBlank(store.entry(day))) await loadAuto(day);
  };
  const setMood = (next: WakeMood | null) => { store.saveSoon(date(), tags.value, next); };
  const toggle = (code: BedtimeCode) => {
    const now = tags.value;
    store.saveSoon(date(), now.includes(code) ? now.filter((each) => each !== code) : sortCodes([...now, code]), mood.value);
  };
  return { entry, mood, tags, load, setMood, toggle };
};

/**
 * 睡前日志与睡醒心情的全局状态：首页打卡、今日一问「昨晚」那一条、睡眠列表上的标记、睡眠页的睡前因素都读这一份。
 *
 * - 记在醒来那天下（和 Zepp 一样）。一处改了，别处立刻跟着变：同一张表。
 * - 在这里记的只存本机，不写回 Zepp（同步只把 Zepp App 里记的拉回来）。
 * - 点一下就存的地方（今日一问那一条、列表上的浮层）走 `saveSoon`：连点几下只存最后一次。
 */
import { ref, shallowRef, triggerRef } from 'vue';
import { backend, isDesktop } from '../lib/bridge';
import { dayKey } from '../lib/aiTask/bridgeScale';
import type { BedtimeCode, SleepFactors, SleepJournalEntry, SleepJournalPrompt, WakeMood } from '../types/sleepJournal';
import { sortCodes } from '../components/sleepJournal/journalCodes';
import { answer, isHeld, replayHeld } from './useAnswers';

const prompt = ref<SleepJournalPrompt | null>(null);
/** 醒来那天 → 那一晚。只放读到过的日期。 */
const entries = shallowRef(new Map<string, SleepJournalEntry>());
const factors = ref<SleepFactors | null>(null);
/** 每存一次加一：睡前因素据此重读。 */
const saves = ref(0);
/** 想改今天这条（今日一问上的「改」）：加一，首页打卡卡原路展开回来、进入编辑。 */
const editRequests = ref(0);
let promptSeq = 0;
let factorsSeq = 0;
const timers = new Map<string, number>();
const SAVE_DELAY = 700;

const put = (entry: SleepJournalEntry) => {
  entries.value.set(entry.date, entry);
  triggerRef(entries);
};

/** 没记过 / 记了又清空：界面上当没记。 */
export const isBlank = (entry: SleepJournalEntry | null | undefined) => !entry || (!entry.behaviors.length && !entry.mood);

export const useSleepJournal = () => {
  const loadPrompt = async () => {
    if (!isDesktop() || isHeld('journal_dismiss') || isHeld('journal_snooze')) return;
    const mine = ++promptSeq;
    try {
      await replayHeld();
      const next = await backend.sleepJournalPrompt();
      if (mine === promptSeq) prompt.value = next;
    } catch {
      // 读不到就不问：这张卡不是必需的。
    }
  };

  const loadRange = async (from: string, to: string) => {
    if (!isDesktop()) return;
    try {
      const list = await backend.sleepJournalList(from, to);
      for (const entry of list) entries.value.set(entry.date, entry);
      triggerRef(entries);
    } catch {
      // 标记读不到就不画，不影响列表本身。
    }
  };

  const loadFactors = async () => {
    if (!isDesktop()) return;
    const mine = ++factorsSeq;
    try {
      const next = await backend.sleepJournalFactors();
      if (mine === factorsSeq) factors.value = next;
    } catch {
      if (mine === factorsSeq) factors.value = null;
    }
  };

  const entry = (date: string): SleepJournalEntry | null => entries.value.get(date) ?? null;

  const save = async (date: string, behaviors: Iterable<BedtimeCode>, mood: WakeMood | null) => {
    const pendingTimer = timers.get(date);
    if (pendingTimer) { window.clearTimeout(pendingTimer); timers.delete(date); }
    const saved = await backend.sleepJournalSave({ date, behaviors: sortCodes(behaviors), mood });
    put(saved);
    saves.value += 1;
    return saved;
  };

  /** 先在界面上改好，过一会儿再存（连点只存最后一次）。 */
  const saveSoon = (date: string, behaviors: Iterable<BedtimeCode>, mood: WakeMood | null) => {
    const codes = sortCodes(behaviors);
    const previous = entries.value.get(date);
    put({ date, behaviors: codes, mood, source: 'local', updated_at: previous?.updated_at ?? '' });
    window.clearTimeout(timers.get(date));
    timers.set(date, window.setTimeout(() => {
      timers.delete(date);
      void save(date, codes, mood).catch(() => { /* 本机没存上：下次打开照旧读库里的 */ });
    }, SAVE_DELAY));
  };

  const leave = (kind: 'journal_dismiss' | 'journal_snooze') => {
    const was = prompt.value;
    return answer({ card: 'journal', write: { kind, day: dayKey(new Date()) }, hide: () => { prompt.value = null; }, restore: () => { prompt.value = was; } });
  };
  /** 关掉今天这一问（只今天）。几秒内能撤销，之后才写库。 */
  const dismiss = () => leave('journal_dismiss');
  /** 这周别问（到下周一）。 */
  const snooze = () => leave('journal_snooze');

  /** 请首页打卡卡展开回来改今天这条（它还挂着、今天的问还在时才有用）。 */
  const requestEdit = () => { editRequests.value += 1; };

  return { prompt, entries, factors, saves, editRequests, loadPrompt, loadRange, loadFactors, entry, save, saveSoon, dismiss, snooze, requestEdit };
};

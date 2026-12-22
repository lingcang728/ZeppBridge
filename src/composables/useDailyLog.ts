/**
 * 今日日记里自己写下的东西（喝的、心情、状态）：日记首页、咖啡因和饮水面板共用。
 * 每个面板读自己要的那段日期；写完由调用方通知（useDayJournal.markSaved），别处跟着重读。
 */
import { shallowRef } from 'vue';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import type { DailyLog } from '../types/dailyLog';

export const useDailyLog = () => {
  const log = shallowRef<DailyLog | null>(null);
  const error = shallowRef('');
  let seq = 0;
  const load = async (from: string, to: string) => {
    if (!isDesktop()) return;
    const mine = ++seq;
    try {
      const next = await backend.dailyLog(from, to);
      if (mine === seq) { log.value = next; error.value = ''; }
    } catch (cause) {
      if (mine === seq) error.value = toUserMessage(cause, '');
    }
  };
  /** 写一笔：失败时说出来，返回有没有写上。 */
  const write = async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action();
      error.value = '';
      return true;
    } catch (cause) {
      error.value = toUserMessage(cause, '');
      return false;
    }
  };
  return { log, error, load, write };
};

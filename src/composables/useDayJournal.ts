/**
 * 今日日记弹层：全局只有一个，概览的「记录」按钮、日记卡、各处的「记一笔」都开它。
 * 弹层本体在 components/today/DayJournalDialog.vue，由 AppShell 懒加载挂上。
 *
 * 地址带 `?record=<面板>` 时外壳会直接打开那一块（深链、托盘和验收都用它）。
 */
import { readonly, ref, shallowRef } from 'vue';

export type RecordPanel = 'home' | 'caffeine' | 'food' | 'strength' | 'water' | 'bedtime' | 'links' | 'cycle';
const RECORD_PANELS: readonly RecordPanel[] = ['home', 'caffeine', 'food', 'strength', 'water', 'bedtime', 'links', 'cycle'];
export const isRecordPanel = (value: unknown): value is RecordPanel => RECORD_PANELS.includes(value as RecordPanel);

interface OpenRequest { panel: RecordPanel; date?: string }

const request = ref<OpenRequest | null>(null);
/** 从哪个元素长出来：不给就用当时聚焦的元素。 */
const origin = shallowRef<HTMLElement | null>(null);
/** 每写一次加一：概览和日记首页看着它重读。 */
const revision = ref(0);

const open = (panel: RecordPanel = 'home', options: { date?: string; origin?: HTMLElement | null } = {}) => {
  origin.value = options.origin ?? null;
  request.value = { panel, date: options.date };
};
const close = () => { request.value = null; };
const markSaved = () => { revision.value += 1; };

export const useDayJournal = () => ({ request: readonly(request), origin, revision: readonly(revision), open, close, markSaved });

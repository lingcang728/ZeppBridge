/**
 * 今日日记弹层里的各个录入面板。
 *
 * 弹层（DayJournalDialog.vue）只管壳：日期、返回、关闭、宽度。每个面板是一个独立组件，约定：
 *   props  `date`：正在记的本地日期（YYYY-MM-DD）
 *   emits  `back`：回到日记首页；`saved`：写完了，首页和概览要重读
 * 面板自己画标题行（含返回键），标题元素的 id 用 `PANEL_TITLE_ID`，弹窗按它念标题。
 */
import { markRaw, shallowReactive, type Component } from 'vue';
import type { RecordPanel } from '../../composables/useDayJournal';
import { OBJECT_ART } from '../../lib/objectArt';
import JournalHome from './JournalHome.vue';
import { readLinks } from './linksData';

export { PANEL_TITLE_ID } from './panelTitle';

type Loader = () => Promise<{ default: Component }>;
const LOADERS: Record<Exclude<RecordPanel, 'home'>, Loader> = {
  caffeine: () => import('./CaffeinePanel.vue'),
  food: () => import('./MealPanel.vue'),
  strength: () => import('./StrengthPanel.vue'),
  water: () => import('./WaterPanel.vue'),
  bedtime: () => import('./BedtimePanel.vue'),
  links: () => import('./LinksPanel.vue'),
  cycle: () => import('./CyclePanel.vue'),
};
export const PANEL_WIDTHS: Record<RecordPanel, number> = {
  home: 680, caffeine: 700, food: 620, strength: 1000, water: 520, bedtime: 620, links: 640, cycle: 520,
};

/** 已经取回来的面板。没取回来就换过去，弹窗会先塌成一条再撑开。 */
export const panelComponents = shallowReactive<Partial<Record<RecordPanel, Component>>>({ home: markRaw(JournalHome) });
export const loadPanel = async (panel: RecordPanel) => {
  if (panel === 'links') await readLinks();
  if (panelComponents[panel] || panel === 'home') return;
  panelComponents[panel] = markRaw((await LOADERS[panel]()).default);
};
/** 弹窗开好以后趁空闲把其余面板和实物图备好，点进去不用现取。 */
let warmed = false;
export const warmPanels = () => {
  if (warmed) return;
  warmed = true;
  const queue = Object.keys(LOADERS) as RecordPanel[];
  const next = () => {
    const panel = queue.shift();
    if (panel) void loadPanel(panel).catch(() => undefined).then(() => { requestIdleCallback(next); });
    else for (const src of Object.values(OBJECT_ART)) if (src) { const image = new Image(); image.decoding = 'async'; image.src = src; }
  };
  requestIdleCallback(next);
};

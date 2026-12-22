/**
 * 今日日记弹层里的各个录入面板。
 *
 * 弹层（DayJournalDialog.vue）只管壳：日期、返回、关闭、宽度。每个面板是一个独立组件，约定：
 *   props  `date`：正在记的本地日期（YYYY-MM-DD）
 *   emits  `back`：回到日记首页；`saved`：写完了，首页和概览要重读
 * 面板自己画标题行（含返回键），标题元素的 id 用 `PANEL_TITLE_ID`，弹窗按它念标题。
 */
import { defineAsyncComponent, type Component } from 'vue';
import type { RecordPanel } from '../../composables/useDayJournal';

export const PANEL_TITLE_ID = 'day-journal-title';

export const PANEL_VIEWS: Record<RecordPanel, { component: Component; width: number }> = {
  home: { component: defineAsyncComponent(() => import('./JournalHome.vue')), width: 960 },
  caffeine: { component: defineAsyncComponent(() => import('./CaffeinePanel.vue')), width: 600 },
  food: { component: defineAsyncComponent(() => import('./MealPanel.vue')), width: 780 },
  strength: { component: defineAsyncComponent(() => import('./StrengthPanel.vue')), width: 1000 },
  water: { component: defineAsyncComponent(() => import('./WaterPanel.vue')), width: 520 },
};

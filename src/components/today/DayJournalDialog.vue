<script setup lang="ts">
/* 今日日记弹层的壳：选中哪个面板、记哪一天、面板之间怎么换。内容见 panels.ts 的约定。 */
import { nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import ModalDialog from '../ModalDialog.vue';
import { useDayJournal, type RecordPanel } from '../../composables/useDayJournal';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { afterMotion } from '../../lib/motion/budget';
import { onMotionEscape } from '../../lib/motion/interrupt';
import { offerPanelTip } from '../../composables/useTour';
import { loadPanel, PANEL_TITLE_ID, PANEL_WIDTHS, panelComponents, warmPanels } from './panels';
import { PANEL_SWAP, usePanelStage } from './usePanelStage';

const { request, origin, close: shut, markSaved } = useDayJournal();
/* 从链接或托盘直接打开的没有来处：关的时候收进概览上的「记录」按钮，不缩到屏幕中间。 */
const close = async () => {
  if (!origin.value?.isConnected) {
    const button = document.querySelector<HTMLElement>('[data-record-button]');
    if (button?.getClientRects().length) { origin.value = button; await nextTick(); }
  }
  shut();
};
/** 画着的那一块；`heading` 是正要去的那一块，不在换的时候两者相同。 */
const panel = ref<RecordPanel>(request.value?.panel ?? 'home');
let heading: RecordPanel = panel.value;
const date = ref(request.value?.date ?? dayKey());
/* 直接打开某个面板时，返回就是关掉；从首页点进来的才回首页。 */
const fromHome = ref(panel.value === 'home');
const stage = ref<HTMLElement | null>(null);
const { moving, swap } = usePanelStage(stage);
provide(PANEL_SWAP, swap);

const go = async (next: RecordPanel) => {
  if (next === heading) return;
  heading = next;
  await loadPanel(next);
  if (heading !== next) return;
  /* 首页上带 data-panel 的那张卡就是这块面板的来处，也是返回时的去处。 */
  const into = next !== 'home';
  const door = into ? next : panel.value;
  await swap(() => { panel.value = next; }, into && panel.value !== 'home' ? undefined
    : { panel: door, into, spot: () => stage.value?.querySelector<HTMLElement>(`[data-panel="${door}"]`) ?? null });
};
const back = () => { if (heading === 'home' || !fromHome.value) void close(); else void go('home'); };
/* 正在换面板时按 Esc 是反悔这一次，不是关掉整个日记。 */
let from: RecordPanel = panel.value;
watch(moving, (is) => { if (!is) from = panel.value; });
const regret = () => {
  if (!moving.value || heading === from) return false;
  void go(from);
  return true;
};
/* 动效放到一半的 Esc 先问到这里（lib/motion/interrupt.ts），不然会被当成「快进到终点」。 */
onBeforeUnmount(onMotionEscape(regret));
/* 点外面就是要走：面板还在路上也直接关，不当成反悔又弹回刚离开的那一块。 */
const dismiss = () => { void close(); };

watch(request, (next) => {
  if (!next) return;
  date.value = next.date ?? dayKey();
  fromHome.value = next.panel === 'home';
  void go(next.panel);
});
void loadPanel(panel.value);
onMounted(() => afterMotion(warmPanels));

/* 每块面板第一次打开时就地讲一遍，不管是从日记首页还是从概览直接点进来的。 */
let shown = true;
onBeforeUnmount(() => { shown = false; });
watch(panel, (now) => { void offerPanelTip(now, () => shown && panel.value === now); }, { immediate: true });
</script>

<template>
  <ModalDialog v-if="panelComponents[panel]" :labelledby="PANEL_TITLE_ID" :max-width="PANEL_WIDTHS[panel]" :origin="origin" @close="dismiss">
    <div ref="stage" class="panel-stage" data-words-apart>
      <KeepAlive :include="['JournalHome']">
        <component :is="panelComponents[panel]" v-model:date="date" @open="go" @back="back" @saved="markSaved" />
      </KeepAlive>
    </div>
  </ModalDialog>
</template>

<style scoped>
.panel-stage { display: grid; min-width: 0; }
</style>

<script setup lang="ts">
/* 今日日记弹层的壳：选中哪个面板、记哪一天。内容见 panels.ts 的约定。 */
import { computed, ref, watch } from 'vue';
import ModalDialog from '../ModalDialog.vue';
import { useDayJournal, type RecordPanel } from '../../composables/useDayJournal';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { PANEL_TITLE_ID, PANEL_VIEWS } from './panels';

const { request, origin, close, markSaved } = useDayJournal();
const panel = ref<RecordPanel>(request.value?.panel ?? 'home');
const date = ref(request.value?.date ?? dayKey());
/* 直接打开某个面板时，返回就是关掉；从首页点进来的才回首页。 */
const fromHome = ref(panel.value === 'home');
watch(request, (next) => {
  if (!next) return;
  panel.value = next.panel;
  date.value = next.date ?? dayKey();
  fromHome.value = next.panel === 'home';
});
const view = computed(() => PANEL_VIEWS[panel.value]);
const go = (next: RecordPanel) => { panel.value = next; };
const back = () => { if (panel.value === 'home' || !fromHome.value) close(); else panel.value = 'home'; };
</script>

<template>
  <ModalDialog :labelledby="PANEL_TITLE_ID" :max-width="view.width" :origin="origin" @close="close">
    <component :is="view.component" v-model:date="date" @open="go" @back="back" @saved="markSaved" />
  </ModalDialog>
</template>

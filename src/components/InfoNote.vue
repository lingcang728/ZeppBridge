<script setup lang="ts">
/* 卡片标题旁的「?」：没有指标 id 的卡用这个，写法和指标的「?」一样（InfoSheet）。
 * 有指标 id、要讲「参与分析」的走 MetricInfoButton。 */
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';
import InfoSheet from './InfoSheet.vue';
import type { MetricTrust } from '../lib/metricInfo/trust';
import { useMetricInfoText } from './MetricInfo.i18n';

const props = defineProps<{ label: string; what: string; how: string; /** 不是测出来的东西就不写「怎么测得的」。 */ trust?: MetricTrust }>();
const t = useMetricInfoText();
const titleId = `info-note-${useId()}`;
const open = ref(false);
const button = ref<HTMLElement | null>(null);
const about = computed(() => t.value.about(props.label));
</script>

<template>
  <button ref="button" type="button" class="info-note" :title="about" :aria-label="about" aria-haspopup="dialog" :aria-expanded="open" @click="open = true"><Icon name="help" :size="15" /></button>
  <InfoSheet v-if="open" :anchor="button" :title-id="titleId" :label="label" :what="what" :how="how" :trust="trust" @close="open = false"><slot /></InfoSheet>
</template>

<style scoped>
.info-note { display: inline-grid; place-items: center; width: 30px; height: 30px; margin-inline-start: 6px; border: 0; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); vertical-align: middle; cursor: pointer; transition: background-color var(--dur-base) ease, color var(--dur-base) ease, transform 160ms ease; }
.info-note:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); color: var(--ink); }
.info-note:active { transform: scale(.92); }
.info-note:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>

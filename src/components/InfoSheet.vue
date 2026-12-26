<script setup lang="ts">
/* 所有「?」点开后的同一张浮层：这是什么 / 怎么算的与来源 / 怎么测得的。只写说明，不教人怎么看图。
 * 需要别的东西（要不要参与分析的开关、论文）的，放进默认插槽，接在最后。 */
import { computed } from 'vue';
import GlassPopover from './GlassPopover.vue';
import Icon from './Icon.vue';
import { sentencesOf } from '../lib/readableText';
import type { MetricTrust } from '../lib/metricInfo/trust';
import { useMetricInfoText } from './MetricInfo.i18n';

const props = defineProps<{ anchor: HTMLElement | null; titleId: string; label: string; what: string; how: string; trust?: MetricTrust | null }>();
defineEmits<{ close: [] }>();
const t = useMetricInfoText();
const trustText = computed(() => props.trust ? ({ measured: t.value.trustMeasured, computed: t.value.trustComputed, inferred: t.value.trustInferred, modeled: t.value.trustEstimated })[props.trust] : '');
const sections = computed(() => [[t.value.sectionWhat, props.what], [t.value.sectionHow, props.how], [t.value.sectionTrust, trustText.value]].flatMap(([title, text]) => (text ? [{ title, lines: sentencesOf(text) }] : [])));
</script>

<template>
  <GlassPopover :anchor="anchor" :labelledby="titleId" :width="520" @close="$emit('close')">
    <h2 :id="titleId" class="info-title" data-pop-item><span class="info-mark"><Icon name="help" :size="15" /></span>{{ label }}</h2>
    <section v-for="section in sections" :key="section.title" class="info-section" data-pop-item>
      <h3>{{ section.title }}</h3>
      <p v-for="(line, i) in section.lines" :key="i">{{ line }}</p>
    </section>
    <slot />
  </GlassPopover>
</template>

<style src="./InfoSheet.css"></style>

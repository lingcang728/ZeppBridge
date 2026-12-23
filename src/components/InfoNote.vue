<script setup lang="ts">
/* 卡片标题旁的「?」：一段说明，一句一行，收在浮层里，不占卡面。
 * 有指标 id、需要讲来历和「要不要用于分析」的走 MetricInfoButton；这里只放一段话。 */
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';
import GlassPopover from './GlassPopover.vue';
import { useMetricInfoText } from './MetricInfo.i18n';
import { sentencesOf } from '../lib/readableText';

const props = defineProps<{ label: string; text: string }>();
const t = useMetricInfoText();
const titleId = `info-note-${useId()}`;
const open = ref(false);
const button = ref<HTMLElement | null>(null);
const about = computed(() => t.value.about(props.label));
</script>

<template>
  <button ref="button" type="button" class="info-note" :title="about" :aria-label="about" aria-haspopup="dialog" :aria-expanded="open" @click="open = true"><Icon name="help" :size="15" /></button>
  <GlassPopover v-if="open" :anchor="button" :labelledby="titleId" :width="360" @close="open = false">
    <h2 :id="titleId" data-pop-item>{{ label }}</h2>
    <p v-for="(line, index) in text.split('\n').flatMap(sentencesOf)" :key="index" data-pop-item>{{ line }}</p>
  </GlassPopover>
</template>

<style scoped>
.info-note { display: inline-grid; place-items: center; width: 30px; height: 30px; margin-inline-start: 6px; border: 0; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); vertical-align: middle; cursor: pointer; transition: background-color var(--dur-base) ease, color var(--dur-base) ease, transform 160ms ease; }
.info-note:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); color: var(--ink); }
.info-note:active { transform: scale(.92); }
.info-note:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
h2 { margin: 2px 0 10px; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; line-height: 1.3; user-select: none; }
p { margin: 0 0 6px; color: var(--muted); font-size: var(--fs-sm); line-height: 1.62; user-select: none; }
</style>

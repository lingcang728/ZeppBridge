<script setup lang="ts">
/* 概览「长期」栏的身体状态：准备度、压力、血氧各一格，都是近 7 天里有记录的那几天的平均。
 * 没有记录的写「—」；只连官方授权、整张都给不了时，点了去连接高级数据。 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import GlyphTile from '../GlyphTile.vue';
import { formatMetric } from '../../lib/format';
import { defineMessages, useMessages } from '../../i18n';

export type BodyWeekFigure = { key: string; label: string; unit?: string; values: number[]; color: string };
defineProps<{ to: string; title: string; figures: BodyWeekFigure[]; /** 代替「近 7 天均值」的一句话（还没同步、要连高级数据）。 */ caption?: string | null }>();
const messages = defineMessages(
  { span: '近 7 天均值' },
  { span: '7-day average' },
  { span: 'Media de 7 días' },
  'components/overview/BodyWeekCard',
);
const t = useMessages(messages);
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const text = computed(() => (figure: BodyWeekFigure) => (figure.values.length ? formatMetric(mean(figure.values)) : '—'));
</script>

<template>
  <RouterLink class="body-week tone-card" data-morph-card :to="to">
    <span class="bw-head">
      <GlyphTile name="recovery" :size="34" /><strong>{{ title }}</strong>
      <small>{{ caption ?? t.span }}</small><GlyphTile class="bw-go" name="chevron-right" :size="16" />
    </span>
    <span class="bw-figures">
      <span v-for="figure in figures" :key="figure.key" class="bw-figure" :style="{ '--dot': figure.color }">
        <small><i aria-hidden="true"></i>{{ figure.label }}</small>
        <b>{{ text(figure) }}<em v-if="figure.unit && figure.values.length">{{ figure.unit }}</em></b>
      </span>
    </span>
  </RouterLink>
</template>

<style scoped>
.body-week { container: body-week / inline-size; --tone: var(--sleep-rem); display: grid; grid-template-rows: auto 1fr; gap: 16px; padding: 16px 18px 18px; color: inherit; text-decoration: none; transition: translate var(--dur-base) var(--ease-out); }
.body-week:hover { translate: 0 -2px; }
.body-week:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.bw-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
.bw-head strong { flex: 1 1 auto; min-width: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.bw-head small { color: var(--muted); font-size: var(--fs-sm); }
.bw-go { opacity: .7; }
/* 列宽跟着名字走：长词（西语的 Recuperación）占宽一点，不在词中间断开。 */
.bw-figures { display: flex; align-self: center; margin: 0 -6px; }
.bw-figure { display: grid; align-content: space-between; justify-items: center; gap: 6px; flex: 1 1 auto; padding: 0 6px; text-align: center; }
.bw-figure + .bw-figure { border-left: 1px solid var(--mat-line); }
.bw-figure small { color: var(--muted); font-size: var(--fs-sm); }
@container body-week (max-width: 330px) { .bw-figure small { font-size: var(--fs-xs); } .bw-figure i { width: 6px; height: 6px; margin-right: 4px; } }
.bw-figure i { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: var(--dot); vertical-align: 1px; }
.bw-figure b { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: 28px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.1; }
.bw-figure em { margin-left: 2px; color: var(--muted); font-size: var(--fs-sm); font-style: normal; font-weight: 500; }
</style>

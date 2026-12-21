<script setup lang="ts">
/**
 * 确定性洞察卡片。
 *
 * 每一句话都指得回库里的一行：数值来自这条记录，比较来自明确列出的那几次
 * 历史记录，样本不够就说不够。这里不调用任何 AI，也不做健康建议——AI 是加分，
 * 不是前提。
 */
import { computed } from 'vue';
import Icon from './Icon.vue';
import ComparisonBars from './ComparisonBars.vue';
import type { InsightFact, WorkoutInsight } from '../types';
import { useMessages } from '../i18n';
import {
  distanceUnitLabel,
  paceSecondsPerBigUnit,
  paceUnitLabel,
  toBigDistance,
} from '../lib/units';
import { insightCardMessages as messages } from './InsightCard.i18n';
import { useCompareText } from './workout/compare.i18n';
import { changeArrow, changeTone } from '../lib/changeTone';
import { intlLocale } from '../i18n';

const t = useMessages(messages);
const ct = useCompareText();

/* 不支持的原因按后端发来的码渲染。后端那份中文是给 CLI / MCP 的，
   它们的输出不跟界面语言走；界面不认识这个码时才回退到它。 */
const unsupportedText = computed(() => {
  const insight = props.insight;
  if (!insight) return '';
  if (insight.unsupported_code === 'unsupported_workout_type') return t.value.unsupportedWorkoutType;
  return insight.unsupported_reason ?? '';
});

const metricLabel = (factId: string, fallback: string): string =>
  (t.value.metric as Record<string, string | undefined>)[factId] ?? fallback;
const confidenceLabel = (confidence: string): string =>
  (t.value.confidence as Record<string, string | undefined>)[confidence] ?? confidence;

const props = defineProps<{
  insight: WorkoutInsight | null;
  loading?: boolean;
  error?: string | null;
}>();
const emit = defineEmits<{ compare: [workoutId: string, origin?: HTMLElement | null] }>();
const latestPeer = computed(() => props.insight?.baseline_included?.[0] ?? null);
const latestPeerDate = computed(() => {
  const iso = latestPeer.value?.start_time;
  if (!iso) return '';
  return new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));
});
const onComparePeer = (event: MouseEvent) => {
  if (latestPeer.value) emit('compare', latestPeer.value.workout_id, event.currentTarget as HTMLElement | null);
};
/* 这里以前还有一枚「问 AI」和「带上前 7 天睡眠和恢复」开关，就地出 .md；和页头那枚各管一半，
   用户分不清（2026-10-28）。现在只留页头那一枚，三个问题都带上这次运动和前后几天的数据。 */

/* 好 / 坏 / 只是变化：和周报同一套规则（lib/changeTone.ts）。距离、时长、训练负荷
   多了不等于更好，只给方向箭头。 */

const formatValue = (fact: InsightFact): string => {
  if (fact.value === null) return t.value.notProvided;
  if (fact.metric === 'pace') {
    const total = Math.round(paceSecondsPerBigUnit(fact.value));
    return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, '0')}"${paceUnitLabel()}`;
  }
  if (fact.metric === 'duration') {
    const total = Math.round(fact.value);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return hours ? t.value.durationHours(hours, minutes) : t.value.durationMinutes(minutes);
  }
  if (fact.metric === 'distance') return `${toBigDistance(fact.value).toFixed(2)} ${distanceUnitLabel()}`;
  return `${Math.round(fact.value)} ${fact.unit}`;
};

const deltaTone = changeTone;

const deltaText = (fact: InsightFact): string => {
  if (!fact.comparison) return '';
  const sign = fact.comparison.delta_percent > 0 ? '+' : '';
  const arrow = changeTone(fact) === 'neutral' ? `${changeArrow(fact)}\u00a0` : '';
  return `${arrow}${sign}${fact.comparison.delta_percent.toFixed(1)}%`;
};

/* 前后半程。没有数字时整块不出现，不再写一段「为什么没有」。 */
const drift = computed(() => props.insight?.heart_rate_drift ?? null);

/** 米/秒 -> 每个显示单位的分秒。0 或非有限值不显示成 0'00"。 */
const paceFromSpeed = (metresPerSecond: number): string => {
  if (!Number.isFinite(metresPerSecond) || metresPerSecond <= 0) return t.value.notProvided;
  const seconds = Math.round(paceSecondsPerBigUnit(1000 / metresPerSecond));
  return `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, '0')}" ${paceUnitLabel()}`;
};

const driftSummary = computed(() => {
  const value = drift.value;
  if (!value) return null;
  const first = value.first_half_metres_per_beat;
  const second = value.second_half_metres_per_beat;
  const total = first + second;
  const firstPct = total > 0 ? Math.min(72, Math.max(28, (first / total) * 100)) : 50;
  const pct = first > 0 ? ((second - first) / first) * 100 : null;
  const delta = pct != null && Number.isFinite(pct) ? `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%` : null;
  return {
    firstPct,
    delta,
    first: {
      label: t.value.driftFirst,
      perBeat: t.value.driftPerBeat(first.toFixed(2)),
      detail: t.value.driftHrSpeed(Math.round(value.first_half_avg_hr), paceFromSpeed(value.first_half_avg_speed_mps)),
    },
    second: {
      label: t.value.driftSecond,
      perBeat: t.value.driftPerBeat(second.toFixed(2)),
      detail: t.value.driftHrSpeed(Math.round(value.second_half_avg_hr), paceFromSpeed(value.second_half_avg_speed_mps)),
    },
  };
});

const facts = computed(() => props.insight?.facts ?? []);
const comparedFacts = computed(() => facts.value.filter((fact) => fact.comparison));
const hasAnyComparison = computed(() => comparedFacts.value.length > 0);
</script>

<template>
  <section class="insight-card" aria-labelledby="insight-title">
    <header>
      <h2 id="insight-title"><Icon name="activity" :size="15" />{{ t.title }}</h2>
      <button
        v-if="latestPeer && insight?.supported"
        type="button"
        class="compare-peer"
        @click="onComparePeer"
      >{{ ct.compareWithLast(latestPeerDate) }}</button>
    </header>

    <p v-if="loading" class="insight-note">{{ t.reading }}</p>
    <p v-else-if="error" class="insight-error" role="alert">{{ error }}</p>

    <template v-else-if="insight && !insight.supported">
      <p class="insight-note">{{ unsupportedText }}</p>
    </template>

    <template v-else-if="insight">
      <p class="insight-summary">
        <template v-if="hasAnyComparison">
          {{ t.comparedTo(comparedFacts[0].evidence_count) }}
        </template>
        <template v-else>
          {{ t.noComparison }}
        </template>
      </p>

      <div class="fact-grid">
        <div v-for="fact in facts" :key="fact.fact_id" class="fact">
          <span class="fact-label">{{ metricLabel(fact.fact_id, fact.metric) }}</span>
          <strong>{{ formatValue(fact) }}</strong>
          <ComparisonBars v-if="fact.comparison && fact.value !== null" :current="fact.value" :baseline="fact.comparison.baseline_value" :uncertain="fact.confidence === 'low'"
            :current-label="t.currentRun" :baseline-label="t.baselineRun"
            :current-text="formatValue(fact)" :baseline-text="formatValue({ ...fact, value: fact.comparison.baseline_value })" :tone="deltaTone(fact)" />
          <span v-if="fact.comparison" :class="['fact-delta', deltaTone(fact)]">
            {{ deltaText(fact) }}
          </span>
          <span v-else class="fact-delta muted">{{ confidenceLabel(fact.confidence) }}</span>
        </div>
      </div>

      <section v-if="driftSummary" class="drift" :aria-label="t.driftTitle">
        <div class="drift-bar">
          <div class="drift-side">
            <span class="fact-label">{{ driftSummary.first.label }}</span>
            <strong>{{ driftSummary.first.perBeat }}</strong>
            <span class="fact-delta muted">{{ driftSummary.first.detail }}</span>
          </div>
          <div class="drift-bridge" aria-hidden="true">
            <span class="drift-title">{{ t.driftTitle }}</span>
            <div class="drift-track">
              <i class="half-a" :style="{ width: `${driftSummary.firstPct}%` }"></i>
              <i class="half-b" :style="{ width: `${100 - driftSummary.firstPct}%` }"></i>
            </div>
            <span v-if="driftSummary.delta" class="drift-delta">{{ driftSummary.delta }}</span>
          </div>
          <div class="drift-side is-end">
            <span class="fact-label">{{ driftSummary.second.label }}</span>
            <strong>{{ driftSummary.second.perBeat }}</strong>
            <span class="fact-delta muted">{{ driftSummary.second.detail }}</span>
          </div>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.insight-card {
  display: grid;
  gap: 10px;
  padding: 15px 18px;
  border-radius: var(--radius-lg);
  background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow);
  container-type: inline-size;
}
.insight-card header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 12px; }
.insight-card h2 { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 600; }
.compare-peer {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 11px;
  border: 1px solid color-mix(in srgb, var(--pace) 32%, var(--mat-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--pace) 10%, transparent);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.compare-peer:hover {
  background: color-mix(in srgb, var(--pace) 18%, transparent);
  border-color: color-mix(in srgb, var(--pace) 52%, var(--mat-line));
}
.compare-peer:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.insight-summary { margin: 0; color: var(--ink); font-size: var(--fs-md); line-height: 1.7; }
.delta { margin-right: 10px; font-weight: 600; }
.delta.good, .fact-delta.good { color: var(--accent); }
.delta.bad, .fact-delta.bad { color: var(--danger); }
.delta.flat, .fact-delta.flat, .fact-delta.neutral { color: var(--muted); }

/* 好/坏不能只靠绿/红：红绿色觉障碍下这两个状态完全一样。
   统一加一个前置符号，颜色只作为强化。 */
.delta.good::before, .fact-delta.good::before { content: '✓\a0'; font-weight: 700; }
.delta.bad::before, .fact-delta.bad::before { content: '!\a0'; font-weight: 700; }
.delta.flat::before, .fact-delta.flat::before { content: '=\a0'; font-weight: 700; }

.fact-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: 10px; }
.fact { display: grid; align-content: start; min-width: 0; gap: 6px; padding: 10px 12px; border-radius: 12px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.fact-label { color: var(--muted); font-size: var(--fs-xs); }
.fact strong { color: var(--ink); font-size: var(--fs-2xl); font-weight: 600; }
.fact-delta { font-size: var(--fs-xs); }
.fact-delta.muted { color: var(--muted); }

details summary { color: var(--subtle); font-size: var(--fs-sm); cursor: pointer; }
.baseline-list { display: grid; gap: 2px; margin: 6px 0; padding-left: 18px; }
.baseline-list a { color: var(--accent); font-size: var(--fs-xs); }

.insight-note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
.insight-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
.drift { margin-top: 2px; }
.drift-bar {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(110px, 1fr) minmax(0, auto);
  align-items: center;
  gap: 12px 24px;
  padding: 12px 16px;
  border-radius: 13px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
  font-variant-numeric: tabular-nums;
}
.drift-side { display: grid; gap: 2px; min-width: 0; }
.drift-side strong { color: var(--ink); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xl); font-weight: 650; line-height: 1.2; }
.drift-side.is-end { text-align: right; }
.drift-bridge { display: grid; justify-items: center; gap: 6px; min-width: 0; }
.drift-title { color: var(--subtle); font-size: var(--fs-xs); font-weight: 600; }
.drift-track { display: flex; gap: 3px; width: 100%; max-width: 240px; height: 6px; overflow: hidden; border-radius: 999px; }
.drift-track .half-a { background: var(--pace); border-radius: 999px 2px 2px 999px; opacity: .88; }
.drift-track .half-b { background: var(--pace); border-radius: 2px 999px 999px 2px; opacity: .38; }
.drift-delta { color: var(--muted); font-family: 'Inter', var(--font-sans); font-size: var(--fs-xs); font-weight: 600; }
@container (max-width: 520px) {
  .drift-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
  .drift-bridge { grid-column: 1 / -1; order: -1; }
}
.insight-note.subtle { color: var(--subtle); }
</style>

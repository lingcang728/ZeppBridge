<script setup lang="ts">
/**
 * 跑后打分的轻卡（批次 7）：「昨天的「间歇跑」感觉怎么样？」
 *
 * 左边一只旋钮（EffortKnob），从太轻松转到太难，停在哪档就记哪档；右边是计划、实际和达成率。打完分底下那一行换成：
 * 疲劳 / 伤痛 / 天气标签、改计划、太难时「下次同类减 10%」、好。
 *
 * 不纠缠：同时最多一张、48 小时后后端不再给、「这周别问」到下周一、关掉的那条不再问；不记连续
 * 打卡、不显示漏了几次。没有就整张不画。
 */
import { computed, onActivated, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import EffortKnob from './EffortKnob.vue';
import { useWorkoutFeedback } from '../../composables/useWorkoutFeedback';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { armPageMorph } from '../../composables/usePageMorph';
import { formatDistance, formatDuration } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { FeedbackRating, FeedbackTag } from '../../types/feedback';
import { useFeedbackText } from './feedback.i18n';
import { feedbackAsk } from './feedbackAsk';

const t = useFeedbackText();
const router = useRouter();
const feedback = useWorkoutFeedback();
const { prompt, rating, tags, adjusted } = feedback;
const notice = ref<string | null>(null);
const cardEl = ref<HTMLElement | null>(null);

onMounted(() => { void feedback.load(); });
onActivated(() => { feedback.resume(); });
useRevisionReload(() => { void feedback.load(); });

const ask = computed(() => (prompt.value ? feedbackAsk(prompt.value, t.value) : ''));

const amount = (seconds: number | null, meters: number | null, basis: 'duration' | 'distance' | null): string => {
  if (basis === 'distance' && meters !== null) return formatDistance(meters);
  if (seconds !== null) return formatDuration(seconds / 60);
  return meters !== null ? formatDistance(meters) : '—';
};

const sides = computed(() => {
  const p = prompt.value;
  if (!p) return null;
  const basis = p.completion_basis;
  return {
    planned: {
      amount: amount(p.planned.seconds, p.planned.meters, basis),
      hr: p.planned.hr_low !== null && p.planned.hr_high !== null ? { full: t.value.hrRange(p.planned.hr_low, p.planned.hr_high), short: `${p.planned.hr_low}–${p.planned.hr_high}` } : null,
    },
    actual: {
      amount: amount(p.actual.seconds, p.actual.meters, basis),
      hr: p.actual.avg_hr !== null ? { full: t.value.avgHr(p.actual.avg_hr), short: String(p.actual.avg_hr) } : null,
    },
    percent: p.completion === null ? null : Math.round(p.completion * 100),
  };
});

const levels = computed(() => [t.value.level1, t.value.level2, t.value.level3, t.value.level4, t.value.level5]);
/** 太轻松 → 太难：绿、黄绿、麦黄、橙、红。 */
const EFFORT = [[92, 184, 140], [156, 190, 96], [226, 188, 88], [232, 146, 84], [226, 100, 90]] as const;
const tagItems = computed<{ value: FeedbackTag; label: string }[]>(() => [
  { value: 'fatigue', label: t.value.tagFatigue },
  { value: 'pain', label: t.value.tagPain },
  { value: 'weather', label: t.value.tagWeather },
]);

const rate = (value: number) => { notice.value = null; feedback.rate(value as FeedbackRating); };

const lighten = async () => {
  const result = await feedback.lighten(t.value.lighterNote);
  if (result === 'drafted') {
    armPageMorph(cardEl.value, '/ai/plan');
    void router.push('/ai/plan');
    return;
  }
  notice.value = result === 'busy' ? null : t.value.noNext;
};
/** 太难、还没调过：给「下次减一点」；其余都是去改计划。 */
const lighter = computed(() => rating.value === 5 && !adjusted.value);
</script>

<template>
  <section v-if="prompt && sides" ref="cardEl" class="feedback-card" role="group" :aria-label="t.aria" :style="{ '--fb-tone': metricColor('training_load') }">
    <EffortKnob class="fb-knob" :model-value="rating === null ? null : rating - 1" :names="levels" :label="ask" :tones="EFFORT" @update:model-value="(at) => rate(at + 1)" />
    <div class="fb-body">
    <header class="fb-head">
      <strong class="fb-ask">{{ ask }}</strong>
      <button type="button" :class="['pill-button quiet fb-snooze', { off: rating !== null }]" :inert="rating !== null || undefined" @click="feedback.snooze()">{{ t.snooze }}</button>
      <button type="button" class="fb-close" :aria-label="rating === null ? t.dismiss : t.done" :title="rating === null ? t.dismiss : t.done" @click="rating === null ? feedback.dismiss() : feedback.close()"><Icon name="x" :size="15" /></button>
    </header>

    <!-- 打分前是计划和实际，打完分换成原因和下一步。两份叠在同一格里，换过去不改高度。 -->
    <div class="fb-foot">
    <div :class="['fb-compare', { off: rating !== null }]" :inert="rating !== null || undefined">
      <div class="fb-side">
        <small>{{ t.planned }}</small>
        <b>{{ sides.planned.amount }}</b>
        <span v-if="sides.planned.hr" role="img" :aria-label="sides.planned.hr.full" :title="sides.planned.hr.full"><i class="fb-dot" aria-hidden="true"></i>{{ sides.planned.hr.short }}</span>
      </div>
      <div v-if="sides.percent !== null" class="fb-meter" :aria-label="t.completion(sides.percent)">
        <span class="fb-track"><i :style="{ width: `${Math.min(100, sides.percent)}%` }"></i></span>
        <em>{{ sides.percent }}%</em>
      </div>
      <div v-else class="fb-meter is-empty" aria-hidden="true"></div>
      <div class="fb-side is-actual">
        <small>{{ t.actual }}</small>
        <b>{{ sides.actual.amount }}</b>
        <span v-if="sides.actual.hr" role="img" :aria-label="sides.actual.hr.full" :title="sides.actual.hr.full"><i class="fb-dot" aria-hidden="true"></i>{{ sides.actual.hr.short }}</span>
      </div>
    </div>
    <div :class="['fb-after', { on: rating !== null }]" :inert="rating === null || undefined">
      <span class="sr-only" role="status">{{ rating === null ? '' : t.saved }}</span>
      <button
        v-for="tag in tagItems" :key="tag.value" type="button"
        :class="['fb-tag', { 'is-on': tags.includes(tag.value) }]" :aria-pressed="tags.includes(tag.value)"
        @click="feedback.toggleTag(tag.value)"
      >{{ tag.label }}</button>
      <span v-if="notice" class="fb-notice">{{ notice }}</span>
      <!-- 两个去处叠在同一格：打到哪一档都先把位置留好，卡片不会忽然长高。 -->
      <span class="fb-next">
        <button type="button" :class="['pill-button', { off: !lighter }]" :inert="!lighter || undefined" @click="lighten">{{ t.lighter }}</button>
        <RouterLink :class="['pill-button quiet', { off: lighter }]" :inert="lighter || undefined" to="/ai/plan">{{ t.editPlan }}</RouterLink>
      </span>
    </div>
    </div>
    </div>
  </section>
</template>

<style scoped>
/* 一块中性的小板（和「换成轻松跑」那一行同一种）：不铺底色、不抬卡板，概览的主角仍是下面的卡。
   */
.feedback-card { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px 18px; padding: 14px 16px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--ink) 4%, transparent); box-shadow: inset 0 0 0 1px var(--mat-line); }
/* 「这周别问」在有些语言里很长：问句至少留 11 个字宽，放不下就让按钮换到下一行，关闭一直在右上角。 */
.fb-head { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; padding-right: 38px; }
.fb-ask { flex: 1 1 11em; align-self: center; min-width: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; overflow-wrap: anywhere; text-wrap: balance; }
.fb-close { position: absolute; top: min(50% - 14px, 11px); right: 0; display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: var(--subtle); cursor: pointer; }
.fb-close:hover { background: var(--glass-press); color: var(--ink); }

.fb-compare { display: grid; grid-template-columns: minmax(0, 1fr) minmax(90px, 1.2fr) minmax(0, 1fr); align-items: center; gap: 12px; }
.fb-side { display: grid; gap: 2px; min-width: 0; }
.fb-side.is-actual { justify-items: end; text-align: right; }
.fb-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--heart); }
.fb-side small { color: var(--subtle); font-size: var(--fs-xs); }
.fb-side b { color: var(--ink); font-size: var(--fs-lg); font-weight: 600; font-variant-numeric: tabular-nums; }
.fb-side span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.fb-meter { display: grid; justify-items: center; gap: 5px; }
.fb-track { position: relative; overflow: hidden; width: 100%; height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); }
.fb-track i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--fb-tone); }
.fb-meter em { color: var(--muted); font-size: var(--fs-xs); font-style: normal; font-variant-numeric: tabular-nums; }

/* 右边这一栏和旋钮同高：问题和「这周别问」在上，下面打分前后换内容。 */
.fb-body { display: grid; grid-template-rows: auto minmax(0, 1fr); align-self: stretch; min-width: 0; }
.fb-foot { display: grid; align-items: center; margin-top: 8px; }
.fb-foot > * { grid-area: 1 / 1; transition: opacity 240ms ease; }
.fb-snooze { flex: none; transition: opacity 240ms ease; }
.fb-snooze.off, .fb-compare.off, .fb-after:not(.on) { opacity: 0; }
.fb-after { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.fb-next { display: grid; justify-items: end; margin-left: auto; }
.fb-next > * { grid-area: 1 / 1; transition: opacity 240ms ease; }
.fb-next > .off { opacity: 0; }
.fb-tag { padding: 4px 10px; border: 0; border-radius: 999px; background: transparent; box-shadow: inset 0 0 0 1px var(--mat-line); color: var(--muted); font: inherit; font-size: var(--fs-sm); cursor: pointer; }
.fb-tag.is-on { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--fb-tone) 60%, transparent); background: color-mix(in srgb, var(--fb-tone) 14%, transparent); color: var(--ink); }
.fb-notice { color: var(--subtle); font-size: var(--fs-xs); }
@media (prefers-reduced-motion: reduce) { .fb-foot > *, .fb-next > * { transition: none; } }
@container (max-width: 560px) {
  .fb-compare { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .fb-meter { grid-column: 1 / -1; grid-row: 2; }
}
</style>

<script setup lang="ts">
/* 从实际年龄走到估算年龄：每一项一段，颜色和下面六张卡的圆点一样。让年龄变小的往左排，变大的往右排。
   底下那条细线是估算范围，线上的圆点停在加起来的那个数上。`revealed` 变 true 时一段接一段长出来。 */
import { computed } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import { ageDomain } from './ageScale';
import { ageText, shownAges, shownYears, signedYears } from './ageNumbers';
import { factorTone } from './factors';
import { assembleOrder, SEGMENT_GAP_MS } from './assemble';
import { useBodyAgeText } from './bodyAge.i18n';

const props = withDefaults(defineProps<{ report: BodyAgeReport; revealed?: boolean; compact?: boolean; /** 正指着哪一项：那一段留着，别的退后。 */ linked?: AgeFactor | null }>(), { revealed: true, compact: false, linked: null });
const emit = defineEmits<{ link: [factor: AgeFactor | null] }>();
const t = useBodyAgeText();
const plot = computed(() => {
  const ages = shownAges(props.report);
  if (!ages) return null;
  const all = shownYears(props.report);
  const years = assembleOrder(all).map((factor) => [factor, all.get(factor)!] as const).filter(([, value]) => value !== 0);
  const ends = { left: ages.actual, right: ages.actual };
  const spans = years.map(([factor, value]) => {
    const from = value < 0 ? ends.left : ends.right;
    if (value < 0) ends.left += value; else ends.right += value;
    return { factor, value, from: Math.min(from, from + value) };
  });
  const { range } = props.report;
  const { low, high, ticks } = ageDomain([ends.left, ends.right, ages.estimated, ...(range ?? [])]);
  const at = (age: number) => `${((age - low) / (high - low) * 100).toFixed(2)}%`;
  const wide = (span: number) => `${(span / (high - low) * 100).toFixed(2)}%`;
  return {
    ages, actual: at(ages.actual), estimated: at(ages.estimated),
    /** 标签靠近两头时换一边对齐，不伸出卡片。 */
    side: (ages.actual - low) / (high - low) > 0.82 ? 'is-end' : (ages.actual - low) / (high - low) < 0.18 ? 'is-start' : '',
    spans: spans.map((span, index) => ({ ...span, left: at(span.from), width: wide(Math.abs(span.value)), delay: `${index * SEGMENT_GAP_MS}ms`, middle: at(span.from + Math.abs(span.value) / 2) })),
    arrive: `${spans.length * SEGMENT_GAP_MS}ms`,
    range: range && { left: at(range[0]), width: wide(range[1] - range[0]) },
    ticks: ticks.map((age) => ({ age, at: at(age) })),
  };
});
const named = computed(() => (props.revealed ? plot.value?.spans.find((span) => span.factor === props.linked) ?? null : null));
</script>

<template>
  <div v-if="plot" :class="['age-ruler', { 'is-on': revealed, 'is-compact': compact, 'has-link': named }]" aria-hidden="true">
    <span :class="['actual', plot.side]" :style="{ left: plot.actual }">{{ t.actualAge(ageText(plot.ages.actual)) }}</span>
    <span v-if="named" class="actual name" :style="{ left: named.middle }">{{ t.factors[named.factor] }} {{ t.years(signedYears(named.value)) }}</span>
    <div class="track">
      <i v-for="span in plot.spans" :key="span.factor" :class="['span', { 'is-older': span.value > 0, 'is-linked': span.factor === linked }]"
        :style="{ '--tone': factorTone(span.factor), left: span.left, width: span.width, '--wait': revealed ? span.delay : '0ms' }" @pointerenter="emit('link', span.factor)" @pointerleave="emit('link', null)" />
      <i class="stem" :style="{ left: plot.actual }" />
    </div>
    <div class="range"><i v-if="plot.range" :style="plot.range" /><b :style="{ left: plot.estimated, '--wait': revealed ? plot.arrive : '0ms' }" /></div>
    <div class="ticks tabular-nums"><span v-for="tick in plot.ticks" :key="tick.age" :style="{ left: tick.at }">{{ tick.age }}</span></div>
  </div>
</template>

<style scoped>
.age-ruler { position: relative; min-width: 0; padding: 0 10px; }
.actual { position: relative; display: block; width: max-content; margin-bottom: 9px; color: var(--ink); font-size: var(--fs-xs); font-weight: 600; transform: translateX(-50%); }
.actual.name { position: absolute; top: 0; z-index: 1; }
.has-link .actual:not(.name) { visibility: hidden; }
.actual.is-end { transform: translateX(-100%) translateX(8px); }
.actual.is-start { transform: translateX(-8px); }
.track { position: relative; height: 22px; }
.track::before { content: ''; position: absolute; inset: 0 -10px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 7%, transparent); }
.span { position: absolute; top: 0; bottom: 0; transform-origin: 100% 50%; transform: scaleX(0); transition: transform 260ms var(--ease-out) var(--wait); }
.span::before { content: ''; position: absolute; inset: 0 1px; border-radius: 5px; background: var(--tone); transition: opacity 180ms ease, scale 220ms var(--ease-out); }
.has-link .span:not(.is-linked)::before { opacity: .26; }
.has-link .span.is-linked::before { scale: 1 1.28; }
.span.is-older { transform-origin: 0 50%; }
.age-ruler.is-on .span { transform: none; }
.stem { position: absolute; top: -7px; bottom: 0; width: 2px; border-radius: 1px; background: var(--ink); translate: -50% 0; }
.range { position: relative; height: 4px; margin-top: 11px; }
.range i { position: absolute; top: 0; bottom: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 38%, transparent); opacity: 0; transition: opacity 300ms ease; }
.range b { position: absolute; top: 50%; width: 14px; height: 14px; border: 2px solid var(--mat-card-solid); border-radius: 50%; background: var(--ink); translate: -50% -50%; opacity: 0; transition: opacity 260ms ease var(--wait); }
.age-ruler.is-on .range i, .age-ruler.is-on .range b { opacity: 1; }
.ticks { position: relative; height: 1.4em; margin-top: 10px; color: var(--muted); font-size: var(--fs-2xs); }
.ticks span { position: absolute; transform: translateX(-50%); }
.is-compact .track { height: 16px; }
@media (prefers-reduced-motion: reduce) { .span, .span::before, .range i, .range b { transition: none; } }
</style>

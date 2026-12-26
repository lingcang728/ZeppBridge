<script setup lang="ts">
/* 从实际年龄走到估算年龄：每一项一段，颜色和下面六张卡的圆点一样。让年龄变小的往左排，变大的往右排，
   条上的圆点停在加起来的那个数上。`revealed` 变 true 时一段接一段长出来。
   整页那一版的每一段都能指、能点、能用键盘走到；概览小卡（`compact`）只看不动。 */
import { computed, ref, watch } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import { ageDomain } from './ageScale';
import { ageText, shownAges, shownYears, plainYears } from './ageNumbers';
import { factorTone } from './factors';
import { assembleOrder, SEGMENT_GAP_MS } from './assemble';
import { useBodyAgeText } from './bodyAge.i18n';

const props = withDefaults(defineProps<{ report: BodyAgeReport; revealed?: boolean; compact?: boolean; /** 正亮着哪一项：那一段留着，别的退后。 */ linked?: AgeFactor | null; /** 点中、移开也还亮着的那一项。 */ pinned?: AgeFactor | null }>(), { revealed: true, compact: false, linked: null, pinned: null });
const emit = defineEmits<{ link: [factor: AgeFactor | null]; pin: [factor: AgeFactor] }>();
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
  const { low, high, ticks } = ageDomain([ends.left, ends.right, ages.estimated]);
  const at = (age: number) => `${((age - low) / (high - low) * 100).toFixed(2)}%`;
  const wide = (span: number) => `${(span / (high - low) * 100).toFixed(2)}%`;
  return {
    ages, actual: at(ages.actual), estimated: at(ages.estimated),
    /** 标签靠近两头时换一边对齐，不伸出卡片。 */
    side: (ages.actual - low) / (high - low) > 0.82 ? 'is-end' : (ages.actual - low) / (high - low) < 0.18 ? 'is-start' : '',
    spans: spans.map((span, index) => ({ ...span, left: at(span.from), width: wide(Math.abs(span.value)), delay: `${index * SEGMENT_GAP_MS}ms`, middle: at(span.from + Math.abs(span.value) / 2) })),
    arrive: `${spans.length * SEGMENT_GAP_MS}ms`,
    ticks: ticks.map((age) => ({ age, at: at(age) })),
  };
});
const named = computed(() => (props.revealed ? plot.value?.spans.find((span) => span.factor === props.linked) ?? null : null));
/** 名字淡出的时候还写着刚才那一项，不先变空。 */
const last = ref(named.value);
watch(named, (next) => { if (next) last.value = next; });
</script>

<template>
  <div v-if="plot" :class="['age-ruler', { 'is-on': revealed, 'is-compact': compact, 'has-link': named }]" :aria-hidden="compact || undefined">
    <div class="names" aria-hidden="true">
      <span :class="['actual', plot.side]" :style="{ left: plot.actual }">{{ t.actualAge(ageText(plot.ages.actual)) }}</span>
      <span v-if="last" class="rail" :style="{ transform: `translateX(${last.middle})` }"><b>{{ t.factors[last.factor] }} {{ t.years(plainYears(last.value)) }}</b></span>
    </div>
    <div class="track">
      <component :is="compact ? 'i' : 'button'" v-for="span in plot.spans" :key="span.factor" :type="compact ? undefined : 'button'" :class="['span', { 'is-older': span.value > 0, 'is-linked': span.factor === linked }]"
        :style="{ '--tone': factorTone(span.factor), left: span.left, width: span.width, '--wait': revealed ? span.delay : '0ms' }"
        :aria-label="compact ? undefined : `${t.factors[span.factor]} ${span.value > 0 ? t.axisOlder : t.axisYounger} ${t.years(plainYears(span.value))}`" :aria-pressed="compact ? undefined : pinned === span.factor"
        @pointerenter="emit('link', span.factor)" @pointerleave="emit('link', null)" @focus="emit('link', span.factor)" @blur="emit('link', null)" @click="emit('pin', span.factor)" />
      <i class="stem" :style="{ left: plot.actual }" />
      <i class="stop" :style="{ left: plot.estimated, '--wait': revealed ? plot.arrive : '0ms' }" />
    </div>
    <div class="ticks tabular-nums" aria-hidden="true"><span v-for="tick in plot.ticks" :key="tick.age" :style="{ left: tick.at }">{{ tick.age }}</span></div>
  </div>
</template>

<style scoped>
.age-ruler { position: relative; min-width: 0; padding: 0 10px; user-select: none; }
.names { position: relative; margin-bottom: 9px; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; line-height: 1.5; }
.is-compact .names { font-size: var(--fs-xs); }
.actual { position: relative; display: block; width: max-content; transform: translateX(-50%); transition: opacity 180ms ease; }
.actual.is-end { transform: translateX(-100%) translateX(8px); }
.actual.is-start { transform: translateX(-8px); }
/* 名字跟着段走：外面这层和条一样宽，挪百分之几就是条上的百分之几。 */
.rail { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity 180ms ease, transform 260ms var(--ease-out); }
.rail b { display: flex; align-items: center; gap: 6px; position: absolute; left: 0; width: max-content; font-weight: 700; transform: translateX(-50%); }
.has-link .rail { opacity: 1; }
.has-link .actual { opacity: 0; }
.track { position: relative; height: 30px; }
.track::before { content: ''; position: absolute; inset: 0 -10px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 7%, transparent); }
.span { position: absolute; top: 0; bottom: 0; padding: 0; border: 0; background: none; transform-origin: 100% 50%; transform: scaleX(0); transition: transform 260ms var(--ease-out) var(--wait); }
button.span { cursor: pointer; }
/* 窄的那几段也要点得到。 */
button.span::after { content: ''; position: absolute; inset: -10px 0; }
.span::before { content: ''; position: absolute; inset: 0 1px; border-radius: 6px; background: var(--tone); transition: opacity 200ms ease; }
.has-link .span:not(.is-linked)::before { opacity: .2; }
.span:focus-visible { border-radius: 7px; outline: 2px solid var(--focus); outline-offset: 2px; }
.span.is-older { transform-origin: 0 50%; }
.age-ruler.is-on .span { transform: none; }
.stem { position: absolute; top: -7px; bottom: 0; width: 2px; border-radius: 1px; background: var(--ink); translate: -50% 0; pointer-events: none; }
.stop { position: absolute; top: 50%; width: 16px; height: 16px; border: 3px solid var(--mat-card-solid); border-radius: 50%; background: var(--ink); translate: -50% -50%; opacity: 0; pointer-events: none; transition: opacity 260ms ease var(--wait); }
.age-ruler.is-on .stop { opacity: 1; }
.ticks { position: relative; height: 1.4em; margin-top: 10px; color: var(--muted); font-size: var(--fs-2xs); }
.ticks span { position: absolute; transform: translateX(-50%); }
.is-compact .track { height: 18px; }
.is-compact .stop { width: 14px; height: 14px; border-width: 2px; }
@media (prefers-reduced-motion: reduce) { .span, .span::before, .stop, .rail, .actual { transition: none; } }
</style>

<script setup lang="ts">
/**
 * 睡前做了什么：一片小物件，没选是灰的，点一下变回彩色、带勾，再点一下褪回去。每一枚始终待在原地、一直是同样大小。
 * 选中的那几枚名字下面带着它和睡眠评分的差（有它的晚上减去没它的晚上），两边晚数不够就没有数字。
 */
import { computed, onMounted, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import RollDigits from '../RollDigits.vue';
import BedtimeIcon from './BedtimeIcon.vue';
import { BEDTIME_TAGS, FREQUENT, TAG_BY_CODE } from './journalCodes';
import { useSleepJournalText } from './sleepJournal.i18n';
import { useSleepJournal } from '../../composables/useSleepJournal';
import { afterMotion } from '../../lib/motion/budget';
import type { BedtimeCode } from '../../types/sleepJournal';

const props = withDefaults(defineProps<{ selected: readonly BedtimeCode[]; disabled?: boolean }>(), { disabled: false });
const emit = defineEmits<{ toggle: [BedtimeCode] }>();
const t = useSleepJournalText();

/** 画面先动，存盘在后：这里自己留一份。 */
const lit = ref(new Set(props.selected));
watch(() => props.selected, (next) => { lit.value = new Set(next); });
const items = [...FREQUENT, ...BEDTIME_TAGS.map((tag) => tag.code).filter((code) => !FREQUENT.includes(code))].map((code) => TAG_BY_CODE.get(code)!);
const { factors, loadFactors } = useSleepJournal();
onMounted(() => { if (!factors.value) afterMotion(() => { void loadFactors(); }); });
/** 标签 → 有它的晚上评分平均差几分。 */
const effects = computed(() => new Map((factors.value?.factors ?? []).flatMap((factor) => {
  const value = factor.score_delta;
  return value ? [[factor.behavior, { text: `${value > 0 ? '+' : '−'}${Math.abs(value)}`, tone: value > 0 ? 'good' : 'bad' }] as const] : [];
})));
const spoken = (code: BedtimeCode) => {
  const effect = lit.value.has(code) ? effects.value.get(code) : undefined;
  return effect ? `${t.value.factorsSub} ${t.value.scoreDelta(effect.text)}` : undefined;
};
const toggle = (code: BedtimeCode) => {
  const next = new Set(lit.value);
  if (!next.delete(code)) next.add(code);
  lit.value = next;
  emit('toggle', code);
};
</script>

<template>
  <div class="bedtime-picker" role="group" :aria-label="t.beforeBed">
    <button v-for="tag in items" :key="tag.code" type="button" :class="['pick', { on: lit.has(tag.code) }]" :style="{ '--tag': tag.color }" :aria-pressed="lit.has(tag.code)" :title="spoken(tag.code)" :disabled="disabled" @click="toggle(tag.code)">
      <span class="disc"><BedtimeIcon :code="tag.code" :size="28" /><i class="tick" aria-hidden="true"><Icon name="check" :size="11" /></i></span><span class="name">{{ t.tag[tag.key] }}</span>
      <b v-if="effects.has(tag.code)" :class="['effect', effects.get(tag.code)!.tone]" :aria-hidden="!lit.has(tag.code)"><RollDigits :value="effects.get(tag.code)!.text" /></b>
    </button>
  </div>
</template>

<style scoped>
.bedtime-picker { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(84px, calc((100% - 10px) / 6)), 1fr)); align-items: start; gap: 24px 2px; min-width: 0; padding-bottom: 14px; user-select: none; }
.pick { position: relative; display: grid; justify-items: center; align-content: start; gap: 5px; min-width: 0; padding: 3px 1px; border: 0; border-radius: 14px; background: none; color: var(--muted); font: 500 var(--fs-xs) / 1.25 var(--font-sans); cursor: pointer; }
.disc { position: relative; display: grid; place-items: center; width: 50px; height: 50px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 6%, transparent); transition: background 240ms ease, scale 200ms ease; }
.disc :deep(.bedtime-icon) { opacity: .8; filter: grayscale(1); transition: filter 240ms ease, opacity 240ms ease; }
.pick:hover .disc { background: color-mix(in srgb, var(--ink) 10%, transparent); }
.pick:active .disc { scale: .93; }
.on .disc, .on:hover .disc { background: color-mix(in srgb, var(--tag) 24%, transparent); }
.on .disc :deep(.bedtime-icon) { opacity: 1; filter: none; }
.tick { position: absolute; top: -3px; right: -4px; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); opacity: 0; scale: .4; transition: opacity 180ms ease, scale 300ms cubic-bezier(.3, 1.5, .5, 1); }
.effect { position: absolute; top: calc(100% - 3px); left: 50%; font-size: var(--fs-sm); font-weight: 700; line-height: 1.2; opacity: 0; translate: -50% -6px; transition: opacity 200ms ease, translate 320ms var(--ease-out); }
.effect.good { color: var(--accent); }
.effect.bad { color: var(--heart); }
.on .tick, .on .effect { opacity: 1; scale: 1; }
.on .effect { translate: -50% 0; }
.name { width: 100%; overflow-wrap: anywhere; text-align: center; hyphens: auto; transition: color 200ms ease; }
.on .name, .pick:hover .name { color: var(--ink); }
.pick:focus-visible { outline: 2px solid var(--focus); outline-offset: -1px; }
.pick:disabled { cursor: default; opacity: .6; }
@media (prefers-reduced-motion: reduce) { .disc, .disc :deep(.bedtime-icon), .tick, .effect, .name { transition: none; } }
:global([data-theme='dark'] .bedtime-picker .pick:not(.on) .bedtime-icon) { filter: grayscale(1) brightness(1.5); }
</style>

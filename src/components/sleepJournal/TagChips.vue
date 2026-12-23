<script setup lang="ts">
/**
 * 睡前标签胶囊：图标 + 名字，点一下勾上 / 取消。
 * `codes` 给了就只摆这几个；`collapsible` 时先摆常见的 8 个，后面一枚「更多 +10」展开其余（勾上的总会摆出来）。
 * `large`（首页打卡）：胶囊放大、按列铺满整行，和上面那排脸一样宽。
 *
 * 更多 / 收起：布局一次到位，下面的内容从原处滑过去、所在的卡从旧高度裁开到新高度（lib/motion/reflow.ts，不逐帧改高度）；
 * 展开时多出来的几枚依次 Q 弹地浮上来，收起时先淡出、留下的勾选胶囊平移到收起后的位置。
 * 展开期间摆放顺序冻结：勾上一枚只变样式、不挪位（以前勾上的少见标签会一下跳到前面去）。
 * 卡外框由最近的 `[data-reflow-host]` 祖先给（没有就裁自己）。
 */
import { computed, ref } from 'vue';
import { BEDTIME_TAGS, FREQUENT, TAG_BY_CODE } from './journalCodes';
import BedtimeIcon from './BedtimeIcon.vue';
import { useSleepJournalText } from './sleepJournal.i18n';
import { reducedMotion, SPRINGS, springCurve } from '../../lib/motion/cards';
import { growInPlace } from '../../lib/motion/reflow';
import { riseIn } from '../../lib/motion/rise';
import type { BedtimeCode } from '../../types/sleepJournal';

const props = withDefaults(defineProps<{ selected: BedtimeCode[]; codes?: BedtimeCode[]; collapsible?: boolean; disabled?: boolean; large?: boolean }>(), {
  codes: undefined, collapsible: false, disabled: false, large: false,
});
const emit = defineEmits<{ toggle: [BedtimeCode] }>();
const t = useSleepJournalText();
const expanded = ref(false);
const root = ref<HTMLElement | null>(null);
let busy = false;

const collapsedCodes = computed(() => {
  const keep = new Set<BedtimeCode>([...FREQUENT, ...props.selected]);
  return BEDTIME_TAGS.filter((tag) => keep.has(tag.code)).sort((a, b) => {
    const ia = FREQUENT.indexOf(a.code);
    const ib = FREQUENT.indexOf(b.code);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
});
/** 展开那一刻定下的顺序：展开期间勾选不改顺序。 */
const frozen = ref<BedtimeCode[] | null>(null);
const expandedOrder = () => {
  // 展开时常见的几枚留在原位，其余接在后面：前面的胶囊不挪，只有新来的浮上来。
  const first = collapsedCodes.value;
  return [...first, ...BEDTIME_TAGS.filter((tag) => !first.includes(tag))];
};
const shown = computed(() => {
  if (props.codes) return props.codes.map((code) => TAG_BY_CODE.get(code)!).filter(Boolean);
  if (!props.collapsible) return expandedOrder();
  if (expanded.value) return frozen.value ? frozen.value.map((code) => TAG_BY_CODE.get(code)!).filter(Boolean) : expandedOrder();
  return collapsedCodes.value;
});
const hidden = computed(() => BEDTIME_TAGS.length - collapsedCodes.value.length);
const extra = (code: BedtimeCode) => props.collapsible && !collapsedCodes.value.some((tag) => tag.code === code);

const chipsOf = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.tag-chip[data-code]')];
const toggleMore = async () => {
  const el = root.value;
  if (busy) return;
  if (!el || reducedMotion()) {
    frozen.value = expanded.value ? null : expandedOrder().map((tag) => tag.code);
    expanded.value = !expanded.value;
    return;
  }
  busy = true;
  const host = el.closest<HTMLElement>('[data-reflow-host]') ?? el;
  try {
    if (expanded.value) {
      // 收起：多出来的（没勾上的）先淡出；留下的胶囊记下位置，换好布局后从原处平移到新位置。
      const leaving = [...el.querySelectorAll<HTMLElement>('.tag-chip.extra:not(.on)')];
      await Promise.all(leaving.map((chip) => chip.animate([{ opacity: 1 }, { opacity: 0, translate: '0 4px', scale: '.96' }],
        { duration: 160, easing: 'ease', fill: 'forwards' }).finished));
      const before = new Map(chipsOf(el).map((chip) => [chip.dataset.code!, chip.getBoundingClientRect()]));
      const moved: Array<{ chip: HTMLElement; dx: number; dy: number }> = [];
      await growInPlace(el, () => { expanded.value = false; frozen.value = null; }, {
        clip: host,
        afterLayout: () => {
          for (const chip of chipsOf(el)) {
            const old = before.get(chip.dataset.code!);
            if (!old) continue;
            const now = chip.getBoundingClientRect();
            const dx = old.left - now.left;
            const dy = old.top - now.top;
            if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) moved.push({ chip, dx, dy });
          }
        },
      });
      const { easing, duration } = springCurve(SPRINGS.settle);
      for (const { chip, dx, dy } of moved) chip.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration, easing });
    } else {
      frozen.value = expandedOrder().map((tag) => tag.code);
      await growInPlace(el, () => { expanded.value = true; }, { clip: host });
      riseIn(el.querySelectorAll('.tag-chip.extra'), { stagger: 22, delay: 30, distance: '12px', scale: 0.94 });
    }
  } finally {
    busy = false;
  }
};
</script>

<template>
  <span ref="root" :class="['tag-chips', { large }]">
    <button
      v-for="tag in shown" :key="tag.code" type="button" :data-code="tag.code" :class="['tag-chip', { on: selected.includes(tag.code), extra: extra(tag.code) }]"
      :style="{ '--chip-tone': tag.color }" :aria-pressed="selected.includes(tag.code)" :disabled="disabled"
      @click="emit('toggle', tag.code)"
    ><BedtimeIcon :code="tag.code" :size="large ? 26 : 22" /><span>{{ t.tag[tag.key] }}</span></button>
    <button v-if="collapsible && (expanded || hidden > 0)" type="button" class="tag-chip more" :aria-expanded="expanded" @click="toggleMore">
      {{ expanded ? t.less : t.more(hidden) }}
    </button>
  </span>
</template>

<style scoped>
.tag-chips { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.tag-chip { display: inline-flex; align-items: center; gap: 7px; max-width: 100%; min-height: 34px; padding: 5px 13px 5px 7px; border: 1.5px solid transparent; border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--muted); font: 600 var(--fs-sm) var(--font-sans); cursor: pointer;
  transition: background var(--dur-fast, 140ms) ease, border-color var(--dur-fast, 140ms) ease, color var(--dur-fast, 140ms) ease; }
.tag-chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag-chip:hover:not(:disabled) { color: var(--ink); }
.tag-chip.on { border-color: var(--chip-tone); background: var(--mat-raised, var(--mat-card)); color: var(--ink); box-shadow: 0 2px 8px rgb(var(--drop) / calc(.08 * var(--drop-k))); }
.tag-chip.more { padding: 5px 13px; color: var(--subtle); }
/* 首页打卡：按列铺满整行（和上面五张脸同宽），胶囊高一号、字大一号。 */
.tag-chips.large { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; padding: 2px; }
.large .tag-chip { justify-content: flex-start; min-height: 46px; padding: 7px 14px 7px 10px; gap: 9px; border-radius: 14px; font-size: var(--fs-md); }
.large .tag-chip > span { line-height: 1.25; text-align: start; white-space: normal; overflow-wrap: anywhere; }
.large .tag-chip.more { justify-content: center; padding: 7px 14px; }
.tag-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.tag-chip:disabled { cursor: default; opacity: .6; }
</style>

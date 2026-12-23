<script setup lang="ts">
/* 手动记一道菜的营养：左边转热量，右边一根可拖的配比条（碳水 / 蛋白质 / 脂肪）。
 * 不会填就点一个常见配比；只填热量也行，没碰过配比就不写克数。热量和克数怎么互相换算在 lib/food/model.ts。 */
import { computed, reactive, ref } from 'vue';
import WheelColumn from '../../WheelColumn.vue';
import { eaten, MACRO_PRESETS, MACROS, macroShares, parseAmount, roundShown, setEnergy, setMacro, setMacroShares, type Dish, type MacroKey, type MacroMix } from '../../../lib/food/model';
import { metricColor } from '../../../lib/metricTone';
import { formatNumber } from '../../../lib/format';
import { keyDone } from '../../../lib/ime';
import { useMealText } from './meal.i18n';

const props = defineProps<{ dish: Dish }>();
const t = useMealText();
type Field = 'intake_calories' | MacroKey;

const shares = computed(() => macroShares(props.dish));
/** 还没有配比时条子画成浅的「均衡」，一拖就从这里开始。 */
const drawn = computed<MacroMix>(() => shares.value ?? MACRO_PRESETS.balanced);
const percents = computed(() => {
  const [carbs, protein] = drawn.value.map((share) => Math.round(share * 100));
  return [carbs!, protein!, 100 - carbs! - protein!];
});
const share = (value: number) => formatNumber(value / 100, { style: 'percent' });
const parts = computed(() => MACROS.map((macro, index) => ({ ...macro, percent: percents.value[index]!, color: metricColor(macro.key), name: t.value.nutrients[macro.key] })));
const presets = computed(() => (Object.keys(MACRO_PRESETS) as (keyof typeof MACRO_PRESETS)[]).map((id) => ({
  id, name: t.value.mix[id], mix: MACRO_PRESETS[id],
  on: shares.value !== null && MACRO_PRESETS[id].every((value, index) => Math.round(value * 100) === percents.value[index]),
})));

/* —— 热量：能转也能打字 —— */
const energy = computed(() => roundShown(eaten(props.dish, 'intake_calories'), 'intake_calories'));
/** 打字填的、按配比算出来的不一定落在整格上：出现过的数都补成一格，滚轮停得住。 */
const wheel = computed(() => {
  const values = new Set([-1, ...Array.from({ length: 100 }, (_, index) => (index + 1) * 20)]);
  if (energy.value !== null) values.add(energy.value);
  return [...values].sort((a, b) => a - b).map((value) => ({ value, label: value < 0 ? '—' : formatNumber(value) }));
});
const turn = (value: number) => setEnergy(props.dish, value < 0 ? null : value);

/** 正在打的字；离开输入框才算数。 */
const typing = reactive<Partial<Record<Field, string>>>({});
const shown = (key: Field) => typing[key] ?? String(roundShown(eaten(props.dish, key), key) ?? '');
const bad = (key: Field) => typing[key] !== undefined && parseAmount(typing[key]!) === undefined;
const commit = (key: Field) => {
  const text = typing[key];
  delete typing[key];
  const value = text === undefined ? undefined : parseAmount(text);
  if (value === undefined || value === roundShown(eaten(props.dish, key), key)) return;
  if (key === 'intake_calories') setEnergy(props.dish, value); else setMacro(props.dish, key, value);
};

/* —— 拖配比：两条分界线各管左右两段 —— */
const bar = ref<HTMLElement | null>(null);
const dragging = ref<number | null>(null);
const moveEdge = (edge: number, at: number) => {
  const [carbs, protein] = percents.value;
  const cut = Math.round(at);
  const first = edge === 0 ? Math.min(carbs! + protein!, Math.max(0, cut)) : carbs!;
  const second = edge === 1 ? Math.min(100, Math.max(carbs!, cut)) : carbs! + protein!;
  setMacroShares(props.dish, [first / 100, (second - first) / 100, (100 - second) / 100]);
};
const pointerAt = (event: PointerEvent) => {
  const box = bar.value!.getBoundingClientRect();
  return (event.clientX - box.left) / box.width * 100;
};
const edges = computed(() => [percents.value[0]!, percents.value[0]! + percents.value[1]!]);
/** 按在条子哪里都行：抓离手指近的那条分界线。 */
const grab = (event: PointerEvent) => {
  if (event.button !== 0) return;
  const at = pointerAt(event);
  dragging.value = Math.abs(at - edges.value[0]!) <= Math.abs(at - edges.value[1]!) ? 0 : 1;
  bar.value!.setPointerCapture(event.pointerId);
  moveEdge(dragging.value, at);
};
const drag = (event: PointerEvent) => { if (dragging.value !== null) moveEdge(dragging.value, pointerAt(event)); };
const nudge = (edge: number, event: KeyboardEvent) => {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  moveEdge(edge, edges.value[edge]! + step);
};
</script>

<template>
  <section class="mix" :aria-label="t.nutrition">
    <div class="energy">
      <label class="value">
        <input :class="['num', { bad: bad('intake_calories') }]" type="text" inputmode="decimal" autocomplete="off" placeholder="—" :value="shown('intake_calories')" :aria-label="t.nutrients.intake_calories" :aria-invalid="bad('intake_calories') || undefined"
          @input="typing.intake_calories = ($event.target as HTMLInputElement).value" @blur="commit('intake_calories')" @keydown.enter="keyDone($event, () => commit('intake_calories'))">
        <span>kcal</span>
      </label>
      <WheelColumn :items="wheel" :model-value="energy ?? -1" :label="t.nutrients.intake_calories" @update:model-value="turn" />
    </div>
    <div class="split">
      <div class="presets" role="group" :aria-label="t.mixLabel">
        <button v-for="item in presets" :key="item.id" type="button" :class="['preset', { on: item.on }]" :aria-pressed="item.on" @click="setMacroShares(dish, item.mix)">
          <span class="mini" aria-hidden="true"><i v-for="(part, index) in parts" :key="part.key" :style="{ flexGrow: item.mix[index], background: part.color }" /></span>
          {{ item.name }}
        </button>
      </div>
      <div ref="bar" :class="['bar', { empty: !shares, dragging: dragging !== null }]" @pointerdown="grab" @pointermove="drag" @pointerup="dragging = null" @pointercancel="dragging = null">
        <span v-for="part in parts" :key="part.key" class="part" :style="{ flexGrow: part.percent, background: part.color }"><b v-if="part.percent >= 12">{{ share(part.percent) }}</b></span>
        <span v-for="(at, edge) in edges" :key="edge" class="edge" :style="{ left: `${at}%` }" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="at"
          :aria-label="`${parts[edge]!.name} / ${parts[edge + 1]!.name}`" :aria-valuetext="parts.map((part) => `${part.name} ${share(part.percent)}`).join(', ')" @keydown="nudge(edge, $event)"><i /></span>
      </div>
      <div class="grams">
        <label v-for="part in parts" :key="part.key">
          <span class="name"><i :style="{ background: part.color }" />{{ part.name }}</span>
          <span class="value"><input :class="['num', { bad: bad(part.key) }]" type="text" inputmode="decimal" autocomplete="off" placeholder="—" :value="shown(part.key)" :aria-invalid="bad(part.key) || undefined"
            @input="typing[part.key] = ($event.target as HTMLInputElement).value" @blur="commit(part.key)" @keydown.enter="keyDone($event, () => commit(part.key))"><span>g</span></span>
        </label>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mix { display: grid; grid-template-columns: 148px minmax(0, 1fr); align-items: center; gap: 24px; padding: 14px 20px 14px 14px; border-radius: var(--radius-md); background: var(--mat-inset); }
.energy { display: grid; gap: 2px; min-width: 0; }
.energy .value { justify-content: center; }
.value { display: flex; align-items: baseline; gap: 5px; min-width: 0; color: var(--muted); font-size: var(--fs-xs); cursor: text; }
.num { min-width: 1.6em; max-width: 100%; padding: 1px 6px; margin-left: -7px; border: 0; border-radius: 8px; background: none; color: var(--ink); font-family: var(--font-num); font-size: 24px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.25; field-sizing: content; transition: background var(--dur-fast) ease; }
.energy .num { font-size: 30px; }
.num:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.num:focus { outline: none; background: color-mix(in srgb, var(--ink) 9%, transparent); }
.num.bad { color: var(--danger); }
.split { display: grid; gap: 16px; min-width: 0; }
.presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.preset { display: grid; gap: 7px; min-width: 0; padding: 10px 12px; border: 0; border-radius: var(--radius-sm); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--muted); font: inherit; font-size: var(--fs-sm); font-weight: 600; text-align: left; cursor: pointer; transition: transform var(--dur-fast) var(--ease-out), color var(--dur-fast) ease; }
.preset:hover, .preset.on { color: var(--ink); }
.preset:active { transform: scale(.97); }
.preset:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.mini { display: flex; gap: 2px; height: 6px; }
.mini i { flex: 1 1 0; border-radius: 99px; opacity: .45; transition: opacity 240ms ease; }
.preset:hover .mini i, .preset.on .mini i { opacity: 1; }
.bar { position: relative; display: flex; height: 44px; cursor: ew-resize; touch-action: none; user-select: none; }
.part { display: grid; flex: 1 1 0; place-items: center; min-width: 0; overflow: hidden; color: var(--bg); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; transition: flex-grow 420ms cubic-bezier(.2, .8, .2, 1), opacity 240ms ease; }
.part:first-child { border-radius: 14px 0 0 14px; }
.part:nth-child(3) { border-radius: 0 14px 14px 0; }
.bar.empty .part { opacity: .28; }
.bar.empty b { visibility: hidden; }
.edge { position: absolute; top: -4px; bottom: -4px; width: 28px; margin-left: -14px; outline: none; transition: left 420ms cubic-bezier(.2, .8, .2, 1); }
.edge i { position: absolute; inset: 0 11px; border-radius: 99px; background: var(--slider-knob, #fff); box-shadow: 0 1px 2px rgba(0, 0, 0, .3), 0 3px 8px rgba(0, 0, 0, .25); transition: transform var(--dur-fast) var(--ease-out); }
.edge:hover i, .dragging .edge i { transform: scaleX(1.3); }
.edge:focus-visible i { outline: 2px solid var(--focus); outline-offset: 2px; }
.dragging .part, .dragging .edge { transition: none; }
.grams { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.grams label { display: grid; gap: 2px; min-width: 0; padding-left: 2px; }
.name { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-xs); }
.name i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
@media (max-width: 640px) { .mix { grid-template-columns: minmax(0, 1fr); padding: 14px; } .energy { justify-self: center; width: 180px; } .preset { padding: 9px 8px; font-size: var(--fs-xs); } }
@media (prefers-reduced-motion: reduce) { .part, .edge, .edge i, .preset { transition: none; } }
</style>

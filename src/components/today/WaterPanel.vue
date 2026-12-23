<script setup lang="ts">
/* 记饮水：点一下就记一杯，瓶子里的水跟着涨；多点了就撤销。咖啡和茶也算喝下去的水。 */
import { computed, ref, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import DrinkList from './daily/DrinkList.vue';
import PanelHead from './daily/PanelHead.vue';
import Stepper from './daily/Stepper.vue';
import UndoButton from './daily/UndoButton.vue';
import WaterBottle from './daily/WaterBottle.vue';
import { useDailyText } from './daily/daily.i18n';
import { useDrinks } from '../../composables/useDrinks';
import { useTween } from '../../composables/useTween';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import { paced } from '../../lib/motion/timing';
import type { Drink } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const { log, error, write, busy, add, remove, undo, canUndo } = useDrinks(() => props.date, () => emit('saved'));

const CUPS = [{ ml: 200, size: 38 }, { ml: 330, size: 46 }, { ml: 500, size: 54 }];
const drinks = computed<Drink[]>(() => (log.value?.drinks ?? []).filter((drink) => drink.date === props.date && drink.volume_ml));
const sum = (list: Drink[]) => list.reduce((total, drink) => total + (drink.volume_ml ?? 0), 0);
const total = computed(() => sum(drinks.value));
const others = computed(() => sum(drinks.value.filter((drink) => drink.kind !== 'water')));
const liters = (ml: number) => formatNumber(ml / 1000, { maximumFractionDigits: 2 });
/** 数字和水面一起走；小数位数固定，走的时候不会一会儿宽一会儿窄。 */
const counting = useTween(() => (log.value ? [total.value] : []), paced(760));

const goal = ref(2000);
watch(log, (value) => { if (value) goal.value = value.water_goal_ml ?? value.water_goal_default_ml; });
let goalTimer = 0;
const setGoal = (value: number) => {
  goal.value = value;
  window.clearTimeout(goalTimer);
  goalTimer = window.setTimeout(() => void write(() => backend.dailySettingsSave(null, value)), 500);
};

const pours = ref(0);
/* 今天记的是现在；补记过去的日子记在正午。 */
const pour = async (ml: number) => {
  const now = new Date();
  const [year, month, day] = props.date.split('-').map(Number);
  const at = props.date === dayKey(now) ? now : new Date(year, month - 1, day, 12);
  if (await add({ drunk_at: at.toISOString(), kind: 'water', name: null, volume_ml: ml, caffeine_mg: 0 })) pours.value += 1;
};
</script>

<template>
  <div class="water-panel" :style="{ '--tone': metricColor('spo2') }">
    <PanelHead :title="t.water" :back="t.back" @back="emit('back')"><UndoButton :label="t.undo" :show="canUndo" :busy="busy" @undo="undo" /></PanelHead>
    <div class="stage">
      <div class="says">
        <strong>{{ formatNumber((counting[0] ?? 0) / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}<small>L</small></strong>
        <span v-if="others">{{ t.fromOthers(liters(others)) }}</span>
        <Stepper :model-value="goal" :min="500" :max="5000" :step="100" :text="`${liters(goal)} L`" :label="t.goal" :less="t.less" :more="t.more" @update:model-value="setGoal" />
      </div>
      <WaterBottle :share="log ? total / goal : 0" :goal="`${liters(goal)} L`" :pour="pours" :label="`${liters(total)} / ${liters(goal)} L`" />
    </div>
    <div class="cups">
      <button v-for="cup in CUPS" :key="cup.ml" type="button" @click="pour(cup.ml)">
        <ObjectArt name="drink-water" :size="cup.size" flat /><span>{{ t.addMl(formatNumber(cup.ml)) }}</span>
      </button>
    </div>
    <DrinkList :drinks="drinks" @remove="remove" />
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.water-panel { display: grid; gap: 14px; user-select: none; }
.stage { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 18px 76px 16px 20px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.says { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; color: var(--muted); font-size: var(--fs-sm); }
strong { color: var(--ink); font-size: 48px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.1; }
strong small { margin-left: 5px; font-size: .42em; }
.says :deep(.stepper) { flex-wrap: wrap; margin-top: auto; }
.says :deep(.stepper .name) { flex: 1 0 100%; }
.says :deep(.stepper output) { min-width: 3em; }
.cups { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.cups button { display: grid; align-content: end; justify-items: center; gap: 6px; min-height: 96px; padding: 8px 4px 11px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: 650 var(--fs-md) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: background var(--dur-fast) ease, scale 200ms var(--ease-out); }
.cups button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.cups button:active { scale: .95; }
.cups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
@media (max-width: 480px) { .stage { padding: 16px 44px 14px 14px; } strong { font-size: 38px; } }
</style>

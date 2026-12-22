<script setup lang="ts">
/* 记饮水：点一下就记一杯。离目标还差多少看水位；咖啡和茶也算喝下去的水。 */
import { computed, ref, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import Icon from '../Icon.vue';
import DrinkList from './daily/DrinkList.vue';
import PanelHead from './daily/PanelHead.vue';
import Stepper from './daily/Stepper.vue';
import { useDailyText } from './daily/daily.i18n';
import { useDailyLog } from '../../composables/useDailyLog';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import { DEFAULT_WATER_GOAL_ML } from '../../lib/water';
import type { Drink } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const { log, error, load, write } = useDailyLog();
watch(() => props.date, (date) => void load(date, date), { immediate: true });

const CUPS = [
  { ml: 200, size: 44 },
  { ml: 330, size: 54 },
  { ml: 500, size: 64 },
];
const drinks = computed<Drink[]>(() => (log.value?.drinks ?? []).filter((drink) => drink.date === props.date && drink.volume_ml));
const sum = (list: Drink[]) => list.reduce((total, drink) => total + (drink.volume_ml ?? 0), 0);
const total = computed(() => sum(drinks.value));
const others = computed(() => sum(drinks.value.filter((drink) => drink.kind !== 'water')));
const liters = (ml: number) => formatNumber(ml / 1000, { maximumFractionDigits: 2 });

const goal = ref(DEFAULT_WATER_GOAL_ML);
watch(log, (value) => { if (value) goal.value = value.water_goal_ml ?? DEFAULT_WATER_GOAL_ML; });
let goalTimer = 0;
const setGoal = (value: number) => {
  goal.value = value;
  window.clearTimeout(goalTimer);
  goalTimer = window.setTimeout(() => void write(() => backend.dailySettingsSave(null, value)), 500);
};
const share = computed(() => Math.min(1, total.value / goal.value));

/* 今天记的是现在；补记过去的日子记在正午。 */
const add = async (ml: number) => {
  const now = new Date();
  const [year, month, day] = props.date.split('-').map(Number);
  const at = props.date === dayKey(now) ? now : new Date(year, month - 1, day, 12);
  if (await write(() => backend.drinkSave({ drunk_at: at.toISOString(), kind: 'water', name: null, volume_ml: ml, caffeine_mg: 0 }))) {
    emit('saved');
    await load(props.date, props.date);
  }
};
const remove = async (drink: Drink) => {
  if (await write(() => backend.drinkDelete(drink.id))) { emit('saved'); await load(props.date, props.date); }
};
</script>

<template>
  <div class="water-panel" :style="{ '--tone': metricColor('spo2') }">
    <PanelHead :title="t.water" :back="t.back" @back="emit('back')" />
    <div class="level">
      <i :style="{ transform: `scaleY(${share})` }" aria-hidden="true" />
      <p><strong>{{ liters(total) }} <small>L</small></strong><span>/ {{ liters(goal) }} L</span></p>
      <Icon v-if="total >= goal" name="circle-check" :size="26" />
      <small v-if="others" class="others">{{ t.fromOthers(liters(others)) }}</small>
    </div>
    <div class="cups">
      <button v-for="cup in CUPS" :key="cup.ml" type="button" @click="add(cup.ml)">
        <ObjectArt name="drink-water" :size="cup.size" flat /><span>{{ t.addMl(formatNumber(cup.ml)) }}</span>
      </button>
    </div>
    <DrinkList :drinks="drinks" @remove="remove" />
    <Stepper :model-value="goal" :min="500" :max="5000" :step="100" :text="`${liters(goal)} L`" :label="t.goal" :less="t.less" :more="t.more" @update:model-value="setGoal" />
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.water-panel { display: grid; gap: 16px; justify-items: stretch; }
.level { position: relative; display: flex; align-items: center; justify-content: space-between; min-height: 150px; padding: 18px 22px; overflow: hidden; border-radius: 26px; background: color-mix(in srgb, var(--tone) 12%, transparent); color: var(--tone); }
.level i { position: absolute; inset: 0; background: color-mix(in srgb, var(--tone) 34%, transparent); transform-origin: 50% 100%; transition: transform 700ms cubic-bezier(.2, .8, .2, 1); }
.level p { position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin: 0; }
.level strong { color: var(--ink); font-size: 46px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
.level strong small { font-size: .46em; }
.level span { color: var(--ink); opacity: .7; font-size: var(--fs-md); }
.level :deep(svg) { position: relative; }
.others { position: absolute; right: 22px; bottom: 14px; left: 22px; color: var(--ink); opacity: .75; font-size: var(--fs-xs); }
.cups { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.cups button { display: grid; align-content: end; justify-items: center; gap: 6px; min-height: 110px; padding: 10px 4px 11px; border: 0; border-radius: 20px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: 650 var(--fs-md) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: background var(--dur-fast) ease, scale 160ms ease; }
.cups button:hover { background: color-mix(in srgb, var(--tone) 18%, transparent); }
.cups button:active { scale: .96; }
.cups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
@media (prefers-reduced-motion: reduce) { .level i { transition: none; } }
</style>

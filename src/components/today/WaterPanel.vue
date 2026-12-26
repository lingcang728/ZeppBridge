<script setup lang="ts">
/* 记饮水：点一下就记一杯，那只杯子飞到瓶口把水倒进去，瓶子里的水跟着涨；多点了就撤销。咖啡和茶也算喝下去的水。
 * 虚线旁边那个数是目标，杯子底下那个数是这只杯子有多大：都能上下拖、滚轮或点一下直接填，改完一直记着。 */
import { computed, ref, watch } from 'vue';
import NumberDial from '../NumberDial.vue';
import RollDigits from '../RollDigits.vue';
import ObjectArt from '../art/ObjectArt.vue';
import DrinkList from './daily/DrinkList.vue';
import PanelHead from './daily/PanelHead.vue';
import UndoButton from './daily/UndoButton.vue';
import WaterBottle from './daily/WaterBottle.vue';
import { useDailyText } from './daily/daily.i18n';
import { pourCup } from './daily/pourCup';
import { useDrinks } from '../../composables/useDrinks';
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

/** 杯子越大，倒得越久、水越粗。 */
const cupOf = (ml: number) => ({ ml, size: Math.round(Math.min(64, Math.max(26, 6.6 * Math.cbrt(ml)))), pour: paced(Math.min(720, 200 + ml * 0.72)), wide: Math.min(9, 4.2 + ml * 0.0068) });
const sizes = ref([200, 300, 400]);
const cups = computed(() => sizes.value.map(cupOf));
const bottle = ref<InstanceType<typeof WaterBottle> | null>(null);
const drinks = computed<Drink[]>(() => (log.value?.drinks ?? []).filter((drink) => drink.date === props.date && drink.volume_ml));
const sum = (list: Drink[]) => list.reduce((total, drink) => total + (drink.volume_ml ?? 0), 0);
const total = computed(() => sum(drinks.value));
const liters = (ml: number) => formatNumber(ml / 1000, { maximumFractionDigits: 2 });
/** 已经倒进瓶子里的：头一滴落到水面之前，数字和水面先不动。 */
const poured = ref(0);
let arriving = 0;
watch(total, (value, before) => {
  const wait = value > (before ?? 0) ? arriving - performance.now() : 0;
  // 连点几杯时各涨各的；路上被撤销了，就不涨到撤销前那么高。
  if (wait > 0) window.setTimeout(() => { poured.value = Math.min(value, total.value); }, wait);
  else poured.value = value;
}, { immediate: true });

const goal = ref(2000);
watch(log, (value) => { if (value) goal.value = value.water_goal_ml ?? value.water_goal_default_ml; });
/** 从库里读回来的杯子只认第一次：正在拨的时候重读，不能把手里的数顶回去。 */
const stopCups = watch(log, (value) => { if (!value) return; if (value.water_cups_ml?.length === 3) sizes.value = [...value.water_cups_ml]; stopCups(); });
const saveCups = () => void write(() => backend.dailySettingsSave({ waterCupsMl: sizes.value }));
const saveGoal = () => void write(() => backend.dailySettingsSave({ waterGoalMl: goal.value }));

/* 今天记的是现在；补记过去的日子记在正午。 */
const pour = async (cup: ReturnType<typeof cupOf>, event: MouseEvent) => {
  const into = bottle.value;
  if (into?.lip) arriving = performance.now() + into.pour(pourCup(event.currentTarget as HTMLElement, into.lip, cup.pour), cup.pour, cup.wide);
  const now = new Date();
  const [year, month, day] = props.date.split('-').map(Number);
  const at = props.date === dayKey(now) ? now : new Date(year, month - 1, day, 12);
  await add({ drunk_at: at.toISOString(), kind: 'water', name: null, volume_ml: cup.ml, caffeine_mg: 0 });
};
</script>

<template>
  <div class="water-panel" :style="{ '--tone': metricColor('spo2') }">
    <PanelHead :title="t.water" :back="t.back" @back="emit('back')"><UndoButton :label="t.undo" :show="canUndo" :busy="busy" @undo="undo" /></PanelHead>
    <div class="stage">
      <div class="says">
        <strong><RollDigits :value="formatNumber(poured / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })" /><small>L</small></strong>
        <DrinkList :drinks="drinks" @remove="remove" />
      </div>
      <WaterBottle ref="bottle" :share="log ? poured / goal : 0" :goal-ml="goal" :label="`${liters(total)} / ${liters(goal)} L`">
        <template #mark>
          <NumberDial class="goal" :model-value="goal / 1000" :min="0.5" :max="10" :step="0.25" :digits="2" :label="`${t.goal} (L)`" :text="`${formatNumber(goal / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 2 })} L`"
            @update:model-value="goal = Math.round($event * 1000)" @commit="saveGoal" />
        </template>
      </WaterBottle>
    </div>
    <div class="cups">
      <div v-for="(cup, index) in cups" :key="index" class="cup">
        <button type="button" :aria-label="t.addMl(formatNumber(cup.ml))" @click="pour(cup, $event)"><span class="tumbler"><ObjectArt name="drink-glass-empty" :size="cup.size" flat /><ObjectArt class="full" name="drink-water" :size="cup.size" flat /></span></button>
        <NumberDial class="dial" :model-value="cup.ml" :min="50" :max="1500" :step="10" :label="`${t.water} ${index + 1} (mL)`" :text="`${formatNumber(cup.ml)} mL`" @update:model-value="sizes[index] = $event" @commit="saveCups" />
      </div>
    </div>
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.water-panel { display: grid; gap: 14px; user-select: none; }
.stage { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 18px 88px 16px 20px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.says { display: grid; align-content: space-between; min-width: 0; padding-right: 14px; }
strong { color: var(--ink); font-size: 48px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.1; }
strong small { margin-left: 5px; font-size: .42em; }
/* 目标跟在虚线后面，一直有底：看得出能拨。 */
.goal { margin: 0; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); font-size: var(--fs-sm); font-weight: 700; }
.cups { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.cup { position: relative; display: grid; justify-items: center; min-height: 118px; }
/* 整格都能点来倒水，底下那个数浮在上面、自己能拨。 */
.cups button { position: absolute; inset: 0; display: grid; align-content: end; justify-items: center; padding: 8px 4px 46px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); cursor: pointer; transition: background var(--dur-fast) ease, scale 200ms var(--ease-out); }
.tumbler { display: grid; transform-origin: 12% 19%; }
.tumbler > * { grid-area: 1 / 1; }
.dial::after { content: ''; display: inline-block; width: 8px; height: 13px; margin-left: 6px; vertical-align: -1px; background: currentColor; opacity: .5;
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 13'%3E%3Cpath d='M4 0 8 5H0zM4 13 0 8h8z'/%3E%3C/svg%3E") center / contain no-repeat; mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 13'%3E%3Cpath d='M4 0 8 5H0zM4 13 0 8h8z'/%3E%3C/svg%3E") center / contain no-repeat; }
.dial { align-self: end; margin: 0 0 9px; padding: 3px 10px; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; }
.cups button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.cups button:active { scale: .95; }
.cups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
@media (max-width: 480px) { .stage { padding: 16px 72px 14px 14px; } .says { padding-right: 10px; } strong { font-size: 38px; } }
</style>

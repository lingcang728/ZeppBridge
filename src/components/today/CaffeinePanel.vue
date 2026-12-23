<script setup lang="ts">
/* 记一杯咖啡因：点饮品 → 转时间和量 → 马上看到睡前还剩多少（正在选的这杯也算进去）。 */
import { computed, ref, shallowRef, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import WheelColumn from '../WheelColumn.vue';
import CaffeineCurve from './daily/CaffeineCurve.vue';
import DrinkList from './daily/DrinkList.vue';
import PanelHead from './daily/PanelHead.vue';
import Stepper from './daily/Stepper.vue';
import UndoButton from './daily/UndoButton.vue';
import { useDailyText } from './daily/daily.i18n';
import { useDrinks } from '../../composables/useDrinks';
import { useTween } from '../../composables/useTween';
import { backend } from '../../lib/bridge';
import { bedtimeOf, caffeineLeft, drinkCaffeine, DRINKS, type DrinkKind } from '../../lib/caffeine';
import { formatNumber, formatTime } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { Drink } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const { log, error, write, busy, add, remove, undo, canUndo } = useDrinks(() => props.date, () => emit('saved'));

const kind = ref<DrinkKind>('americano');
const now = new Date();
const hour = ref(now.getHours());
const minute = ref(now.getMinutes() - (now.getMinutes() % 5));
const ml = ref<number>(DRINKS[0].ml);
const customMg = ref(100);
const customName = ref('');
const pick = (next: DrinkKind) => {
  kind.value = next;
  const drink = DRINKS.find((each) => each.kind === next);
  if (drink) ml.value = drink.ml;
};
const custom = computed(() => kind.value === 'custom');
/** 打开时的样子：挑乱了一键回来。 */
const draft = () => ({ kind: kind.value, hour: hour.value, minute: minute.value, ml: ml.value, customMg: customMg.value, customName: customName.value });
const opened = draft();
const changed = computed(() => JSON.stringify(draft()) !== JSON.stringify(opened));
const reset = () => {
  kind.value = opened.kind; hour.value = opened.hour; minute.value = opened.minute;
  ml.value = opened.ml; customMg.value = opened.customMg; customName.value = opened.customName;
};

const two = (value: number) => String(value).padStart(2, '0');
const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const HOURS = range(0, 23, 1).map((value) => ({ value, label: two(value) }));
const MINUTES = range(0, 55, 5).map((value) => ({ value, label: two(value) }));
const AMOUNTS = range(10, 1000, 10).map((value) => ({ value, label: `${value} mL` }));
const MILLIGRAMS = range(5, 400, 5).map((value) => ({ value, label: `${value} mg` }));

const mg = computed(() => (custom.value ? customMg.value : drinkCaffeine(kind.value, ml.value)));
const at = computed(() => {
  const [year, month, day] = props.date.split('-').map(Number);
  return new Date(year, month - 1, day, hour.value, minute.value).getTime();
});
const today = computed<Drink[]>(() => (log.value?.drinks ?? []).filter((drink) => drink.date === props.date && drink.caffeine_mg > 0));
const total = computed(() => Math.round(today.value.reduce((sum, drink) => sum + drink.caffeine_mg, 0)));

const halfLife = ref(5);
watch(log, (value) => { if (value) halfLife.value = value.half_life_hours; });
let halfLifeTimer = 0;
const setHalfLife = (value: number) => {
  halfLife.value = value;
  window.clearTimeout(halfLifeTimer);
  halfLifeTimer = window.setTimeout(() => void write(() => backend.dailySettingsSave(value, null)), 500);
};

const bedtime = computed(() => bedtimeOf(props.date, log.value?.usual_bedtime_minutes ?? null));
/** 拖着看的那个时刻；没拖就是入睡那一刻。换一天就放回去。 */
const looking = ref<number | null>(null);
watch(() => props.date, () => { looking.value = null; });
const lookAt = computed(() => looking.value ?? bedtime.value);
const leftLabel = computed(() => (looking.value === null ? t.value.left : t.value.leftThen)(formatTime(new Date(lookAt.value).toISOString())));
const from = computed(() => Math.min(
  bedtime.value - 6 * 3_600_000,
  ...[at.value, ...today.value.map((drink) => Date.parse(drink.drunk_at))].map((time) => time - 30 * 60_000),
));

/* 曲线画的是走到一半的数：正在选的这杯换时间就平移过去、换量就长高或矮下来，删掉的那杯慢慢落到 0。
   这次见过的都留在表里，删掉的才有得落。 */
const seen = shallowRef<Drink[]>([]);
watch(log, (value) => {
  const known = new Set(seen.value.map((drink) => drink.id));
  seen.value = [...seen.value, ...(value?.drinks ?? []).filter((drink) => drink.caffeine_mg > 0 && !known.has(drink.id))];
});
const goal = computed(() => {
  const alive = new Set(log.value?.drinks.map((drink) => drink.id));
  return [at.value, mg.value, halfLife.value, from.value, ...seen.value.map((drink) => (alive.has(drink.id) ? drink.caffeine_mg : 0))];
});
const walking = useTween(() => (log.value ? goal.value : []));
const live = computed(() => (walking.value.length ? walking.value : goal.value));
const doses = computed(() => [
  { at: live.value[0]!, mg: live.value[1]! },
  ...seen.value.map((drink, i) => ({ at: Date.parse(drink.drunk_at), mg: live.value[i + 4] ?? 0 })),
]);
const left = computed(() => Math.round(caffeineLeft(doses.value, lookAt.value, live.value[2]!)));

const save = async () => {
  if (await add({
    drunk_at: new Date(at.value).toISOString(), kind: kind.value, name: custom.value ? customName.value.trim() || null : null,
    volume_ml: custom.value ? null : ml.value, caffeine_mg: mg.value,
  })) emit('back');
};
</script>

<template>
  <div class="caffeine-panel" :style="{ '--tone': metricColor('intake_fat_g') }">
    <PanelHead :title="t.caffeine" :back="t.back" @back="emit('back')">
      <UndoButton :label="t.reset" :show="changed" @undo="reset" />
      <UndoButton v-if="canUndo" :label="t.undo" show :busy="busy" @undo="undo" />
    </PanelHead>
    <div class="side">
    <div class="cups" role="radiogroup" :aria-label="t.caffeine">
      <button v-for="drink in DRINKS" :key="drink.kind" type="button" role="radio" :aria-checked="kind === drink.kind" :class="{ on: kind === drink.kind }" @click="pick(drink.kind)">
        <ObjectArt :name="drink.art" :size="56" flat /><span>{{ t.drinks[drink.kind] }}</span>
      </button>
      <button type="button" role="radio" :aria-checked="custom" :class="{ on: custom }" @click="pick('custom')">
        <span class="pencil"><Icon name="edit" :size="22" /></span><span>{{ t.drinks.custom }}</span>
      </button>
    </div>
    <FoldTransition><div v-if="custom" class="name-fold"><input v-model="customName" class="name-field" type="text" maxlength="40" :placeholder="t.customName" :aria-label="t.customName"></div></FoldTransition>

    <div class="wheels">
      <div class="wheel-group">
        <span>{{ t.drinkAt }}</span>
        <div class="pair"><WheelColumn v-model="hour" :items="HOURS" :label="t.hour" /><b>:</b><WheelColumn v-model="minute" :items="MINUTES" :label="t.minute" /></div>
      </div>
      <div class="wheel-group">
        <span>{{ custom ? t.content : t.amount }}</span>
        <WheelColumn v-if="custom" v-model="customMg" :items="MILLIGRAMS" :label="t.content" />
        <WheelColumn v-else v-model="ml" :items="AMOUNTS" :label="t.amount" />
      </div>
    </div>

    </div>
    <div class="side">
    <div class="left-row">
      <p><span>{{ leftLabel }}</span><strong>{{ formatNumber(left) }} <small>mg</small></strong></p>
      <Stepper :model-value="halfLife" :min="2" :max="10" :step="0.5" :text="t.hours(formatNumber(halfLife))" :label="t.halfLife" :less="t.less" :more="t.more" @update:model-value="setHalfLife" />
    </div>
    <CaffeineCurve v-model:at="looking" :doses="doses" :from="live[3]!" :bedtime="bedtime" :half-life="live[2]!" :label="t.scrub" :value-text="`${leftLabel} ${formatNumber(left)} mg`" />
    <FoldTransition><div v-if="today.length" class="had">
      <p>{{ t.dayTotal }}<strong>{{ formatNumber(total) }} mg</strong></p>
      <DrinkList :drinks="today" caffeine @remove="remove" />
    </div></FoldTransition>
    <span v-if="error" class="bad" role="alert">{{ error }}</span>
    <button type="button" class="button primary save" :disabled="busy" @click="save">{{ t.save }} · {{ formatNumber(mg) }} mg</button>
    </div>
  </div>
</template>

<style scoped>
.caffeine-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 28px; user-select: none; }
.caffeine-panel > :first-child { grid-column: 1 / -1; }
.side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.cups { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.cups button { display: grid; align-content: start; justify-items: center; gap: 4px; min-width: 0; padding: 8px 4px 9px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--muted); font: 600 var(--fs-sm) var(--font-sans); cursor: pointer; transition: background var(--dur-base) ease, color var(--dur-base) ease, scale 200ms var(--ease-out); }
.cups button > span:last-child { max-width: 100%; line-height: 1.25; overflow-wrap: break-word; hyphens: auto; }
.cups :deep(.object-art), .pencil { transition: scale var(--dur-base) var(--ease-out); }
.cups button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.cups button:active { scale: .95; }
.cups button.on { background: color-mix(in srgb, var(--ink) 14%, transparent); color: var(--ink); }
.cups .on :deep(.object-art), .on .pencil { scale: 1.1; }
.cups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pencil { display: grid; width: 56px; height: 56px; place-items: center; }
.name-fold { flex: none; }
.name-field { width: 100%; min-height: 44px; padding: 0 16px; border: 0; border-radius: 22px; outline: none; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; transition: background var(--dur-fast) ease; }
.name-field:focus { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.wheels { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.wheel-group { display: grid; gap: 2px; align-content: start; min-width: 0; }
.wheel-group > span { color: var(--muted); font-size: var(--fs-sm); font-weight: 600; text-align: center; }
.pair { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.pair b { color: var(--muted); }
.left-row { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 8px 16px; }
.left-row p { display: grid; gap: 2px; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.left-row strong { color: var(--ink); font-size: 44px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.left-row small { font-size: .42em; }
.had { display: grid; gap: 8px; }
.had p { display: flex; justify-content: space-between; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.had strong { color: var(--ink); font-variant-numeric: tabular-nums; }
.save { min-height: 48px; margin-top: auto; border-radius: 24px; font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.bad { color: var(--danger); font-size: var(--fs-sm); }
@media (max-width: 860px) { .caffeine-panel { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .cups :deep(.object-art), .pencil { transition: none; } }
</style>

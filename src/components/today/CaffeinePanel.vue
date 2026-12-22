<script setup lang="ts">
/* 记一杯咖啡因：点饮品 → 转时间和量 → 马上看到睡前还剩多少（正在选的这杯也算进去）。 */
import { computed, ref, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import WheelColumn from '../WheelColumn.vue';
import CaffeineCurve from './daily/CaffeineCurve.vue';
import DrinkList from './daily/DrinkList.vue';
import PanelHead from './daily/PanelHead.vue';
import Stepper from './daily/Stepper.vue';
import { useDailyText } from './daily/daily.i18n';
import { useDailyLog } from '../../composables/useDailyLog';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend } from '../../lib/bridge';
import { bedtimeOf, caffeineLeft, drinkCaffeine, DRINKS, type DrinkKind } from '../../lib/caffeine';
import { formatNumber, formatTime } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { Drink } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const { log, error, load, write } = useDailyLog();
watch(() => props.date, (date) => void load(date, date), { immediate: true });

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
/* 正在选的这杯在入睡之后，就不算进「睡前剩余」。 */
const doses = computed(() => [
  ...(log.value?.drinks ?? []).filter((drink) => drink.caffeine_mg > 0).map((drink) => ({ at: Date.parse(drink.drunk_at), mg: drink.caffeine_mg })),
  { at: at.value, mg: mg.value },
]);
/** 拖着看的那个时刻；没拖就是入睡那一刻。换一天就放回去。 */
const looking = ref<number | null>(null);
watch(() => props.date, () => { looking.value = null; });
const lookAt = computed(() => looking.value ?? bedtime.value);
const left = computed(() => Math.round(caffeineLeft(doses.value, lookAt.value, halfLife.value)));
const leftLabel = computed(() => (looking.value === null ? t.value.left : t.value.leftThen)(formatTime(new Date(lookAt.value).toISOString())));
const from = computed(() => Math.min(
  bedtime.value - 6 * 3_600_000,
  ...[at.value, ...today.value.map((drink) => Date.parse(drink.drunk_at))].map((time) => time - 30 * 60_000),
));

const saving = ref(false);
const save = async () => {
  if (saving.value) return;
  saving.value = true;
  const done = await write(() => backend.drinkSave({
    drunk_at: new Date(at.value).toISOString(), kind: kind.value, name: custom.value ? customName.value.trim() || null : null,
    volume_ml: custom.value ? null : ml.value, caffeine_mg: mg.value,
  }));
  saving.value = false;
  if (done) { emit('saved'); emit('back'); }
};
const remove = async (drink: Drink) => {
  if (await write(() => backend.drinkDelete(drink.id))) { emit('saved'); await load(props.date, props.date); }
};
const isToday = computed(() => props.date === dayKey());
</script>

<template>
  <div class="caffeine-panel" :style="{ '--tone': metricColor('intake_fat_g') }">
    <PanelHead :title="t.caffeine" :back="t.back" @back="emit('back')" />
    <div class="side">
    <div class="cups" role="radiogroup" :aria-label="t.caffeine">
      <button v-for="drink in DRINKS" :key="drink.kind" type="button" role="radio" :aria-checked="kind === drink.kind" :class="{ on: kind === drink.kind }" @click="pick(drink.kind)">
        <ObjectArt :name="drink.art" :size="52" flat /><span>{{ t.drinks[drink.kind] }}</span>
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
        <span>{{ custom ? t.content : t.amount }}<em v-if="!custom">{{ t.about(formatNumber(mg)) }}</em></span>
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
    <CaffeineCurve v-model:at="looking" :doses="doses" :from="from" :bedtime="bedtime" :half-life="halfLife" :label="t.scrub" :value-text="`${leftLabel} ${formatNumber(left)} mg`" />
    <DrinkList :drinks="today" caffeine @remove="remove" />

    <footer>
      <p>{{ isToday ? t.dayTotal : t.caffeine }} <strong>{{ formatNumber(total) }} mg</strong><span class="adding"> + {{ formatNumber(mg) }} mg</span></p>
      <span v-if="error" class="bad" role="alert">{{ error }}</span>
      <button type="button" class="button primary" :disabled="saving" @click="save">{{ t.save }}</button>
    </footer>
    </div>
  </div>
</template>

<style scoped>
.caffeine-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 28px; }
.caffeine-panel > :first-child { grid-column: 1 / -1; }
.side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.cups { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; }
.cups button { display: grid; justify-items: center; gap: 3px; min-width: 0; padding: 8px 4px 9px; border: 0; border-radius: 18px; background: none; color: var(--muted); font: 600 var(--fs-sm) var(--font-sans); cursor: pointer; transition: background var(--dur-fast) ease; }
.cups button > span:last-child { overflow-wrap: anywhere; }
.cups button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.cups button.on { background: color-mix(in srgb, var(--tone) 34%, var(--mat-card-solid)); color: var(--ink); }
.cups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pencil { display: grid; width: 52px; height: 52px; place-items: center; }
.name-fold { flex: none; }
.name-field { width: 100%; min-height: 44px; padding: 0 14px; border: 1px solid var(--mat-line); border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--ink); font: inherit; }
.wheels { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; padding: 4px 0 0; }
.wheel-group { display: grid; gap: 2px; align-content: start; min-width: 0; }
.wheel-group > span { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; text-align: center; }
@media (max-width: 860px) { .caffeine-panel { grid-template-columns: minmax(0, 1fr); } }
.wheel-group em { margin-left: 6px; color: var(--tone); font-style: normal; white-space: nowrap; }
.pair { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.pair b { color: var(--muted); }
.left-row { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 8px 16px; }
.left-row p { display: grid; gap: 2px; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.left-row strong { color: var(--tone); font-size: 34px; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }
.left-row small { font-size: .5em; }
footer { margin-top: auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
footer p { margin: 0; color: var(--muted); }
footer strong { color: var(--tone); font-variant-numeric: tabular-nums; }
.adding { color: var(--subtle); font-variant-numeric: tabular-nums; }
.bad { color: var(--danger); font-size: var(--fs-sm); }
</style>

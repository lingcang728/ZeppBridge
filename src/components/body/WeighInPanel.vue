<script setup lang="ts">
/* 称重：手动记一次（没有 Zepp 体重秤的人）、删掉录错的或同步来的错误称重，删了都能撤回（useWeighIns）。
   都只改本机（后端 core::storage::body_entries），改完通知各页重读。
   记一次和履历里登记比赛是同一种弹窗（EditorShell）：从「记一次」长出来，存完缩回去，新的那一格亮一下。
   日期、时间用滚轮，不用系统的日期时间框。 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from '../Icon.vue';
import DateRows from '../DateRows.vue';
import TimeRow from '../TimeRow.vue';
import EditorShell from '../journal/EditorShell.vue';
import { toUserMessage } from '../../composables/useTauriApi';
import { useSyncController } from '../../composables/useSyncController';
import { useMessages } from '../../i18n';
import { formatDate, formatTime, localDateString } from '../../lib/format';
import { todayKey } from '../../lib/logbook/display';
import { bodyMassUnitLabel, distanceUnit, KILOGRAMS_PER_POUND, toBodyMass } from '../../lib/units';
import { bodyStatusMessages } from '../../views/BodyStatus.i18n';
import { MANUAL_BODY_METRICS, type ManualBodyMetric, type WeighIn } from '../../types/bodyEntries';
import { useWeighIns, weighInKey } from './useWeighIns';
import { weighInMessages } from './weighIn.i18n';

const t = useMessages(weighInMessages);
const labels = useMessages(bodyStatusMessages);
const { markDataChanged } = useSyncController();

/** 体重、肌肉、骨量是质量（跟着公制 / 英制走）；其余按原单位。 */
const MASS = new Set(['weight', 'muscle_mass', 'bone_mass']);
const FIRST: ManualBodyMetric[] = ['weight', 'body_fat_rate'];
const REST = MANUAL_BODY_METRICS.filter((metric) => !FIRST.includes(metric));
const DECIMALS: Record<string, number> = { visceral_fat: 0, bmr: 0 };

const labelOf = (metric: string): string => ({
  weight: labels.value.weightLabel, bmi: labels.value.bmiLabel, body_fat_rate: labels.value.fatLabel,
  muscle_mass: labels.value.muscleLabel, body_water_rate: labels.value.waterLabel, bone_mass: labels.value.boneLabel,
  protein_rate: t.value.protein, visceral_fat: labels.value.visceralLabel, bmr: labels.value.bmrLabel,
} as Record<string, string>)[metric] ?? metric;
const unitOf = (metric: string): string => {
  void distanceUnit.value;
  if (MASS.has(metric)) return bodyMassUnitLabel();
  if (metric.endsWith('_rate')) return '%';
  if (metric === 'bmr') return 'kcal';
  return '';
};
const shown = (metric: string, value: number): string => {
  void distanceUnit.value;
  const converted = MASS.has(metric) ? toBodyMass(value) : value;
  return converted.toFixed(DECIMALS[metric] ?? 1);
};

const { list, load, add, remove, restore } = useWeighIns(8, markDataChanged);
const busy = ref(false);
const listError = ref('');
onMounted(() => { void load(); });

/* 录入弹窗：时间默认此刻（本地），先只露体重和体脂率，其余点「更多」展开。 */
const addButton = ref<HTMLElement | null>(null);
const formOpen = ref(false);
const more = ref(false);
const day = ref('');
const time = ref('');
const values = ref<Record<string, string>>({});
const formError = ref('');
const pad = (value: number) => String(value).padStart(2, '0');
const openForm = () => {
  const now = new Date();
  day.value = localDateString(now);
  time.value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  values.value = {}; more.value = false; formError.value = ''; formOpen.value = true;
};
/** 空着是 undefined，填了但不是数是 NaN。「18%」「18 ％」「64,5」都收：输入框旁边已经写着单位，用户照样会顺手带上。 */
const parsed = (metric: string): number | undefined => {
  const text = (values.value[metric] ?? '').trim().replace(/\s*[%\uFF05]$/, '').replace(/[,\uFF0C]/, '.');
  return text ? Number(text) : undefined;
};
const readings = computed(() => MANUAL_BODY_METRICS.flatMap((metric) => {
  const number = parsed(metric);
  if (number === undefined || !Number.isFinite(number)) return [];
  const value = MASS.has(metric) && bodyMassUnitLabel() === 'lb' ? number * KILOGRAMS_PER_POUND : number;
  return [{ metric, value: Math.round(value * 100) / 100 }];
}));
/* 填了却读不出数的项：以前悄悄丢掉、只存其余几项，用户以为体脂也记上了。现在点名说出来，改好之前不让存。 */
const invalid = computed(() => MANUAL_BODY_METRICS.filter((metric) => {
  const number = parsed(metric);
  return number !== undefined && !Number.isFinite(number);
}));
const shownFormError = computed(() => (invalid.value.length ? t.value.notNumber(invalid.value.map(labelOf).join(' · ')) : formError.value || null));

/** 新存的那一格：亮一下再退回去。 */
const fresh = ref('');
let freshTimer = 0;
const run = async (work: () => Promise<unknown>, sink: typeof listError): Promise<boolean> => {
  if (busy.value) return false;
  busy.value = true; sink.value = '';
  try { await work(); return true; }
  catch (cause) { sink.value = toUserMessage(cause, t.value.failed); return false; }
  finally { busy.value = false; }
};
const save = () => {
  if (invalid.value.length || !day.value || !time.value) return;
  void run(async () => {
    const added = await add(new Date(`${day.value}T${time.value}`).toISOString(), readings.value);
    formOpen.value = false;
    if (!added) return;
    fresh.value = weighInKey(added);
    window.clearTimeout(freshTimer);
    freshTimer = window.setTimeout(() => { fresh.value = ''; }, 1800);
  }, formError);
};
const toggle = (entry: WeighIn) => void run(() => (entry.hidden ? restore(entry) : remove(entry)), listError);
onBeforeUnmount(() => window.clearTimeout(freshTimer));

/** 列表上每次称重只写体重和体脂率（有的话），两样都没有（只记了别的一项）就写它记的第一项。 */
const brief = (entry: WeighIn) => {
  const main = entry.readings.filter((r) => r.metric === 'weight' || r.metric === 'body_fat_rate');
  return main.length ? main : entry.readings.slice(0, 1);
};
</script>

<template>
  <section class="surface-card weigh-panel" aria-labelledby="weigh-title">
    <header class="weigh-head">
      <h3 id="weigh-title">{{ t.title }}</h3>
      <button ref="addButton" class="pill-button" type="button" :disabled="busy" @click="openForm"><Icon name="plus" :size="14" />{{ t.add }}</button>
    </header>

    <EditorShell v-if="formOpen" :title="t.title" :busy="busy" :error="shownFormError" :can-delete="false" :origin="addButton"
      @save="save" @close="formOpen = false">
      <DateRows v-model:start="day" :start-label="t.day" :max="todayKey()" />
      <TimeRow v-model="time" :label="t.when" />
      <div class="pair">
        <label v-for="metric in FIRST" :key="metric">
          {{ labelOf(metric) }}
          <span class="weigh-input">
            <input v-model="values[metric]" class="num" type="text" inputmode="decimal" autocomplete="off" :aria-invalid="invalid.includes(metric) || undefined" />
            <small v-if="unitOf(metric)">{{ unitOf(metric) }}</small>
          </span>
        </label>
      </div>
      <div :class="['weigh-more', { open: more }]" :inert="!more || undefined" :aria-hidden="!more">
        <div class="weigh-more-clip">
          <div class="pair">
            <label v-for="metric in REST" :key="metric">
              {{ labelOf(metric) }}
              <span class="weigh-input">
                <input v-model="values[metric]" class="num" type="text" inputmode="decimal" autocomplete="off" :aria-invalid="invalid.includes(metric) || undefined" />
                <small v-if="unitOf(metric)">{{ unitOf(metric) }}</small>
              </span>
            </label>
          </div>
        </div>
      </div>
      <Transition name="weigh-fade">
        <button v-if="!more" type="button" class="pill-button quiet weigh-more-toggle" @click="more = true"><Icon name="plus" :size="14" />{{ t.more }}</button>
      </Transition>
    </EditorShell>

    <Transition name="weigh-fade">
      <p v-if="listError" class="weigh-error" role="alert">{{ listError }}</p>
    </Transition>
    <TransitionGroup tag="ul" name="weigh-row" class="weigh-list">
      <li v-for="entry in list" :key="weighInKey(entry)" :class="{ 'is-hidden': entry.hidden, 'is-fresh': fresh === weighInKey(entry) }">
        <span class="weigh-date" :title="formatTime(entry.timestamp)">{{ formatDate(entry.timestamp, 'auto') }}</span>
        <span class="weigh-values">
          <span v-for="reading in brief(entry)" :key="reading.metric">{{ shown(reading.metric, reading.value) }}<small>{{ unitOf(reading.metric) }}</small></span>
        </span>
        <button class="weigh-act" type="button" :disabled="busy" :title="entry.hidden ? t.restore : t.remove"
          :aria-label="`${entry.hidden ? t.restore : t.remove} ${formatDate(entry.timestamp, 'auto')}`" @click="toggle(entry)">
          <Transition name="weigh-pop"><Icon :key="entry.hidden ? 'undo' : 'trash'" :name="entry.hidden ? 'undo' : 'trash'" :size="16" /></Transition>
        </button>
      </li>
    </TransitionGroup>
    <Transition name="weigh-fade">
      <p v-if="!list.length" class="weigh-empty">{{ t.empty }}</p>
    </Transition>
  </section>
</template>

<style scoped>
.weigh-panel { display: grid; gap: 14px; padding: 18px 20px; }
.weigh-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.weigh-head h3 { margin: 0; color: var(--ink); font-size: var(--fs-xl); font-weight: 700; }

/* 弹窗里的数值框：和弹窗其余输入框同一种凹槽，单位贴在框内右端；聚焦时焦点圈和单位颜色一起淡入。 */
.weigh-input { position: relative; display: block; }
.weigh-input input { padding-inline-end: 3.2em; transition: box-shadow 220ms ease, background-color 220ms ease; }
.weigh-input small { position: absolute; inset-block: 0; inset-inline-end: 14px; display: flex; align-items: center; color: var(--subtle); font-size: var(--fs-xs); pointer-events: none; transition: color 220ms ease; }
.weigh-input:focus-within small { color: var(--accent); }
.weigh-more { display: grid; grid-template-rows: 0fr; margin-top: -12px; opacity: 0;
  transition: grid-template-rows 320ms cubic-bezier(.2, .9, .25, 1), margin-top 320ms cubic-bezier(.2, .9, .25, 1), opacity 220ms ease; }
.weigh-more.open { grid-template-rows: 1fr; margin-top: 0; opacity: 1; }
.weigh-more-clip { min-height: 0; margin: -3px; padding: 3px; overflow: hidden; }
.weigh-more-toggle { justify-self: start; }

.weigh-error { justify-self: start; margin: 0; padding: 6px 12px; border-radius: 999px; font-size: var(--fs-sm);
  background: color-mix(in srgb, var(--danger, var(--warning)) 14%, transparent); color: var(--danger, var(--warning)); }
/* 一次称重一格：日期、体重（大字）、体脂率。右上角删掉后原地变淡，同一枚键变成撤回。 */
.weigh-list { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
.weigh-list li { position: relative; display: grid; gap: 4px; min-width: 0; padding: 12px 14px; border-radius: var(--radius-sm); background: var(--object-plate); }
.weigh-list li.is-fresh { animation: weigh-flash 1.6s ease-out; }
@keyframes weigh-flash {
  0%, 25% { background: color-mix(in srgb, var(--accent) 22%, var(--object-plate)); }
  100% { background: var(--object-plate); }
}
.weigh-date { padding-inline-end: 34px; color: var(--muted); font-size: var(--fs-sm); }
.weigh-values { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; color: var(--muted); font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.weigh-values > :first-child { color: var(--ink); font-size: 24px; font-weight: 700; }
.weigh-values small { margin-inline-start: 3px; color: var(--muted); font-size: var(--fs-xs); font-weight: 400; }
.weigh-date, .weigh-values { transition: opacity 260ms ease; }
.is-hidden > :is(.weigh-date, .weigh-values) { opacity: .4; }
.weigh-act { position: absolute; top: 5px; inset-inline-end: 5px; display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 999px; background: transparent; color: var(--subtle); cursor: pointer; transition: background-color 200ms ease, color 200ms ease; }
.weigh-act > * { grid-area: 1 / 1; }
.weigh-act:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); }
.is-hidden .weigh-act { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
.weigh-act:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.weigh-empty { margin: 0; color: var(--muted); font-size: var(--fs-sm); }

/* 新的一格从上方落下，其余格滑过去让位。 */
.weigh-row-enter-active { transition: opacity 260ms ease, transform 360ms cubic-bezier(.2, .9, .25, 1); }
.weigh-row-leave-active { position: absolute; transition: opacity 200ms ease, transform 200ms ease-in; }
.weigh-row-move { transition: transform 360ms cubic-bezier(.2, .9, .25, 1); }
.weigh-row-enter-from { opacity: 0; transform: translateY(-8px) scale(.98); }
.weigh-row-leave-to { opacity: 0; transform: scale(.96); }
.weigh-pop-enter-active { transition: opacity 200ms ease, transform 280ms cubic-bezier(.2, .8, .2, 1); }
.weigh-pop-leave-active { transition: opacity 120ms ease, transform 120ms ease-in; }
.weigh-pop-enter-from { opacity: 0; transform: scale(.85); }
.weigh-pop-leave-to { opacity: 0; transform: scale(.9); }
.weigh-fade-enter-active { transition: opacity 220ms ease, transform 320ms cubic-bezier(.2, .8, .2, 1); }
.weigh-fade-leave-active { transition: opacity 140ms ease; }
.weigh-fade-enter-from { opacity: 0; transform: translateY(-6px); }
.weigh-fade-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .weigh-more, .weigh-input input, .weigh-input small, .weigh-date, .weigh-values, .weigh-act,
  .weigh-row-enter-active, .weigh-row-leave-active, .weigh-row-move, .weigh-pop-enter-active, .weigh-pop-leave-active,
  .weigh-fade-enter-active, .weigh-fade-leave-active { transition: none; }
  .weigh-list li.is-fresh { animation: none; }
}
</style>

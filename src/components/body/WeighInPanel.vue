<script setup lang="ts">
/* 称重：手动记一次（没有 Zepp 体重秤的人）、删掉录错的、删掉同步来的错误称重（可恢复）。
   都只改本机（后端 core::storage::body_entries），改完通知各页重读。 */
import { computed, onMounted, ref } from 'vue';
import Icon from '../Icon.vue';
import { tauriApi, toUserMessage } from '../../composables/useTauriApi';
import { useSyncController } from '../../composables/useSyncController';
import { useMessages } from '../../i18n';
import { formatDate, formatTime } from '../../lib/format';
import { bodyMassUnitLabel, distanceUnit, KILOGRAMS_PER_POUND, toBodyMass } from '../../lib/units';
import { bodyStatusMessages } from '../../views/BodyStatus.i18n';
import { MANUAL_BODY_METRICS, type ManualBodyMetric, type WeighIn } from '../../types/bodyEntries';
import { weighInMessages } from './weighIn.i18n';

const t = useMessages(weighInMessages);
const labels = useMessages(bodyStatusMessages);
const { markDataChanged } = useSyncController();

/** 体重、肌肉、骨量是质量（跟着公制 / 英制走）；其余按原单位。 */
const MASS = new Set(['weight', 'muscle_mass', 'bone_mass']);
const FIRST: ManualBodyMetric[] = ['weight', 'body_fat_rate'];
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

const list = ref<WeighIn[]>([]);
const busy = ref(false);
const error = ref('');
const load = async () => {
  try { list.value = await tauriApi.bodyWeighIns(8); } catch { list.value = []; }
};
onMounted(() => { void load(); });

/* 录入表单：时间默认此刻（本地），先只露体重和体脂率，其余点「更多」。 */
const formOpen = ref(false);
const more = ref(false);
const when = ref('');
const values = ref<Record<string, string>>({});
const localNow = () => {
  const now = new Date();
  now.setSeconds(0, 0);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const openForm = () => { formOpen.value = true; more.value = false; when.value = localNow(); values.value = {}; error.value = ''; };
const fields = computed(() => (more.value ? [...MANUAL_BODY_METRICS] : FIRST));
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

const run = async (work: () => Promise<unknown>) => {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await work(); await load(); markDataChanged(); return true; }
  catch (cause) { error.value = toUserMessage(cause, t.value.failed); return false; }
  finally { busy.value = false; }
};
const save = async () => {
  if (!readings.value.length || invalid.value.length || !when.value) return;
  const at = new Date(when.value).toISOString();
  if (await run(() => tauriApi.bodyEntryAdd(at, readings.value))) formOpen.value = false;
};
const remove = (entry: WeighIn) => run(() => (entry.manual_batch_id !== null
  ? tauriApi.bodyEntryDelete(entry.manual_batch_id)
  : tauriApi.bodyWeighInHide(entry.timestamp)));
const restore = (entry: WeighIn) => run(() => tauriApi.bodyWeighInRestore(entry.timestamp));

/** 列表上每次称重只写体重和体脂率（有的话），其余看上面的卡片；两样都没有（只记了别的一项）就写它记的第一项。 */
const brief = (entry: WeighIn) => {
  const main = entry.readings.filter((r) => r.metric === 'weight' || r.metric === 'body_fat_rate');
  return main.length ? main : entry.readings.slice(0, 1);
};
</script>

<template>
  <section class="surface-card weigh-panel" aria-labelledby="weigh-title">
    <header class="weigh-head">
      <h3 id="weigh-title">{{ t.title }}<small>{{ t.localOnly }}</small></h3>
      <button v-if="!formOpen" class="pill-button" type="button" :disabled="busy" @click="openForm"><Icon name="plus" :size="14" />{{ t.add }}</button>
    </header>
    <Transition name="weigh-fade">
      <form v-if="formOpen" class="weigh-form" @submit.prevent="save">
        <label class="weigh-field weigh-when">
          <span>{{ t.when }}</span>
          <input v-model="when" type="datetime-local" required :max="localNow()" :disabled="busy" />
        </label>
        <label v-for="metric in fields" :key="metric" class="weigh-field">
          <span>{{ labelOf(metric) }}</span>
          <span class="weigh-input">
            <input v-model="values[metric]" type="text" inputmode="decimal" autocomplete="off" :aria-invalid="invalid.includes(metric) || undefined" :disabled="busy" />
            <small v-if="unitOf(metric)">{{ unitOf(metric) }}</small>
          </span>
        </label>
        <div class="weigh-actions">
          <button v-if="!more" class="pill-button quiet" type="button" :disabled="busy" @click="more = true">{{ t.more }}</button>
          <button class="pill-button quiet" type="button" :disabled="busy" @click="formOpen = false">{{ t.cancel }}</button>
          <button class="pill-button" type="submit" :disabled="busy || !readings.length || invalid.length > 0"><Icon name="check" :size="14" />{{ t.save }}</button>
        </div>
      </form>
    </Transition>
    <p v-if="formOpen && invalid.length" class="weigh-error" role="alert">{{ t.notNumber(invalid.map(labelOf).join(' · ')) }}</p>
    <p v-if="error" class="weigh-error" role="alert">{{ error }}</p>
    <ul v-if="list.length" class="weigh-list">
      <li v-for="entry in list" :key="`${entry.timestamp}-${entry.hidden}`" :class="{ 'is-hidden': entry.hidden }">
        <span class="weigh-date">{{ formatDate(entry.timestamp, 'auto') }} {{ formatTime(entry.timestamp) }}</span>
        <span class="weigh-values">
          <span v-for="reading in brief(entry)" :key="reading.metric">{{ shown(reading.metric, reading.value) }}<small>{{ unitOf(reading.metric) }}</small></span>
        </span>
        <span v-if="entry.manual_batch_id !== null" class="weigh-tag">{{ t.manual }}</span>
        <span v-if="entry.hidden" class="weigh-tag">{{ t.removed }}</span>
        <button v-if="entry.hidden" class="pill-button quiet weigh-act" type="button" :disabled="busy" @click="restore(entry)"><Icon name="undo" :size="14" />{{ t.restore }}</button>
        <button v-else class="pill-button quiet weigh-act" type="button" :disabled="busy" :aria-label="`${t.remove} ${formatDate(entry.timestamp, 'auto')}`" @click="remove(entry)"><Icon name="trash" :size="14" /></button>
      </li>
    </ul>
    <p v-else-if="!formOpen" class="weigh-empty">{{ t.empty }}</p>
  </section>
</template>

<style scoped>
.weigh-panel { display: grid; gap: 12px; margin-top: 12px; padding: 16px 18px; }
.weigh-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.weigh-head h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin: 0; font-size: var(--fs-md); }
.weigh-head h3 small { color: var(--subtle); font-size: var(--fs-xs); font-weight: 500; }
.weigh-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 12px; }
.weigh-field { display: grid; gap: 4px; min-width: 0; color: var(--muted); font-size: var(--fs-xs); }
.weigh-field input { min-width: 0; padding: 7px 10px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px);
  background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--ink); font: inherit; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.weigh-field input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.weigh-field input[aria-invalid] { border-color: var(--danger, var(--warning)); }
.weigh-input { display: flex; align-items: center; gap: 6px; }
.weigh-input input { width: 7ch; }
.weigh-input small { color: var(--subtle); }
.weigh-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-inline-start: auto; }
.weigh-error { justify-self: start; margin: 0; padding: 6px 12px; border-radius: 999px; font-size: var(--fs-sm);
  background: color-mix(in srgb, var(--danger, var(--warning)) 14%, transparent); color: var(--danger, var(--warning)); }
.weigh-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.weigh-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-height: 38px; padding: 3px 6px 3px 12px;
  border-radius: var(--radius-md); background: color-mix(in srgb, var(--ink) 4%, transparent); transition: opacity var(--dur-base) ease; }
.weigh-list li.is-hidden { opacity: .55; }
.weigh-date { color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.weigh-values { display: flex; gap: 12px; font-weight: 650; font-variant-numeric: tabular-nums; }
.weigh-values small { margin-inline-start: 2px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 500; }
.weigh-tag { padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); font-size: var(--fs-xs); }
.weigh-act { margin-inline-start: auto; }
.weigh-empty { margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.weigh-fade-enter-active { transition: opacity 220ms ease, transform 320ms cubic-bezier(.2, 1.3, .4, 1); }
.weigh-fade-leave-active { transition: opacity 140ms ease; }
.weigh-fade-enter-from { opacity: 0; transform: translateY(-6px); }
.weigh-fade-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .weigh-fade-enter-active, .weigh-fade-leave-active { transition: none; } }
</style>

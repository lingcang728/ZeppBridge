<script setup lang="ts">
/* 第三步：核对开始时间和时长。那天已有手表或导入的力量训练时，一点就用它的时间，两边并成一次。想留着下次用就顺手存成模板。 */
import { computed, nextTick, ref } from 'vue';
import FoldTransition from '../../FoldTransition.vue';
import Icon from '../../Icon.vue';
import TimeRow from '../../TimeRow.vue';
import WheelColumn from '../../WheelColumn.vue';
import { tauriApi, toUserMessage } from '../../../composables/useTauriApi';
import { dayKey } from '../../../lib/aiTask/bridgeScale';
import { formatNumber, formatTime } from '../../../lib/format';
import { toBodyMass, bodyMassUnitLabel } from '../../../lib/units';
import { keyDone } from '../../../lib/ime';
import { guessMinutes, minuteSteps, MUSCLE_GROUPS, muscleRoles, sameSession, toTemplate, volumeKg } from '../../../lib/strength/logDraft';
import MuscleFigure from './MuscleFigure.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ busy: boolean; error: string }>();
const emit = defineEmits<{ save: [span: { start: string; end: string }] }>();
const { t, muscleOf } = useExerciseText();
const { day, draft, totalSets, today, templates, loadTemplates } = useStrengthDraft();
/** 一组没做的动作不算练到。 */
const trained = computed(() => draft.value.exercises.filter((one) => one.sets.length));

const pad = (value: number) => String(value).padStart(2, '0');
const clock = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
const MINUTE = 60_000;
/** 没被别的手工录入占着的那几条。 */
const watches = computed(() => today.value.workouts.filter((one) => one.log_id === null || one.log_id === draft.value.logId));

const initial = (): { start: string; minutes: number } => {
  const one = draft.value;
  const between = (from: string, to: string | number) => Math.max(1, Math.round((new Date(to).getTime() - Date.parse(from)) / MINUTE));
  if (one.startTime && one.endTime) return { start: clock(new Date(one.startTime)), minutes: between(one.startTime, one.endTime) };
  const guess = guessMinutes(totalSets.value);
  const elapsed = one.startedAt ? between(one.startedAt, Date.now()) : 0;
  // 真是边练边记的：每组至少过去了四十秒。坐下来补记的没有这么久，按组数估。
  if (one.startedAt && elapsed * 60 >= totalSets.value * 40 && elapsed <= 360) return { start: clock(new Date(one.startedAt)), minutes: elapsed };
  const match = watches.value.length === 1 ? watches.value[0]! : null;
  if (match) return { start: clock(new Date(match.start_time)), minutes: between(match.start_time, match.end_time) };
  // 那天忘了收尾、隔天才来存：开始时间还在，只有时长要估。
  if (one.startedAt && day.value !== dayKey()) return { start: clock(new Date(one.startedAt)), minutes: guess };
  if (one.startedAt) {
    const midnight = new Date(`${day.value}T00:00:00`).getTime();
    const from = Math.max(midnight, Date.now() - guess * MINUTE);
    return { start: clock(new Date(from)), minutes: between(new Date(from).toISOString(), Date.now()) };
  }
  return { start: '18:00', minutes: guess };
};
const first = initial();
const start = ref(first.start);
const minutes = ref(first.minutes);
/** 点了某条记录就用它的准确起止（带秒）；之后再拨滚轮就不算了。 */
const exact = ref<{ id: string; start: string; end: string } | null>(null);

const span = computed(() => {
  if (exact.value) return { start: Date.parse(exact.value.start), end: Date.parse(exact.value.end) };
  const from = new Date(`${day.value}T${start.value}:00`).getTime();
  return { start: from, end: from + minutes.value * MINUTE };
});
const merging = computed(() => watches.value.find((one) => sameSession(span.value, { start: Date.parse(one.start_time), end: Date.parse(one.end_time) })) ?? null);
const copy = (one: (typeof watches.value)[number]) => {
  start.value = clock(new Date(one.start_time));
  minutes.value = Math.max(1, Math.round((Date.parse(one.end_time) - Date.parse(one.start_time)) / MINUTE));
  exact.value = { id: one.workout_id, start: one.start_time, end: one.end_time };
};
const setStart = (value: string) => { exact.value = null; start.value = value; };
const setMinutes = (value: number) => { exact.value = null; minutes.value = value; };
const lengths = computed(() => minuteSteps(minutes.value).map((value) => ({ value, label: formatNumber(value) })));
const volume = computed(() => { const kg = volumeKg(draft.value.exercises); return kg === null ? null : `${formatNumber(Math.round(toBodyMass(kg)))} ${bodyMassUnitLabel()}`; });
const save = () => { if (!props.busy) emit('save', { start: new Date(span.value.start).toISOString(), end: new Date(span.value.end).toISOString() }); };
/* 存为模板：默认用这次练到的部位起名；从模板来的、名字没改就是更新那一个。 */
const naming = ref(false);
const templateName = ref('');
/** 刚存好：按钮上报一声。 */
const templateSaved = ref(false);
const templateError = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
const updating = computed(() => draft.value.template && draft.value.template.name === templateName.value.trim() && templates.value.some((one) => one.id === draft.value.template?.id) ? draft.value.template.id : null);
const nameTemplate = () => {
  naming.value = !naming.value;
  templateError.value = '';
  if (!naming.value) return;
  const roles = muscleRoles(draft.value.exercises);
  templateName.value = draft.value.template?.name ?? MUSCLE_GROUPS.filter((group) => roles.get(group) === 'primary').slice(0, 3).map(muscleOf).join(' · ');
  void nextTick(() => nameInput.value?.select());
};
const storing = ref(false);
const saveTemplate = async () => {
  const name = templateName.value.trim();
  if (storing.value || !name) return;
  storing.value = true; templateError.value = '';
  try {
    const id = await tauriApi.strengthTemplateSave(updating.value, name, toTemplate(draft.value.exercises));
    draft.value.template = { id, name };
    await loadTemplates();
    naming.value = false; templateSaved.value = true;
  } catch (cause) { templateError.value = toUserMessage(cause, t.value.failed); } finally { storing.value = false; }
};
</script>

<template>
  <section class="finish-view" :aria-label="t.when">
    <MuscleFigure :exercises="trained" />
    <div class="facts">
    <div v-if="watches.length" class="watches" role="group" :aria-label="t.sameAs">
      <button v-for="one in watches" :key="one.workout_id" type="button" :class="['watch-pick', { on: merging?.workout_id === one.workout_id }]" :aria-pressed="merging?.workout_id === one.workout_id" @click="copy(one)">
        <Icon :name="one.source ? 'download' : 'watch'" :size="24" /><span><b>{{ formatTime(one.start_time) }}–{{ formatTime(one.end_time) }}</b><small>{{ one.source ? t.imported : t.watch }}</small></span>
        <Icon v-if="merging?.workout_id === one.workout_id" class="tick" name="check" :size="16" />
      </button>
    </div>
    <div class="times">
      <TimeRow :model-value="start" :label="t.start" @update:model-value="setStart" />
      <div class="length"><span>{{ t.minutes }}</span><WheelColumn :items="lengths" :model-value="minutes" :label="t.minutes" @update:model-value="setMinutes" /></div>
    </div>
    <p class="until" aria-live="polite">{{ merging ? t.willMerge : t.until(formatTime(new Date(span.end).toISOString())) }}</p>
    <dl class="totals">
      <div><dt>{{ t.exercises(trained.length) }}</dt><dd>{{ t.sets(totalSets) }}</dd></div>
      <div v-if="volume"><dt>{{ t.volume }}</dt><dd>{{ volume }}</dd></div>
    </dl>
    <div class="keep">
      <button type="button" class="pill-button" :aria-expanded="naming" @click="nameTemplate"><Icon v-if="templateSaved" name="check" :size="14" /><span role="status">{{ templateSaved ? t.templateSaved : t.saveTemplate }}</span></button>
      <FoldTransition>
        <form v-if="naming" class="naming" @submit.prevent="saveTemplate">
          <input ref="nameInput" v-model="templateName" type="text" maxlength="60" autocomplete="off" :placeholder="t.templateName" :aria-label="t.templateName" @keydown.enter="keyDone($event, saveTemplate)" />
          <button type="submit" class="pill-button" :disabled="storing || !templateName.trim()">{{ updating === null ? t.save : t.updateTemplate }}</button>
          <p v-if="templateError" class="trouble" role="alert">{{ templateError }}</p>
        </form>
      </FoldTransition>
    </div>
    <p v-if="error" class="trouble" role="alert">{{ error }}</p>
    <button type="button" class="button primary save" :disabled="busy" @click="save">{{ draft.logId === null ? t.saveLog : t.saveChanges }}</button>
    </div>
  </section>
</template>

<style scoped>
.finish-view { display: grid; grid-template-columns: minmax(0, 10fr) minmax(0, 13fr); grid-template-rows: minmax(0, 1fr); gap: 26px; height: 100%; min-height: 0; }
.facts { display: flex; flex-direction: column; gap: 14px; min-width: 0; margin: -4px; padding: 4px; overflow: hidden auto; }
.watches { display: grid; gap: 6px; }
.watch-pick { display: flex; align-items: center; gap: 12px; min-height: 54px; padding: 8px 14px; border: 0; border-radius: 20px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; transition: background var(--dur-base) ease; }
.watch-pick:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.watch-pick.on { background: color-mix(in srgb, var(--ink) 13%, transparent); }
.watch-pick:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.watch-pick span { display: grid; flex: 1; }
.watch-pick b { font-weight: 600; font-variant-numeric: tabular-nums; }
.watch-pick small { color: var(--muted); font-size: var(--fs-xs); }
.tick { color: var(--accent); }
.times { display: grid; gap: 4px; padding: 6px 16px 12px; border-radius: 24px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.length { display: grid; grid-template-columns: minmax(0, 1fr) minmax(96px, 150px); align-items: center; gap: 12px; font-size: var(--fs-sm); }
.until { margin: 0; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.totals { display: flex; flex-wrap: wrap; gap: 10px 32px; margin: 0; }
.totals dt { color: var(--muted); font-size: var(--fs-xs); }
.totals dd { margin: 2px 0 0; font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; }
.trouble { margin: 0; color: var(--warning); font-size: var(--fs-sm); }
.keep { display: grid; justify-items: start; gap: 10px; }
.naming { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
.naming input { flex: 1; min-width: 0; min-height: 44px; padding: 0 16px; border: 0; border-radius: 22px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; font-size: var(--fs-sm); outline: none; transition: background var(--dur-fast) ease; }
.naming input:focus { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.save { flex: none; min-height: 54px; margin-top: auto; border-radius: 27px; font-size: var(--fs-md); }
@media (max-width: 760px) { .finish-view { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; height: auto; max-height: 100%; overflow: hidden auto; } .facts { margin: 0; padding: 0; overflow: visible; } }
</style>

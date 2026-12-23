<script setup lang="ts">
/* 记一次体检：抽血日期和 9 项数值。化验单是美制单位的可以切过去填，存下来统一成国际单位。 */
import { computed, reactive, ref, watch } from 'vue';
import type { BloodTest, LabValues } from '../../types/bodyAge';
import { localDateString } from '../../lib/format';
import { toUserMessage } from '../../lib/bridge';
import { useConfirm } from '../../composables/useConfirm';
import ObjectArt from '../art/ObjectArt.vue';
import DateRows from '../DateRows.vue';
import ModalDialog from '../ModalDialog.vue';
import SegmentTrack from '../SegmentTrack.vue';
import { LAB_FIELDS, parseLab, shownLab, storedLab, type LabKey, type LabUnits } from './bloodUnits';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{
  test: BloodTest | null; origin?: HTMLElement | null;
  save: (drawnOn: string, values: LabValues, previous: BloodTest | null) => Promise<void>;
  remove: (id: number) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const t = useBodyAgeText();
const confirm = useConfirm();
const today = localDateString(new Date());
const drawnOn = ref(props.test?.drawnOn ?? today);
const units = ref<LabUnits>('si');
const text = reactive(Object.fromEntries(LAB_FIELDS.map((field) => [field.key, props.test ? shownLab(props.test.values[field.key], field, 'si') : ''])) as Record<LabKey, string>);
const unitItems = computed(() => (['si', 'us'] as const).map((value) => ({ value, label: t.value.blood[value] })));
/* 切单位时把已经填的一起换过去，不用重填。 */
watch(units, (next, before) => {
  for (const field of LAB_FIELDS) {
    const value = parseLab(text[field.key]);
    if (value !== null && field.factor !== 1) text[field.key] = shownLab(storedLab(value, field, before), field, next);
  }
});
const busy = ref(false);
const error = ref('');
const asked = ref(false);
const submit = async () => {
  asked.value = true;
  error.value = '';
  const filled = LAB_FIELDS.map((field) => [field.key, parseLab(text[field.key]), field] as const);
  if (filled.some(([, value]) => value === null)) { error.value = t.value.blood.missing; return; }
  busy.value = true;
  try {
    await props.save(drawnOn.value, Object.fromEntries(filled.map(([key, value, field]) => [key, storedLab(value!, field, units.value)])) as unknown as LabValues, props.test);
    emit('close');
  } catch (cause) {
    error.value = toUserMessage(cause, t.value.loadFailed);
  } finally {
    busy.value = false;
  }
};
/** 回车跳到下一行，最后一行回车就保存。 */
const next = (event: KeyboardEvent) => {
  const all = [...(event.currentTarget as HTMLElement).closest('.sheet')!.querySelectorAll('input')], to = all[all.indexOf(event.currentTarget as HTMLInputElement) + 1];
  if (to) to.focus(); else void submit();
};
const drop = async () => {
  if (!props.test || !await confirm({ text: t.value.blood.removeAsk, confirm: 'delete', danger: true })) return;
  busy.value = true;
  try { await props.remove(props.test.id); emit('close'); } catch (cause) { error.value = toUserMessage(cause, t.value.loadFailed); } finally { busy.value = false; }
};
</script>

<template>
  <ModalDialog labelledby="blood-test-form" :max-width="500" :origin="origin" @close="emit('close')">
    <form class="form" novalidate @submit.prevent="submit">
      <header><ObjectArt name="body-blood" :size="48" /><h2 id="blood-test-form">{{ t.blood.editTitle }}</h2><SegmentTrack v-model="units" :items="unitItems" compact :aria-label="t.blood.units" /></header>
      <DateRows v-model:start="drawnOn" :start-label="t.blood.date" :max="today" />
      <!-- 照着化验单一行一行填：左边项目，右边数值和单位。 -->
      <div class="sheet">
        <label v-for="field in LAB_FIELDS" :key="field.key">
          <span>{{ t.blood.fields[field.key] }}</span>
          <input v-model="text[field.key]" class="tabular-nums" type="text" inputmode="decimal" autocomplete="off" maxlength="12" :disabled="busy" :placeholder="shownLab(field.example, field, units)" :aria-invalid="(asked && parseLab(text[field.key]) === null) || undefined" @keydown.enter.prevent="next">
          <i aria-hidden="true">{{ field[units] }}</i>
        </label>
      </div>
      <footer>
        <p v-if="error" class="field-error" role="alert">{{ error }}</p><p v-else class="hint">{{ t.blood.privacy }}</p>
        <button v-if="test" type="button" class="button button-danger" :disabled="busy" @click="drop">{{ t.blood.remove }}</button>
        <button type="button" class="button button-secondary" :disabled="busy" @click="emit('close')">{{ t.blood.cancel }}</button>
        <button type="submit" class="button button-primary" :disabled="busy">{{ t.blood.save }}</button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.form { display: grid; gap: var(--space-4); }
h2 { margin: 0; font-size: var(--fs-xl); font-weight: 600; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
header h2 { flex: 1; min-width: 0; }
.sheet { padding: 4px 18px; border-radius: 18px; background: var(--mat-inset); }
label { display: grid; grid-template-columns: minmax(0, 1fr) 96px 62px; align-items: center; gap: 0 10px; min-height: 42px; color: var(--ink); font-size: var(--fs-sm); line-height: 1.3; cursor: text; }
label + label { border-top: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); }
label span { min-width: 0; hyphens: auto; overflow-wrap: anywhere; }
label i { color: var(--muted); font-size: var(--fs-xs); font-style: normal; }
input { width: 100%; min-width: 0; padding: 7px 10px; border: 0; border-radius: 10px; background: none; color: var(--ink); font: inherit; font-size: var(--fs-md); font-weight: 650; text-align: end; outline: none; }
input::placeholder { color: var(--subtle); font-weight: 400; opacity: .7; }
label:hover input { background: color-mix(in srgb, var(--ink) 5%, transparent); }
input:focus { background: color-mix(in srgb, var(--ink) 9%, transparent); box-shadow: 0 0 0 2px var(--focus); }
input[aria-invalid] { box-shadow: 0 0 0 2px var(--heart); }
footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 10px; }
footer p { flex: 1 1 160px; margin: 0; }
.hint { color: var(--subtle); font-size: var(--fs-xs); }
.field-error { color: var(--heart); font-size: var(--fs-sm); }
</style>

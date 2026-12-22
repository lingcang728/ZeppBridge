<script setup lang="ts">
/* 四个营养数：显示的是实际吃下的，点进去能改，改过的写「已修改」。没有读数是空的，不是 0。 */
import { reactive } from 'vue';
import { eaten, NUTRIENTS, parseAmount, roundShown, setEaten, sourceNote, type Dish } from '../../../lib/food/model';
import type { NutrientKey } from '../../../types/food';
import { keyDone } from '../../../lib/ime';
import { useMealText } from './meal.i18n';

const props = defineProps<{ dish: Dish }>();
const t = useMealText();
/** 正在打的字；离开输入框才算数。 */
const typing = reactive<Partial<Record<NutrientKey, string>>>({});
const shown = (key: NutrientKey) => typing[key] ?? String(roundShown(eaten(props.dish, key), key) ?? '');
const bad = (key: NutrientKey) => typing[key] !== undefined && parseAmount(typing[key]!) === undefined;
const note = (key: NutrientKey) => {
  const source = sourceNote(props.dish, key);
  if (!source) return '';
  return source === 'user' && props.dish.origin === 'manual' ? t.value.typed : t.value.sources[source];
};
const commit = (key: NutrientKey) => {
  const text = typing[key];
  delete typing[key];
  if (text === undefined) return;
  const value = parseAmount(text);
  if (value !== undefined) setEaten(props.dish, key, value);
};
const unit = (key: NutrientKey) => (key === 'intake_calories' ? 'kcal' : 'g');
</script>

<template>
  <div class="cells">
    <label v-for="key in NUTRIENTS" :key="key" class="cell">
      <span class="cell-name">{{ t.nutrients[key] }}</span>
      <span class="cell-value">
        <input :class="['cell-input', { bad: bad(key) }]" type="text" inputmode="decimal" autocomplete="off" placeholder="—" :value="shown(key)" :size="Math.max(2, shown(key).length)" :aria-invalid="bad(key) || undefined"
          @input="typing[key] = ($event.target as HTMLInputElement).value" @blur="commit(key)" @keydown.enter="keyDone($event, () => commit(key))">
        <span class="cell-unit">{{ unit(key) }}</span>
      </span>
      <span class="cell-note">{{ note(key) }}</span>
    </label>
  </div>
</template>

<style scoped>
.cells { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--line); padding-top: 16px; }
.cell { display: grid; align-content: start; gap: 4px; min-width: 0; padding: 0 14px; cursor: text; }
.cell:first-child { padding-left: 2px; }
.cell + .cell { border-left: 1px solid var(--line); }
.cell-name { color: var(--muted); font-size: var(--fs-xs); }
.cell-value { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
.cell-input { width: auto; min-width: 0; max-width: 100%; padding: 1px 4px; margin-left: -5px; border: 1px solid transparent; border-radius: 8px; background: none; color: var(--ink); font-family: var(--font-mono); font-size: 25px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; field-sizing: content; }
.cell-input:hover { background: var(--mat-inset); }
.cell-input:focus { border-color: var(--focus); outline: none; background: var(--mat-inset); }
.cell-input.bad { border-color: var(--danger); }
.cell-unit { color: var(--muted); font-size: var(--fs-xs); }
.cell-note { min-height: 1.5em; color: var(--subtle); font-size: var(--fs-2xs); line-height: 1.4; }
@media (max-width: 640px) {
  .cells { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 14px; }
  .cell:nth-child(odd) { padding-left: 2px; border-left: 0; }
}
</style>

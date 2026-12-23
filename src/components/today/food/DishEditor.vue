<script setup lang="ts">
/* 核对一道菜：图、名字、份数、实际吃了多少、四个营养数。手动、常用、条码、AI 结果都落在这一张上。 */
import { computed, ref } from 'vue';
import Icon from '../../Icon.vue';
import DishPicture from './DishPicture.vue';
import EatenSlider from './EatenSlider.vue';
import IngredientList from './IngredientList.vue';
import MacroMix from './MacroMix.vue';
import NutrientCells from './NutrientCells.vue';
import { formatNumber } from '../../../lib/format';
import { parseAmount, setPortion } from '../../../lib/food/model';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
const dish = computed(() => meal.dish!);
const profile = computed(() => dish.value.profile);
/** 手动记的先挑一张像的图，不留一只空盘子让人猜。 */
const choosing = ref(dish.value.origin === 'manual' && !profile.value.category);
const photo = computed(() => (meal.editing ? meal.editing.thumb : meal.tab === 'ai' ? meal.photo?.url ?? null : null));
const favorite = computed(() => Boolean(meal.isFavorite(dish.value)));
const count = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });
const whole = computed(() => {
  const energy = profile.value.nutrients.intake_calories;
  return energy ? formatNumber(Math.round(energy.value * dish.value.servings)) : null;
});
/** 右上角那个小标：这道菜的数主要从哪来。 */
const origin = computed(() => {
  const source = profile.value.nutrients.intake_calories?.source;
  if (dish.value.origin === 'barcode' && source === 'database') return t.value.productSource;
  return source && source !== 'user' ? t.value.sources[source] : '';
});
const step = (by: number) => { dish.value.servings = Math.min(50, Math.max(0.5, Math.round((dish.value.servings + by) * 2) / 2)); };
const pack = computed(() => meal.packs.get(dish.value.key));
const portions = computed(() => [
  { label: t.value.oneServing, amount: pack.value?.serving ?? null },
  { label: t.value.wholePack, amount: pack.value?.pack ?? null },
].filter((item): item is { label: string; amount: number } => item.amount !== null));
const portionTyped = (event: Event) => {
  const field = event.target as HTMLInputElement;
  const value = parseAmount(field.value);
  if (value) setPortion(dish.value, Math.min(20_000, value));
  field.value = String(profile.value.portionAmount ?? '');
};
</script>

<template>
  <div class="editor">
    <div v-if="meal.dishes.length > 1" class="dishes">
      <span v-for="(item, index) in meal.dishes" :key="item.key" :class="['dish-chip', { on: item === meal.dish }]">
        <button type="button" class="dish-name" :aria-pressed="item === meal.dish" @click="meal.draft.active = index">{{ item.profile.name || t.unnamed }}</button>
        <button type="button" class="dish-drop" :aria-label="t.removeDish(item.profile.name)" @click="meal.removeDish(index)"><Icon name="x" :size="13" /></button>
      </span>
      <button type="button" class="pill-button quiet add" @click="meal.addAnother()"><Icon name="plus" :size="15" />{{ t.addDish }}</button>
    </div>

    <div class="main">
      <DishPicture v-model:open="choosing" :category="profile.category" :photo="photo" @update:category="profile.category = $event" />
      <div class="facts">
        <div class="name-row">
          <textarea v-model="profile.name" class="name" rows="1" maxlength="120" :placeholder="t.namePlaceholder" :aria-label="t.name" @keydown.enter.prevent />
          <button type="button" :class="['star', { on: favorite }]" :disabled="!profile.name.trim()" :title="favorite ? t.unfavorite : t.favorite" :aria-label="favorite ? t.unfavorite : t.favorite" :aria-pressed="favorite" @click="meal.toggleFavorite(dish)">
            <Icon name="star" :size="19" />
          </button>
        </div>
        <p v-if="profile.spec || origin" class="spec"><span v-if="profile.spec">{{ profile.spec }}</span><span v-if="origin" class="origin">{{ origin }}</span></p>
        <div class="amounts">
          <span class="stepper" role="group" :aria-label="t.servings">
            <button type="button" :aria-label="t.fewer" :disabled="dish.servings <= 0.5" @click="step(dish.servings <= 1 ? -0.5 : -1)"><span aria-hidden="true">−</span></button>
            <output class="tabular-nums">{{ t.servingCount(count(dish.servings)) }}</output>
            <button type="button" :aria-label="t.more" :disabled="dish.servings >= 50" @click="step(dish.servings < 1 ? 0.5 : 1)"><span aria-hidden="true">+</span></button>
          </span>
          <span v-if="whole" class="whole tabular-nums">{{ t.whole(whole) }}</span>
          <button v-if="meal.dishes.length === 1 && !meal.editing && meal.tab !== 'ai'" type="button" class="pill-button quiet add" @click="meal.addAnother()"><Icon name="plus" :size="15" />{{ t.addDish }}</button>
        </div>
        <div v-if="profile.portionAmount" class="portion">
          <label><span>{{ t.portion }}</span>
            <input class="mat-field tabular-nums" type="text" inputmode="decimal" :value="profile.portionAmount" @change="portionTyped"></label>
          <span class="unit">{{ profile.portionUnit }}</span>
          <button v-for="item in portions" :key="item.label" type="button" :class="['pill-button', 'quiet', { chosen: item.amount === profile.portionAmount }]" @click="setPortion(dish, item.amount)">{{ item.label }} {{ count(item.amount) }} {{ profile.portionUnit }}</button>
        </div>
        <EatenSlider v-model="dish.eatenPercent" :label="t.eaten" />
        <p v-if="dish.confidence === 'low'" class="doubt"><Icon name="info" :size="15" />{{ t.lowConfidence }}</p>
      </div>
    </div>

    <MacroMix v-if="dish.origin === 'manual'" :key="`mix-${dish.key}`" :dish="dish" />
    <NutrientCells v-else :key="dish.key" :dish="dish" />
    <IngredientList v-if="dish.origin === 'manual'" :key="`items-${dish.key}`" :dish="dish" />
    <div v-if="meal.editing" class="review">
      <button type="button" class="pill-button" :disabled="meal.busy !== null" @click="meal.copyForAi()"><Icon name="spark" :size="15" />{{ t.review }}</button>
      <button type="button" class="pill-button quiet" :disabled="meal.busy !== null" @click="meal.pasteFromAi()">{{ t.pasteReview }}</button>
    </div>
  </div>
</template>

<style scoped>
.editor { display: grid; align-content: start; gap: 16px; min-width: 0; }
.dishes { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dish-chip { display: inline-flex; align-items: center; max-width: 100%; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); }
.dish-chip.on { background: var(--cap-thumb); box-shadow: var(--cap-thumb-rim); color: var(--cap-ink); }
.dish-name { min-width: 0; max-width: 240px; padding: 6px 2px 6px 14px; overflow: hidden; border: 0; background: none; color: inherit; font: inherit; font-size: var(--fs-xs); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.dish-drop { display: grid; flex: none; place-items: center; width: 28px; height: 32px; padding: 0; border: 0; background: none; color: var(--subtle); cursor: pointer; }
.dish-drop:hover { color: var(--ink); }
.add { margin-left: auto; }
.main { display: grid; grid-template-columns: 180px minmax(0, 1fr); align-items: center; gap: 26px; }
.facts { display: grid; gap: 12px; min-width: 0; }
.name-row { display: flex; align-items: flex-start; gap: 8px; }
.name { flex: 1 1 auto; min-width: 0; padding: 3px 8px; margin: 0 0 0 -9px; border: 1px solid transparent; border-radius: 10px; background: none; color: var(--ink); font: inherit; font-size: 26px; font-weight: 700; line-height: 1.25; resize: none; field-sizing: content; }
.name:hover { background: var(--mat-inset); }
.name:focus { border-color: var(--focus); outline: none; background: var(--mat-inset); }
.star { display: grid; flex: none; place-items: center; width: 38px; height: 38px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; transition: transform var(--dur-fast) var(--ease-out); }
.star:hover:not(:disabled) { background: var(--mat-inset); color: var(--ink); }
.star:active:not(:disabled) { transform: scale(.9); }
.star:disabled { opacity: .4; cursor: default; }
.star.on { color: var(--warning); }
.star.on :deep(path), .star.on :deep(polygon) { fill: currentColor; }
.spec { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: -8px 0 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.45; }
.origin { margin-left: auto; color: var(--subtle); }
.amounts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; color: var(--muted); font-size: var(--fs-sm); }
.stepper { display: inline-flex; align-items: center; padding: 3px; border-radius: 999px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.stepper button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); font: inherit; font-size: var(--fs-2xl); line-height: 1; cursor: pointer; }
.stepper button:hover:not(:disabled) { background: var(--cap-thumb); box-shadow: var(--cap-thumb-rim); }
.stepper button:disabled { opacity: .35; cursor: default; }
.stepper output { min-width: 4.4em; color: var(--ink); font-weight: 600; text-align: center; white-space: nowrap; }
.portion { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); font-size: var(--fs-sm); }
.portion label { display: inline-flex; align-items: center; gap: 10px; }
.portion .mat-field { width: 84px; }
.portion .chosen { background: var(--cap-thumb); box-shadow: var(--cap-thumb-rim); color: var(--cap-ink); }
.doubt { display: flex; align-items: center; gap: 7px; margin: 0; color: var(--muted); font-size: var(--fs-xs); }
.doubt :deep(svg) { flex: none; color: var(--warning); }
.review { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 640px) { .main { grid-template-columns: minmax(0, 1fr); justify-items: center; gap: 14px; } .facts { width: 100%; } }
</style>

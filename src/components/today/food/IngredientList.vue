<script setup lang="ts">
/* 按食材加出一道菜：找食材、填克数，营养自己加出来（USDA 的公开数据，离线）。 */
import { computed, ref } from 'vue';
import Icon from '../../Icon.vue';
import { COMMON_FOODS, commonFood, type CommonFood } from '../../../lib/food/commonFoods';
import { commonFoodNames } from '../../../lib/food/commonFoods.i18n';
import { parseAmount, recipeNutrients, type Dish } from '../../../lib/food/model';
import { imeBusy, keyDone } from '../../../lib/ime';
import { useMessages } from '../../../i18n';
import { useMealText } from './meal.i18n';

const props = defineProps<{ dish: Dish }>();
const t = useMealText();
const names = useMessages(commonFoodNames);
const open = ref(props.dish.profile.items.length > 0);
const query = ref('');
const items = computed(() => props.dish.profile.items);
const nameOf = (id: string) => { const food = commonFood(id); return food ? names.value[food.key] : id; };
const matches = computed(() => {
  const words = query.value.trim().toLocaleLowerCase();
  const used = new Set(items.value.map((item) => item.foodId));
  return COMMON_FOODS.filter((food) => !used.has(food.id) && (!words || names.value[food.key].toLocaleLowerCase().includes(words))).slice(0, words ? 8 : 4);
});
const recount = () => { props.dish.profile.nutrients = recipeNutrients(items.value); };
const add = (food: CommonFood) => { items.value.push({ foodId: food.id, grams: 100 }); query.value = ''; recount(); };
const setGrams = (index: number, event: Event) => {
  const field = event.target as HTMLInputElement;
  const value = parseAmount(field.value);
  if (value) items.value[index]!.grams = Math.min(20_000, value);
  field.value = String(items.value[index]!.grams);
  recount();
};
const drop = (index: number) => { items.value.splice(index, 1); recount(); };
const searchKey = (event: KeyboardEvent) => { if (!imeBusy(event)) keyDone(event, () => { if (query.value.trim() && matches.value[0]) add(matches.value[0]); }); };
</script>

<template>
  <section class="ingredients">
    <button type="button" class="heading" :aria-expanded="open" @click="open = !open"><Icon name="chevron-right" :size="16" :class="{ turned: open }" />{{ t.ingredients }}</button>
    <div :class="['fold', { open }]" :inert="!open || undefined" :aria-hidden="!open">
      <div class="clip"><div class="body">
        <ul v-if="items.length" class="rows">
          <li v-for="(item, index) in items" :key="item.foodId">
            <span>{{ nameOf(item.foodId) }}</span>
            <input class="mat-field tabular-nums" type="text" inputmode="decimal" :value="item.grams" :aria-label="t.grams(nameOf(item.foodId))" @change="setGrams(index, $event)"><span class="unit">g</span>
            <button type="button" class="drop" :aria-label="t.removeIngredient(nameOf(item.foodId))" @click="drop(index)"><Icon name="x" :size="15" /></button>
          </li>
        </ul>
        <input v-model="query" class="mat-field" type="search" autocomplete="off" :placeholder="t.ingredientSearch" :aria-label="t.ingredientSearch" @keydown.enter="searchKey">
        <div v-if="matches.length" class="found">
          <button v-for="food in matches" :key="food.id" type="button" class="pill-button quiet" @click="add(food)"><Icon name="plus" :size="14" />{{ names[food.key] }}</button>
        </div>
        <p v-else class="none">{{ t.ingredientNone }}</p>
      </div></div>
    </div>
  </section>
</template>

<style scoped>
.heading { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px 4px 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
.heading:hover { color: var(--ink); }
.heading :deep(svg) { transition: transform var(--dur-base) var(--ease-out); }
.heading :deep(svg.turned) { transform: rotate(90deg); }
.fold { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 300ms cubic-bezier(.2, .9, .25, 1); }
.fold.open { grid-template-rows: 1fr; }
.clip { min-width: 0; min-height: 0; overflow: hidden; }
.body { display: grid; gap: 10px; padding: 10px 1px 2px; }
.rows { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.rows li { display: grid; grid-template-columns: minmax(0, 1fr) 84px auto 30px; align-items: center; gap: 8px; font-size: var(--fs-sm); }
.unit { color: var(--muted); }
.drop { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; }
.drop:hover { background: var(--mat-inset); color: var(--ink); }
.found { display: flex; flex-wrap: wrap; gap: 4px; }
.none { margin: 0; color: var(--muted); font-size: var(--fs-xs); }
@media (prefers-reduced-motion: reduce) { .fold, .heading :deep(svg) { transition: none; } }
</style>

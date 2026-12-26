<script setup lang="ts">
/* 一天里吃过的：Zepp 同步来的（云朵）和自己记的（食物图）排在一起，区别写在标题旁的「?」里。
 * 两边重复了由用户挑一条不算，不替他合并；Zepp 的只能不算，不能删。 */
import { computed, onBeforeUnmount, ref } from 'vue';
import Icon from '../../Icon.vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { formatNumber } from '../../../lib/format';
import { MEALS, NUTRIENTS } from '../../../lib/food/model';
import { photoUrl } from '../../../lib/food/photo';
import { tauriApi as backend } from '../../../composables/useTauriApi';
import type { FoodDayItem, MealType } from '../../../types/food';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
const items = computed(() => meal.day?.items ?? []);
const nameOf = (item: FoodDayItem) => item.entry.foodName || item.entry.foodText || t.value.unnamed;
const mealOf = (item: FoodDayItem) => {
  const type = item.local?.mealType ?? item.entry.mealType?.toLowerCase();
  return MEALS.includes(type as MealType) ? t.value.meals[type as MealType] : '';
};
const clock = (item: FoodDayItem) => {
  if (item.local) return item.local.eatenAt.slice(11, 16);
  return /[T ](\d\d:\d\d)/.exec(item.entry.mealtime ?? '')?.[1] ?? '';
};
const detail = (item: FoodDayItem) => [
  [mealOf(item), clock(item)].filter(Boolean).join(' '),
  item.local && item.local.eatenPercent < 100 ? t.value.ate(formatNumber(item.local.eatenPercent / 100, { style: 'percent' })) : '',
  item.hidden ? t.value.hidden : '',
].filter(Boolean).join(' · ');
const kcal = (item: FoodDayItem) => { const value = item.entry.nutrients.intake_calories; return value === undefined ? '—' : formatNumber(Math.round(value)); };
const total = (key: typeof NUTRIENTS[number]) => { const value = meal.day?.totals[key]; return value === undefined ? '—' : formatNumber(Math.round(value)); };

/** 要删的那一条：第一下变成「确定删除」，第二下才删。 */
const asking = ref<string | null>(null);
const drop = (item: FoodDayItem) => {
  const key = item.entry.entryKey ?? null;
  if (asking.value !== key) { asking.value = key; return; }
  asking.value = null;
  void meal.remove(item);
};

const thumbs = ref<Record<string, string>>({});
const asked = new Set<string>();
let alive = true;
const thumb = (item: FoodDayItem) => {
  const id = item.local?.photoId;
  if (!id) return undefined;
  if (!asked.has(id)) {
    asked.add(id);
    void backend.foodPhoto(id).then((found) => { if (found && alive) thumbs.value = { ...thumbs.value, [id]: photoUrl(found) }; }).catch(() => undefined);
  }
  return thumbs.value[id];
};
onBeforeUnmount(() => { alive = false; for (const url of Object.values(thumbs.value)) URL.revokeObjectURL(url); });
</script>

<template>
  <div class="day">
    <dl class="totals">
      <div v-for="key in NUTRIENTS" :key="key"><dt>{{ t.nutrients[key] }}</dt><dd class="tabular-nums">{{ total(key) }} <small>{{ key === 'intake_calories' ? 'kcal' : 'g' }}</small></dd></div>
    </dl>
    <ul v-if="items.length" class="list">
      <li v-for="(item, index) in items" :key="item.entry.entryKey ?? index" :class="['item', { off: item.hidden }]">
        <img v-if="thumb(item)" class="thumb" :src="thumb(item)" alt="" width="44" height="44">
        <ObjectArt v-else-if="item.local?.category" :name="`food-${item.local.category}`" :size="44" flat />
        <span v-else class="plate" aria-hidden="true"><ObjectArt v-if="!item.local" name="zepp-cloud" :size="26" flat /></span>
        <div class="text"><b>{{ nameOf(item) }}</b><span class="tabular-nums">{{ detail(item) }}</span></div>
        <span class="energy tabular-nums">{{ kcal(item) }} <small>kcal</small></span>
        <div class="actions">
          <template v-if="item.local">
            <button type="button" class="icon" :title="t.edit" :aria-label="`${t.edit} ${nameOf(item)}`" @click="meal.edit(item)"><Icon name="edit" :size="17" /></button>
            <button v-if="asking !== item.entry.entryKey" type="button" class="icon" :title="t.remove" :aria-label="`${t.remove} ${nameOf(item)}`" @click="drop(item)"><Icon name="trash" :size="17" /></button>
            <button v-else type="button" class="pill-button confirm" :disabled="meal.busy !== null" @click="drop(item)" @blur="asking = null">{{ t.confirmRemove }}</button>
          </template>
          <button v-else-if="item.entry.entryKey" type="button" class="pill-button" :disabled="meal.busy !== null" @click="meal.setHidden(item, !item.hidden)"><Icon :name="item.hidden ? 'undo' : 'eye-off'" :size="15" />{{ item.hidden ? t.restore : t.hide }}</button>
        </div>
      </li>
    </ul>
    <p v-else-if="meal.day" class="empty">{{ t.dayEmpty }}</p>
    <button type="button" class="pill-button more" @click="meal.showEntry()"><Icon name="plus" :size="15" />{{ t.addMore }}</button>
  </div>
</template>

<style scoped>
.day { display: grid; align-content: start; gap: 14px; min-width: 0; }
.totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 14px 18px; border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
dt { color: var(--muted); font-size: var(--fs-xs); }
dd { margin: 0; font-family: var(--font-num); font-size: var(--fs-3xl); font-weight: 600; }
small { color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-xs); font-weight: 400; }
.list { display: grid; margin: 0; padding: 0; list-style: none; }
.item { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto; align-items: center; gap: 14px; padding: 10px 2px; }
.item + .item { border-top: 1px solid var(--line); }
.item.off > :not(.actions) { opacity: .5; }
.thumb { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; }
.plate { display: grid; place-items: center; color: var(--subtle); width: 38px; height: 38px; margin: auto; border-radius: 50%; background: var(--mat-inset); box-shadow: inset 0 0 0 1px var(--mat-line-hover); }
.text { display: grid; gap: 2px; min-width: 0; }
.text b { font-size: var(--fs-sm); font-weight: 600; line-height: 1.35; }
.text span { color: var(--muted); font-size: var(--fs-xs); }
.energy { font-family: var(--font-num); font-size: var(--fs-md); font-weight: 600; white-space: nowrap; }
.actions { display: flex; align-items: center; justify-content: flex-end; gap: 2px; min-width: 76px; }
.icon { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; }
.icon:hover { background: var(--mat-inset); color: var(--ink); }
.confirm { color: var(--danger); }
.empty { margin: 60px 0; color: var(--muted); font-size: var(--fs-sm); text-align: center; }
.more { justify-self: center; }
@media (max-width: 640px) { .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); } .item { grid-template-columns: 44px minmax(0, 1fr) auto; } .actions { grid-column: 2 / -1; } }
</style>

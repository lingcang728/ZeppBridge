<script setup lang="ts">
/* 常用和最近吃过的：点一张就带着上次的数进核对卡。 */
import Icon from '../../Icon.vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { formatNumber } from '../../../lib/format';
import type { FoodProfile } from '../../../types/food';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
const energy = (item: FoodProfile) => {
  const value = item.nutrients.intake_calories?.value;
  return value === undefined ? t.value.noKcal : `${formatNumber(Math.round(value))} kcal`;
};
</script>

<template>
  <div class="quick">
    <section v-if="meal.quick.favorites.length">
      <h3>{{ t.favorites }}</h3>
      <ul class="cards">
        <li v-for="item in meal.quick.favorites" :key="item.id" class="card">
          <button type="button" class="pick" @click="meal.pickProfile(item)">
            <ObjectArt v-if="item.category" :name="`food-${item.category}`" :size="64" /><span v-else class="plate" aria-hidden="true"></span>
            <span class="text"><b>{{ item.name }}</b><span class="tabular-nums">{{ energy(item) }}</span></span>
          </button>
          <button type="button" class="unstar" :title="t.unfavorite" :aria-label="`${t.unfavorite} ${item.name}`" @click="meal.dropFavorite(item.id)"><Icon name="star" :size="16" /></button>
        </li>
      </ul>
    </section>
    <section v-if="meal.quick.recent.length">
      <h3>{{ t.recent }}</h3>
      <ul class="rows">
        <li v-for="(item, index) in meal.quick.recent" :key="index">
          <button type="button" class="row" @click="meal.pickProfile(item)">
            <ObjectArt v-if="item.category" :name="`food-${item.category}`" :size="40" flat /><span v-else class="plate is-small" aria-hidden="true"></span>
            <b>{{ item.name }}</b><span class="tabular-nums">{{ energy(item) }}</span><Icon name="plus" :size="16" />
          </button>
        </li>
      </ul>
    </section>
    <div v-if="!meal.quick.favorites.length && !meal.quick.recent.length" class="empty">
      <ObjectArt name="food-breakfast" :size="120" />
      <p>{{ t.noQuick }}</p>
      <button type="button" class="pill-button" @click="meal.setTab('manual')"><Icon name="edit" :size="15" />{{ t.tabs.manual }}</button>
    </div>
  </div>
</template>

<style scoped>
.quick { display: grid; align-content: start; gap: 18px; min-width: 0; }
h3 { margin: 0 0 8px; color: var(--muted); font-size: var(--fs-xs); font-weight: 600; }
ul { margin: 0; padding: 0; list-style: none; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
.card { position: relative; min-width: 0; border-radius: var(--radius-md); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); transition: transform var(--dur-fast) var(--ease-out); }
.card:has(.pick:active) { transform: scale(.98); }
.pick { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: 12px; width: 100%; height: 100%; min-height: 92px; padding: 12px 34px 12px 14px; border: 0; border-radius: inherit; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.pick:hover { background: var(--glass-press); }
.text { display: grid; gap: 3px; min-width: 0; }
b { font-size: var(--fs-sm); font-weight: 600; line-height: 1.35; }
.text b { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
.text span, .row > span { color: var(--muted); font-size: var(--fs-xs); white-space: nowrap; }
.unstar { position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--warning); cursor: pointer; }
.unstar :deep(path), .unstar :deep(polygon) { fill: currentColor; }
.unstar:hover { background: var(--mat-inset); }
.rows { display: grid; }
.row { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto 18px; align-items: center; gap: 12px; width: 100%; padding: 7px 8px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.row:hover { background: var(--mat-inset); }
.row b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row :deep(svg) { color: var(--subtle); }
.plate { width: 56px; height: 56px; margin: auto; border-radius: 50%; background: var(--mat-inset); box-shadow: inset 0 0 0 1px var(--mat-line-hover); }
.plate.is-small { width: 34px; height: 34px; }
.empty { display: grid; place-items: center; align-content: center; gap: 14px; min-height: 340px; color: var(--muted); font-size: var(--fs-sm); text-align: center; }
.empty p { margin: 0; }
</style>

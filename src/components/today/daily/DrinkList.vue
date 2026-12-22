<script setup lang="ts">
/* 这一天喝过的，一杯一枚：图、时间、量，点叉删掉。 */
import ObjectArt from '../../art/ObjectArt.vue';
import Icon from '../../Icon.vue';
import { drinkArt } from '../../../lib/caffeine';
import { formatNumber, formatTime } from '../../../lib/format';
import type { Drink } from '../../../types/dailyLog';
import { useDailyText } from './daily.i18n';

defineProps<{ drinks: Drink[]; caffeine?: boolean }>();
defineEmits<{ remove: [Drink] }>();
const t = useDailyText();
const nameOf = (drink: Drink) => drink.name || t.value.drinks[drink.kind];
</script>

<template>
  <ul v-if="drinks.length" class="drink-list">
    <li v-for="drink in drinks" :key="drink.id">
      <ObjectArt v-if="drinkArt(drink.kind)" :name="drinkArt(drink.kind)" :size="40" flat />
      <Icon v-else name="edit" :size="18" />
      <span><strong>{{ nameOf(drink) }}</strong><small>{{ formatTime(drink.drunk_at) }} · {{ caffeine ? `${formatNumber(drink.caffeine_mg)} mg` : `${formatNumber(drink.volume_ml ?? 0)} mL` }}</small></span>
      <button type="button" :aria-label="t.remove(nameOf(drink))" :title="t.remove(nameOf(drink))" @click="$emit('remove', drink)"><Icon name="x" :size="13" /></button>
    </li>
  </ul>
</template>

<style scoped>
.drink-list { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; gap: 8px; max-width: 100%; min-height: 48px; padding: 3px 5px 3px 10px; border-radius: 16px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--muted); }
span { display: grid; min-width: 0; }
strong { overflow: hidden; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
small { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
button { display: grid; width: 28px; height: 28px; flex: none; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; }
button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
</style>

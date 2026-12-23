<script setup lang="ts">
/* 这一天喝过的，一杯一枚：图、时间、量，点叉删掉（标题行有撤销）。 */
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
  <TransitionGroup tag="ul" name="chip" class="drink-list">
    <li v-for="drink in drinks" :key="`${drink.drunk_at}${drink.kind}${drink.volume_ml}`" :title="nameOf(drink)">
      <ObjectArt v-if="drinkArt(drink.kind)" :name="drinkArt(drink.kind)" :size="40" flat />
      <Icon v-else name="edit" :size="18" />
      <span><strong>{{ caffeine ? `${formatNumber(drink.caffeine_mg)} mg` : `${formatNumber(drink.volume_ml ?? 0)} mL` }}</strong><small>{{ drinkArt(drink.kind) ? '' : `${nameOf(drink)} · ` }}{{ formatTime(drink.drunk_at) }}</small></span>
      <button type="button" :aria-label="t.remove(nameOf(drink))" :title="t.remove(nameOf(drink))" @click="$emit('remove', drink)"><Icon name="x" :size="13" /></button>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.drink-list { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.drink-list:empty { display: none; }
li { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 50px; padding: 4px 5px 4px 8px; border-radius: 16px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); }
span { display: grid; flex: 1; min-width: 0; }
strong { color: var(--ink); font-size: var(--fs-sm); font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
small { overflow: hidden; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
button { display: grid; width: 28px; height: 28px; flex: none; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; }
button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.chip-enter-active, .chip-leave-active, .chip-move { transition: transform 420ms var(--ease-out), opacity 260ms ease; }
.chip-enter-from, .chip-leave-to { opacity: 0; transform: scale(.86); }
.chip-leave-active { position: absolute; width: 146px; }
@media (prefers-reduced-motion: reduce) { .chip-enter-active, .chip-leave-active, .chip-move { transition: none; } }
</style>

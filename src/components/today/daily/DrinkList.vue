<script setup lang="ts">
/* 这一天喝过的，一杯一格：杯子按量有大有小，底下是量和时间；手放上去才露出叉（标题行有撤销）。
 * 高度定死两排，多了在里面滚：记一杯时整块面板不能跟着变高，不然正飞着的杯子就找不到原来的格子。 */
import { nextTick, useTemplateRef, watch } from 'vue';
import ObjectArt from '../../art/ObjectArt.vue';
import Icon from '../../Icon.vue';
import { drinkArt } from '../../../lib/caffeine';
import { formatNumber, formatTime } from '../../../lib/format';
import type { Drink } from '../../../types/dailyLog';
import { useDailyText } from './daily.i18n';

const props = defineProps<{ drinks: Drink[] }>();
defineEmits<{ remove: [Drink] }>();
const t = useDailyText();
const nameOf = (drink: Drink) => drink.name || t.value.drinks[drink.kind];
const sizeOf = (drink: Drink) => Math.round(Math.min(44, Math.max(28, 24 + (drink.volume_ml ?? 0) / 25)));
const list = useTemplateRef<HTMLElement>('list');
watch(() => props.drinks.length, async (now, before) => {
  if (now <= before) return;
  await nextTick();
  list.value?.scrollTo({ top: list.value.scrollHeight, behavior: 'smooth' });
});
</script>

<template>
  <div ref="list" class="drink-list"><TransitionGroup tag="ul" name="chip">
    <li v-for="drink in drinks" :key="`${drink.drunk_at}${drink.kind}${drink.volume_ml}`" :title="nameOf(drink)">
      <span class="art"><ObjectArt v-if="drinkArt(drink.kind)" :name="drinkArt(drink.kind)" :size="sizeOf(drink)" flat /><Icon v-else name="edit" :size="18" /></span>
      <strong>{{ formatNumber(drink.volume_ml ?? 0) }}</strong><small>{{ formatTime(drink.drunk_at) }}</small>
      <button type="button" :aria-label="t.remove(nameOf(drink))" :title="t.remove(nameOf(drink))" @click="$emit('remove', drink)"><Icon name="x" :size="12" /></button>
    </li>
  </TransitionGroup></div>
</template>

<style scoped>
.drink-list { height: 172px; margin: 0 -6px; overflow: hidden auto; scrollbar-width: none; }
ul { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(54px, 1fr)); gap: 4px; margin: 0; padding: 0; list-style: none; }
li { position: relative; display: grid; justify-items: center; align-content: end; height: 84px; padding-bottom: 4px; border-radius: 14px; color: var(--muted); }
li:hover, li:focus-within { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.art { display: grid; height: 44px; align-items: end; }
strong { color: var(--ink); font-size: var(--fs-sm); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.3; white-space: nowrap; }
small { font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; line-height: 1.2; white-space: nowrap; }
button { position: absolute; top: 2px; right: 2px; display: grid; width: 24px; height: 24px; place-items: center; border: 0; border-radius: 50%; background: var(--mat-card-solid); color: var(--ink); cursor: pointer; opacity: 0; transition: opacity 160ms ease; }
li:hover button, button:focus-visible { opacity: 1; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
@media (hover: none) { button { opacity: 1; } }
.chip-enter-active, .chip-leave-active, .chip-move { transition: transform 420ms var(--ease-out), opacity 260ms ease; }
.chip-enter-from, .chip-leave-to { opacity: 0; transform: scale(.86); }
.chip-leave-active { position: absolute; width: 54px; }
@media (prefers-reduced-motion: reduce) { .chip-enter-active, .chip-leave-active, .chip-move { transition: none; } }
</style>

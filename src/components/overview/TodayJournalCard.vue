<script setup lang="ts">
/* 概览「今日日记」：左边今天记了几类，右边四枚实物小卡——记过的亮着、带一个小勾，没记的暗着；
 * 点哪枚直接开那一类的录入，点左边开日记首页。没有合计、不催人记。 */
import { computed, onActivated, ref, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import Icon from '../Icon.vue';
import { useDayCategories, type DayCategory } from '../../composables/useDayCategories';
import { useDayJournal, type RecordPanel } from '../../composables/useDayJournal';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { metricColor } from '../../lib/metricTone';
import { defineMessages, useMessages } from '../../i18n';

const messages = defineMessages(
  {
    title: '今日日记', none: '今天还没记', logged: (count: number) => `已记 ${count} 项`, openAria: '打开今日日记',
    caffeine: '咖啡因', food: '饮食', strength: '力量', water: '饮水',
    tileAria: (label: string, done: boolean) => (done ? `${label}，今天记过` : `记${label}`),
  },
  {
    title: "Today's journal", none: 'Nothing logged yet', logged: (count: number) => `${count} logged`, openAria: "Open today's journal",
    caffeine: 'Caffeine', food: 'Food', strength: 'Strength', water: 'Water',
    tileAria: (label: string, done: boolean) => (done ? `${label}, logged today` : `Log ${label.toLowerCase()}`),
  },
  {
    title: 'Diario de hoy', none: 'Nada anotado aún', logged: (count: number) => `${count} anotados`, openAria: 'Abrir el diario de hoy',
    caffeine: 'Cafeína', food: 'Comida', strength: 'Fuerza', water: 'Agua',
    tileAria: (label: string, done: boolean) => (done ? `${label}, anotado hoy` : `Anotar ${label.toLowerCase()}`),
  },
  'components/overview/TodayJournalCard',
);
const t = useMessages(messages);
const journal = useDayJournal();
const { days, load } = useDayCategories();

const TILES: { key: 'caffeine' | 'food' | 'strength' | 'water'; art: string; metric: string }[] = [
  { key: 'caffeine', art: 'drink-americano', metric: 'intake_fat_g' },
  { key: 'food', art: 'food-rice-bowl', metric: 'intake_calories' },
  { key: 'strength', art: 'gear-dumbbell', metric: 'hrv_rmssd' },
  { key: 'water', art: 'water-drop', metric: 'spo2' },
];

const today = ref(dayKey());
const reload = () => { today.value = dayKey(); void load(today.value, today.value); };
reload();
onActivated(reload);
watch(journal.revision, reload);
useRevisionReload(reload);

const logged = computed<ReadonlySet<DayCategory>>(() => days.value?.get(today.value) ?? new Set<DayCategory>());
const openPanel = (panel: RecordPanel, event: MouseEvent) => journal.open(panel, { origin: event.currentTarget as HTMLElement });
</script>

<template>
  <section class="today-journal tone-card">
    <button type="button" class="tj-main" :aria-label="t.openAria" @click="openPanel('home', $event)">
      <span class="tj-icon" aria-hidden="true"><Icon name="book" :size="20" /></span>
      <span class="tj-copy"><strong>{{ t.title }}</strong><small>{{ logged.size ? t.logged(logged.size) : t.none }}</small></span>
    </button>
    <div class="tj-tiles">
      <button v-for="tile in TILES" :key="tile.key" type="button" :class="['tj-tile', { done: logged.has(tile.key) }]"
        :style="{ '--tone': metricColor(tile.metric) }" :title="t[tile.key]" :aria-label="t.tileAria(t[tile.key], logged.has(tile.key))"
        @click="openPanel(tile.key, $event)">
        <ObjectArt :name="tile.art" :size="50" />
        <span v-if="logged.has(tile.key)" class="tj-check" aria-hidden="true"><Icon name="check" :size="10" /></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.today-journal { container-type: inline-size; display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 14px 16px; }
.tj-main { display: flex; flex: 1 1 180px; align-items: center; gap: 13px; min-width: 0; min-height: 64px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.tj-icon { display: grid; flex: none; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); }
.tj-copy { display: grid; gap: 3px; min-width: 0; }
.tj-copy strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; overflow-wrap: anywhere; }
.tj-copy small { color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.tj-tiles { display: flex; gap: 10px; }
.tj-tile { position: relative; display: grid; place-items: center; width: 68px; height: 68px; padding: 0; border: 0; border-radius: 18px;
  background: linear-gradient(155deg, color-mix(in srgb, var(--tone) 20%, transparent), color-mix(in srgb, var(--tone) 7%, transparent));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 18%, transparent); cursor: pointer; transition: translate var(--dur-base) var(--ease-out); }
.tj-tile :deep(.object-art) { rotate: -6deg; opacity: .55; transition: opacity var(--dur-base) ease, rotate var(--dur-base) var(--ease-out), scale var(--dur-base) var(--ease-out); }
.tj-tile.done { background: linear-gradient(155deg, color-mix(in srgb, var(--tone) 52%, transparent), color-mix(in srgb, var(--tone) 22%, transparent)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 46%, transparent); }
.tj-tile.done :deep(.object-art), .tj-tile:hover :deep(.object-art), .tj-tile:focus-visible :deep(.object-art) { opacity: 1; }
.tj-tile:hover { translate: 0 -2px; }
.tj-tile:hover :deep(.object-art) { rotate: -11deg; scale: 1.06; }
.tj-tile:focus-visible, .tj-main:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; border-radius: 14px; }
.tj-check { position: absolute; top: -4px; right: -4px; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); box-shadow: 0 0 0 2px var(--mat-card-solid); }
@container (max-width: 430px) { .tj-tiles { width: 100%; justify-content: space-between; } }
</style>

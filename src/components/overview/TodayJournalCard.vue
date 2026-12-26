<script setup lang="ts">
/* 概览「今日一问」下面那一截：本子开今日日记，右边四枚实物小卡——记过的底色深一档、带一个小勾，图从头到尾一样亮（调淡的话，记完那一下会忽然变深），
 * 点哪枚直接开那一类的录入。不写字、没有合计、不催人记。 */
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
    <button type="button" class="tj-tile tj-book" data-record-button :title="t.title" :aria-label="`${t.openAria} · ${logged.size ? t.logged(logged.size) : t.none}`" @click="openPanel('home', $event)">
      <ObjectArt name="log-notebook" :size="50" />
    </button>
    <i class="tj-rule" aria-hidden="true" />
    <button v-for="tile in TILES" :key="tile.key" type="button" :class="['tj-tile', { done: logged.has(tile.key) }]"
      :style="{ '--tone': metricColor(tile.metric) }" :title="t[tile.key]" :aria-label="t.tileAria(t[tile.key], logged.has(tile.key))"
      @click="openPanel(tile.key, $event)">
      <ObjectArt :name="tile.art" :size="50" />
      <span v-if="logged.has(tile.key)" class="tj-check" aria-hidden="true"><Icon name="check" :size="10" /></span>
    </button>
  </section>
</template>

<style scoped>
.today-journal { display: flex; align-items: center; gap: 10px; padding: 12px 14px; }
.tj-rule { align-self: stretch; width: 1px; margin: 8px 2px; background: var(--mat-line); }
.tj-tile { position: relative; display: grid; flex: 1 1 0; place-items: center; min-width: 0; grid-template-rows: 100%; height: calc(62px + var(--grow, 0px) + var(--fill, 0px)); padding: 0; border: 0; border-radius: 18px;
  background: color-mix(in srgb, var(--tone) 13%, transparent); cursor: pointer; transition: translate var(--dur-base) var(--ease-out), background 420ms ease; }
.tj-book { --tone: var(--ink); background: color-mix(in srgb, var(--ink) 6%, transparent); }
.tj-tile :deep(.object-art) { width: auto; max-width: 84%; height: min(73%, 112px); rotate: -6deg; transition: rotate var(--dur-base) var(--ease-out), scale var(--dur-base) var(--ease-out); }
.tj-tile.done { background: color-mix(in srgb, var(--tone) 38%, var(--mat-card-solid)); }
.tj-tile:hover { translate: 0 -2px; }
.tj-tile:hover :deep(.object-art) { rotate: -11deg; scale: 1.06; }
/* 弹窗收回来的那份拷贝没有悬停的样子：落地以前真的这块也不先放大，不然两份叠在一起；落稳了再长大。 */
.tj-tile[data-dialog-source] { translate: none; }
.tj-tile[data-dialog-source] :deep(.object-art) { rotate: -6deg; scale: none; transition: none; }
.tj-tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.tj-check { position: absolute; top: -4px; right: -4px; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); box-shadow: 0 0 0 2px var(--mat-card-solid); }
</style>

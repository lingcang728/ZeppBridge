<script setup lang="ts">
/* 运动列表的「周」：一周一张卡，七根柱子，柱高是那天练了多久（所有周同一把尺子），柱子上面站着那天练的东西。
   一次运动一段。点一天回到「日」里那一条。 */
import { computed } from 'vue';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDate, formatDuration } from '../../lib/format';
import { localDay } from '../../lib/album/album';
import { addDays, dateOfDay, leading, monthKey, poleOf, type EntryGroup } from '../../lib/album/workoutAlbum';
import DurationText from '../DurationText.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { weekSpan } from './weekSpan';

/** `count`：先画前几周（列表长，一批一批补）；柱子的尺子按全部的周算，补的时候不会变高变矮。 */
const props = defineProps<{ groups: EntryGroup[]; count: number }>();
const emit = defineEmits<{ pick: [id: string] }>();

const today = localDay(new Date().toISOString());
const longest = computed(() => Math.max(1, ...props.groups.flatMap((group) => group.days.map((day) => day.minutes))));
const weekday = computed(() => displayDateTimeFormatter({ weekday: 'short' }));
const weeks = computed(() => props.groups.slice(0, props.count).map((group) => {
  const byDay = new Map(group.days.map((day) => [day.day, day]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(group.key, i);
    const day = byDay.get(key);
    const base = { key, name: weekday.value.format(dateOfDay(key)) };
    if (!day) return { ...base, first: '', arts: [], pole: [] as number[], label: '' };
    return {
      ...base, first: day.entries[day.entries.length - 1]!.id, arts: leading(day.entries), pole: poleOf(day.entries.map((entry) => entry.minutes), longest.value),
      label: `${formatDate(day.entries[0]!.start, 'auto')} · ${formatDuration(day.minutes)} · ${[...day.entries].reverse().map((entry) => entry.title).join(' / ')}`,
    };
  });
  const tallest = Math.max(...days.map((day) => day.pole.reduce((sum, each) => sum + each + 2, 0)));
  return { group, key: group.key, month: monthKey(group.days[0]!.day), minutes: group.minutes, days, height: Math.round(tallest) + 56 };
}));
</script>

<template>
  <div class="workout-weeks">
    <section v-for="week in weeks" :key="week.key" v-memo="[week.group, longest, weekday]" class="album-card" :data-timeline="week.month" :style="{ containIntrinsicSize: `auto ${week.height + 92}px` }">
      <header class="cap" data-late><h2>{{ weekSpan(week.key) }}</h2><b><DurationText :minutes="week.minutes" /></b></header>
      <div class="plot" :style="{ height: `${week.height}px` }">
        <template v-for="day in week.days" :key="day.key">
          <button v-if="day.first" type="button" class="col" data-album-item :data-album-id="day.first" :data-album-day="day.key" :aria-label="day.label" :title="day.label" @click="emit('pick', day.first)">
            <span :class="['arts', `n${day.arts.length}`]"><ObjectArt v-for="entry in day.arts" :key="entry.id" :data-fly="`a:${entry.id}`" :name="entry.art" :size="44" flat /></span>
            <span class="pole" data-grow="y"><i v-for="(height, i) in day.pole" :key="i" :style="{ height: `${height}px` }" /></span>
          </button>
          <span v-else class="col" />
        </template>
      </div>
      <div class="names" data-late aria-hidden="true"><span v-for="day in week.days" :key="day.key" :class="{ now: day.key === today }">{{ day.name }}</span></div>
    </section>
  </div>
</template>

<style scoped src="./workoutAlbum.css"></style>
<style scoped>
.workout-weeks { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr)); gap: 18px; }
.album-card { display: flex; flex-direction: column; padding: 18px 22px 14px; }
.plot { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); box-sizing: border-box; margin-top: auto; border-bottom: 2px solid color-mix(in srgb, var(--ink) 18%, transparent); container-type: inline-size; }
.col { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; min-width: 0; padding: 0; border: 0; border-radius: 12px 12px 0 0; background: none; }
button.col { cursor: pointer; }
button.col:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.arts { display: flex; justify-content: center; transition: translate 260ms var(--ease-out); }
button.col:hover .arts { translate: 0 -3px; }
.arts :deep(.object-art) { width: min(44px, 13cqi); height: min(44px, 13cqi); }
.arts.n2 :deep(.object-art) { width: min(38px, 7.6cqi); height: min(38px, 7.6cqi); }
.arts.n3 :deep(.object-art) { width: min(38px, 5.6cqi); height: min(38px, 5.6cqi); }
.arts > * + * { margin-left: min(0px, calc(2cqi - 18px)); }
.pole { display: grid; flex: none; gap: 2px; width: 12px; transform-origin: 50% 100%; }
.pole i { border-radius: 1.5px; background: var(--bar-soft), var(--training); }
.pole i:first-child { border-top-left-radius: 4px; border-top-right-radius: 4px; }
.names { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); padding-top: 7px; color: var(--subtle); font-size: var(--fs-xs); text-align: center; }
.names .now { color: var(--accent); font-weight: 700; }
@media (max-width: 680px) { .album-card { padding: 16px 14px; } .workout-weeks { gap: 14px; } }
@media (max-width: 480px) { .names { font-size: var(--fs-2xs); } }
@media (prefers-reduced-motion: reduce) { .arts { transition: none; } }
</style>

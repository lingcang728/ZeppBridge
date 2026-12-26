<script setup lang="ts">
/* 概览的「最近记录」卡：最近五条睡眠和运动，从左到右由新到旧，同一天的放在一块底上，顶上写哪一天。
 *
 * 睡眠外面那一圈就是睡眠页的分期环，运动是一枚图。下面写名字和多远 / 多久；钟点在悬停提示和读屏里。
 * 睡眠算在醒来的那天，和别处一样。 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import ObjectArt from '../art/ObjectArt.vue';
import StageRing from '../album/StageRing.vue';
import type { SleepStages } from '../../lib/album/album';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDay, formatDistance, formatDuration, formatTime } from '../../lib/format';
import { displayableWorkouts, workoutDurationMinutes, workoutTitle, workoutTypeKey } from '../../lib/workouts';
import { sportArt } from '../../lib/sportArt';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { distanceIsCredible } from '../../lib/workoutTiming';
import type { SleepSession, Workout } from '../../types';
import { defineMessages, useMessages } from '../../i18n';
import { wheelPan } from '../../lib/wheelPan';
const vWheelPan = wheelPan;

defineOptions({ name: 'OverviewRecentCard' });

const messages = defineMessages(
  {
    recentAria: '最近记录',
    recentTitle: '最近记录',
    workoutsLink: '运动',
    linksAria: '去睡眠或运动列表',
    recentEmpty: '暂无记录，同步一次后展示。',
    sleepRecordTitle: '睡眠',
    timeUnknown: '时间未知',
  },
  {
    recentAria: 'Recent records',
    recentTitle: 'Recent records',
    workoutsLink: 'Workouts',
    linksAria: 'Open the sleep or workout list',
    recentEmpty: 'Nothing recorded yet. Run a sync and it shows up here.',
    sleepRecordTitle: 'Sleep',
    timeUnknown: 'Time unknown',
  },
  {
    recentAria: 'Registros recientes',
    recentTitle: 'Registros recientes',
    workoutsLink: 'Entrenamientos',
    linksAria: 'Abrir la lista de sueño o de entrenamientos',
    recentEmpty: 'Sin registros aún; aparecen tras sincronizar.',
    sleepRecordTitle: 'Sueño',
    timeUnknown: 'Hora desconocida',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/overview/RecentCard',
);
const t = useMessages(messages);

const props = defineProps<{
  sleep: SleepSession[];
  workouts: Workout[];
}>();

interface RecentItem { key: string; to: string; art: string; name: string; stages: Partial<Record<keyof SleepStages, number | null>> | null; time: number; day: string; fact: { text: string; big: boolean }[]; full: string }
const shortDateTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t.value.timeUnknown;
  return `${displayDateTimeFormatter({ month: 'short', day: 'numeric', weekday: 'short' }).format(date)} ${formatTime(value)}`;
};
/** 数字大、单位小。 */
const figure = (text: string) => (text.match(/\d[\d.,]*|[^\d]+/g) ?? [text]).map((part) => ({ text: part.trim(), big: /\d/.test(part) })).filter((part) => part.text);
const make = (one: { key: string; to: string; art: string; title: string; start: string; day: Date; stages?: RecentItem['stages']; fact: string }): RecentItem => ({
  key: one.key, to: one.to, art: one.art, name: one.title, stages: one.stages ?? null, time: one.day.getTime(), day: Number.isNaN(one.day.getTime()) ? '' : dayKey(one.day),
  fact: figure(one.fact), full: [one.title, shortDateTime(one.start), one.fact].join(' · '),
});
const recentItems = computed<RecentItem[]>(() => {
  const items = props.sleep.map((sleep) => make({
    key: `sleep-${sleep.sleep_id}`, to: `/sleep/${sleep.sleep_id}`, art: 'night-moon', title: t.value.sleepRecordTitle,
    start: sleep.start_time, day: new Date(sleep.end_time || sleep.start_time), stages: { deep: sleep.deep_minutes, light: sleep.light_minutes, rem: sleep.rem_minutes, awake: sleep.awake_minutes }, fact: formatDuration(sleep.duration_minutes, '—'),
  }));
  for (const workout of displayableWorkouts(props.workouts)) {
    const minutes = workoutDurationMinutes(workout);
    items.push(make({
      key: `workout-${workout.workout_id}`, to: `/workouts/${workout.workout_id}`, art: sportArt(workoutTypeKey(workout), workoutTitle(workout)), title: workoutTitle(workout),
      start: workout.start_time, day: new Date(workout.start_time), fact: distanceIsCredible(workout.distance_meters, minutes) ? formatDistance(workout.distance_meters!) : formatDuration(minutes, '—'),
    }));
  }
  // 取最近五条，由新到旧：一眼先看到最新的。
  return items.sort((a, b) => b.time - a.time).slice(0, 5);
});
const days = computed(() => {
  const groups: { day: string; items: RecentItem[] }[] = [];
  for (const item of recentItems.value) {
    const last = groups[groups.length - 1];
    if (last?.day === item.day) last.items.push(item); else groups.push({ day: item.day, items: [item] });
  }
  return groups;
});
</script>

<template>
  <section class="metric-panel recent-panel" :aria-label="t.recentAria">
    <div class="panel-head"><span class="panel-title"><strong>{{ t.recentTitle }}</strong></span><nav class="recent-links" :aria-label="t.linksAria">
      <RouterLink class="pill-button" to="/sleep"><ObjectArt name="night-moon" :size="24" flat />{{ t.sleepRecordTitle }}</RouterLink>
      <RouterLink class="pill-button" to="/workouts"><ObjectArt name="body-aerobic" :size="24" flat />{{ t.workoutsLink }}</RouterLink>
    </nav></div>
    <ol v-if="days.length" v-wheel-pan class="days">
      <li v-for="group in days" :key="group.day" class="day" :style="{ flexGrow: group.items.length }">
        <strong v-if="group.day" class="date">{{ formatDay(group.day) }}</strong>
        <div class="records">
        <RouterLink v-for="item in group.items" :key="item.key" :to="item.to" class="record" data-morph-card :aria-label="item.full" :title="item.full">
          <span :class="['dial', { plate: !item.stages }]"><StageRing v-if="item.stages" :stages="item.stages" :stroke="3.2" /><ObjectArt :name="item.art" :size="46" flat /></span>
          <span class="name">{{ item.name }}</span>
          <span class="fact"><template v-for="(part, index) in item.fact" :key="index"><b v-if="part.big">{{ part.text }}</b><small v-else>{{ part.text }}</small></template></span>
        </RouterLink>
        </div>
      </li>
    </ol>
    <div v-else class="panel-empty recent-empty"><ObjectArt name="state-empty" :size="72" /><span>{{ t.recentEmpty }}</span></div>
  </section>
</template>

<style scoped>
.recent-panel { display: flex; flex-direction: column; min-height: calc(200px + var(--grow, 0px)); padding: 18px 20px 20px; }
/* 「睡眠 ›」「运动 ›」两枚胶囊：各自是形变的来处，点哪枚从哪枚长成列表页。 */
.recent-links { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; min-width: 0; }

.days { display: flex; gap: 10px; margin: auto 0 0; padding: 14px 0 0; overflow-x: auto; list-style: none; }
.day { flex: 1 0 auto; min-width: 0; padding: 14px 10px 8px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 4%, transparent); }
.date { display: block; padding: 0 8px; color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.records { display: flex; justify-content: space-around; }
.record { display: grid; flex: 1 0 132px; align-content: start; justify-items: center; padding: 8px 6px 10px; border-radius: 18px; color: var(--ink); text-decoration: none; transition: background var(--dur-base) ease, translate var(--dur-base) var(--ease-out); }
.record:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); translate: 0 -2px; }
.record:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.dial { position: relative; display: grid; place-items: center; width: 84px; height: 84px; }
.dial.plate::before { position: absolute; inset: 2px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 5%, transparent); content: ''; }
.dial :deep(.stage-ring) { position: absolute; inset: -4px; width: 92px; height: 92px; }
.dial :deep(.object-art) { position: relative; }
.name { max-width: 132px; margin-top: 8px; overflow: hidden; color: var(--muted); font-size: var(--fs-sm); text-overflow: ellipsis; white-space: nowrap; }
.fact { display: inline-flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 4px; }
.fact b { font-family: var(--font-num); font-size: 21px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.fact small { color: var(--muted); font-size: var(--fs-xs); }
.recent-empty { min-height: 120px; }
</style>

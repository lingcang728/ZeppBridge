<script setup lang="ts">
/**
 * 周计划页顶部的「上周执行对账」表格卡：
 * 自动对齐过去 7 天里的推送课表与训练记录，采用严肃克制的固定列数据排版；更早的不算「上周」，在计划留档里看。
 * 当有课表超出目标心率上限时，在右上角给出简洁的「让 AI 重调下周」入口。
 */
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import PlanExecutionBar from './PlanExecutionBar.vue';
import { backend, isDesktop } from '../../lib/bridge';
import { addDays, dayKey } from '../../lib/aiTask/bridgeScale';
import { workoutsSince } from '../../lib/workoutsSince';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { matchPlanExecutions, summarizePlanExecution, type PlanExecutionRow } from '../../lib/planReconcile';
import { armPageMorph } from '../../composables/usePageMorph';
import { useLaunchAsk } from '../../composables/useLaunchAsk';
import type { PlanHistoryWorkout } from '../../types/feedback';
import { usePlanReconcileText } from './reconcile.i18n';

const router = useRouter();
const t = usePlanReconcileText();
const { launchAsk } = useLaunchAsk();

const rows = ref<PlanExecutionRow<PlanHistoryWorkout>[]>([]);
const loaded = ref(false);

onMounted(async () => {
  if (!isDesktop()) { loaded.value = true; return; }
  try {
    const today = dayKey();
    const weekAgo = addDays(today, -7);
    const [history, workouts] = await Promise.all([backend.trainingPlanHistory(), workoutsSince(weekAgo)]);
    const lastWeek = (w: PlanHistoryWorkout) => w.date >= weekAgo && w.date < today;
    const pastBatch = history.find((entry) => entry.workouts.some(lastWeek));
    if (pastBatch) {
      rows.value = matchPlanExecutions(pastBatch.workouts.filter(lastWeek), workouts, today)
        .filter((row) => row.status !== 'upcoming');
    }
  } catch {
    rows.value = [];
  } finally {
    loaded.value = true;
  }
});

const summary = computed(() => summarizePlanExecution(rows.value));
const dayLabel = (date: string) =>
  displayDateTimeFormatter({ month: 'numeric', day: 'numeric', weekday: 'short' }).format(parseDisplayDate(date));

const alertText = computed(() => {
  const s = summary.value;
  if (s.greyZoneCount > 0) return t.value.alertGreyZone(s.greyZoneCount, s.avgOverBpm);
  if (s.tooHard > 0) return t.value.alertTooHard(s.tooHard, s.avgOverBpm);
  return null;
});

const askAdjust = (event: MouseEvent) => {
  const detail = alertText.value;
  if (!detail) return;
  const ids = rows.value.map((r) => r.actual?.workout_id).filter((id): id is string => Boolean(id));
  void launchAsk({
    preset: {
      key: 'planReconcileAdjust',
      categories: ['workout', 'training', 'sleep', 'recovery'],
      days: 14,
      daysBy: { workout: 14, training: 28, sleep: 10, recovery: 10 },
      detail: 'detailed',
    },
    prompt: t.value.askAdjustPrompt(summary.value.completed, summary.value.total, detail),
    workoutIds: ids,
    sourceEl: (event.currentTarget as HTMLElement | null) ?? null,
    anySize: true,
  });
};

const openWorkout = (event: MouseEvent, workoutId: string) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  const target = `/workouts/${workoutId}`;
  armPageMorph(event.currentTarget as HTMLElement | null, target, { anySize: true });
  void router.push(target);
};
</script>

<template>
  <section v-if="loaded && rows.length" class="ai-panel recent-review" :aria-label="t.recentTitle">
    <header class="rev-head">
      <div class="rev-left">
        <strong>{{ t.recentTitle }}</strong>
        <span class="rev-sub">{{ t.recentSubtitle(summary.completed, summary.total) }}</span>
      </div>
      <button v-if="alertText" type="button" class="rev-alert" @click="askAdjust">
        <span class="rev-bang" aria-hidden="true">!</span>
        <span class="rev-alert-text">{{ alertText }}</span>
        <span class="rev-alert-cta"><Icon name="spark" :size="12" />{{ t.askAdjustCta }}</span>
      </button>
    </header>

    <div class="rev-table">
      <div class="rev-cols-head" aria-hidden="true">
        <span>{{ t.colDate }}</span>
        <span>{{ t.colWorkout }}</span>
        <span class="head-right">
          <span>{{ t.colTarget }}</span>
          <span>{{ t.colActual }}</span>
          <span>{{ t.colDelta }}</span>
        </span>
      </div>
      <ul class="rev-list">
        <li v-for="row in rows" :key="row.planned.plan_workout_id">
          <RouterLink
            v-if="row.actual"
            v-slot="{ href }"
            :to="`/workouts/${row.actual.workout_id}`"
            custom
          >
            <a
              :href="href"
              class="rev-row clickable"
              @click="openWorkout($event, row.actual.workout_id)"
            >
              <span class="rev-day">{{ dayLabel(row.planned.date) }}</span>
              <span class="rev-name">{{ row.planned.name }}</span>
              <PlanExecutionBar :row="row" />
            </a>
          </RouterLink>
          <div v-else class="rev-row">
            <span class="rev-day">{{ dayLabel(row.planned.date) }}</span>
            <span class="rev-name">{{ row.planned.name }}</span>
            <PlanExecutionBar :row="row" />
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.recent-review { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.rev-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
}
.rev-left { display: grid; gap: 2px; min-width: 0; }
.rev-left strong { color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.rev-sub { color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.rev-alert {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  padding: 4px 10px 4px 6px;
  border: 1px solid color-mix(in srgb, var(--heart) 36%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--heart) 9%, transparent);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-xs);
  line-height: 1.25;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.rev-alert:hover {
  background: color-mix(in srgb, var(--heart) 15%, transparent);
  border-color: color-mix(in srgb, var(--heart) 54%, transparent);
}
.rev-alert:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.rev-bang {
  display: inline-grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: var(--heart);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 800;
  flex: none;
}
.rev-alert-text { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rev-alert-cta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding-left: 7px;
  border-left: 1px solid color-mix(in srgb, var(--heart) 24%, transparent);
  color: var(--heart);
  font-weight: 650;
  white-space: nowrap;
}

.rev-table { display: grid; }
.rev-cols-head {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 340px;
  align-items: end;
  gap: 12px;
  padding: 0 10px 7px;
  border-bottom: 1px solid var(--mat-line);
  color: var(--subtle);
  font-size: var(--fs-2xs);
  font-weight: 600;
}
.head-right {
  display: grid;
  grid-template-columns: 92px 92px 132px;
  align-items: end;
  gap: 12px;
  line-height: 1.3;
  text-align: right;
}
.rev-list { display: grid; margin: 0; padding: 0; list-style: none; }
.rev-list li + li { border-top: 1px solid color-mix(in srgb, var(--mat-line) 65%, transparent); }
.rev-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 340px;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 8px;
  color: inherit;
  text-decoration: none;
  transition: background-color 130ms ease;
}
.rev-row.clickable:hover { background: color-mix(in srgb, var(--ink) 4.5%, transparent); }
.rev-row.clickable:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.rev-day { color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rev-name { color: var(--ink); font-size: var(--fs-sm); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 760px) {
  .rev-cols-head { display: none; }
  .rev-row { grid-template-columns: 82px minmax(0, 1fr); gap: 3px 12px; padding-inline: 0; }
  .rev-day { grid-row: 1 / span 2; align-self: start; line-height: 1.5; white-space: normal; }
  .rev-name { overflow-wrap: anywhere; white-space: normal; }
  .rev-row > :last-child { grid-column: 2; }
  .rev-alert { flex-wrap: wrap; padding: 8px 12px 8px 8px; border-radius: 14px; text-align: start; }
  .rev-alert-text { flex: 1 1 180px; overflow: visible; white-space: normal; }
  .rev-alert-cta { padding-left: 24px; border-left: 0; text-align: start; white-space: normal; }
}
</style>

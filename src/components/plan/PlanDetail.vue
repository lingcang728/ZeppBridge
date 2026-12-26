<script setup lang="ts">
/**
 * 选中的那一天：左边强度走势（PlanStrip）+ 图例，右边步骤时间线（重复组折成「重复 N 次」），
 * 下面是这一天的校验问题。
 *
 * 问题分三种：`error` / `unverified` 挡住发送，`warning` 只是提醒（名字太长会被手表截断）。
 * 都用文字说清楚，不只靠颜色。
 *
 * 2026-10 起：
 *   - 头部写训练目的和要点（手表描述就是它们），并如实说「手表上会让你再选一次类型」——
 *     第三方计划在手表上只到大类，这是 Zepp 的限制，不藏起来；
 *   - 走路这类发不到手表的训练照原样显示（绝不当休息日），就地给两条出路：删掉，或用玻璃分段
 *     换成能发的大类。只有 `editable` 时才给出路（历史和 MCP 未接受的草稿只读）。
 *   - issue #190 起它们只存本机、不挡发布：标「只在本机」，不再标成警告。草稿管不到的日子上已经生效的那些
 *     （`index` 为 -1）在原文里没有位置，只读。
 */
import ObjectArt from '../art/ObjectArt.vue';
import { computed } from 'vue';
import ExplainTitle from '../../views/settings/sections/LabRowText.vue';
import InfoNote from '../InfoNote.vue';
import { useEditorText } from './editor.i18n';
import SegmentTrack, { type SegmentItem } from '../SegmentTrack.vue';
import { SPORT_VARIANTS } from '../../lib/trainingPlan/reshape';
import PlanStrip from './PlanStrip.vue';
import RestFigure from './RestFigure.vue';
import type { DayRow } from '../../lib/trainingPlan/week';
import { issueStepPath } from '../../lib/trainingPlan/week';
import { workoutProfile, type StepRow } from '../../lib/trainingPlan/profile';
import { INTENSITY_COLOR, usedIntensities } from '../../lib/trainingPlan/intensity';
import { planIssueText } from '../../lib/trainingPlan/issues';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import type { PlanHeldWorkout, PlanIssue, PlanSport } from '../../types/trainingPlan';
import Icon from '../Icon.vue';
import { usePlanText } from './usePlanText';
import { foreignToUi, langOf } from '../../lib/trainingPlan/foreignText';
import { useBridgeText } from '../ai/bridge/bridge.i18n';

/* `showWorkout = false`：单天页里训练本身由 PlanWorkoutEditor 画（可以改），这里只留走路这类、休息建议和问题清单。 */
const props = withDefaults(defineProps<{ row: DayRow | null; issues: PlanIssue[]; editable?: boolean; showDate?: boolean; showWorkout?: boolean }>(), { showDate: true, showWorkout: true });
const emit = defineEmits<{ retype: [index: number, sport: PlanSport]; remove: [index: number] }>();
const { t, sport, activity, variant, intensity, minutes, length, target } = usePlanText();
const bridgeText = useBridgeText();
const editor = useEditorText();
const restTime = computed(() => { const n = props.row?.rest?.bedtime_minutes; return n == null ? null : `${String(Math.floor(n / 60)).padStart(2,'0')}:${String(n % 60).padStart(2,'0')}`; });

const dateLine = computed(() => {
  if (!props.row) return '';
  const date = parseDisplayDate(props.row.date);
  return displayDateTimeFormatter({ month: 'long', day: 'numeric', weekday: 'long' }).format(date);
});
const workout = computed(() => props.row?.after[0] ?? null);
const profile = computed(() => (workout.value ? workoutProfile(workout.value) : null));
const facts = computed(() => {
  if (!workout.value || !profile.value) return [];
  const total = minutes(Math.round(profile.value.seconds / 60));
  const kind = variant(workout.value.sport, workout.value.variant) ?? sport(workout.value.sport);
  return [kind, profile.value.approx ? t.value.totalAbout(total) : total];
});
/* 跑步、骑行有子类型：手表只认大类，写在「?」里。 */
const typed = computed(() => Boolean(workout.value && SPORT_VARIANTS[workout.value.sport].length));
/* 只管手表收不下的（走路这类）；能发的大类只是缺东西的，在单天页的编辑器里补。 */
const held = computed<PlanHeldWorkout[]>(() => props.row?.held.filter((item) => item.activity) ?? []);
const heldMinutes = (item: PlanHeldWorkout) => {
  const seconds = item.steps.length ? workoutProfile({ date: item.date, sport: 'running', name: item.name, steps: item.steps }).seconds : 0;
  return seconds ? minutes(Math.round(seconds / 60)) : '';
};
const sportItems = computed<SegmentItem<PlanSport>[]>(() => ([
  { value: 'running', label: sport('running'), icon: 'run' },
  { value: 'cycling', label: sport('cycling'), icon: 'bike' },
  { value: 'pool_swim', label: sport('pool_swim'), icon: 'swim' },
]));
/* 休息日（10-12）：以前是空板上一行灰字配一枚小月亮，和周格、右牌里躺着的小人对不上。
   现在整块就是那个小人放大，名字在下面，和周格同一个顺序（小人 → 「休息」），点进来像是同一张格子长大了。 */
const restDay = computed(() => props.showWorkout && !workout.value && !held.value.length);
const legend = computed(() => (profile.value ? usedIntensities(profile.value.segments) : []));

const issueLines = computed(() => props.issues.map((issue) => {
  const path = issueStepPath(issue);
  return {
    key: `${issue.message_code}:${issue.workout ?? ''}:${issue.step ?? ''}`,
    severity: issue.severity,
    tag: issue.severity === 'error' ? t.value.issueError : issue.severity === 'warning' ? t.value.issueWarning : t.value.issueUnverified,
    where: path.length ? t.value.stepNumber(path[0]) : '',
    text: planIssueText(issue),
  };
}));
const hasUnverified = computed(() => issueLines.value.some((line) => line.severity === 'unverified'));
const stepTarget = (row: StepRow) => target(row.target);
</script>

<template>
  <section class="detail" :aria-label="dateLine">
    <template v-if="row">
      <header v-if="showDate || (showWorkout && !restDay)" class="head">
        <p v-if="showDate" class="date">{{ dateLine }}</p>
        <h3 v-if="showWorkout">{{ workout?.name ?? held[0]?.name ?? t.rest }}</h3>
        <p v-if="showWorkout && facts.length" class="facts"><span v-for="fact in facts" :key="fact">{{ fact }}</span><InfoNote v-if="typed" :label="editor.sportLabel" :what="editor.sportWhat" :how="editor.sportHow" /></p>
        <p v-if="showWorkout && (workout?.focus || workout?.description)" class="brief">
          <b v-if="workout?.focus">{{ workout.focus }}</b><span v-if="workout?.description">{{ workout.description }}</span>
        </p>
      </header>

      <section v-for="item in held" :key="`${item.index}-${item.date}-${item.name}`" class="held" :class="{ local: item.local }" :aria-label="item.local ? t.localBadge : t.heldBadge">
        <p class="held-head">
          <span class="held-kind">{{ activity(item.activity!) }}</span>
          <span v-if="heldMinutes(item)" class="held-dur">{{ heldMinutes(item) }}</span>
          <span class="held-badge"><Icon :name="item.local ? 'monitor' : 'warning'" :size="12" />{{ item.local ? t.localBadge : t.heldBadge }}</span>
        </p>
        <p v-if="item.focus || item.description" class="brief"><b v-if="item.focus">{{ item.focus }}</b><span v-if="item.description">{{ item.description }}</span></p>
        <template v-if="editable && item.index >= 0">
          <p class="note">{{ item.local ? t.localNote : t.heldNote }}</p>
          <div class="held-acts">
            <SegmentTrack compact :items="sportItems" :model-value="('' as PlanSport)" :aria-label="t.retypeLabel"
              @update:model-value="emit('retype', item.index, $event)" />
            <button type="button" class="pill-button quiet danger" @click="emit('remove', item.index)"><Icon name="trash" :size="13" />{{ bridgeText.deleteDay }}</button>
          </div>
        </template>
      </section>

      <div v-if="showWorkout && workout && profile" class="grid">
        <div class="chart-col">
          <p class="col-label">{{ t.chartTitle }}</p>
          <PlanStrip :profile="profile" />
          <div class="legend">
            <span v-for="kind in legend" :key="kind" :style="{ '--c': INTENSITY_COLOR[kind] }"><i></i>{{ intensity(kind) }}</span>
          </div>
          <p v-if="profile.approx" class="note">{{ t.chartApprox }}</p>
          <p v-else-if="!profile.hasHeartRate" class="note">{{ t.chartNoHr }}</p>
        </div>

        <div class="steps-col">
          <p class="col-label">{{ t.stepsTitle }}</p>
          <ol class="steps">
            <template v-for="(group, index) in profile.groups" :key="index">
              <li v-if="group.kind === 'step'" class="step" :style="{ '--c': INTENSITY_COLOR[group.row.intensity] }">
                <i aria-hidden="true"></i>
                <span class="what"><b>{{ intensity(group.row.intensity) }}</b>{{ length(group.row.length) }}</span>
                <span class="target">{{ stepTarget(group.row) }}</span>
              </li>
              <li v-else class="rep">
                <span class="rep-head"><Icon name="refresh" :size="13" />{{ t.repeatTimes(group.times) }}</span>
                <ol>
                  <li v-for="(inner, innerIndex) in group.rows" :key="innerIndex" class="step" :style="{ '--c': INTENSITY_COLOR[inner.intensity] }">
                    <i aria-hidden="true"></i>
                    <span class="what"><b>{{ intensity(inner.intensity) }}</b>{{ length(inner.length) }}</span>
                    <span class="target">{{ stepTarget(inner) }}</span>
                  </li>
                </ol>
              </li>
            </template>
          </ol>
        </div>
      </div>
      <div v-else-if="restDay" class="rest-day">
        <RestFigure class="rest-art" :size="236" drowsy />
        <h3>{{ t.rest }}</h3>
        <p v-if="row.before[0]" class="was">{{ t.wasName(row.before[0].name) }}</p>
        <p v-if="row.rest && (restTime || row.rest.sleep_target_seconds != null)" class="sleep-chips">
          <span v-if="restTime"><ObjectArt name="night-moon" :size="20" flat />{{ bridgeText.bedtime }} <b>{{ restTime }}</b></span>
          <span v-if="row.rest.sleep_target_seconds != null"><ObjectArt name="night-moon" :size="20" flat />{{ bridgeText.sleepTarget }} <b>{{ minutes(Math.round(row.rest.sleep_target_seconds / 60)) }}</b></span>
        </p>
        <p v-if="row.rest?.note" class="rest-note" :lang="langOf(row.rest.note)">{{ row.rest.note }}<small v-if="foreignToUi(row.rest.note)" class="ai-original" :title="t.aiOriginalHint" lang="">{{ t.aiOriginal }}</small></p>
      </div>
      <div v-if="row.rest && !restDay" class="local-rest"><ObjectArt name="night-moon" :size="26" flat /><div><p><span v-if="restTime">{{ bridgeText.bedtime }} {{ restTime }}</span><span v-if="row.rest.sleep_target_seconds != null">{{ bridgeText.sleepTarget }} {{ minutes(Math.round(row.rest.sleep_target_seconds / 60)) }}</span></p><p v-if="row.rest.note" :lang="langOf(row.rest.note)">{{ row.rest.note }}<small v-if="foreignToUi(row.rest.note)" class="ai-original" :title="t.aiOriginalHint" lang="">{{ t.aiOriginal }}</small></p></div></div>

      <p v-if="!row.inWindow && workout" class="note">{{ t.outsideNote }}</p>

      <div v-if="issueLines.length" class="issues">
        <h4>{{ t.issuesTitle }}</h4>
        <ul>
          <li v-for="line in issueLines" :key="line.key" :class="['issue', line.severity]">
            <span class="tag">{{ line.tag }}</span>
            <span class="msg"><b v-if="line.where">{{ line.where }} · </b>{{ line.text }}</span>
          </li>
        </ul>
        <p v-if="hasUnverified" class="note"><ExplainTitle heading :title="t.issueUnverified" :detail="t.unverifiedNote" /></p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.detail { display: grid; align-content: start; gap: 16px; min-width: 0; }
.local-rest { display: flex; gap: 12px; padding: 14px 16px; background: var(--mat-inset); border-radius: 14px; color: var(--muted); font-size: var(--fs-xs); }
.local-rest p { margin: 0; line-height: 1.7; }
.local-rest p:first-child { display: flex; gap: 18px; color: var(--ink); }
.head { display: grid; gap: 2px; }
.date { margin: 0; color: var(--subtle); font-size: var(--fs-xs); font-weight: 600; }
h3 { margin: 0; font-size: var(--fs-2xl); line-height: 1.25; }
.facts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 2px 0 0; color: var(--muted); font-size: var(--fs-xs); }
.facts span + span::before { content: ''; display: inline-block; width: 3px; height: 3px; margin: 0 12px 3px -8px; border-radius: 50%; background: var(--subtle); }

.grid { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr); gap: 36px; align-items: start; }
.col-label { margin: 0 0 10px; color: var(--subtle); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 10px; color: var(--muted); font-size: var(--fs-2xs); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
.note { display: flex; align-items: flex-start; gap: 6px; margin: 6px 0 0; color: var(--subtle); font-size: var(--fs-2xs); line-height: 1.5; }

/* 步骤时间线：左边一条细竖线串起来，每一步一个强度色的小圆点。 */
.steps, .steps ol { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.steps { position: relative; }
.step { position: relative; display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: baseline; gap: 10px; padding: 7px 0; font-size: var(--fs-xs); }
.step + .step, .rep + .step, .step + .rep { border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent); }
.step > i { width: 9px; height: 9px; align-self: center; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 18%, transparent); }
.what { display: flex; flex-wrap: wrap; gap: 0 8px; min-width: 0; color: var(--muted); }
.what b { color: var(--ink); font-weight: 650; }
.target { color: var(--subtle); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.rep { padding: 8px 10px 4px; margin: 4px 0; border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); }
.rep-head { display: inline-flex; align-items: center; gap: 6px; color: var(--accent); font-size: var(--fs-2xs); font-weight: 700; }
.rep .step + .step { border-top-color: color-mix(in srgb, var(--line) 50%, transparent); }

.rest-day { display: grid; justify-items: center; gap: 6px; padding: 18px 0 22px; text-align: center; }
.rest-art { margin-bottom: 10px; }
.rest-day h3 { font-size: var(--fs-2xl); }
.rest-day .was { margin: 0; padding: 3px 12px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); font-size: var(--fs-xs); }
.sleep-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 8px 0 0; }
.sleep-chips span { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: color-mix(in srgb, var(--sleep) 14%, transparent);
  color: var(--sleep); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.sleep-chips b { color: var(--ink); font-weight: 700; }
/* AI 写的原文和界面不是一种文字：后面跟一枚小签「AI 原话」（lib/trainingPlan/foreignText.ts）。 */
.ai-original { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 8%, transparent);
  color: var(--subtle); font-size: var(--fs-2xs); font-weight: 600; white-space: nowrap; vertical-align: 1px; cursor: help; }
.rest-note { max-width: 46ch; margin: 4px 0 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; }

.issues h4 { margin: 0 0 8px; color: var(--muted); font-size: var(--fs-xs); font-weight: 650; }
.issues ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.issue { display: flex; align-items: flex-start; gap: 10px; padding: 9px 12px; border-radius: 14px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); font-size: var(--fs-xs); line-height: 1.5; }
.issue .tag { flex: none; padding: 1px 9px; border-radius: 999px; box-shadow: inset 0 0 0 1px currentColor; font-size: 11.5px; font-weight: 700; }
.issue.error .tag { color: var(--danger); }
.issue.unverified .tag { color: var(--warning); }
.issue.warning .tag { color: var(--subtle); }
.issue .msg { min-width: 0; color: var(--muted); overflow-wrap: anywhere; }
.issue .msg b { color: var(--ink); font-weight: 600; }
.issues .note { margin-top: 8px; }
.brief { display: grid; gap: 2px; margin: 6px 0 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; white-space: pre-line; }
.brief b { color: var(--ink); font-weight: 650; }
.held { display: grid; gap: 8px; padding: 14px 16px; border-radius: 16px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.held-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 0; font-size: var(--fs-sm); }
.held-kind { color: var(--ink); font-weight: 700; }
.held-dur { color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.held-badge { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; color: var(--warning); font-size: var(--fs-2xs); font-weight: 650; }
.held.local .held-badge { color: var(--muted); }
.held-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.held-acts .danger { color: var(--danger); }
@media (max-width: 980px) { .grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 540px) {
  .step { grid-template-columns: 14px minmax(0, 1fr); gap: 6px; }
  .target { grid-column: 2; text-align: left; white-space: normal; overflow-wrap: anywhere; }
  .local-rest p:first-child { flex-wrap: wrap; gap: 6px; }
}
</style>

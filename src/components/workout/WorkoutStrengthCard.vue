<script setup lang="ts">
/* 运动详情的力量训练卡：四格概览（总组数 / 总次数 / 总训练量 / 组间总休息）+ 肌群胶囊 + 按动作合并的明细表。
 * 同一动作一行（组数、总次数、重量），点开看每一组；只有一个动作时直接摊开。展开 / 收起见 strength/useSetFold。
 * 没有重量的组：自重动作写「徒手」，其余写「未记录」，都不当 0 算。
 * 台前调度（2026-11-13）起肌肉人形是另一张卡（WorkoutStrengthMapCard），两张共用页面建的那份
 * useStrengthDetail（联动状态）；单独渲染这张（测试）时自己建一份。
 * 尚未拉到 detail 逐组报文时，退化显示汇总流里的按动作汇总，绝不补零编造重量或单组时长。
 * 每组用时和 Zepp App 一样精确到百分之一秒（截断，不四舍五入），整数秒不带小数，并给出累计用时。 */
import { computed, toRef, watch } from 'vue';
import GlyphTile from '../GlyphTile.vue';
import Icon from '../Icon.vue';
import StrengthMuscleChips from './strength/StrengthMuscleChips.vue';
import { useSetFold } from './strength/useSetFold';
import type { StrengthSetRow, StrengthWorkoutDetail } from '../../types';
import { formatNumber } from '../../lib/format';
import { bodyMassUnitLabel } from '../../lib/units';
import { kgIn, splitSetDuration, volumeUnitFor } from '../../lib/strengthFormat';
import { useMessages } from '../../i18n';
import { workoutStrengthMessages } from './WorkoutStrengthCard.i18n';
import { isTimedOnly, recordedWeight, useStrengthDetail, type StrengthDetail } from '../../composables/useStrengthDetail';

const props = defineProps<{
  strength: StrengthWorkoutDetail;
  /** 页面建的共享联动状态（和肌肉人形卡共用）；不给就自己建一份。 */
  detail?: StrengthDetail;
}>();

const t = useMessages(workoutStrengthMessages);
const d = props.detail ?? useStrengthDetail(toRef(props, 'strength'));
const { focus, litGroups, muscleShares, secondaryShares } = d;

const num = (value: number, maxDigits = 0, minDigits = 0) =>
  formatNumber(value, { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });

/** 和 Zepp App 一样到百分之一秒、截断不进位（22467 ms → 22.46）；整数秒不带小数（60000 → 1分00秒）。 */
const formatDurationMs = (ms: number | null | undefined): string => {
  const dur = splitSetDuration(ms);
  if (!dur) return '—';
  const secText = num(dur.seconds, dur.digits, dur.digits);
  if (dur.minutes === 0) return t.value.durationSec(secText);
  return t.value.durationMinSec(dur.minutes, dur.seconds < 10 ? `0${secText}` : secText);
};

const formatRestSeconds = (sec: number | null | undefined): string => {
  if (sec == null || sec < 0) return '—';
  if (sec < 60) return t.value.durationSec(num(sec));
  const mins = Math.floor(sec / 60);
  const secs = String(sec % 60).padStart(2, '0');
  return t.value.durationMinSec(mins, secs);
};

/** 总训练量的单位跟逐组记录走（各组都记 kg 就是 kg），混着记才按设置（用户：组里 kg、总数 lb，看不懂）。 */
const volumeLabel = computed(() => {
  const kg = props.strength.total_volume_kg;
  if (kg == null || kg <= 0) return '—';
  const units = props.strength.sets.filter((set) => recordedWeight(set) != null).map((set) => set.weight_unit);
  const unit = volumeUnitFor(units, bodyMassUnitLabel() === 'lb' ? 'lb' : 'kg');
  const converted = kgIn(kg, unit);
  return `${num(converted, converted >= 100 ? 0 : 1)} ${unit}`;
});

const loadText = (set: StrengthSetRow): string => {
  const weight = recordedWeight(set);
  if (weight != null) return t.value.weightedLoad(num(weight, 2), set.weight_unit, set.reps);
  // 计时组（平板支撑）只有时长：写时长，不写「未记录 × 0」。
  if (isTimedOnly(set)) return formatDurationMs(set.duration_ms);
  return d.isBodyweight(set) ? t.value.bodyweightLoad(set.reps) : `${t.value.weightMissing} × ${num(set.reps)}`;
};

const setRows = computed(() => {
  // 累计用时 = 前面各组用时之和（和 Zepp App 明细里的「运动时长」列一致）；中间哪组
  // 没有用时，从那组起就不再累计，不拿 0 顶上。
  let elapsed: number | null = 0;
  return props.strength.sets.map((set) => {
    elapsed = elapsed != null && set.duration_ms != null && set.duration_ms > 0 ? elapsed + set.duration_ms : null;
    return {
      id: `s${set.set_index}`,
      index: set.set_index,
      load: loadText(set),
      duration: formatDurationMs(set.duration_ms),
      elapsed: formatDurationMs(elapsed),
      hr: set.avg_hr != null && set.avg_hr > 0 ? `${num(set.avg_hr)} bpm` : '—',
      kcal: set.calories_kcal != null && set.calories_kcal >= 0 ? t.value.caloriesValue(num(set.calories_kcal, 1)) : '—',
    };
  });
});

/** 按动作合并的行。重量一格一行一个说法：各单位的范围，再加「徒手 / 未记录」（有组没记重量时）。 */
const exerciseRows = computed(() => {
  const byIndex = new Map(setRows.value.map((row) => [row.index, row]));
  return d.exerciseRows.value.map((item) => ({
    key: item.key,
    exercise: d.exerciseOf(item.row),
    muscle: d.muscleOf(item.row),
    muscleTitle: d.muscleTitle(item.row),
    sets: num(item.sets.length),
    totalReps: num(item.totalReps),
    weights: [
      ...item.weights.map(({ unit, min, max }) => `${min === max ? num(min, 2) : `${num(min, 2)}–${num(max, 2)}`} ${unit}`),
      ...(item.timedMs > 0 ? [formatDurationMs(item.timedMs)] : []),
      ...(item.hasUnweighted ? [item.bodyweight || d.isBodyweight(item.row) ? t.value.bodyweight : t.value.weightMissing] : []),
    ],
    unweighted: !item.weights.length,
    ids: item.sets.map((set) => `s${set.set_index}`),
    rows: item.sets.map((set) => byIndex.get(set.set_index)!),
  }));
});

const groupRows = computed(() =>
  props.strength.exercise_groups.map((grp, idx) => ({
    key: `g${idx}`,
    exercise: d.exerciseOf(grp),
    muscle: d.muscleOf(grp),
    muscleTitle: d.muscleTitle(grp),
    sets: num(grp.sets),
    totalReps: num(grp.total_reps),
  })),
);

const hoverEvents = (id: string) => ({
  pointerenter: () => d.hoverOn('row', id),
  pointerleave: () => d.hoverOn('row', null),
  focusin: () => d.hoverOn('row', id),
  focusout: () => d.hoverOn('row', null),
});
const rowEvents = (id: string) => ({ ...hoverEvents(id), click: () => d.pin('row', id) });
const { open, shown, folding, toggle, set: setOpen } = useSetFold(d.tableWrap);
const toggleExercise = (key: string, firstId: string) => {
  d.pinRow(firstId, !open.value.has(key));
  void toggle(key);
};
/** 换了一场：都收着，只有一个动作时摊开（收着等于什么也没给看）。 */
watch(() => d.exerciseRows.value.map((row) => row.key).join(), () => {
  const [only, ...rest] = d.exerciseRows.value;
  setOpen(new Set(only && !rest.length ? [only.key] : []));
}, { immediate: true });
const setTable = (el: unknown) => { d.tableWrap.value = (el as HTMLElement | null) ?? null; };
</script>

<template>
  <section class="surface-card strength-card" :class="{ folding }" :aria-label="t.aria">
    <div class="section-head">
      <GlyphTile name="power" tone="training" :size="42" />
      <div>
        <p class="section-eyebrow">{{ t.eyebrow }}</p>
        <h2>{{ t.title }}</h2>
      </div>
    </div>

    <dl class="summary-grid">
      <div class="stat-cell">
        <dt>{{ t.statSets }}</dt>
        <dd>{{ strength.total_sets > 0 ? `${num(strength.total_sets)} ${t.unitSets}` : '—' }}</dd>
      </div>
      <div class="stat-cell">
        <dt>{{ t.statReps }}</dt>
        <dd>{{ strength.total_reps > 0 ? `${num(strength.total_reps)} ${t.unitReps}` : '—' }}</dd>
      </div>
      <div class="stat-cell" :title="t.statVolumeHint">
        <dt class="has-hint">{{ t.statVolume }}</dt>
        <dd>{{ volumeLabel }}</dd>
      </div>
      <div class="stat-cell">
        <dt>{{ t.statRest }}</dt>
        <dd>{{ formatRestSeconds(strength.rest_seconds) }}</dd>
      </div>
    </dl>

    <div class="detail-col">
      <StrengthMuscleChips
        v-if="muscleShares.length"
        :primary="muscleShares"
        :secondary="secondaryShares"
        :lit="litGroups"
        :focused="!!focus && focus.kind !== 'row'"
        :sets-count="t.muscleSetsCount"
        :secondary-label="t.secondaryMuscles"
        :label="t.muscleChipsAria"
        @hover="d.hoverOn('group', $event)"
        @pin="d.pin('group', $event)"
      />

      <div v-if="setRows.length" :ref="setTable" class="table-wrap">
        <table class="set-table">
          <thead>
            <tr>
              <th scope="col">{{ t.colExercise }}</th>
              <th scope="col" class="num col-sets">{{ t.colSets }}</th>
              <th scope="col" class="num col-reps">{{ t.colTotalReps }}</th>
              <th scope="col" class="num">{{ t.colWeight }}</th>
              <th class="col-chev"></th>
            </tr>
          </thead>
          <tbody v-for="ex in exerciseRows" :key="ex.key" :data-ex="ex.key">
            <tr class="ex-head" :class="d.mergedClass(ex.ids)" v-on="hoverEvents(ex.ids[0])" @click="toggleExercise(ex.key, ex.ids[0])">
              <td>
                <button class="ex-toggle col-ex" type="button" :aria-expanded="open.has(ex.key)" @click.stop="toggleExercise(ex.key, ex.ids[0])">
                  <span class="ex-name" :class="{ unknown: ex.exercise.unknownCode != null }">{{ ex.exercise.name }}</span>
                  <span v-if="ex.exercise.unknownCode != null" class="ex-code mono" :title="t.unknownExerciseHint(ex.exercise.unknownCode)">#{{ ex.exercise.unknownCode }}</span>
                  <span v-if="ex.muscle" class="ex-muscle" :title="ex.muscleTitle">{{ ex.muscle }}</span>
                </button>
              </td>
              <td class="num mono">{{ ex.sets }}</td>
              <td class="num mono col-reps">{{ ex.totalReps }}</td>
              <td class="col-weight mono" :class="{ muted: ex.unweighted }"><span v-for="text in ex.weights" :key="text">{{ text }}</span></td>
              <td class="col-chev"><Icon name="chevron-down" :size="14" class="chev" :class="{ open: open.has(ex.key) }" /></td>
            </tr>
            <tr v-if="shown.has(ex.key)" class="ex-sets">
              <td colspan="5">
                <div class="ex-panel" :class="{ leaving: folding && !open.has(ex.key) }" :inert="!open.has(ex.key) || undefined">
                  <div class="ex-panel-in">
                    <table class="set-table sub">
                      <thead>
                        <tr>
                          <th scope="col" class="col-idx">{{ t.colSet }}</th>
                          <th scope="col" class="num col-load">{{ t.colLoad }}</th>
                          <th scope="col" class="num col-dur">{{ t.colDuration }}</th>
                          <th scope="col" class="num col-elapsed">{{ t.colElapsed }}</th>
                          <th scope="col" class="num col-hr">{{ t.colHr }}</th>
                          <th scope="col" class="num col-kcal">{{ t.colCalories }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="row in ex.rows" :key="row.id" class="set-row" :class="d.rowClass(row.id)" tabindex="0" v-on="rowEvents(row.id)">
                          <td class="col-idx mono">#{{ row.index }}</td>
                          <td class="num mono">{{ row.load }}</td>
                          <td class="num mono muted col-dur">{{ row.duration }}</td>
                          <td class="num mono muted col-elapsed">{{ row.elapsed }}</td>
                          <td class="num mono muted col-hr">{{ row.hr }}</td>
                          <td class="num mono muted col-kcal">{{ row.kcal }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <template v-else>
        <p class="fallback-note" role="status">{{ t.summaryOnlyNote }}</p>
        <div v-if="groupRows.length" :ref="setTable" class="table-wrap">
          <table class="set-table">
            <thead>
              <tr>
                <th scope="col">{{ t.colExercise }}</th>
                <th scope="col" class="num">{{ t.colSets }}</th>
                <th scope="col" class="num">{{ t.colTotalReps }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in groupRows" :key="row.key" :class="d.rowClass(row.key)" tabindex="0" v-on="rowEvents(row.key)">
                <td class="col-ex">
                  <span class="ex-name" :class="{ unknown: row.exercise.unknownCode != null }">{{ row.exercise.name }}</span>
                  <span v-if="row.exercise.unknownCode != null" class="ex-code mono" :title="t.unknownExerciseHint(row.exercise.unknownCode)">#{{ row.exercise.unknownCode }}</span>
                  <span v-if="row.muscle" class="ex-muscle" :title="row.muscleTitle">{{ row.muscle }}</span>
                </td>
                <td class="num mono">{{ row.sets }}</td>
                <td class="num mono">{{ row.totalReps }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.strength-card { display: grid; gap: 14px; padding: 16px 18px 16px; border-radius: var(--radius-lg); overflow: clip; container-type: inline-size; }
.section-head { display: flex; align-items: center; gap: 10px; }
.section-head h2 { margin: 1px 0 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.section-eyebrow { margin: 0; color: var(--subtle); font-family: var(--font-mono); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }

/* 四格一样宽；哪一格的字放不下就自己多占一点，再不够才换行。 */
.summary-grid { display: flex; flex-wrap: wrap; gap: 10px; margin: 0; }
.stat-cell { flex: 1 1 0; padding: 10px 12px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); background: var(--mat-inset); min-width: max-content; }
.stat-cell dt { color: var(--subtle); font-size: var(--fs-2xs); overflow-wrap: anywhere; }
.stat-cell dt.has-hint { width: fit-content; max-width: 100%; text-decoration: underline dotted color-mix(in srgb, var(--subtle) 70%, transparent); text-underline-offset: 3px; cursor: help; }
.stat-cell dd { margin: 4px 0 0; color: var(--ink); font-family: var(--font-mono); font-size: var(--fs-lg); font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }

.detail-col { display: grid; gap: 12px; align-content: start; min-width: 0; }

/* 表格按窗口宽收列（下面的容器查询），不出横向滚动：滚动条藏起来之后，横着滑只能靠拖到底那条（2026-11-13 用户）。 */
.table-wrap { border-top: 1px solid var(--mat-line); }
.set-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
.set-table th { padding: 8px 6px; text-align: left; color: var(--subtle); font-size: var(--fs-2xs); font-weight: 600; border-bottom: 1px solid var(--mat-line); white-space: nowrap; }
.set-table td { padding: 9px 6px; border-bottom: 1px solid color-mix(in srgb, var(--mat-line) 65%, transparent); vertical-align: middle; }
.set-table tbody:last-child > tr:last-child > td { border-bottom: none; }
.set-table tbody tr { cursor: default; outline: none; transition: opacity .18s ease, background-color .18s ease; }

/* 同一动作一行，点开看每一组。展开 / 收起只动 transform / opacity（strength/useSetFold）：
   .ex-panel 是会移动的裁切框，.ex-panel-in 反向抵消；收起时面板脱离排版，行先归位再滑过去。 */
.set-table tbody tr.ex-head { cursor: pointer; }
.ex-head > td { transition: background-color .18s ease; }
.ex-head:hover > td { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.ex-toggle { width: 100%; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.ex-toggle:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.set-table .col-weight { text-align: right; }
.col-weight > span { display: block; }
/* 「总次数」和「未记录 / 自重」都不折：窄的时候让动作名那一列换行。只剩三列（下面 440）才放开。 */
.col-weight > span { white-space: nowrap; }
.col-chev { width: 22px; padding-left: 0 !important; padding-right: 2px !important; color: var(--subtle); text-align: right; line-height: 0; }
.chev { transition: transform 500ms cubic-bezier(.4, .6, .2, 1); }
.chev.open { transform: rotate(180deg); }
/* max-width: 0 = 展开的面板不参与外层表的列宽计算，展开收起时各列不横跳。 */
.ex-sets > td { position: relative; max-width: 0; padding: 0 !important; }
.ex-panel { overflow: clip; }
.ex-panel.leaving { position: absolute; top: 0; left: 0; right: 0; border-bottom: 0; pointer-events: none; }
.ex-sets:has(> td > .ex-panel.leaving) > td { border-bottom: 0; }
.ex-panel-in { padding: 0 0 8px 14px; }
/* 固定列宽：几个动作同时点开，逐组的列上下对齐。两列时间的字最长（「1 Min. 12 Sek.」），单独给够，
   心率和消耗分剩下的。 */
.set-table.sub { table-layout: fixed; }
.set-table.sub .col-idx { width: 72px; }
.set-table.sub .col-load { width: 26%; }
.set-table.sub .col-dur, .set-table.sub .col-elapsed { width: 19%; }
.set-table.sub th { padding: 6px; border-bottom: none; white-space: normal; overflow-wrap: anywhere; vertical-align: bottom; }
.set-table.sub td { padding: 7px 6px; border-bottom: none; white-space: normal; overflow-wrap: anywhere; }
.set-table.sub td:first-child, .set-table.sub th:first-child { border-radius: 6px 0 0 6px; }
.strength-card.folding { overflow: visible; }
.set-table tbody tr.lit td { background: color-mix(in srgb, var(--training) 10%, transparent); }
.set-table tbody tr.dim { opacity: .4; }
.set-table tbody tr:focus-visible td { box-shadow: inset 0 0 0 1px var(--focus); }
.col-idx { width: 44px; color: var(--subtle); }
.col-ex { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.ex-name { color: var(--ink); font-weight: 500; }
.ex-name.unknown { color: var(--muted); }
.ex-code { padding: 0 6px; border-radius: 5px; background: var(--mat-inset); color: var(--subtle); font-size: var(--fs-2xs); cursor: help; }
.ex-muscle { padding: 1px 7px; border-radius: 999px; border: 1px solid var(--mat-line); background: var(--mat-inset); color: var(--muted); font-size: var(--fs-2xs); white-space: nowrap; }
.num { text-align: right !important; white-space: nowrap; }
.mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.fallback-note { margin: 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.55; }

/* 窗口（台前调度）窄了，四格排成两行。 */
@container (max-width: 520px) {
  .summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat-cell { min-width: 0; }
}
/* 列按宽度收：逐组先收累计用时和消耗，再收心率，最后只剩组序和负荷；这时总次数也收起，每组的次数在展开里。 */
@container (max-width: 720px) {
  .col-elapsed, .col-kcal { display: none; }
  .set-table.sub .col-load { width: 36%; }
  .set-table.sub .col-dur { width: auto; }
}
@container (max-width: 560px) {
  .col-hr { display: none; }
  .set-table.sub .col-load { width: 48%; }
  .set-table th { white-space: normal; word-break: keep-all; vertical-align: bottom; }
  .set-table th.col-sets, .set-table th.col-reps { white-space: nowrap; }
  .ex-muscle { white-space: normal; }
}
@container (max-width: 440px) {
  .col-dur, .col-reps { display: none; }
  .col-weight.muted > span { white-space: normal; }
  .set-table.sub .col-load { width: auto; }
  .set-table th, .set-table td { padding-left: 3px; padding-right: 3px; }
}
@container (max-width: 300px) {
  .ex-name { overflow-wrap: anywhere; }
}
@media (prefers-reduced-motion: reduce) { .set-table tbody tr, .chev { transition: none; } }
</style>

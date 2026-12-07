<script setup lang="ts">
/* 训练页的力量进步：一个动作的曲线与纪录，和每周肌群。算法在后端（core 的 strength_progress），这里只排版。
 * 从没练过力量（没有任何一场）就整块不出现；这段时间没有、以前有，先退到「全部」。 */
import { computed, onMounted, ref } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import Icon from '../Icon.vue';
import StrengthExerciseCurve from './StrengthExerciseCurve.vue';
import StrengthWeeks from './StrengthWeeks.vue';
import StrengthActionEditor from './StrengthActionEditor.vue';
import { useStrengthText } from './strength.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { isDesktop, toUserMessage } from '../../lib/bridge';
import { pageQuery } from '../../lib/pageQueries';
import { cached, forgetReads, peek } from '../../lib/readCache';
import { afterMotion } from '../../lib/motion/budget';
import { announceChartSwap } from '../../lib/chartSwap';
import { createLoadSeq } from '../../lib/loadSeq';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { DEFAULT_STRENGTH_RANGE, STRENGTH_RANGES, type StrengthRange } from '../../lib/strength/progress';
import type { StrengthExerciseProgress, StrengthOverview } from '../../types';

/** 缺逐组记录的场次最多列几个日期，其余只给个数。 */
const MISSING_SHOWN = 4;

const t = useStrengthText();
const range = ref<StrengthRange>(DEFAULT_STRENGTH_RANGE);
const overview = ref<StrengthOverview | null>(null);
const error = ref<string | null>(null);
const loadSeq = createLoadSeq();
const preloaded = isDesktop() ? peek(pageQuery.strengthOverview(range.value)) : null;
if (preloaded?.value.progress.coverage.sessions) overview.value = preloaded.value;

const load = async () => {
  if (!isDesktop()) return;
  const seq = loadSeq.next();
  error.value = null;
  try {
    let next = await cached(pageQuery.strengthOverview(range.value));
    // 第一次打开、这段时间没练：看看以前有没有，有就直接看全部。
    const fallBack = !overview.value && range.value !== 0 && !next.progress.coverage.sessions;
    if (fallBack) next = await cached(pageQuery.strengthOverview(0));
    if (!loadSeq.isCurrent(seq)) return;
    if (fallBack && next.progress.coverage.sessions) range.value = 0;
    overview.value = next;
  } catch (cause) {
    if (loadSeq.isCurrent(seq)) error.value = toUserMessage(cause, t.value.loadFailed);
  }
};
onMounted(() => { if (preloaded) afterMotion(() => { void load(); }); else void load(); });
useRevisionReload(() => { void load(); });

/* 换范围：两张图交叉溶解（SwapChart），范围变长往右收、变短往外放；「全部」当最长。 */
const span = (value: StrengthRange) => (value === 0 ? Number.MAX_SAFE_INTEGER : value);
const pickRange = (value: StrengthRange) => {
  announceChartSwap(span(range.value), span(value));
  range.value = value;
  void load();
};
const ranges = computed(() => STRENGTH_RANGES.map((value) => ({ value, label: t.value.range[`d${value}` as const] })));
const progress = computed(() => overview.value?.progress ?? null);
/** 一场都没有（这段时间、以前都没有）：不占地方。换到一段空的范围时卡片留着。 */
const visible = computed(() => !!progress.value && (progress.value.coverage.sessions > 0 || seen.value));
const seen = computed(() => range.value !== DEFAULT_STRENGTH_RANGE);

const missing = computed(() => progress.value?.coverage.missing ?? []);
const day = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));

const editing = ref<StrengthExerciseProgress | null>(null);
const saved = () => {
  editing.value = null;
  // 名字和归并也进首页那手牌，但那是每天重取的；这里只作废自己的几档。
  forgetReads('strength_overview:');
  void load();
};
</script>

<template>
  <p v-if="error && !progress" class="strength-error" role="alert">
    <Icon name="warning" :size="14" />{{ error }}
    <button class="button button-secondary" type="button" @click="load">{{ t.retry }}</button>
  </p>
  <section v-if="visible && progress" class="strength-card" data-strength-progress aria-labelledby="strength-progress-title">
    <StrengthExerciseCurve
      :exercises="progress.exercises"
      title-id="strength-progress-title"
      @edit="editing = $event"
    >
      <template #range>
        <SegmentTrack compact :items="ranges" :model-value="range" :aria-label="t.rangeAria" @update:model-value="pickRange" />
      </template>
    </StrengthExerciseCurve>

    <p v-if="missing.length" class="strength-missing">
      <Icon name="warning" :size="13" />
      <span>{{ t.missing(missing.length) }}</span>
      <RouterLink v-for="one in missing.slice(0, MISSING_SHOWN)" :key="one.workoutId" :to="`/workouts/${one.workoutId}`" :aria-label="t.openSession(day(one.date))">{{ day(one.date) }}</RouterLink>
      <span v-if="missing.length > MISSING_SHOWN">{{ t.missingMore(missing.length - MISSING_SHOWN) }}</span>
    </p>

    <StrengthWeeks v-if="progress.weeks.length" :progress="progress" />

    <StrengthActionEditor
      v-if="editing && overview"
      :exercise="editing"
      :exercises="overview.progress.exercises"
      :locals="overview.locals"
      @close="editing = null"
      @saved="saved"
    />
  </section>
</template>

<style scoped>
.strength-card {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
  padding: 20px 24px 18px;
  border-radius: var(--radius-lg);
  background: var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
  container-type: inline-size;
}
.strength-missing, .strength-error { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; }
.strength-error { color: var(--danger); font-size: var(--fs-sm); }
.strength-missing a { color: var(--ink); font-variant-numeric: tabular-nums; text-decoration: underline; text-underline-offset: 3px; }
.strength-missing a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
@media (max-width: 720px) { .strength-card { padding: var(--space-4); } }
</style>

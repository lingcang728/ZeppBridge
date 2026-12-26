<script setup lang="ts">
defineOptions({ name: 'WorkoutList' });
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSectionTour } from '../composables/useTour';
import { useFirstLoad } from '../composables/useFirstLoad';
import { holdInPlace } from '../lib/motion/holdInPlace';
import WorkoutTools from '../components/WorkoutTools.vue';
import { armPageMorph } from '../composables/usePageMorph';
import { canCompareWorkouts } from '../lib/workoutCompare';
import { workoutToolsMessages } from '../components/WorkoutTools.i18n';
import { afterMotion } from '../lib/motion/budget';
import PageHeader from '../components/PageHeader.vue';
import FoldTransition from '../components/FoldTransition.vue';
import { timelineKey } from '../lib/scroll/scrollbar';
import EmptyState from '../components/EmptyState.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { useRevisionReload } from '../composables/useRevisionReload';
import { tauriApi } from '../composables/useTauriApi';
import { usePagedRecords } from '../composables/usePagedRecords';
import { useGradualRows } from '../composables/useGradualRows';
import { LIST_PAGE_SIZE, pageQuery } from '../lib/pageQueries';
import { forgetReads } from '../lib/readCache';
import { distanceIsCredible } from '../lib/workoutTiming';
import { displayableWorkouts, workoutDisplayLabel, workoutDurationMinutes, workoutIcon, workoutTitle, workoutTypeKey } from '../lib/workouts';
import { sportArt } from '../lib/sportArt';
import type { Workout } from '../types';
import { defineMessages, useMessages } from '../i18n';
import OfficialOnlyNote from '../components/OfficialOnlyNote.vue';
import WorkoutListBar from '../components/workout/WorkoutListBar.vue';
import { workoutImportMessages } from '../components/workout/workoutImport.i18n';
import type { ImportSourceKey } from '../types/imports';
import WorkoutDays from '../components/album/WorkoutDays.vue';
import WorkoutWeeks from '../components/album/WorkoutWeeks.vue';
import WorkoutMonths from '../components/album/WorkoutMonths.vue';
import JournalBody from '../components/journal/JournalBody.vue';
import { useRecordAlbum } from '../composables/useRecordAlbum';
import { useAlbumNav, type AlbumAnchor } from '../composables/useAlbumNav';
import { flySwap } from '../lib/album/albumFly';
import { useRecordFocusLanding } from '../composables/useRecordFocus';
import { useAnnualRings } from '../composables/useAnnualRings';
import { useLogbook } from '../composables/useLogbook';
import { isAlbumZoom, localDay, type AlbumZoom, type WorkoutPeriod } from '../lib/album/album';
import { groupEntries, mergeSameType, monthKey, openKey, weekKey, wholeGroups, type WorkoutEntry } from '../lib/album/workoutAlbum';

const messages = defineMessages(
  {
    title: '运动',
    loadFailedTitle: '无法读取运动记录',
    loadFailed: '运动列表暂不可用',
    retry: '重试',
    emptyTitle: '没有可展示的运动记录',
    emptyMessage: '同步后，含类型、时间和至少一项有效指标的记录才显示在这里。',
    footnote: (count: number) => `${count} 条可展示记录`,
    shown: (loaded: number, total: number) => `已读取 ${loaded} / 共 ${total} 条`,
    loadMore: '加载更多',
    loadingMore: '正在加载…',
  },
  {
    title: 'Workouts',
    loadFailedTitle: 'Could not load workouts',
    loadFailed: 'Workout list unavailable right now',
    retry: 'Retry',
    emptyTitle: 'Nothing to show yet',
    emptyMessage: 'After a sync, only records with a type, a time and at least one real metric appear here.',
    footnote: (count: number) => `${count} records shown`,
    shown: (loaded: number, total: number) => `Loaded ${loaded} of ${total}`,
    loadMore: 'Load more',
    loadingMore: 'Loading…',
  },
  {
    title: 'Entrenamientos',
    loadFailedTitle: 'No se pudieron leer los entrenamientos',
    loadFailed: 'Lista de entrenamientos no disponible ahora',
    retry: 'Reintentar',
    emptyTitle: 'Todavía no hay nada que mostrar',
    emptyMessage: 'Tras sincronizar solo aparecen registros con tipo, hora y al menos una métrica válida.',
    footnote: (count: number) => `${count} registros mostrados`,
    shown: (loaded: number, total: number) => `Cargados ${loaded} de ${total}`,
    loadMore: 'Cargar más',
    loadingMore: 'Cargando…',
  },
  'views/WorkoutList',
);
const t = useMessages(messages);
const tools = useMessages(workoutToolsMessages);
const importText = useMessages(workoutImportMessages);
/* 导入的运动在时间后面标来源（GPX / Strava / Apple 健康……）。 */
const importSources = ref<Record<string, ImportSourceKey>>({});
const loadImportSources = () => tauriApi.workoutImportSources().then((map) => { importSources.value = map; }).catch(() => undefined);
const selecting = ref(false);
/** 想看哪一边（标题右边的「已隐藏」钮）和列表此刻画的是哪一边：切换时旧列表先压暗、不能点，新的一页读回来那一刻才换。 */
const hiddenView = ref(false);
const shownHidden = ref(false);
const switching = computed(() => hiddenView.value !== shownHidden.value);
const router = useRouter();
const selected = ref(new Set<string>());
const selectedIds = computed(() => [...selected.value]);
const canCompareSelected = computed(() => {
  if (shownHidden.value || selectedIds.value.length !== 2) return false;
  const a = displayableList.value.find((w) => w.workout_id === selectedIds.value[0]);
  const b = displayableList.value.find((w) => w.workout_id === selectedIds.value[1]);
  return canCompareWorkouts(a, b);
});
const openListCompare = (origin: HTMLElement | null) => {
  if (!canCompareSelected.value) return;
  const a = displayableList.value.find((w) => w.workout_id === selectedIds.value[0])!;
  const b = displayableList.value.find((w) => w.workout_id === selectedIds.value[1])!;
  // 较新的一次作主详情，较旧的一次作原位叠图对照曲线；形变以较新那一行作来处，返回时能精准缩回那一行。
  const [primaryId, peerId] = a.start_time >= b.start_time ? [a.workout_id, b.workout_id] : [b.workout_id, a.workout_id];
  const target = `/workouts/${primaryId}?compare=${encodeURIComponent(peerId)}`;
  const rowEl = stage.value?.querySelector<HTMLElement>(`[data-album-id="${CSS.escape(primaryId)}"]`) ?? origin;
  armPageMorph(rowEl, target, { anySize: true });
  selecting.value = false;
  selected.value = new Set();
  void router.push(target);
};
/* 进 / 出选择：压成一行的几次摊开 / 合上，小图从旧位置走到新位置（和换档同一套），不一下子跳开。 */
const toggleSelecting = () => {
  const body = () => stage.value?.querySelector<HTMLElement>(':scope > [data-album-body]') ?? null;
  const swap = async (pin?: string) => { selecting.value = !selecting.value; selected.value = new Set(); anchor = -1; cover({ id: pin }); await nextTick(); };
  const from = body();
  if (from) void flySwap({ body: from, swap, next: body }); else void swap();
};
const switchVisibility = async () => {
  hiddenView.value = !hiddenView.value;
  selected.value = new Set(); anchor = -1;
  const want = hiddenView.value;
  await loadList();
  if (hiddenView.value !== want) return;
  // 换过去的那一边读失败：旧的那一边不能留着可操作（load 失败时会保留旧列表，这里不行）。
  if (staleError.value) { error.value = staleError.value; staleError.value = null; workouts.value = []; total.value = 0; }
};
/* 「已隐藏」钮只在真有隐藏的记录时才出：一条都没有，点过去只是一大块空白。正看着它的时候不收（刚把最后一条恢复了）。 */
const hiddenCount = ref(0);
const loadHiddenCount = () => tauriApi.getHiddenWorkoutPage(1, 0).then((page) => { hiddenCount.value = page.total; }).catch(() => undefined);

/* 分页、请求代次和去重见 composables/usePagedRecords.ts。
 *
 * 注意这里有两个数字，不能混：`total` 是库里的**全部**运动记录数，
 * `displayableList.length` 是过滤掉不可展示项之后**这一屏**的条数。所以
 * 「已读取 X / 共 N」用的是取回来的原始条数，「N 条可展示记录」保持原样。
 * 把两者混成一句会让人以为应用丢了记录。 */
const {
  items: workouts, loading, loadingMore, error, staleError, total, hasMore, load: loadList, loadMore, loadAll, warm, preloaded, sentinelRef,
} = usePagedRecords<Workout>({
  loadPage: (limit, offset) => hiddenView.value ? tauriApi.getHiddenWorkoutPage(limit, offset) : tauriApi.getWorkoutPage(limit, offset),
  idOf: (item) => item.workout_id,
  failedText: () => t.value.loadFailed,
  firstPage: () => (hiddenView.value ? null : pageQuery.workoutPage(LIST_PAGE_SIZE)),
});
const initialLoading = useFirstLoad(loading);
/* 骨架换成列表时交叉淡化：骨架钉在原处，列表在它底下排好。先撤骨架再淡入列表的话，中间整页是空的。
   之后换「已隐藏」等仍是先后交替。 */
const firstPaint = ref(true);
const onSwapLeave = (el: Element) => { if (firstPaint.value) holdInPlace(el); };
// Recovery must include hidden records with incomplete summaries too. Otherwise
// CLI-hidden or partially synced records can disappear from the restore surface.
const displayableList = computed(() => shownHidden.value ? workouts.value : displayableWorkouts(workouts.value));
// 列表每次换内容都是按此刻要看的那一边读的（切换会推进请求代次，旧的结果会被丢掉），所以同一步里把「画的是哪边」对齐。
watch(workouts, () => { shownHidden.value = hiddenView.value; }, { flush: 'sync' });

/* 选择：整行都能点；按住拖过去连着选（起点那一行原来没选就一路选上，原来选了就一路取消，拖回去会还原）；
   Shift 点一下选上从上次那一行到这一行的整段。拖到窗口上下边缘时列表自己滚。勾选框只留给键盘。 */
const stage = ref<HTMLElement | null>(null);
let anchor = -1;
let drag: { start: number; mode: boolean; base: Set<string>; last: number; x: number; y: number; frame: number } | null = null;
const idAt = (index: number) => displayableList.value[index]?.workout_id;
const indexAt = (x: number, y: number) => {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-index]');
  return row && stage.value?.contains(row) ? Number(row.dataset.index) : -1;
};
const paint = (to: number) => {
  if (!drag) return;
  const next = new Set(drag.base);
  const [from, end] = drag.start <= to ? [drag.start, to] : [to, drag.start];
  for (let index = from; index <= end; index += 1) {
    const id = idAt(index);
    if (!id) continue;
    if (drag.mode) next.add(id); else next.delete(id);
  }
  selected.value = next;
  drag.last = to;
};
const EDGE = 64;
const autoScroll = () => {
  if (!drag) return;
  const scroller = document.getElementById('main-content');
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    const over = drag.y < box.top + EDGE ? drag.y - (box.top + EDGE) : drag.y > box.bottom - EDGE ? drag.y - (box.bottom - EDGE) : 0;
    if (over) {
      scroller.scrollTop += Math.max(-18, Math.min(18, over / 3));
      const index = indexAt(drag.x, drag.y);
      if (index >= 0 && index !== drag.last) paint(index);
    }
  }
  drag.frame = requestAnimationFrame(autoScroll);
};
const onDragMove = (event: PointerEvent) => {
  if (!drag) return;
  drag.x = event.clientX; drag.y = event.clientY;
  const index = indexAt(event.clientX, event.clientY);
  if (index >= 0 && index !== drag.last) paint(index);
};
const endDrag = () => {
  if (drag) cancelAnimationFrame(drag.frame);
  drag = null;
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', endDrag);
  window.removeEventListener('pointercancel', endDrag);
};
const onRowDown = (event: PointerEvent, index: number) => {
  if (!selecting.value || event.button !== 0) return;
  const id = idAt(index);
  if (!id) return;
  event.preventDefault();
  if (event.shiftKey && anchor >= 0) {
    const next = new Set(selected.value);
    const [from, end] = anchor <= index ? [anchor, index] : [index, anchor];
    for (let i = from; i <= end; i += 1) { const each = idAt(i); if (each) next.add(each); }
    selected.value = next;
    return;
  }
  anchor = index;
  drag = { start: index, mode: !selected.value.has(id), base: new Set(selected.value), last: index, x: event.clientX, y: event.clientY, frame: 0 };
  paint(index);
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  drag.frame = requestAnimationFrame(autoScroll);
};
const onCheck = (index: number) => {
  const id = idAt(index);
  if (!id) return;
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  selected.value = next; anchor = index;
};
const selectLoaded = () => { selected.value = new Set(displayableList.value.map((w) => w.workout_id)); };
const clearSelected = () => { selected.value = new Set(); };
// 隐藏 / 恢复、改类型是本机写入：预先读好的首页也跟着作废，不然刚隐藏的那条会从缓存里回来。
const onChanged = () => { selected.value = new Set(); forgetReads('workout_page:'); void loadList(); void loadHiddenCount(); };
onBeforeUnmount(endDrag);

/* 四档缩放（lib/album）：Ctrl + 滚轮 / 捏合和标题右边的档位走同一个 go()。
   日 = 按周分卡的列表，周 = 一周七根柱子，月 = 月历，年 = 整页履历（JournalBody）。选择中、看已隐藏时一律是日档的列表。 */
const route = useRoute();
const queryZoom = () => (isAlbumZoom('workouts', route.query.zoom) ? route.query.zoom : null);
const albumIds = computed(() => displayableList.value.map((w) => w.workout_id));
const stamps = computed(() => new Map(workouts.value.map((w) => [w.workout_id, `${w.sample_count ?? ''}|${w.gps_available ?? ''}|${JSON.stringify(w.local_trim ?? '')}`])));
const album = useRecordAlbum('workouts', albumIds, queryZoom(), (id) => stamps.value.get(id) ?? '');
const annualRings = useAnnualRings();
const logbook = useLogbook();
const { zoom, periods, shapes } = album;
const albumLocked = computed(() => selecting.value || hiddenView.value);
const shownZoom = computed<AlbumZoom>(() => (albumLocked.value ? 'day' : zoom.value));

/* 每次运动折成一份，三档都从这里分组。同一天同类型的压成一条，点一下在原地展开；选择时全部摊开，好一条条勾。 */
const TYPE_TONE = { 'outdoor-run': 'var(--activity)', 'outdoor-cycling': 'var(--pace)', 'body-activity': 'var(--calories)' } as const;
const entries = computed<WorkoutEntry[]>(() => displayableList.value.map((workout, index) => {
  const minutes = workoutDurationMinutes(workout);
  const source = importSources.value[workout.workout_id];
  const entry: WorkoutEntry = {
    id: workout.workout_id, index, start: workout.start_time, day: localDay(workout.start_time),
    type: workoutTypeKey(workout), typeLabel: workoutDisplayLabel(workout), title: workoutTitle(workout),
    source: source ? importText.value.short[source] : undefined,
    minutes: minutes ?? 0, meters: distanceIsCredible(workout.distance_meters, minutes) ? workout.distance_meters! : null,
    zones: (workout.hr_zones ?? []).filter((zone) => zone.seconds > 0).map(({ index: at, seconds }) => ({ index: at, seconds })).sort((a, b) => a.index - b.index),
    art: sportArt(workoutTypeKey(workout), workoutTitle(workout)), tone: TYPE_TONE[workoutIcon(workout)], parts: [],
  };
  entry.parts = [entry];
  return entry;
}));
const dayGroups = computed(() => (shownZoom.value === 'day' ? groupEntries(entries.value, weekKey, !selecting.value) : []));
const weekGroups = computed(() => (shownZoom.value === 'week' ? wholeGroups(groupEntries(entries.value, weekKey), hasMore.value) : []));
const monthGroups = computed(() => (shownZoom.value === 'month' ? wholeGroups(groupEntries(entries.value, monthKey), hasMore.value) : []));
const partialWeek = computed(() => (hasMore.value ? dayGroups.value[dayGroups.value.length - 1]?.key : null));
const shownGroups = computed(() => (shownZoom.value === 'day' ? dayGroups.value : shownZoom.value === 'week' ? weekGroups.value : monthGroups.value));
const { rendered, rendering, restart, reach } = useGradualRows(shownGroups, 320, () => (shownZoom.value === 'month' ? 1 : 2));
/** 换了排法：先挂一屏，外加要停下来的那一条所在的卡和它后面两张。 */
const placeOf = ({ id, day, month }: AlbumAnchor) => shownGroups.value.findIndex((group) => group.days.some((each) =>
  (id ? each.entries.some((entry) => entry.parts.some((part) => part.id === id)) : day ? each.day === day : month ? each.day.startsWith(month) : false)));
function cover(target: AlbumAnchor) {
  const at = placeOf(target) + 1;
  // 一张月历三十来格，一次少挂几张：一行两张时一屏最多看见两行。
  if (shownZoom.value === 'month') restart(at + (at % 2) + 1, Math.ceil(window.innerHeight / 700) * 2); else restart(at + 2);
}
const opened = ref(new Set<string>());
const toggleOpen = (key: string) => { const next = new Set(opened.value); if (!next.delete(key)) next.add(key); opened.value = next; };
/** 要落到某一天的某一次：那天压起来的都先展开，它才在画面里。 */
const openMerged = (day: string) => {
  const merged = mergeSameType(entries.value.filter((entry) => entry.day === day)).filter((entry) => entry.parts.length > 1);
  opened.value = new Set([...opened.value, ...merged.map(openKey)]);
};
const ensureMonth = async (month: string) => {
  const last = workouts.value[workouts.value.length - 1];
  if (last && (timelineKey(last.start_time) ?? '') > month) await loadAll();
};
/** 手上先备好：剩下的记录、按月的合计。换到周 / 月时整列都在，不是先出一张、别的一张张补。 */
const prepareAhead = () => afterMotion(() => { if (!hiddenView.value) { void warm()?.catch(() => undefined); void album.loadMonths(); } });
watch(workouts, prepareAhead);
const { go } = useAlbumNav({
  kind: 'workouts', stage, zoom, zoomable: () => !albumLocked.value,
  prepare: async (next: AlbumZoom) => {
    // 一般早就备好了；后端忙的时候最多等这么久，先换过去，剩下的到了再接上。
    if (next === 'week' || next === 'month') await Promise.race([Promise.all([loadAll(), next === 'month' ? album.loadMonths() : null]), new Promise((resolve) => { window.setTimeout(resolve, 500); })]);
    // 年档（履历）首帧就要有日历和各块：数据挂载后才读的话，新画面先空着、过一会儿才跳出来，换档看着像硬切。
    // 两份都是全应用共享的缓存，读过一次就是现成的；最多等 600ms，读不完也照样换。
    if (next === 'year') await Promise.race([Promise.all([annualRings.data.value ? null : annualRings.load(), logbook.load()]), new Promise((resolve) => { window.setTimeout(resolve, 600); })]);
  },
  ensureDay: (day) => ensureMonth(day.slice(0, 7)),
  cover,
});
const goZoom = (next: AlbumZoom) => { void go(next); };
/* 点了周 / 月里的一天：回到日档，停在那天的第一条上。 */
const pickEntry = (id: string) => { void go('day', { pick: id }); };
/* 从某一次运动的详情页往外缩回来（第四档 → 日档）：停在那一次上。 */
useRecordFocusLanding({ kind: 'workouts', zoom, stage, ready: () => !loading.value && workouts.value.length > 0, ensureDay: async (day) => { await ensureMonth(day.slice(0, 7)); openMerged(day); reach(placeOf({ day }) + 2); await nextTick(); } });
/* 履历最上面的全年日历点了某一天：放大回日档、滚到那天。 */
const openDay = (day: string) => { void go('day', { day }); };
/* 从 /journal 旧链接、概览的履历卡、生活事件「管理」进来（?zoom=year）：页面在缓存里时也跟着换档。 */
watch(() => route.query.zoom, () => { const want = queryZoom(); if (want && route.name === 'WorkoutList' && want !== zoom.value) void go(want); });
// 第一帧用的是先前读好的首页：重读等形变放完再做（lib/motion/budget.ts）。
onMounted(() => { void loadImportSources(); afterMotion(() => { void loadHiddenCount(); }); if (preloaded) afterMotion(() => { void loadList(); }); else void loadList(); });
useRevisionReload(() => { void loadList(); void loadImportSources(); void loadHiddenCount(); album.invalidate(); });
/* 新手引导：这个板块第一次打开时就地讲一遍（lib/tour/chapters.ts）。 */
useSectionTour('workouts');
</script>

<template>
  <section class="page list-page" aria-labelledby="workout-list-title">
    <PageHeader title-id="workout-list-title" :title="t.title">
      <WorkoutListBar :zoom="shownZoom" :locked="albumLocked" :empty="!displayableList.length || !!error" :selecting="selecting" :hidden="hiddenView" :has-hidden="hiddenCount > 0"
        @zoom="goZoom" @select="toggleSelecting" @hidden="switchVisibility" />
    </PageHeader>
    <OfficialOnlyNote topic="workouts" />
    <FoldTransition><p v-if="hiddenView" class="footnote hidden-hint">{{ tools.localHint }}</p></FoldTransition>

    <Transition :name="firstPaint ? 'skeleton-out' : 'list-swap'" :mode="firstPaint ? undefined : 'out-in'" @before-leave="onSwapLeave" @after-leave="firstPaint = false">
    <div v-if="initialLoading" class="surface-card" aria-live="polite">
      <SkeletonBlock v-for="index in 9" :key="index" row />
    </div>
    <EmptyState v-else-if="error" tone="error" :title="t.loadFailedTitle" :message="error">
      <button class="button button-secondary" type="button" @click="loadList">{{ t.retry }}</button>
    </EmptyState>
    <EmptyState v-else-if="!displayableList.length" :key="`empty-${shownHidden}`" :title="t.emptyTitle" :message="t.emptyMessage" />
    <div v-else ref="stage" :key="`list-${shownHidden}`" class="album-stage">
    <JournalBody v-if="shownZoom === 'year'" data-album-body @day="openDay" />
    <WorkoutMonths v-else-if="shownZoom === 'month'" data-album-body :groups="rendered" :periods="periods as WorkoutPeriod[]" :shapes="shapes" @pick="pickEntry" />
    <WorkoutWeeks v-else-if="shownZoom === 'week'" data-album-body :groups="weekGroups" :count="rendered.length" @pick="pickEntry" />
    <WorkoutDays v-else data-album-body :class="{ 'is-switching': switching }" :inert="switching || undefined" :groups="rendered" :shapes="shapes" :selecting="selecting" :selected="selected"
      :hidden="shownHidden" :partial="partialWeek" :opened="opened" @row-down="onRowDown" @check="onCheck" @toggle="toggleOpen" />
    </div>
    </Transition>
    <WorkoutTools class="list-tools" :ids="selectedIds" :hidden="shownHidden" :selecting="selecting" :can-compare="canCompareSelected" @select-all="selectLoaded" @clear="clearSelected" @changed="onChanged" @compare="openListCompare" />
    <p v-if="staleError" class="stale-note" role="status">{{ staleError }}</p>
    <div v-if="hasMore && !rendering && shownZoom !== 'year'" :ref="sentinelRef" class="load-more">
      <button class="button button-secondary" type="button" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? t.loadingMore : t.loadMore }}
      </button>
    </div>
    <p v-if="displayableList.length && !rendering && shownZoom === 'day'" class="footnote">
      {{ t.shown(workouts.length, total) }} · {{ t.footnote(displayableList.length) }}
    </p>
  </section>
</template>

<style scoped>
.list-page { position: relative; width: 100%; }
.hidden-hint { margin: 0 0 12px; }
.is-switching { opacity: .45; transition: opacity 160ms ease; }
.list-swap-enter-active { transition: opacity 260ms ease, transform 320ms var(--ease-out); }
.list-swap-leave-active { transition: opacity 120ms ease; }
.list-swap-enter-from { opacity: 0; transform: translateY(8px); }
.list-swap-leave-to { opacity: 0; }
.list-tools { margin-top: 12px; }
/* 换档时的幽灵板（lib/album/albumMotion.ts）绝对定位在这一层里。 */
.album-stage { position: relative; }
@media (prefers-reduced-motion: reduce) {
  .list-swap-enter-active, .list-swap-leave-active { transition: none; }
}
.stale-note { margin: 10px 0 0; color: var(--warning, var(--muted)); font-size: var(--fs-sm); }
.load-more { display: flex; justify-content: center; margin-top: 12px; }
.footnote {
  margin: 12px 0 0;
  color: var(--muted);
  font-size: var(--fs-sm);
}
</style>

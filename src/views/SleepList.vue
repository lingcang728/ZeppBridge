<script setup lang="ts">
defineOptions({ name: 'SleepList' });
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useSectionTour } from '../composables/useTour';
import { useFirstLoad } from '../composables/useFirstLoad';
import { LIST_PAGE_SIZE, pageQuery } from '../lib/pageQueries';
import { afterMotion } from '../lib/motion/budget';
import PageHeader from '../components/PageHeader.vue';
import { timelineKey } from '../lib/scroll/scrollbar';
import EmptyState from '../components/EmptyState.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { useRevisionReload } from '../composables/useRevisionReload';
import { tauriApi } from '../composables/useTauriApi';
import { isWebMode } from '../lib/webMode';
import { usePagedRecords } from '../composables/usePagedRecords';
import { useGradualRows } from '../composables/useGradualRows';
import { formatDate, formatDuration, formatTime } from '../lib/format';
import type { HiddenSleep, SleepSession } from '../types';
import HiddenNapsDialog from '../components/sleep/HiddenNapsDialog.vue';
import { hiddenNapsMessages } from '../components/sleep/hiddenNaps.i18n';
import { useHiddenNaps } from '../composables/useHiddenNaps';
import { defineMessages, useMessages } from '../i18n';
import AlbumTray from '../components/album/AlbumTray.vue';
import AlbumGrid from '../components/album/AlbumGrid.vue';
import AlbumMonthHead from '../components/album/AlbumMonthHead.vue';
import SleepYearCard from '../components/album/SleepYearCard.vue';
import SleepRow from '../components/album/SleepRow.vue';
import BedtimeFactors from '../components/sleepJournal/BedtimeFactors.vue';
import MoodFace from '../components/sleepJournal/MoodFace.vue';
import { useSleepJournal } from '../composables/useSleepJournal';
import StageRing from '../components/album/StageRing.vue';
import { albumMessages } from '../components/album/album.i18n';
import { isMainSleep, nightOf, nightScore, stagesOf, wakeDay } from '../components/album/night';
import { useRecordAlbum } from '../composables/useRecordAlbum';
import { useAlbumNav, type AlbumAnchor } from '../composables/useAlbumNav';
import { useRecordFocusLanding } from '../composables/useRecordFocus';
import { type SleepPeriod, localDay, sleepYearAnalysis, type AlbumTile, type AlbumZoom } from '../lib/album/album';
import type { SleepMonth } from '../types/album';

const messages = defineMessages(
  {
    title: '睡眠',
    loadFailedTitle: '无法读取睡眠记录',
    loadFailed: '睡眠列表暂不可用',
    retry: '重试',
    emptyTitle: '还没有睡眠记录',
    emptyMessage: '同步后显示在这里。',
    footnote: (count: number, from: string) => `${count} 条记录 · ${from} 起`,
    shown: (shown: number, total: number) => `已显示 ${shown} / 共 ${total} 条`,
    loadMore: '加载更多',
    loadingMore: '正在加载…',
  },
  {
    title: 'Sleep',
    loadFailedTitle: 'Could not load sleep records',
    loadFailed: 'Sleep list unavailable right now',
    retry: 'Retry',
    emptyTitle: 'No sleep records yet',
    emptyMessage: 'They show up here after a sync.',
    footnote: (count: number, from: string) => `${count} records · since ${from}`,
    shown: (shown: number, total: number) => `Showing ${shown} of ${total}`,
    loadMore: 'Load more',
    loadingMore: 'Loading…',
  },
  {
    title: 'Sueño',
    loadFailedTitle: 'No se pudieron leer los registros de sueño',
    loadFailed: 'Lista de sueño no disponible ahora',
    retry: 'Reintentar',
    emptyTitle: 'Aún no hay registros de sueño',
    emptyMessage: 'Aparecen aquí tras sincronizar.',
    footnote: (count: number, from: string) => `${count} registros · desde ${from}`,
    shown: (shown: number, total: number) => `Mostrando ${shown} de ${total}`,
    loadMore: 'Cargar más',
    loadingMore: 'Cargando…',
  },
  'views/SleepList',
);
const t = useMessages(messages);
const h = useMessages(hiddenNapsMessages);
/* 误判的小睡隐藏以后从这里放回；一段都没隐藏时按钮不出现。 */
const hiddenNaps = reactive(useHiddenNaps());
const hiddenOpen = ref(false);
const hiddenButton = ref<HTMLElement | null>(null);
const restoreNap = async (item: HiddenSleep) => {
  await hiddenNaps.set(item.sleepId, item.napStart, false);
  if (!hiddenNaps.items.length) hiddenOpen.value = false;
};
const albumText = useMessages(albumMessages);

/* 分页、请求代次和去重见 composables/usePagedRecords.ts。 */
const {
  items: sessions, loading, loadingMore, error, staleError, total, hasMore, load: loadList, loadMore, loadAll, warm, preloaded, sentinelRef,
} = usePagedRecords<SleepSession>({
  loadPage: (limit, offset) => tauriApi.getSleepPage(limit, offset),
  idOf: (item) => item.sleep_id,
  failedText: () => t.value.loadFailed,
  firstPage: () => pageQuery.sleepPage(LIST_PAGE_SIZE),
});
const initialLoading = useFirstLoad(loading);

const { rendered, rendering, showAll, restart, reach } = useGradualRows(sessions, 80);

// 第一帧用的是先前读好的首页：重读等形变放完再做（lib/motion/budget.ts）。
onMounted(() => { if (preloaded) afterMotion(() => { void loadList(); }); else void loadList(); });

/* 三档缩放（lib/album）：Ctrl + 滚轮 / 捏合和左下托盘走同一个 go()。
   日 = 逐晚列表，月 = 按月小格 + 月度组头，年 = 每年一块热图 + 年度分析。 */
const albumIds = computed(() => sessions.value.map((s) => s.sleep_id));
const album = useRecordAlbum('sleep', albumIds);
const { zoom, periods, months } = album;
const stage = ref<HTMLElement | null>(null);
const ensureMonth = async (month: string) => {
  const last = sessions.value[sessions.value.length - 1];
  if (last && (timelineKey(last.start_time) ?? '') > month) await loadAll();
};
/** 换了一档：先挂一屏，外加要停下来的那一晚往后一屏；其余一批一批补。年档的格子轻，一次画全。 */
const placeOf = ({ id, day, month }: AlbumAnchor) => sessions.value.findIndex((s) =>
  (id ? s.sleep_id === id : day ? localDay(s.start_time) === day : month ? timelineKey(s.start_time) === month : false));
const cover = (target: AlbumAnchor) => { if (zoom.value === 'year') showAll(); else restart(placeOf(target) + (zoom.value === 'month' ? 45 : 14)); };
/** 手上先备好：剩下的晚上、按月的合计。换到月 / 年时整列都在，不是一页一页补。 */
const prepareAhead = () => afterMotion(() => { void warm()?.catch(() => undefined); void album.loadMonths(); });
watch(sessions, prepareAhead);
const { go } = useAlbumNav({
  kind: 'sleep',
  stage, zoom, zoomable: () => true,
  // 一般早就备好了；后端忙的时候最多等这么久，先换过去，剩下的到了再接上。
  prepare: async (next: AlbumZoom) => { if (next !== 'day') await Promise.race([Promise.all([loadAll(), album.loadMonths()]), new Promise((resolve) => { window.setTimeout(resolve, 500); })]); },
  ensureDay: (day) => ensureMonth(day.slice(0, 7)),
  cover,
});
const goZoom = (next: AlbumZoom) => { void go(next); };
/* 从某一晚的详情页往外缩回来（第四档 → 日档）：停在那一晚上。 */
useRecordFocusLanding({ kind: 'sleep', zoom, stage, ready: () => !loading.value && sessions.value.length > 0, ensureDay: async (day) => { await ensureMonth(day.slice(0, 7)); reach(placeOf({ day }) + 14); } });
/* 年档热图上点某一天：放大回日档、滚到那一晚。 */
const openDay = (day: string, cell: HTMLElement) => { void go('day', { day, anchor: cell }); };
/* 直接停在年档进来的：热图格子轻，一次画全。 */
watch([zoom, () => sessions.value.length], () => { if (zoom.value === 'year') { showAll(); if (hasMore.value) void loadAll(); } });

/* 每一行的入睡 / 醒来点共用一条时间轴（上下对得齐）：取大多数晚上落在的那一段，偶尔的午睡不把轴撑开。
   按全部已读进来的晚上算一次，不随分批挂载的行每批重算。 */
const axis = computed(() => {
  const nights = sessions.value.map(nightOf);
  if (!nights.length) return null;
  const froms = nights.map((n) => n.from).sort((a, b) => a - b);
  const tos = nights.map((n) => n.to).sort((a, b) => a - b);
  const pick = (list: number[], q: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor(q * (list.length - 1))))];
  const from = Math.floor(pick(froms, 0.05) / 60) * 60;
  const to = Math.ceil(pick(tos, 0.95) / 60) * 60;
  return to - from >= 120 ? { from, to } : null;
});
/* 同一晚一直是同一个对象：补下一批时，前面的格子看得出自己没变，不重画。两段字读到才拼。 */
const tileOf = (session: SleepSession): AlbumTile => {
  const minutes = session.duration_minutes ?? 0;
  return {
    id: session.sleep_id,
    day: localDay(session.start_time),
    month: timelineKey(session.start_time) ?? '',
    to: { name: 'SleepDetail', params: { sleepId: session.sleep_id } },
    get label() { return `${formatDate(session.start_time, 'auto')} ${formatTime(session.start_time)} · ${this.reading}`; },
    get reading() { return formatDuration(session.duration_minutes); },
    color: 'var(--sleep)',
    strength: Math.min(1, Math.max(0, (minutes - 300) / 240)),
    weight: minutes,
  };
};
const allTiles = computed<AlbumTile[]>(() => (zoom.value === 'day' ? [] : sessions.value.map(tileOf)));
const tiles = computed(() => (zoom.value === 'month' ? allTiles.value.slice(0, rendered.value.length) : allTiles.value));
const sessionById = computed(() => new Map(sessions.value.map((s) => [s.sleep_id, s])));
const scoreOf = (id: string): number | null => nightScore(sessionById.value.get(id));
const yearAnalysis = (year: number) => sleepYearAnalysis((months.value ?? []) as SleepMonth[], String(year));

useRevisionReload(() => { void loadList(); album.invalidate(); });

/* 睡前日志记在醒来那天下：读进来的晚上一次读一段，每晚右边画一枚小标记（午睡不算那一晚）。 */
const journal = useSleepJournal();
/* 月档小格右上角那张醒来的脸（只给主睡眠；没记就不占位）。 */
const moodOf = (id: string) => {
  const session = sessionById.value.get(id);
  return session && isMainSleep(session) ? journal.entries.value.get(wakeDay(session))?.mood ?? null : null;
};
let journalSpan = '';
const loadJournal = (force = false) => {
  const days = sessions.value.map(wakeDay).sort();
  if (!days.length) return;
  const span = `${days[0]}/${days[days.length - 1]}`;
  if (!force && span === journalSpan) return;
  journalSpan = span;
  afterMotion(() => { void journal.loadRange(days[0]!, days[days.length - 1]!); });
};
watch(() => sessions.value.length, () => loadJournal(), { immediate: true });
useRevisionReload(() => loadJournal(true));
/* 新手引导：这个板块第一次打开时就地讲一遍（lib/tour/chapters.ts）。 */
useSectionTour('sleep');
</script>

<template>
  <section class="page list-page" aria-labelledby="sleep-list-title">
    <PageHeader title-id="sleep-list-title" :title="t.title">
      <button v-if="!isWebMode() && hiddenNaps.items.length" ref="hiddenButton" type="button" class="pill-button quiet" @click="hiddenOpen = true">{{ h.hidden }} {{ hiddenNaps.items.length }}</button>
    </PageHeader>
    <HiddenNapsDialog v-if="hiddenOpen && hiddenNaps.items.length" :items="hiddenNaps.items" :busy="hiddenNaps.busy" :error="hiddenNaps.error" :origin="hiddenButton" @close="hiddenOpen = false" @restore="restoreNap" />

    <div v-if="initialLoading" class="surface-card" aria-live="polite">
      <SkeletonBlock v-for="index in 9" :key="index" row />
    </div>
    <EmptyState v-else-if="error" tone="error" :title="t.loadFailedTitle" :message="error">
      <button class="button button-secondary" type="button" @click="loadList">{{ t.retry }}</button>
    </EmptyState>
    <EmptyState v-else-if="!sessions.length" art="night-moon" :title="t.emptyTitle" :message="t.emptyMessage" />
    <div v-else ref="stage" class="album-stage">
      <AlbumGrid v-if="zoom === 'year'" data-album-body kind="sleep" view="year" :tiles="tiles" @day="openDay">
        <template #tile="{ tile }"><b>{{ tile.reading }}</b></template>
        <template #year-head="{ year }">
          <SleepYearCard v-if="yearAnalysis(year)" :analysis="yearAnalysis(year)!" />
        </template>
      </AlbumGrid>
      <AlbumGrid v-else-if="zoom === 'month'" data-album-body kind="sleep" view="month" :tiles="tiles">
        <template #head="{ month }"><AlbumMonthHead :month="month" :periods="periods as SleepPeriod[]" /></template>
        <!-- 时长在上，中间一枚分期环（和日档、详情页同一种画法），圈中是评分。 -->
        <template #tile="{ tile }">
          <span class="tile-top"><b class="tile-reading">{{ tile.reading }}</b><MoodFace v-if="moodOf(tile.id)" class="tile-mood" :code="moodOf(tile.id)!" :size="20" :data-album-mark="`face:${tile.id}`" /></span>
          <span class="tile-ring">
            <StageRing v-if="sessionById.get(tile.id)" :data-album-mark="tile.id" :stages="stagesOf(sessionById.get(tile.id)!)" :value="scoreOf(tile.id)" :stroke="4.6"
              :label="scoreOf(tile.id) !== null ? albumText.scoreLabel(scoreOf(tile.id)!) : undefined" />
          </span>
        </template>
      </AlbumGrid>
      <template v-else>
        <!-- 睡前因素放在列表外面：列表左边那根时间轴竖线不穿过它。 -->
        <BedtimeFactors data-album-extra />
      <div data-album-body class="record-list sleep-records">
        <SleepRow v-for="session in rendered" :key="session.sleep_id" data-album-item :data-album-id="session.sleep_id" :session="session" :axis="axis" />
      </div>
      </template>
    </div>
    <AlbumTray v-if="sessions.length && !error" :zoom="zoom" @zoom="goZoom" />
    <p v-if="staleError" class="stale-note" role="status">{{ staleError }}</p>
    <div v-if="hasMore && !rendering && zoom === 'day'" :ref="sentinelRef" class="load-more">
      <button class="button button-secondary" type="button" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? t.loadingMore : t.loadMore }}
      </button>
    </div>
    <p v-if="sessions.length && !rendering && zoom === 'day'" class="footnote">
      {{ t.shown(sessions.length, total) }} ·
      {{ t.footnote(sessions.length, formatDate(sessions[sessions.length - 1].start_time, 'auto')) }}
    </p>
  </section>
</template>

<style scoped>
.list-page { width: 100%; }
.stale-note { margin: 10px 0 0; color: var(--warning, var(--muted)); font-size: var(--fs-sm); }
.footnote {
  margin: 12px 0 0;
  color: var(--muted);
  font-size: var(--fs-sm);
}
.load-more { display: flex; justify-content: center; margin-top: 12px; }
/* 换档时的幽灵板（lib/album/albumMotion.ts）绝对定位在这一层里。 */
.album-stage { position: relative; }
/* 左边是分期环和时长，右边那根细线占这一行的大半。
   行不在屏幕上就不排版不画：几百晚的列表，滚动和退出页面的形变都少画一大片。 */
.sleep-records { --record-main: minmax(0, 1fr); --record-aside: minmax(120px, 1.6fr); }
.sleep-records > :deep(.record-row) { content-visibility: auto; contain-intrinsic-size: auto 70px; }
.sleep-records { --record-mark: 66px; }
.sleep-records :deep(.record-row) { min-height: 90px; column-gap: 20px; }
.sleep-records :deep(.record-main strong) { font-family: var(--font-num); font-size: 24px; line-height: 1.2; }
.sleep-records :deep(.record-detail) { font-size: var(--fs-sm); }
.sleep-records > :deep(.record-row:not(:first-child))::before { left: 98px; }
/* 小格：时长不折行（「7 小时 44 分」拆成两行就读不出来了），放不下就缩一号字；中间一枚分期环、圈中评分。 */
.tile-reading { overflow: hidden; color: var(--ink); font-size: clamp(var(--fs-xs), 11cqi, var(--fs-lg, 1.15rem)); font-weight: 700; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
.tile-top { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-width: 0; }
.tile-mood { margin: -3px -3px -3px 0; }
.tile-ring { display: grid; place-items: center; min-height: 0; grid-row: 2 / span 2; }
.tile-ring :deep(.stage-ring) { width: min(60px, 70cqi); height: auto; aspect-ratio: 1; }
</style>

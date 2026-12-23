<script setup lang="ts">
/**
 * 年度回顾（/recap）：一叠牌，拖、滚轮、← → 都能翻（deck/DeckCoverflow）。牌平时扣着，露出自己的像素牌背；
 * 点中间那张，它在原位翻过来放大，再点、点外面或 Esc 缩回原位。开着的时候翻到下一张，这张合上飞走、下一张飞来打开。
 * 最后一张是拼好的整图，能存、能复制。
 *
 * 开合只由「是不是开着、是不是要去的那一张」决定，交给 CSS 过渡去补：放到一半换主意都从此刻的样子接着走。
 * 数据来自本机（后端 `year_recap`），图在本机画；地图上去过的地方只有约 3° 的粗格，没有经纬度。
 */
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch, type ComponentPublicInstance } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '../components/PageHeader.vue';
import DeckCoverflow from '../components/deck/DeckCoverflow.vue';
import EmptyState from '../components/EmptyState.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import RecapBack from '../components/recap/RecapBack.vue';
import RecapFace from '../components/recap/RecapFace.vue';
import { recapMessages } from '../components/recap/recap.i18n';
import { useMessages } from '../i18n';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { today } from '../lib/currentDay';
import { fontsReady } from '../lib/fontsReady';
import { afterMotion } from '../lib/motion/budget';
import { onMotionEscape } from '../lib/motion/interrupt';
import { lessMotion } from '../lib/motion/lessMotion';
import { BACK_EASE, OPEN_EASE, paced } from '../lib/motion/timing';
import { lookOf, lookVars } from '../lib/recap/palette';
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH } from '../lib/recap/poster';
import { recapYear } from '../lib/recap/season';
import { buildRecapView, type RecapCardId } from '../lib/recap/view';
import type { YearRecap } from '../types/recap';

defineOptions({ name: 'YearRecap' });
const t = useMessages(recapMessages);
const route = useRoute();

const year = ref(recapYear(dayKey(today())));
const recap = shallowRef<YearRecap | null>(null);
const loaded = ref(false);
const error = ref('');
const current = ref<RecapCardId>('cover');
/** 牌是开着看，还是扣着挑。进来先开着封面。 */
const open = ref(true);
/** 打开过的牌：像素只在第一次翻开时点亮一遍。 */
const seen = shallowReactive(new Set<RecapCardId>());

const load = async () => {
  const asked = Number(route.query.year);
  const next = Number.isInteger(asked) && asked > 1970 ? asked : recapYear(dayKey(today()));
  if (next !== year.value) { current.value = 'cover'; seen.clear(); recap.value = null; loaded.value = false; }
  year.value = next;
  try {
    recap.value = await backend.yearRecap(next);
    error.value = '';
  } catch (cause) {
    error.value = toUserMessage(cause, '');
  } finally {
    loaded.value = true;
  }
};

const view = computed(() => (recap.value ? buildRecapView(recap.value, t.value) : null));
const titleOf = (id: RecapCardId) => {
  const text = t.value;
  switch (id) {
    case 'cover': return text.invite(year.value);
    case 'part': return text.badge;
    default: return text[id];
  }
};
const cards = computed(() => (view.value?.cards ?? []).map((id) => ({ id, title: titleOf(id), look: lookOf(id, view.value?.part?.key) })));
const opened = (id: RecapCardId) => open.value && id === current.value;

/* 牌的大小由样式定（--card-w），轮播要一个像素数。 */
const CLOSED_SCALE = 0.62;
const probe = ref<HTMLElement | null>(null);
const cardWidth = ref(300);
const measure = () => { if (probe.value?.offsetWidth) cardWidth.value = Math.round(probe.value.offsetWidth * CLOSED_SCALE); };

const page = ref<HTMLElement | null>(null);
const arrived = ref(false);
const light = () => { if (arrived.value && open.value && view.value) seen.add(current.value); };
watch([arrived, open, current, view], light);
const toggle = (id: string) => { current.value = id as RecapCardId; open.value = !open.value; };
const turn = (id: string) => { current.value = id as RecapCardId; };
/** 点在牌、说明条和按钮以外的地方：合上。舞台里的空白由轮播自己报。 */
const onPage = (event: MouseEvent) => { if (!(event.target as Element).closest('.coverflow, .share')) open.value = false; };
/** 焦点不在卡组里也能用方向键和回车。 */
const onKey = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, button, a, [data-modal-dialog], .cover-stage')) return;
  const stage = page.value?.querySelector<HTMLElement>('.cover-stage');
  if (!stage) return;
  event.preventDefault();
  stage.focus({ preventScroll: true });
  stage.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, bubbles: false, cancelable: true }));
};
let dropEscape: (() => void) | null = null;
const listen = () => {
  unlisten();
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', measure);
  measure();
  // 进页的形变放完才接管 Esc：半路按下是「不进来了」。
  afterMotion(() => {
    arrived.value = true;
    dropEscape ??= onMotionEscape(() => { if (!open.value) return false; open.value = false; return true; });
  });
};
const unlisten = () => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', measure);
  dropEscape?.();
  dropEscape = null;
};
onMounted(() => { listen(); void load(); });
onActivated(() => { listen(); void load(); });
onDeactivated(unlisten);
onUnmounted(unlisten);
const still = lessMotion();
const flip = computed(() => ({
  '--flip': still ? '0ms' : `${paced(open.value ? 560 : 480)}ms`, '--flip-ease': open.value ? OPEN_EASE : BACK_EASE, '--closed': String(CLOSED_SCALE),
}));

/* 最后一张：画布上拼好的整图。看到的就是存下来的那一张。 */
const poster = shallowRef<HTMLCanvasElement | null>(null);
const holdPoster = (el: Element | ComponentPublicInstance | null) => { poster.value = el as HTMLCanvasElement | null; };
const icon = shallowRef<HTMLImageElement | null>(null);
const paint = async () => {
  await Promise.all([nextTick(), fontsReady()]);
  const canvas = poster.value;
  if (canvas && view.value) drawPoster(canvas, view.value, icon.value);
};
onMounted(() => {
  const image = new Image();
  image.onload = () => { icon.value = image; void paint(); };
  image.src = '/zeppbridge-icon.png';
});
watch([view, poster], () => void paint());

const busy = ref(false);
const savedPath = ref('');
const copied = ref(false);
const shareError = ref('');
watch(view, () => { savedPath.value = ''; copied.value = false; shareError.value = ''; });
const png = () => new Promise<Blob>((resolve, reject) => {
  const canvas = poster.value;
  if (!canvas) { reject(new Error('canvas')); return; }
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas'))), 'image/png');
});
const share = async (work: () => Promise<void>, failed: string) => {
  if (busy.value) return;
  busy.value = true;
  shareError.value = '';
  try { await work(); } catch (cause) { shareError.value = toUserMessage(cause, failed); } finally { busy.value = false; }
};
const save = () => share(async () => {
  const bytes = Array.from(new Uint8Array(await (await png()).arrayBuffer()));
  savedPath.value = await backend.ringsSaveImage(t.value.file(year.value), bytes);
}, '');
const copy = () => share(async () => {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
  } catch {
    throw new Error(t.value.copyFailed);
  }
  copied.value = true;
}, t.value.copyFailed);
const reveal = async () => {
  if (!savedPath.value || !isDesktop()) return;
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
  await revealItemInDir(savedPath.value).catch(() => undefined);
};
</script>

<template>
  <section ref="page" class="page recap-page" aria-labelledby="recap-title" @click="onPage">
    <PageHeader title-id="recap-title" :title="view?.title ?? t.name">
      <span v-if="view" class="recap-range">{{ view.range }}</span>
    </PageHeader>
    <i ref="probe" class="probe" aria-hidden="true" />
    <EmptyState v-if="error" tone="error" :title="t.loadFailed" :message="error">
      <button type="button" class="button button-secondary" @click="load()">{{ t.retry }}</button>
    </EmptyState>
    <EmptyState v-else-if="loaded && !view" :title="t.empty(year)" message="" />
    <div v-else-if="!view" class="recap-waiting" aria-hidden="true"><SkeletonBlock height="100%" /></div>

    <template v-if="view">
      <DeckCoverflow :class="['deck', { opened: open }]" :style="flip" :cards="cards" :model-value="current" :width="cardWidth" :label="t.deck" finite bare
        @update:model-value="turn" @turn="turn" @open="toggle" @blank="open = false">
        <template #face="{ card }">
          <div :class="['recap-card', { up: opened(card.id) }]" :style="lookVars(card.look)">
            <div class="turner">
              <div class="side front" :aria-hidden="!opened(card.id)" :data-stacked="opened(card.id) ? undefined : ''">
                <canvas v-if="card.id === 'poster'" :ref="holdPoster" class="poster" :width="POSTER_WIDTH" :height="POSTER_HEIGHT" :aria-label="t.poster" role="img" />
                <RecapFace v-else :id="card.id" :view="view" :t="t" :play="seen.has(card.id)" />
              </div>
              <div class="side back" aria-hidden="true"><RecapBack :look="card.look" /></div>
            </div>
          </div>
        </template>
        <template #actions>
          <div :class="['share', { on: opened('poster') }]" :inert="!opened('poster')">
            <button type="button" class="button secondary" :disabled="busy" @click="copy">{{ copied ? t.copied : t.copy }}</button>
            <button v-if="savedPath" type="button" class="button secondary" @click="reveal">{{ t.openFolder }}</button>
            <button v-else type="button" class="button primary" :disabled="busy" @click="save">{{ busy ? t.saving : t.save }}</button>
            <span v-if="shareError" class="share-note bad" role="alert">{{ shareError }}</span>
            <span v-else-if="savedPath" class="share-note" role="status">{{ t.saved }}</span>
          </div>
        </template>
      </DeckCoverflow>
    </template>
  </section>
</template>

<style scoped>
.recap-page { --card-w: min(640px, 86vw, calc((100vh - var(--around, 272px)) * .8)); display: grid; justify-items: stretch; align-content: start; gap: 18px; overflow: clip; }
.recap-range { color: var(--muted); font-size: var(--fs-md); }
/* 读的时候先摆一张空牌，位置和大小就是封面那张。 */
.recap-waiting { display: grid; width: var(--card-w); aspect-ratio: 4 / 5; margin: 18px auto 0; }
.probe { width: var(--card-w); height: 0; margin-bottom: -18px; }

.deck { --stage-height: calc(var(--card-w) * 1.25 + 8px); --card-ratio: 4 / 5; }
/* 牌按打开的大小排版，扣着时缩小；这样放大到位就是清楚的，不用重排。 */
.recap-card { position: absolute; top: 50%; left: 50%; width: var(--card-w); aspect-ratio: 4 / 5; container-type: inline-size;
  transform: translate(-50%, -50%) scale(var(--closed)); transition: transform var(--flip) var(--flip-ease); }
.recap-card.up { transform: translate(-50%, -50%); }
/* 中间那张放大时，两边的往外让一让。 */
.opened :deep(.is-left:not(.centered)) .recap-card:not(.up) { transform: translate(calc(-50% - var(--card-w) * .2), -50%) scale(var(--closed)); }
.opened :deep(.is-right:not(.centered)) .recap-card:not(.up) { transform: translate(calc(-50% + var(--card-w) * .2), -50%) scale(var(--closed)); }
.turner { position: absolute; inset: 0; transform-style: preserve-3d; transform: perspective(1600px) rotateY(180deg); transition: transform var(--flip) var(--flip-ease); }
.up .turner { transform: perspective(1600px) rotateY(0deg); }
.side { position: absolute; inset: 0; overflow: hidden; border-radius: 5.4cqi; backface-visibility: hidden; box-shadow: 0 0 0 1px rgba(255, 255, 255, .1), 0 18px 40px -14px rgba(0, 0, 0, .6); }
.back { transform: rotateY(180deg); }
.poster { display: block; width: 100%; height: 100%; }

/* 翻页胶囊始终在正中，按钮在它右边；窄屏放不下才另起一行。 */
.deck :deep(.cover-bar) { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 8px 14px; align-items: start; }
.deck :deep(.cover-caption) { grid-column: 2; margin-top: 4px; }
.share { display: flex; align-items: center; gap: 10px; min-height: 40px; opacity: 0; transition: opacity 240ms ease; }
.share.on { opacity: 1; transition-delay: 420ms; }
.share-note { color: var(--accent); font-size: var(--fs-sm); }
.share-note.bad { color: var(--danger); }
@media (max-width: 1100px) {
  .recap-page { --around: 324px; }
  .share { grid-column: 1 / -1; flex-wrap: wrap; justify-content: center; }
}
</style>

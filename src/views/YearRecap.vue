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
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '../components/PageHeader.vue';
import DeckCoverflow from '../components/deck/DeckCoverflow.vue';
import EmptyState from '../components/EmptyState.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import RecapBack from '../components/recap/RecapBack.vue';
import RecapBox from '../components/recap/RecapBox.vue';
import RecapFace from '../components/recap/RecapFace.vue';
import { recapMessages } from '../components/recap/recap.i18n';
import { useSectionTour } from '../composables/useTour';
import { locale, useMessages } from '../i18n';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { today } from '../lib/currentDay';
import { fontsReady } from '../lib/fontsReady';
import { afterMotion } from '../lib/motion/budget';
import { onMotionEscape } from '../lib/motion/interrupt';
import { lessMotion } from '../lib/motion/lessMotion';
import { BACK_EASE, OPEN_EASE, paced } from '../lib/motion/timing';
import { lookOf, lookVars } from '../lib/recap/palette';
import { drawPoster, POSTER_HEIGHT, POSTER_MS, POSTER_WIDTH } from '../lib/recap/poster';
import { useBriefNote } from '../composables/settings/useBriefNote';
import { backDestination, historyBackPath } from '../lib/navigation';
import { keepRecap } from '../lib/recap/kept';
import { recapYear } from '../lib/recap/season';
import { DOWNLOAD_URL, shareTargets, type ShareTarget } from '../lib/recap/shareTargets';
import { buildRecapView, type RecapCardId } from '../lib/recap/view';
import type { YearRecap } from '../types/recap';

defineOptions({ name: 'YearRecap' });
const t = useMessages(recapMessages);
useSectionTour('recap');
const route = useRoute();
const router = useRouter();

const year = ref(recapYear(dayKey(today())));
const recap = shallowRef<YearRecap | null>(null);
const loaded = ref(false);
const error = ref('');
const current = ref<RecapCardId>('cover');
/** 牌是开着看，还是扣着挑。进来先开着封面。 */
const open = ref(true);
/** 打开过的牌：像素只在第一次翻开时点亮一遍。 */
const seen = shallowReactive(new Set<RecapCardId>());

/** 海报右下角的署名：官方授权带回来的昵称，和设置里显示的是同一个；没连接就空着。 */
const who = ref('');
const loadWho = async () => {
  try { who.value = (await backend.getOfficialStatus()).nickname?.trim() ?? ''; } catch { /* 读不到就不署名 */ }
};
const load = async () => {
  void loadWho();
  const asked = Number(route.query.year);
  const next = Number.isInteger(asked) && asked > 1970 ? asked : recapYear(dayKey(today()));
  if (next !== year.value) { current.value = 'cover'; seen.clear(); recap.value = null; loaded.value = false; }
  year.value = next;
  try {
    recap.value = await backend.yearRecap(next);
    error.value = '';
  } catch (cause) {
    error.value = toUserMessage(cause);
  } finally {
    loaded.value = true;
  }
};

const view = computed(() => (recap.value ? buildRecapView(recap.value, t.value) : null));
const titleOf = (id: RecapCardId) => {
  const text = t.value;
  switch (id) {
    case 'cover': return text.name;
    case 'part': return text.badge;
    case 'run': case 'hike': case 'ride': case 'swim': case 'strength': return text.sport[id];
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

const still = lessMotion();
const page = ref<HTMLElement | null>(null);
const arrived = ref(false);
let lightTimer = 0;
const light = () => {
  window.clearTimeout(lightTimer);
  if (!arrived.value || !open.value || !view.value) return;
  // 牌翻到位了才点像素：两件事叠在一起，翻的那半秒每一帧都要重画整张地图。
  if (!seen.has(current.value)) lightTimer = window.setTimeout(() => { if (open.value) seen.add(current.value); }, still ? 0 : paced(430));
  // 翻开过就收进信匣，过了年底的季节也找得到。
  keepRecap(year.value);
};
watch([arrived, open, current, view], light);
const toggle = (id: string) => { if (leaving.value) return; current.value = id as RecapCardId; open.value = !open.value; };
const turn = (id: string) => { if (leaving.value) return; current.value = id as RecapCardId; };
/* 看完退出：牌合上、归成一叠，掉进升起来的信匣盒子里，说一句收好了，再回到来的地方。 */
const leaving = ref(false);
/** 牌合上了，盒子才上场。 */
const boxed = ref(false);
const packCenter = ref(0);
const box = ref<InstanceType<typeof RecapBox> | null>(null);
const LEAVE_AFTER = 1500;
let running: Animation[] = [];
let leaveTimer = 0;
const wait = (ms: number) => new Promise<void>((resolve) => { leaveTimer = window.setTimeout(resolve, ms); });
const goBack = () => {
  const target = backDestination(route.fullPath, historyBackPath());
  if (target.viaHistory) router.back();
  else void router.push(target.path);
};
const stageOf = () => page.value?.querySelector<HTMLElement>('.cover-stage') ?? null;
const finish = async () => {
  const stage = stageOf();
  if (leaving.value || !stage || !page.value) return;
  const area = stage.getBoundingClientRect();
  packCenter.value = area.top + area.height / 2 - page.value.getBoundingClientRect().top;
  leaving.value = true;
  open.value = false;
  if (!still) {
    // 先合上，再归成一叠，盒子最后才上来：三步错开，不叠在一起。
    await wait(paced(460));
    if (!leaving.value) return;
    running = [...stage.querySelectorAll<HTMLElement>('.cover-card')].map((el, index) => el.animate(
      { transform: `translate3d(-50%, -50%, 0) rotateY(0deg) scale(1) rotate(${((index % 3) - 1) * 3}deg)` },
      { duration: paced(380), easing: OPEN_EASE, fill: 'forwards' },
    ));
    await wait(paced(300));
    if (!leaving.value) return;
  }
  boxed.value = true;
  await nextTick();
  if (!(await box.value?.collect(stage, cardWidth.value, (animation) => running.push(animation)))) return;
  await wait(LEAVE_AFTER);
  if (leaving.value) goBack();
};
/** 半路走开、或者又回到这一页：一切复原。 */
const resetLeaving = () => {
  window.clearTimeout(leaveTimer);
  leaving.value = false;
  boxed.value = false;
  running.forEach((animation) => animation.cancel());
  running = [];
  stageOf()?.style.removeProperty('visibility');
};
/** 点在牌、说明条和按钮以外的地方：合上。舞台里的空白由轮播自己报。 */
const onPage = (event: MouseEvent) => { if (!(event.target as Element).closest('.coverflow, .share')) open.value = false; };
/** 焦点不在卡组里也能用方向键和回车。 */
const onKey = (event: KeyboardEvent) => {
  if (leaving.value || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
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
onActivated(() => { resetLeaving(); listen(); void load(); });
/* 走开时只停表：画面正跟着整页收回去，复原留到下次进来。 */
const stopLeaving = () => { window.clearTimeout(leaveTimer); window.clearTimeout(lightTimer); unlisten(); };
onDeactivated(stopLeaving);
onUnmounted(stopLeaving);
const flip = computed(() => ({
  '--flip': still ? '0ms' : `${paced(open.value ? 560 : 480)}ms`, '--flip-ease': open.value ? OPEN_EASE : BACK_EASE, '--closed': String(CLOSED_SCALE),
}));

/* 最后一张：画布上拼好的整图，第一次翻开时一段段出现。放完看到的就是存下来的那一张。 */
const poster = shallowRef<HTMLCanvasElement | null>(null);
const holdPoster = (el: Element | ComponentPublicInstance | null) => { poster.value = el as HTMLCanvasElement | null; };
const icon = shallowRef<HTMLImageElement | null>(null);
/** 动画放到第几毫秒；Infinity 是完整的图。 */
let posterAt = still ? Infinity : 0;
let posterRun = 0;
const drawNow = () => { if (poster.value && view.value) drawPoster(poster.value, view.value, icon.value, who.value, posterAt); };
const paint = async () => {
  await Promise.all([nextTick(), fontsReady()]);
  drawNow();
};
const playPoster = async () => {
  cancelAnimationFrame(posterRun);
  await fontsReady();
  const from = performance.now() + paced(250);
  const step = (now: number) => {
    const at = Math.max(0, (now - from) / paced(POSTER_MS)) * POSTER_MS;
    posterAt = at >= POSTER_MS ? Infinity : at;
    drawNow();
    if (posterAt !== Infinity) posterRun = requestAnimationFrame(step);
  };
  posterRun = requestAnimationFrame(step);
};
watch(() => seen.has('poster'), (on) => {
  if (still) return;
  if (on) { void playPoster(); return; }
  cancelAnimationFrame(posterRun);
  posterAt = 0;
});
onUnmounted(() => cancelAnimationFrame(posterRun));
onMounted(() => {
  const image = new Image();
  image.onload = () => { icon.value = image; void paint(); };
  image.src = '/zeppbridge-icon.png';
});
watch([view, poster, who], () => void paint());

const busy = ref(false);
const savedPath = ref('');
const copied = ref(false);
const shareError = ref('');
/** 刚替用户备好图、打开了哪家的发帖页。 */
const sharedTo = ref('');
/** 刚存好的那句话；存在哪（savedPath）一直记着，按钮仍是「打开文件夹」。 */
const justSaved = ref(false);
useBriefNote(copied, false);
useBriefNote(sharedTo, '');
useBriefNote(justSaved, false);
watch(view, () => { savedPath.value = ''; copied.value = false; shareError.value = ''; sharedTo.value = ''; justSaved.value = false; });
const png = () => new Promise<Blob>((resolve, reject) => {
  if (!view.value) { reject(new Error('canvas')); return; }
  // 另画一张完整的：动画放到一半就点保存，存下来的也不缺东西。
  const canvas = document.createElement('canvas');
  drawPoster(canvas, view.value, icon.value, who.value);
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas'))), 'image/png');
});
const share = async (work: () => Promise<void>, failed?: string) => {
  if (busy.value) return;
  busy.value = true;
  shareError.value = '';
  sharedTo.value = '';
  justSaved.value = false;
  try { await work(); } catch (cause) { shareError.value = toUserMessage(cause, failed); } finally { busy.value = false; }
};
const store = async () => {
  if (savedPath.value) return;
  const bytes = Array.from(new Uint8Array(await (await png()).arrayBuffer()));
  savedPath.value = await backend.ringsSaveImage(t.value.file(year.value), bytes);
};
const save = () => share(async () => { await store(); justSaved.value = true; });
const writeImage = async () => navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
const copy = () => share(async () => {
  try {
    await writeImage();
  } catch {
    throw new Error(t.value.copyFailed);
  }
  copied.value = true;
}, t.value.copyFailed);
const targets = computed(() => shareTargets(locale.value));
/** 一键发到某个平台：图片复制好、存好，再打开填好文字的发帖页。复制要趁点击还算数时先做；复制不成也还有存好的那份。 */
const sendTo = (target: ShareTarget) => share(async () => {
  const copying = writeImage().then(() => true, () => false);
  await store();
  const ready = await copying;
  if (target.url) await backend.openExternalUrl(target.url(t.value.shareText(year.value)));
  // 没复制成就别说复制好了，只说存在哪。
  if (ready) sharedTo.value = target.name;
  else justSaved.value = true;
});
const openSite = () => { void backend.openExternalUrl(DOWNLOAD_URL).catch(() => undefined); };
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
      <DeckCoverflow :class="['deck', { opened: open, leaving }]" :inert="leaving" :style="flip" :cards="cards" :model-value="current" :width="cardWidth" :label="t.deck" finite bare
        @update:model-value="turn" @turn="turn" @open="toggle" @blank="open = false">
        <template #face="{ card }">
          <div :class="['recap-card', { up: opened(card.id) }]" :style="lookVars(card.look)">
            <div class="turner">
              <div class="side front" :aria-hidden="!opened(card.id)" :data-stacked="opened(card.id) ? undefined : ''">
                <canvas v-if="card.id === 'poster'" :ref="holdPoster" class="poster" :width="POSTER_WIDTH" :height="POSTER_HEIGHT" :aria-label="t.poster" role="img" />
                <button v-if="card.id === 'poster'" type="button" class="site" aria-label="zeppbridge.com" title="zeppbridge.com" @click.stop="openSite" />
                <RecapFace v-else :id="card.id" :view="view" :t="t" :play="seen.has(card.id)" :passed="card.id !== current" />
              </div>
              <div class="side back" aria-hidden="true"><RecapBack :look="card.look" /></div>
            </div>
          </div>
        </template>
        <template #actions>
          <div :class="['share', 'apps', { on: opened('poster') }]" :inert="!opened('poster')">
            <button v-for="target in targets" :key="target.id" type="button" class="app" :style="{ background: target.bg, color: target.ink }"
              :aria-disabled="busy || undefined" :aria-label="t.shareTo(target.name)" :title="t.shareTo(target.name)" @click="sendTo(target)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="target.path" /></svg>
            </button>
          </div>
          <div :class="['share', 'files', { on: opened('poster') }]" :inert="!opened('poster')">
            <button type="button" class="button secondary" :aria-disabled="busy || undefined" @click="copy">{{ copied ? t.copied : t.copy }}</button>
            <!-- 同一个按钮换字、忙时也不用 disabled：键盘焦点才不会丢。 -->
            <button type="button" class="button secondary" :aria-disabled="busy || undefined" @click="savedPath ? reveal() : save()">{{ savedPath ? t.openFolder : busy ? t.saving : t.save }}</button>
            <button type="button" class="button primary" @click="finish">{{ t.leave }}</button>
          </div>
          <p v-if="opened('poster') && (shareError || sharedTo || justSaved)" :class="['share-note', { bad: shareError }]" :role="shareError ? 'alert' : 'status'">{{ shareError || (sharedTo ? t.shareReady(sharedTo) : t.saved) }}</p>
        </template>
      </DeckCoverflow>
      <RecapBox v-if="boxed" ref="box" :card="cardWidth" :center="packCenter" :note="t.kept" />
    </template>
  </section>
</template>

<style scoped>
.recap-page { position: relative; isolation: isolate; --card-w: min(640px, 86vw, calc((100vh - var(--around, 326px)) * .8)); display: grid; justify-items: stretch; align-content: start; gap: 18px; overflow: clip; }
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
.apps { grid-area: 1 / 1; justify-content: flex-end; }
.files { grid-area: 1 / 3; flex-wrap: wrap; }
.app { display: grid; flex: none; width: 40px; height: 40px; place-items: center; padding: 0; border: 0; border-radius: 50%; box-shadow: 0 0 0 1px rgba(127, 127, 127, .3), 0 4px 12px -4px rgba(0, 0, 0, .5); cursor: pointer; transition: transform 160ms var(--ease-out); }
.app:hover { transform: translateY(-2px) scale(1.06); }
.app:active { transform: scale(.96); }
.app:focus-visible, .site:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.app[aria-disabled] { opacity: .5; cursor: progress; }
.app svg { width: 21px; height: 21px; fill: currentColor; }
/* 盖在海报左下角的图标和 ZeppBridge 上，点了去官网的下载。 */
.site { position: absolute; left: 6.2%; bottom: 2.8%; width: 24%; height: 4.8%; padding: 0; border: 0; border-bottom: 1.5px solid transparent; background: none; cursor: pointer; }
.site:hover { border-bottom-color: rgba(255, 255, 255, .7); }
.leaving :deep(.cover-bar) { opacity: 0; transition: opacity 200ms ease; }
.share-note { grid-column: 1 / -1; margin: 0; color: var(--muted); font-size: var(--fs-sm); text-align: center; }
.share-note.bad { color: var(--danger); }
@media (max-width: 1100px) {
  .recap-page { --around: 366px; }
  :root.nav-at-bottom .recap-page { --around: 430px; }
  .deck :deep(.cover-caption) { grid-column: 1 / -1; justify-self: center; }
  .apps, .files { grid-row: 2; }
}
/* 导航在窗口底下时再让出它那一条。 */
@media (max-width: 760px) {
  .recap-page { --around: 448px; }
}
/* 手机上平台图标和存图按钮各占一行。 */
@media (max-width: 600px) {
  :root .recap-page.recap-page { --around: 530px; }
  .share { grid-column: 1 / -1; justify-content: center; }
  .files { grid-row: 3; }
}
</style>

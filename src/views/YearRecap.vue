<script setup lang="ts">
/**
 * 年度回顾（/recap）：一叠牌，一张张翻。右边是还没翻的（背面朝上），中间是正在看的，左边是看过的；
 * 点右边那叠、点中间的牌、空格或 → 翻下一张，← 或点左边那叠退回去。最后一张是拼好的整图，能存、能复制。
 *
 * 所有牌一直都在，位置只由「离当前这张几步」决定，交给 CSS 过渡去补：连着点、翻到一半往回退都从此刻的位置接着走。
 * 数据来自本机（后端 `year_recap`），图在本机画；地图只有约 3° 的粗格，没有经纬度。
 */
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '../components/PageHeader.vue';
import Icon from '../components/Icon.vue';
import RecapFace from '../components/recap/RecapFace.vue';
import { recapMessages } from '../components/recap/recap.i18n';
import '../components/recap/recap.css';
import { useMessages } from '../i18n';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { today } from '../lib/currentDay';
import { fontsReady } from '../lib/fontsReady';
import { lessMotion } from '../lib/motion/lessMotion';
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH } from '../lib/recap/poster';
import { recapYear } from '../lib/recap/season';
import { buildRecapView } from '../lib/recap/view';
import type { YearRecap } from '../types/recap';

defineOptions({ name: 'YearRecap' });
const t = useMessages(recapMessages);
const route = useRoute();

const year = ref(recapYear(dayKey(today())));
const recap = shallowRef<YearRecap | null>(null);
const loaded = ref(false);
const error = ref('');
const index = ref(0);

const load = async () => {
  const asked = Number(route.query.year);
  const next = Number.isInteger(asked) && asked > 1970 ? asked : recapYear(dayKey(today()));
  if (next !== year.value) { index.value = 0; recap.value = null; loaded.value = false; }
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
const cards = computed(() => view.value?.cards ?? []);
const last = computed(() => cards.value.length - 1);
const go = (to: number) => { index.value = Math.max(0, Math.min(last.value, to)); };
const press = (at: number) => { if (at !== last.value || at !== index.value) go(at === index.value ? at + 1 : at < index.value ? index.value - 1 : index.value + 1); };

/** 旁边两叠最多看得出这么多层，再往下的牌叠在同一处。 */
const LAYERS = 3;
const poseOf = (at: number) => {
  const step = at - index.value;
  if (!step) return { '--x': '0', '--dx': '0px', '--s': '1', '--turn': '0deg', zIndex: 40 };
  const depth = Math.min(Math.abs(step) - 1, LAYERS);
  const side = Math.sign(step);
  return { '--x': String(side), '--dx': `${side * depth * 7}px`, '--s': '.46', '--turn': step > 0 ? '180deg' : '0deg', zIndex: 30 - Math.abs(step) };
};

const onKey = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !cards.value.length) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, [data-modal-dialog]')) return;
  if (event.key === 'ArrowRight' || (event.key === ' ' && !target?.closest('button, a'))) { event.preventDefault(); go(index.value + 1); }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); go(index.value - 1); }
};
const listen = () => window.addEventListener('keydown', onKey);
const unlisten = () => window.removeEventListener('keydown', onKey);
onMounted(() => { listen(); void load(); });
onActivated(() => { listen(); void load(); });
onDeactivated(unlisten);
onUnmounted(unlisten);

/* 最后一张：画布上拼好的整图。看到的就是存下来的那一张。 */
const poster = ref<HTMLCanvasElement[] | null>(null);
const icon = shallowRef<HTMLImageElement | null>(null);
const paint = async () => {
  await Promise.all([nextTick(), fontsReady()]);
  const canvas = poster.value?.[0];
  if (canvas && view.value) drawPoster(canvas, view.value, icon.value);
};
onMounted(() => {
  const image = new Image();
  image.onload = () => { icon.value = image; void paint(); };
  image.src = '/zeppbridge-icon.png';
});
watch(view, () => void paint());

const busy = ref(false);
const savedPath = ref('');
const copied = ref(false);
const shareError = ref('');
watch(view, () => { savedPath.value = ''; copied.value = false; shareError.value = ''; });
const png = () => new Promise<Blob>((resolve, reject) => {
  const canvas = poster.value?.[0];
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
const still = lessMotion();
</script>

<template>
  <section class="page recap-page" aria-labelledby="recap-title">
    <PageHeader title-id="recap-title" :title="view?.title ?? t.name">
      <span v-if="view" class="recap-range">{{ view.range }}</span>
    </PageHeader>
    <p v-if="error" class="recap-empty" role="alert">{{ error }}</p>
    <p v-else-if="loaded && !view" class="recap-empty">{{ t.empty(year) }}</p>

    <template v-if="view">
      <div :class="['stage', { still }]">
        <div v-for="(id, at) in cards" :key="id" :data-stacked="at === index ? undefined : ''" :class="['recap-card', `is-${id}`, id === 'part' && view.part && `part-${view.part.key}`, { current: at === index, far: Math.abs(at - index) > LAYERS + 1 }]"
          :style="poseOf(at)" :aria-hidden="at !== index" @click="press(at)">
          <div class="turner">
            <div class="side front">
              <canvas v-if="id === 'poster'" ref="poster" :width="POSTER_WIDTH" :height="POSTER_HEIGHT" :aria-label="t.name" role="img" />
              <RecapFace v-else :id="id" :view="view" :t="t" />
            </div>
            <div class="side back recap-back" aria-hidden="true" data-stacked><b>{{ String(view.year).slice(2) }}</b></div>
          </div>
        </div>
      </div>

      <div class="controls">
        <button type="button" class="step" :disabled="index === 0" :aria-label="t.previous" @click="go(index - 1)"><Icon name="arrow-left" :size="18" /></button>
        <ol class="dots" :aria-label="t.cardOf(index + 1, cards.length)">
          <li v-for="(id, at) in cards" :key="id"><button type="button" :class="{ on: at === index, seen: at < index }" :aria-label="t.cardOf(at + 1, cards.length)" :aria-current="at === index" @click="go(at)" /></li>
        </ol>
        <button v-if="index < last" type="button" class="step next" :aria-label="index ? t.next : t.open" @click="go(index + 1)"><Icon name="arrow-right" :size="18" /></button>
        <button v-else type="button" class="step" :aria-label="t.again" :title="t.again" @click="go(0)"><Icon name="refresh" :size="18" /></button>
      </div>
      <div :class="['share', { on: index === last }]" :inert="index !== last">
        <button type="button" class="button secondary" :disabled="busy" @click="copy">{{ copied ? t.copied : t.copy }}</button>
        <button v-if="savedPath" type="button" class="button secondary" @click="reveal">{{ t.openFolder }}</button>
        <button v-else type="button" class="button primary" :disabled="busy" @click="save">{{ busy ? t.saving : t.save }}</button>
        <span v-if="shareError" class="share-note bad" role="alert">{{ shareError }}</span>
        <span v-else-if="savedPath" class="share-note" role="status">{{ t.saved }}</span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.recap-page { --card-w: min(464px, 78vw, calc((100vh - 292px) * .8)); display: grid; justify-items: stretch; align-content: start; gap: 18px; overflow: clip; }
.recap-range { color: var(--muted); font-size: var(--fs-md); }
.recap-empty { margin: 60px 0; color: var(--muted); text-align: center; }

.stage { position: relative; display: grid; justify-items: center; height: calc(var(--card-w) * 1.25); perspective: 1600px; }
/* 旁边那叠摆在离正中这么远的地方：宽窗口留出整张小牌，窄窗口只露一条边。 */
.recap-card { --reach: min(calc(var(--card-w) * .92), calc(50vw - 74px)); position: absolute; top: 0; width: var(--card-w); aspect-ratio: 4 / 5; container-type: inline-size; cursor: pointer;
  transform: translateX(calc(var(--x) * var(--reach) + var(--dx))) scale(var(--s)); transition: transform 640ms cubic-bezier(.3, .8, .25, 1); }
.recap-card.far { visibility: hidden; transition: transform 640ms cubic-bezier(.3, .8, .25, 1), visibility 0s 640ms; }
.turner { position: absolute; inset: 0; transform-style: preserve-3d; transform: rotateY(var(--turn)); transition: transform 640ms cubic-bezier(.3, .8, .25, 1); }
.side { position: absolute; inset: 0; overflow: hidden; border-radius: 5.4cqi; backface-visibility: hidden; box-shadow: 0 0 0 1px rgba(255, 255, 255, .1), 0 18px 40px -14px rgba(0, 0, 0, .6); }
.back { display: grid; place-items: center; transform: rotateY(180deg); }
.back::before { content: ''; position: absolute; inset: 5cqi; border: .8cqi solid currentColor; border-radius: 3cqi; opacity: .5; }
.back b { font-size: 44cqi; font-weight: 800; letter-spacing: -.04em; }
canvas { display: block; width: 100%; height: 100%; }
.is-poster.current { cursor: default; }
/* 牌翻到位，里面的东西再依次浮上来；翻走时不动，跟着牌一起走。 */
.recap-card.current:not(.is-cover, .is-poster) :deep(.face > *) { animation: recap-rise 460ms cubic-bezier(.2, .7, .2, 1) backwards; animation-delay: 300ms; }
.recap-card.current :deep(.face > :nth-child(2)) { animation-delay: 360ms; }
.recap-card.current :deep(.face > :nth-child(3)) { animation-delay: 420ms; }
.recap-card.current :deep(.face > :nth-child(n + 4)) { animation-delay: 480ms; }
@keyframes recap-rise { from { opacity: 0; transform: translateY(10px); } }
.still .recap-card, .still .turner { transition: none; }
.still .recap-card :deep(.face > *) { animation: none !important; }

.controls { display: flex; align-items: center; justify-content: center; gap: 18px; }
.step { display: grid; width: 42px; height: 42px; place-items: center; border: 1px solid var(--mat-line); border-radius: 50%; background: var(--mat-card); color: var(--ink); cursor: pointer; }
.step.next { border-color: transparent; background: var(--accent); color: var(--accent-ink); }
.step:disabled { opacity: .35; cursor: default; }
.dots { display: flex; margin: 0; padding: 0; list-style: none; }
.dots button { display: block; width: 22px; height: 28px; padding: 0; border: 0; background: none; cursor: pointer; }
.dots button::before { content: ''; display: block; width: 8px; height: 8px; margin: auto; border-radius: 50%; background: var(--ink); opacity: .2; transition: opacity 200ms ease, transform 200ms ease; }
.dots .seen::before { opacity: .5; }
.dots .on::before { background: var(--accent); opacity: 1; transform: scale(1.4); }
.step:focus-visible, .dots button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 50%; }
.share { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; min-height: 40px; opacity: 0; transition: opacity 240ms ease; }
.share.on { opacity: 1; transition-delay: 420ms; }
.share-note { color: var(--accent); font-size: var(--fs-sm); }
.share-note.bad { color: var(--danger); }
</style>

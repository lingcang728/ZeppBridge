<script setup lang="ts">
/* 运动列表标题右边那一排：日 / 周 / 月 / 年，旁边是选择、导入、已隐藏三枚圆钮。
   导入从它的按钮底下长出来（浮层，留毛玻璃），Esc / 点外面 / 再点按钮原路收回。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import SegmentTrack from '../SegmentTrack.vue';
import WorkoutImport from './WorkoutImport.vue';
import { useMessages } from '../../i18n';
import { onMotionEscape } from '../../lib/motion/interrupt';
import { ZOOMS_OF, type AlbumZoom } from '../../lib/album/album';
import { albumMessages } from '../album/album.i18n';
import { workoutToolsMessages } from '../WorkoutTools.i18n';
import { workoutImportMessages } from './workoutImport.i18n';
import { isMac } from '../../lib/platformKeys';

const props = defineProps<{ zoom: AlbumZoom; locked: boolean; empty: boolean; selecting: boolean; hidden: boolean; hasHidden: boolean }>();
const emit = defineEmits<{ zoom: [AlbumZoom]; select: []; hidden: [] }>();
const t = useMessages(albumMessages);
const tools = useMessages(workoutToolsMessages);
const importText = useMessages(workoutImportMessages);

const items = computed(() => ZOOMS_OF.workouts.map((value) => ({ value, label: t.value[value] })));
const model = computed({ get: () => props.zoom, set: (value: AlbumZoom) => emit('zoom', value) });

const importing = ref(false);
const root = ref<HTMLElement | null>(null);
const opener = ref<HTMLButtonElement | null>(null);
/* Esc 走 onMotionEscape：比全局的「返回上一页」先问，只收起导入面板。 */
let releaseEscape: (() => void) | null = null;
/* 只认真的指针按在外面（点「选文件」弹出系统对话框不算）。 */
const onOutside = (event: PointerEvent) => { if (root.value && !root.value.contains(event.target as Node)) importing.value = false; };
const listen = (on: boolean) => {
  releaseEscape?.();
  releaseEscape = on ? onMotionEscape(() => { importing.value = false; opener.value?.focus({ preventScroll: true }); return true; }) : null;
  if (on) window.addEventListener('pointerdown', onOutside, true); else window.removeEventListener('pointerdown', onOutside, true);
};
watch(importing, listen);
watch(() => props.selecting, (on) => { if (on) importing.value = false; });
onBeforeUnmount(() => listen(false));

/* Ctrl + 滚轮也能换档：没用过的人看得到这行键帽，用过一次就收走。 */
const WHEEL_KEY = 'zb.album-wheel';
const modKey = isMac() ? '⌘' : 'Ctrl';
const wheelKnown = ref(window.localStorage.getItem(WHEEL_KEY) === '1');
const onWheel = (event: WheelEvent) => {
  if (!event.ctrlKey && !event.metaKey) return;
  wheelKnown.value = true;
  window.localStorage.setItem(WHEEL_KEY, '1');
  window.removeEventListener('wheel', onWheel);
};
if (!wheelKnown.value) window.addEventListener('wheel', onWheel, { passive: true });
onBeforeUnmount(() => window.removeEventListener('wheel', onWheel));
</script>

<template>
  <div class="workout-bar">
    <Transition name="wheel"><p v-if="!wheelKnown && !empty" class="wheel-hint" :title="t.wheelHint(modKey)"><kbd>{{ modKey }}</kbd><span aria-hidden="true">+</span><kbd><svg viewBox="0 0 12 16" width="10" height="13" aria-hidden="true"><rect x="1" y="1" width="10" height="14" rx="5" /><path d="M6 4v3" /></svg>{{ t.wheel }}</kbd></p></Transition>
    <SegmentTrack v-model="model" :items="items" :aria-label="t.levels" :disabled="locked || empty" no-wrap />
    <div ref="root" class="selection-actions">
      <button :class="['round', { on: selecting }]" type="button" :disabled="empty" :aria-pressed="selecting" :aria-label="selecting ? tools.done : tools.select" :title="selecting ? tools.done : tools.select"
        @click="emit('select')"><Icon name="circle-check" :size="19" /></button>
      <button ref="opener" :class="['round', { open: importing }]" type="button" :aria-label="importText.open" :title="importText.open" :aria-expanded="importing" aria-controls="workout-import"
        @click="importing = !importing"><Icon name="download" :size="19" /></button>
      <button v-if="hasHidden || hidden" :class="['round', { on: hidden }]" type="button" :aria-pressed="hidden" :aria-label="tools.hidden" :title="tools.hidden" @click="emit('hidden')"><Icon name="eye-off" :size="19" /></button>
      <Transition name="sheet">
        <div v-if="importing" class="sheet">
          <span class="sheet-glass" aria-hidden="true" />
          <div class="sheet-body"><WorkoutImport id="workout-import" /></div>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.workout-bar { position: relative; z-index: 6; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; min-width: 0; }
.wheel-hint { display: flex; align-items: center; gap: 5px; margin: 0; color: var(--muted); font-size: var(--fs-xs); white-space: nowrap; }
.wheel-hint kbd { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 7px; background: color-mix(in srgb, var(--ink) 7%, transparent); box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--ink) 16%, transparent); color: var(--ink); font: inherit; font-weight: 650; }
.wheel-hint svg { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; }
.wheel-leave-active { transition: opacity 260ms ease; }
.wheel-leave-to { opacity: 0; }
@media (max-width: 900px) { .wheel-hint { display: none; } }
.selection-actions { position: relative; display: flex; gap: 10px; }
.round { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--muted); cursor: pointer;
  transition: color var(--dur-fast) ease, scale var(--dur-fast) var(--ease-out); }
.round:hover, .round.open { background: var(--mat-raised-hover); color: var(--ink); }
.round:active { scale: .94; }
.round.on { background: var(--accent); color: var(--accent-ink); }
.round:disabled { opacity: .42; cursor: default; }
.round:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.sheet { position: absolute; top: calc(100% + 10px); right: 0; width: min(620px, calc(100vw - 48px)); padding: 6px; box-sizing: border-box; border-radius: 26px;
  box-shadow: var(--glass-outline, var(--glass-rim)), var(--glass-shadow); transform-origin: calc(100% - 70px) -30px; }
.sheet-glass { position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: linear-gradient(180deg, var(--glass-sheen), transparent 60%), var(--glass);
  -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); }
.sheet-body { max-height: min(68vh, 620px); overflow: auto; overscroll-behavior: contain; border-radius: 20px; }
.sheet-body :deep(.surface-card) { margin: 0; background: none; box-shadow: none; }
@media (prefers-reduced-transparency: reduce) { .sheet-glass { background: var(--mat-glass-strong); -webkit-backdrop-filter: none; backdrop-filter: none; } }
.sheet-enter-active { transition: opacity 200ms ease, transform 460ms cubic-bezier(.32, .72, .24, 1); }
.sheet-leave-active { transition: opacity 180ms ease 80ms, transform 300ms cubic-bezier(.4, 0, .6, 1); }
.sheet-enter-from, .sheet-leave-to { opacity: 0; transform: scale(.2, .3); }
/* 窄窗口：这一排换到标题下面、铺满一行，浮层左右都贴着页边。 */
@media (max-width: 680px) { .workout-bar { width: 100%; justify-content: space-between; } .selection-actions { position: static; } .sheet { right: 0; width: 100%; } }
@media (prefers-reduced-motion: reduce) { .sheet-enter-active, .sheet-leave-active { transition: opacity 120ms ease; } .sheet-enter-from, .sheet-leave-to { transform: none; } }
</style>

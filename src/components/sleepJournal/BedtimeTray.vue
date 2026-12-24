<script setup lang="ts">
/**
 * 睡前做了什么：下面一条小物件，可以左右拖着翻；往上拎起一枚，放进上面的托盘就记下，从托盘里拖出去就取消。
 * 点一下也行——物件自己飞进托盘、飞回原处。被拿走的在原位留一个浅坑，别的不挪位。
 *
 * 拎着走的那枚画在最外层（底下那条要横向滚动，会裁掉伸出去的部分）。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import BedtimeIcon from './BedtimeIcon.vue';
import { BEDTIME_TAGS, FREQUENT, TAG_BY_CODE } from './journalCodes';
import { useSleepJournalText } from './sleepJournal.i18n';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import type { BedtimeCode } from '../../types/sleepJournal';

const props = withDefaults(defineProps<{ selected: readonly BedtimeCode[]; disabled?: boolean }>(), { disabled: false });
const emit = defineEmits<{ toggle: [BedtimeCode] }>();
const t = useSleepJournalText();

/** 画面先动，存盘在后：这里自己留一份。 */
const inside = ref<BedtimeCode[]>([...props.selected]);
watch(() => props.selected, (next) => {
  const kept = inside.value.filter((code) => next.includes(code));
  inside.value = [...kept, ...next.filter((code) => !kept.includes(code))];
});
const belt = [...FREQUENT, ...BEDTIME_TAGS.map((tag) => tag.code).filter((code) => !FREQUENT.includes(code))].map((code) => TAG_BY_CODE.get(code)!);
const tray = computed(() => inside.value.map((code) => TAG_BY_CODE.get(code)!).filter(Boolean));

const root = ref<HTMLElement | null>(null);
const trayEl = ref<HTMLElement | null>(null);
const beltEl = ref<HTMLElement | null>(null);
const ghost = ref<HTMLElement | null>(null);
/** 正在空中的那一枚。 */
const flying = ref<BedtimeCode | null>(null);
const over = ref(false);
const slotOf = (code: BedtimeCode, where: 'tray' | 'belt') => root.value?.querySelector<HTMLElement>(`[data-${where}="${code}"] .bedtime-icon`) ?? null;
const spot = (el: Element | null) => {
  const box = el?.getBoundingClientRect(), base = root.value!.getBoundingClientRect();
  return box && box.width ? { x: box.left + box.width / 2 - base.left, y: box.top + box.height / 2 - base.top } : null;
};
let where = { x: 0, y: 0 };
let settle: Animation | null = null;
const put = (x: number, y: number) => { where = { x, y }; if (ghost.value) ghost.value.style.transform = `translate(${x}px, ${y}px)`; };

/** 从手里（或原位）飞到目的地，再由那里的真东西接住。 */
const land = async (code: BedtimeCode, to: 'tray' | 'belt') => {
  await nextTick();
  if (to === 'belt') reveal(code);
  const end = spot(slotOf(code, to));
  if (ghost.value && end && !lessMotion()) {
    const from = { ...where };
    // 往上抛一点再落下，不走直线。
    const mid = { x: (from.x + end.x) / 2, y: Math.min(from.y, end.y) - Math.min(26, Math.hypot(end.x - from.x, end.y - from.y) * 0.18) };
    settle = ghost.value.animate([
      { transform: `translate(${from.x}px, ${from.y}px) scale(1.18)` },
      { transform: `translate(${mid.x}px, ${mid.y}px) scale(1.1)`, offset: 0.45 },
      { transform: `translate(${end.x}px, ${end.y}px) scale(1)` },
    ], { duration: paced(260), easing: 'cubic-bezier(.3, .5, .25, 1)', fill: 'forwards' });
    await settle.finished.catch(() => undefined);
  }
  flying.value = null;
  over.value = false;
};
/** 那条带子滚到看得见这一枚的地方。 */
const reveal = (code: BedtimeCode) => {
  const lane = beltEl.value, item = lane?.querySelector<HTMLElement>(`[data-belt="${code}"]`);
  if (!lane || !item) return;
  const left = item.offsetLeft - 28, right = item.offsetLeft + item.offsetWidth + 28;
  if (left < lane.scrollLeft) lane.scrollLeft = left;
  else if (right > lane.scrollLeft + lane.clientWidth) lane.scrollLeft = right - lane.clientWidth;
};
const change = (code: BedtimeCode, into: boolean) => {
  if (into === inside.value.includes(code)) return;
  inside.value = into ? [...inside.value, code] : inside.value.filter((each) => each !== code);
  emit('toggle', code);
};
const lift = async (code: BedtimeCode, start: { x: number; y: number }) => { settle?.cancel(); flying.value = code; await nextTick(); put(start.x, start.y); };
const tap = async (code: BedtimeCode) => {
  if (props.disabled || flying.value) return;
  const into = !inside.value.includes(code), start = spot(slotOf(code, into ? 'belt' : 'tray'));
  if (start) await lift(code, start);
  change(code, into);
  await land(code, into ? 'tray' : 'belt');
};

/* ---------- 拖 ---------- */
let grab: { code: BedtimeCode; from: 'tray' | 'belt'; id: number; x: number; y: number; scroll: number; mode: 'wait' | 'lift' | 'scroll' } | null = null;
let trail: { x: number; t: number }[] = [];
let coast = 0;
let moved = false;
const down = (event: PointerEvent, from: 'tray' | 'belt') => {
  event.stopPropagation();
  moved = false;
  cancelAnimationFrame(coast);
  const code = (event.target as Element).closest<HTMLElement>('[data-code]')?.dataset.code as BedtimeCode | undefined;
  if (event.button || props.disabled || flying.value) return;
  grab = { code: code ?? '7', from, id: event.pointerId, x: event.clientX, y: event.clientY, scroll: beltEl.value?.scrollLeft ?? 0, mode: code ? 'wait' : 'scroll' };
  trail = [];
};
const move = async (event: PointerEvent) => {
  if (!grab || event.pointerId !== grab.id) return;
  const dx = event.clientX - grab.x, dy = event.clientY - grab.y;
  if (grab.mode === 'wait') {
    if (Math.hypot(dx, dy) < 6) return;
    // 在带子上横着走是翻带子，往上（或斜着往上）走是拎起来；托盘里往哪拖都是拎。
    grab.mode = grab.from === 'belt' && Math.abs(dx) > Math.abs(dy) * 1.3 ? 'scroll' : 'lift';
    if (grab.mode === 'lift' && grab.from === 'belt' && inside.value.includes(grab.code)) { grab = null; return; }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    moved = true;
    if (grab.mode === 'lift') { const base = root.value!.getBoundingClientRect(); void lift(grab.code, { x: event.clientX - base.left, y: event.clientY - base.top }); }
  }
  if (grab.mode === 'scroll') {
    if (!moved && Math.abs(dx) > 5) { moved = true; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); }
    if (beltEl.value && grab.from === 'belt') beltEl.value.scrollLeft = grab.scroll - dx;
    trail = [...trail.filter((point) => event.timeStamp - point.t < 90), { x: event.clientX, t: event.timeStamp }];
    return;
  }
  const base = root.value!.getBoundingClientRect(), box = trayEl.value!.getBoundingClientRect();
  put(event.clientX - base.left, event.clientY - base.top);
  over.value = event.clientY < box.bottom + 14 && event.clientY > box.top - 40 && event.clientX > box.left - 20 && event.clientX < box.right + 20;
};
const up = (event: PointerEvent) => {
  const held = grab;
  grab = null;
  if (!held) return;
  if (held.mode === 'lift') {
    const into = event.type === 'pointerup' ? over.value : held.from === 'tray';
    change(held.code, into);
    void land(held.code, into ? 'tray' : 'belt');
  } else if (held.mode === 'scroll' && trail.length > 1 && !lessMotion()) {
    const first = trail[0]!, end = trail[trail.length - 1]!;
    let speed = -(end.x - first.x) / Math.max(1, end.t - first.t) * 16;
    const glide = () => { if (!beltEl.value || Math.abs(speed) < 0.3) return; beltEl.value.scrollLeft += speed; speed *= 0.94; coast = requestAnimationFrame(glide); };
    if (event.timeStamp - end.t < 60) glide();
  }
};
/** 拖完松手会补一次点击，不能又当成点了一下。 */
const click = (event: MouseEvent, code: BedtimeCode) => { if (moved && event.detail) { moved = false; return; } void tap(code); };
onBeforeUnmount(() => cancelAnimationFrame(coast));
</script>

<template>
  <div ref="root" class="bedtime-tray" :class="{ carrying: flying, over }">
    <div ref="trayEl" class="tray" role="group" :aria-label="t.beforeBed" @pointerdown="down($event, 'tray')" @pointermove="move" @pointerup="up" @pointercancel="up">
      <TransitionGroup name="chip">
        <button v-for="tag in tray" :key="tag.code" type="button" :class="['tray-chip', { gone: flying === tag.code }]" :data-tray="tag.code" :data-code="tag.code" aria-pressed="true" :disabled="disabled" @click="click($event, tag.code)">
          <BedtimeIcon :code="tag.code" :size="24" /><span>{{ t.tag[tag.key] }}</span>
        </button>
      </TransitionGroup>
      <span :class="['hint', { off: tray.length }]" :aria-hidden="tray.length > 0"><Icon name="moon" :size="18" />{{ t.dragIn }}</span>
    </div>
    <div ref="beltEl" class="belt" @pointerdown="down($event, 'belt')" @pointermove="move" @pointerup="up" @pointercancel="up" @dragstart.prevent>
      <button v-for="tag in belt" :key="tag.code" type="button" :class="['belt-item', { taken: inside.includes(tag.code) || flying === tag.code }]" :data-belt="tag.code" :data-code="tag.code"
        :aria-pressed="inside.includes(tag.code)" :disabled="disabled" @click="click($event, tag.code)">
        <span class="disc"><BedtimeIcon :code="tag.code" :size="26" /></span><span class="name">{{ t.tag[tag.key] }}</span>
      </button>
    </div>
    <span v-if="flying" ref="ghost" class="ghost" aria-hidden="true"><span><BedtimeIcon :code="flying" :size="30" /></span></span>
  </div>
</template>

<style scoped>
.bedtime-tray { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; user-select: none; }
.tray { position: relative; display: flex; flex-wrap: wrap; align-content: center; align-items: center; gap: 8px; min-height: 64px; padding: 10px 12px; border-radius: 18px; background: color-mix(in srgb, var(--ink) 6%, transparent); transition: background var(--dur-base) ease; }
.over .tray { background: color-mix(in srgb, var(--sleep) 20%, transparent); }
.hint { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--subtle); font-size: var(--fs-sm); pointer-events: none; transition: opacity 160ms ease; }
.hint :deep(svg) { color: var(--sleep); }
.hint.off { opacity: 0; }
.tray-chip { position: relative; display: inline-flex; align-items: center; gap: 7px; max-width: 100%; min-height: 40px; padding: 6px 14px 6px 9px; border: 0; border-radius: 14px; background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: 600 var(--fs-sm) var(--font-sans); cursor: grab; touch-action: none; }
.tray-chip span { min-width: 0; overflow-wrap: anywhere; text-align: start; }
.gone :deep(.bedtime-icon) { opacity: 0; }
.chip-enter-active, .chip-leave-active { transition: opacity 180ms ease, scale 260ms var(--ease-out); }
.chip-enter-from, .chip-leave-to { opacity: 0; scale: .86; }
.chip-leave-active { position: absolute; }
.chip-move { transition: transform 300ms var(--ease-out); }

.belt { position: relative; display: flex; gap: 4px; min-width: 0; margin: 0 -6px; padding: 4px 6px 2px; overflow-x: auto; scrollbar-width: none; cursor: grab; touch-action: pan-x; mask-image: linear-gradient(90deg, transparent, #000 22px, #000 calc(100% - 22px), transparent); }
.belt::-webkit-scrollbar { display: none; }
.belt-item { display: grid; flex: 0 0 74px; justify-items: center; align-content: start; gap: 5px; padding: 4px 2px; border: 0; border-radius: 14px; background: none; color: var(--muted); font: 500 var(--fs-xs) / 1.25 var(--font-sans); cursor: grab; }
.disc { display: grid; place-items: center; width: 50px; height: 50px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 7%, transparent); transition: background var(--dur-fast) ease, translate var(--dur-base) var(--ease-out); }
.belt-item:hover .disc { background: color-mix(in srgb, var(--ink) 12%, transparent); translate: 0 -2px; }
.name { width: 100%; overflow-wrap: anywhere; text-align: center; hyphens: auto; }
.belt-item :deep(.bedtime-icon), .name { transition: opacity 180ms ease; }
/* 拿走以后留个浅坑。 */
.taken .disc { background: none; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 12%, transparent); translate: none; }
.taken :deep(.bedtime-icon) { opacity: 0; }
.taken .name { opacity: .45; }
.carrying, .carrying * { cursor: grabbing; }
.ghost { position: absolute; top: 0; left: 0; z-index: 5; width: 0; height: 0; pointer-events: none; will-change: transform; }
.ghost > span { position: absolute; display: grid; place-items: center; width: 56px; height: 56px; margin: -28px; border-radius: 50%; background: var(--mat-raised); box-shadow: var(--mat-raised-rim), 0 10px 24px rgb(0 0 0 / .28); animation: pick 200ms var(--ease-out); }
@keyframes pick { from { scale: .8; } }
.belt-item:focus-visible, .tray-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: -1px; }
.tray-chip:disabled, .belt-item:disabled { cursor: default; opacity: .6; }
@media (prefers-reduced-motion: reduce) { .ghost > span { animation: none; } .chip-enter-active, .chip-leave-active, .chip-move, .disc { transition: none; } }
</style>

<script setup lang="ts">
/**
 * 从趋势曲线上挑下来的一张牌：在点中的那一处长出来，站一下，再飞进收集箱（到了才算数）。横着拖选的一段是一叠。
 * `back`：已经在箱子里的又点了一下——牌从箱子飞回那一处，缩回曲线里。
 * 半路离开这一页（牌还没起飞）也照样放进箱子，不会白点。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import PlayingCard from './PlayingCard.vue';
import { useCardsText } from './cards.i18n';
import { holdBoxOpen, useCardCollection } from '../../composables/useCardCollection';
import { flyCardHome, flyFromBox } from '../../lib/motion/cards';
import { askCategoryOf } from '../../lib/metricAsk';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';

export interface CurveDay { date: string; value: number; low?: number | null }
export interface CurvePick { id: number; metric: string; days: CurveDay[]; x: number; y: number; back: boolean }

const props = defineProps<{ pick: CurvePick; tint: string; lowTint?: string; format: (value: number) => string; unit?: string }>();
const emit = defineEmits<{ done: [] }>();
const t = useCardsText();
const box = useCardCollection();

const WIDTH = 124;
const HEIGHT = WIDTH * 1.4;
const GAP = 26;
const EDGE = 12;
/** 长出来的时长，和长好以后站着给人看一眼的时长。 */
const GROW_MS = 420;
const STAND_MS = 100;
const SHRINK_MS = 300;

const { days } = props.pick;
const left = Math.min(window.innerWidth - WIDTH - EDGE, Math.max(EDGE, props.pick.x - WIDTH / 2));
/** 站在那一处的上方；贴着窗口顶放不下就站到下面。 */
const above = props.pick.y - HEIGHT - GAP;
const top = above > EDGE ? above : props.pick.y + GAP;
const place = { left: `${left}px`, top: `${top}px`, '--card-w': `${WIDTH}px` };
const root = `${props.pick.x - left}px ${props.pick.y - top}px`;

const md = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const face = computed(() => {
  const first = days[0]!;
  if (days.length === 1) {
    const paired = typeof first.low === 'number' && props.lowTint;
    return { kind: 'day' as const, top: displayDateTimeFormatter({ weekday: 'short' }).format(parseDisplayDate(first.date)), title: md(first.date),
      value: props.format(first.value), unit: props.unit, corner: String(Number(first.date.slice(8))),
      ...(paired ? { value2: props.format(first.low!), unit2: props.unit, tint2: props.lowTint } : {}) };
  }
  return { kind: 'group' as const, deck: 'week' as const, top: t.value.monthDays(days.length), title: t.value.weekRange(md(first.date), md(days[days.length - 1]!.date)),
    value: t.value.average(props.format(mean(days.map((day) => day.value)))), dots: days.length <= 31 ? days.map(() => true) : null };
});

const slot = ref<HTMLElement | null>(null);
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const dates = days.map((day) => day.date);
const store = () => box.add(props.pick.metric, askCategoryOf(props.pick.metric), dates);
const boxEl = () => document.getElementById('card-collection-box');
let alive = true;
let launched = props.pick.back;
/** 箱子在这张牌来回的途中一直露着，不贴边。 */
const release = holdBoxOpen();

const grow = (el: HTMLElement) => el.animate(
  [{ transform: 'scale(.06)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }],
  { duration: GROW_MS, easing: 'cubic-bezier(.2, .85, .25, 1)' },
);
const shrink = (el: HTMLElement) => el.animate(
  [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: 'scale(.06)', opacity: 0 }],
  { duration: SHRINK_MS, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' },
);

onMounted(async () => {
  const el = slot.value!;
  const card = el.querySelector<HTMLElement>('.pcard')!;
  if (props.pick.back) {
    card.style.visibility = 'hidden';
    // 等箱子从贴边的地方探出来，牌才是从盒口飞出来的。
    await wait(200);
    box.remove(props.pick.metric, dates);
    if (!alive) return;
    await flyFromBox(boxEl(), card);
    if (alive) await shrink(el).finished.catch(() => undefined);
  } else {
    await grow(el).finished.catch(() => undefined);
    await wait(STAND_MS);
    await nextTick();
    if (!alive) return;
    launched = true;
    await flyCardHome(card, boxEl(), store);
  }
  if (alive) emit('done');
});
onBeforeUnmount(() => {
  alive = false;
  if (!launched) store();
  release();
});
</script>

<template>
  <Teleport to="body">
    <div class="curve-card" :style="place" aria-hidden="true" inert>
      <span ref="slot" class="pslot" :style="{ transformOrigin: root }"><PlayingCard v-bind="face" :tint="tint" /></span>
    </div>
  </Teleport>
</template>

<style scoped>
.curve-card { position: fixed; z-index: 2500; pointer-events: none; }
.pslot { display: block; }
</style>

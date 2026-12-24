<script setup lang="ts">
/* 咖啡因：上面是身体里还剩多少，下面一排杯子站在喝它的时刻。
 * 点一种饮品挑大小，点一下记在现在，或者直接拖到喝它的时间；杯子左右拖改时间，点一下换大小、改量，拖出去就拿走。
 * 每一下都直接存，标题行能一步步撤销。挨得近的杯子互相让开站，细线指着各自准确的时刻。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import { vFitWords } from '../../lib/fitWords';
import Icon from '../Icon.vue';
import NumberDial from '../NumberDial.vue';
import RollDigits from '../RollDigits.vue';
import PanelHead from './daily/PanelHead.vue';
import UndoButton from './daily/UndoButton.vue';
import { useDailyText } from './daily/daily.i18n';
import { useDrinks } from '../../composables/useDrinks';
import { useTween } from '../../composables/useTween';
import { backend } from '../../lib/bridge';
import { caffeineLeft, drinkArt, drinkCaffeine, DRINKS, FALLBACK_BEDTIME, type DrinkKind } from '../../lib/caffeine';
import { formatNumber, formatTime } from '../../lib/format';
import { lessMotion } from '../../lib/motion/lessMotion';
import { createSpring, type Spring } from '../../lib/motion/spring';
import type { Drink, DrinkInput } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const { log, error, write, waiting, busy, add, change, remove, undo, canUndo } = useDrinks(() => props.date, () => emit('saved'));

/* ---------- 时间轴 ---------- */
const MIN = 60_000;
const SNAP = 5;
const midnight = computed(() => { const [year, month, day] = props.date.split('-').map(Number); return new Date(year!, month! - 1, day!).getTime(); });
const instant = (minutes: number) => { const [year, month, day] = props.date.split('-').map(Number); return new Date(year!, month! - 1, day!, 0, minutes).toISOString(); };
const clock = (minutes: number) => formatTime(instant(Math.round(minutes)));
const opened = new Date();
const nowAt = Math.min(1435, Math.round((opened.getHours() * 60 + opened.getMinutes()) / SNAP) * SNAP);
const bedtime = computed(() => { const at = log.value?.usual_bedtime_minutes ?? FALLBACK_BEDTIME; return at < 720 ? at + 1440 : at; });
/** 平时从早上六点画起；更早喝过就往前挪，挪了不缩回来。 */
const first = ref(Math.min(360, Math.floor(nowAt / 60) * 60));
const end = computed(() => Math.max(1440, Math.ceil((bedtime.value + 60) / 60) * 60));
const MARGIN = 36;
const BASE = 142;
const CUP = 226;
const AXIS = 272;
const width = ref(640);
const xOf = (minutes: number) => MARGIN + ((minutes - first.value) / (end.value - first.value)) * (width.value - MARGIN * 2);
const timeOf = (x: number) => Math.min(1435, Math.max(first.value, ((x - MARGIN) / (width.value - MARGIN * 2)) * (end.value - first.value) + first.value));

/* ---------- 杯子 ---------- */
interface Cup {
  uid: number; kind: DrinkKind; name: string | null; ml: number | null; mg: number;
  /** 记下的时刻（5 分钟一档）和手指此刻拖到的地方（没取整）。 */
  at: number; hand: number;
  saved: Drink | null; gone: boolean; out: boolean;
  spot: Spring; dose: Spring;
}
let nextUid = 1;
const cups = shallowRef<Cup[]>([]);
/** 弹簧每走一步加一：下面的曲线、杯子、细线都跟着它重画。 */
const frame = ref(0);
let queued = 0;
const redraw = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; frame.value += 1; }); };
const holding = shallowRef<Cup | null>(null);
const chosen = shallowRef<Cup | null>(null);

const SIZES = [0.7, 1, 1.4] as const;
const plainMl = (kind: DrinkKind) => DRINKS.find((drink) => drink.kind === kind)?.ml ?? 250;
const sizeMl = (kind: DrinkKind, size: number) => Math.round((plainMl(kind) * SIZES[size]!) / 10) * 10;
/** 杯子画多大：跟着量走，不只三档。 */
const pxOf = (kind: DrinkKind, ml: number | null) => {
  if (ml === null) return 46;
  const times = ml / plainMl(kind);
  return Math.round(Math.min(62, Math.max(32, times < 1 ? 46 - (1 - times) * 33 : 46 + (times - 1) * 30)));
};
const shift = (list: Cup[]) => { cups.value = list; };
const make = (kind: DrinkKind, name: string | null, ml: number | null, mg: number, at: number): Cup => {
  const cup: Cup = {
    uid: nextUid++, kind, name, ml, mg, at, hand: at, saved: null, gone: false, out: false,
    spot: createSpring(xOf(at), redraw, 80, 18),
    dose: createSpring(0, redraw, 60, 15.5, () => { if (cup.gone) shift(cups.value.filter((each) => each !== cup)); }),
  };
  return cup;
};
const nameOf = (cup: { kind: DrinkKind; name: string | null }) => cup.name || t.value.drinks[cup.kind];

/** 按时间排开，太近就平均让位；手里那只不让，别的给它让。12 小时制的时间字宽一些，隔得也远一些。 */
const settle = (now = false) => {
  const list = cups.value.filter((cup) => !cup.gone && !cup.out).sort((a, b) => a.hand - b.hand || a.uid - b.uid);
  const gap = clock(1200).length > 5 ? 62 : 46;
  const half = (cup: Cup) => Math.max(pxOf(cup.kind, cup.ml), gap - 6) / 2;
  const spots = list.map((cup) => Math.min(width.value - 8 - half(cup), Math.max(8 + half(cup), xOf(cup.hand))));
  for (let pass = 0; pass < 80; pass += 1) {
    for (let i = 1; i < list.length; i += 1) {
      const [a, b] = [list[i - 1]!, list[i]!];
      const need = Math.max(gap, (pxOf(a.kind, a.ml) + pxOf(b.kind, b.ml)) / 2 + 4) - (spots[i]! - spots[i - 1]!);
      if (need <= 0.01) continue;
      if (a === holding.value) spots[i]! += need;
      else if (b === holding.value) spots[i - 1]! -= need;
      else { spots[i - 1]! -= need / 2; spots[i]! += need / 2; }
      spots[i - 1] = Math.max(spots[i - 1]!, 8 + half(a));
      spots[i] = Math.min(spots[i]!, width.value - 8 - half(b));
    }
  }
  list.forEach((cup, i) => {
    if (now) { cup.spot.set(spots[i]!); return; }
    if (cup === holding.value) cup.spot.feel(900, 60); else cup.spot.feel(80, 18);
    cup.spot.go(spots[i]!);
  });
  redraw();
};
const vanish = (cup: Cup) => {
  if (cup.gone) return;
  cup.gone = true;
  if (chosen.value === cup) chosen.value = null;
  if (cup.dose.x === 0) shift(cups.value.filter((each) => each !== cup)); else cup.dose.go(0);
  settle();
};

/* 库里读回来的：对得上编号的不动，多出来的长出来，没了的收走；撤销一次改动时原来那只杯子自己走回去。 */
const minutesOf = (drink: Drink) => { const at = new Date(drink.drunk_at); return at.getHours() * 60 + at.getMinutes(); };
watch(log, (value) => {
  if (!value || waiting.value || holding.value) return;
  const rows = value.drinks.filter((drink) => drink.date === props.date && drink.caffeine_mg > 0);
  const quiet = !cups.value.length;
  const left = cups.value.filter((cup) => !cup.gone && !rows.some((row) => row.id === cup.saved?.id));
  const fresh: Cup[] = [];
  for (const row of rows) {
    const at = minutesOf(row);
    first.value = Math.min(first.value, Math.floor(at / 60) * 60);
    let cup = cups.value.find((each) => !each.gone && each.saved?.id === row.id);
    if (!cup) {
      const twin = left.findIndex((each) => each.kind === row.kind);
      if (twin >= 0) cup = left.splice(twin, 1)[0]!;
      else { cup = make(row.kind as DrinkKind, row.name, row.volume_ml, row.caffeine_mg, at); fresh.push(cup); }
    }
    Object.assign(cup, { name: row.name, ml: row.volume_ml, mg: row.caffeine_mg, at, hand: at, saved: row });
  }
  shift([...cups.value, ...fresh]);
  for (const cup of cups.value) if (!cup.gone && !left.includes(cup)) { if (quiet) cup.dose.set(cup.mg); else cup.dose.go(cup.mg); }
  if (quiet) { peak.set(goalPeak()); settle(true); } else { for (const cup of fresh) cup.spot.set(xOf(cup.at)); settle(); }
  left.forEach(vanish);
});

/* ---------- 存 ---------- */
const inputOf = (cup: Cup): DrinkInput => ({ drunk_at: instant(cup.at), kind: cup.kind, name: cup.name, volume_ml: cup.ml, caffeine_mg: cup.mg });
const keep = (cup: Cup) => {
  cup.hand = cup.at;
  const input = inputOf(cup);
  const got = (id: number) => { cup.saved = { ...input, id, date: props.date }; };
  if (!cup.saved && !pending.has(cup)) { pending.add(cup); void add(input, got).then(() => pending.delete(cup)); return; }
  if (cup.saved && !pending.has(cup) && cup.saved.drunk_at === input.drunk_at && cup.saved.caffeine_mg === input.caffeine_mg && cup.saved.name === input.name && cup.saved.volume_ml === input.volume_ml) return;
  void change(() => cup.saved!, input, got);
};
/** 已经在排队写、编号还没回来的。 */
const pending = new Set<Cup>();
const toss = (cup: Cup) => { if (cup.saved || pending.has(cup)) void remove(() => cup.saved!); vanish(cup); };

const half = ref(5);
watch(log, (value) => { if (value) half.value = value.half_life_hours; });
const saveHalf = (value: number) => void write(() => backend.dailySettingsSave(value, null));
const halfShown = useTween(() => [half.value]);

/* ---------- 曲线 ---------- */
/** 昨天的那几杯今天可能还没代谢完。 */
const before = computed(() => (log.value?.drinks ?? []).filter((drink) => drink.date < props.date && drink.caffeine_mg > 0).map((drink) => ({ at: Date.parse(drink.drunk_at) - midnight.value, mg: drink.caffeine_mg })));
const doses = () => [...before.value, ...cups.value.filter((cup) => !cup.out).map((cup) => ({ at: cup.hand * MIN, mg: Math.max(0, cup.dose.x) }))];
const leftAt = (list: ReturnType<typeof doses>, minutes: number) => caffeineLeft(list, minutes * MIN, halfShown.value[0] ?? half.value);
const peak = createSpring(150, redraw, 70, 17);
const goalPeak = () => {
  const list = [...before.value, ...cups.value.filter((cup) => !cup.out && !cup.gone).map((cup) => ({ at: cup.hand * MIN, mg: cup.mg }))];
  let top = 0;
  for (let at = first.value; at <= end.value; at += 15) top = Math.max(top, caffeineLeft(list, at * MIN, half.value));
  return Math.max(150, top * 1.1);
};
/** 按着曲线看的那个时刻；松手回到入睡。 */
const looking = ref<number | null>(null);
const eye = createSpring(FALLBACK_BEDTIME, redraw, 130, 20);
const look = (at: number | null) => { looking.value = at; if (at === null) eye.feel(110, 21); else eye.feel(700, 50); eye.go(at ?? bedtime.value); };
watch(bedtime, (at) => { if (looking.value === null) eye.set(at); }, { immediate: true });

const scene = computed(() => {
  void frame.value;
  const list = doses();
  const goal = goalPeak();
  if (Math.abs(goal - peak.to) > 2) peak.go(goal);
  const y = (mg: number) => BASE - (mg / peak.x) * (BASE - 14);
  let line = '';
  for (let at = first.value; at <= end.value; at += 5) line += `${line ? 'L' : 'M'}${xOf(at).toFixed(1)} ${y(leftAt(list, at)).toFixed(1)}`;
  const seen = eye.x;
  const legs = cups.value.filter((cup) => !cup.out).map((cup) => {
    const [a, b] = [cup.spot.x, xOf(cup.hand)];
    return { uid: cup.uid, on: cup === holding.value || cup === chosen.value, opacity: Math.min(1, Math.max(0, cup.dose.x / 20)), x: b, path: `M${a} ${CUP + 24}C${a} ${CUP + 36} ${b} ${AXIS - 14} ${b} ${AXIS - 2}` };
  });
  return {
    line, area: `${line}L${xOf(end.value)} ${BASE}L${xOf(first.value)} ${BASE}Z`, legs,
    dot: { x: xOf(seen), y: y(leftAt(list, seen)) }, left: Math.round(leftAt(list, looking.value === null ? bedtime.value : seen)),
    cups: cups.value.map((cup) => ({ cup, x: cup.spot.x, px: pxOf(cup.kind, cup.ml), label: clock(cup.at), on: cup === chosen.value, live: cup === holding.value })),
  };
});
const total = computed(() => { void frame.value; return Math.round(cups.value.filter((cup) => !cup.gone && !cup.out).reduce((sum, cup) => sum + cup.mg, 0)); });
const ticks = computed(() => {
  let path = '';
  for (let at = first.value; at <= end.value; at += 30) path += `M${xOf(at).toFixed(1)} ${AXIS}v${at % 180 === 0 ? 10 : at % 60 === 0 ? 6 : 3}`;
  const room = clock(1200).length > 5 ? 66 : 46;
  const labels: { at: number; text: string; bed: boolean }[] = [{ at: bedtime.value, text: clock(bedtime.value), bed: true }];
  for (let at = Math.ceil(first.value / 180) * 180; at <= end.value; at += 180) if (Math.abs(xOf(at) - xOf(bedtime.value)) > room) labels.push({ at, text: clock(at), bed: false });
  return { path, labels };
});
const says = computed(() => (looking.value === null ? t.value.left(clock(bedtime.value)) : t.value.leftThen(clock(looking.value))));

/* ---------- 手 ---------- */
const root = ref<HTMLElement | null>(null);
const board = ref<HTMLElement | null>(null);
/** 屏幕上的点换成某个元素里的布局坐标（界面整体缩放时两者不一样大）。 */
const inside = (el: HTMLElement, event: PointerEvent) => { const box = el.getBoundingClientRect(); const k = box.width / el.offsetWidth || 1; return { x: (event.clientX - box.left) / k, y: (event.clientY - box.top) / k }; };
const onBoard = (event: PointerEvent, spare: number) => { const { y } = inside(board.value!, event); return y > -spare && y < board.value!.offsetHeight + spare; };
const follow = (event: PointerEvent, moved: (event: PointerEvent) => void, done: (event: PointerEvent) => void) => {
  const id = event.pointerId;
  const move = (next: PointerEvent) => { if (next.pointerId === id) moved(next); };
  const up = (next: PointerEvent) => { if (next.pointerId !== id) return; stop(); done(next); };
  const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); letGo = null; };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  letGo = stop;
};
let letGo: (() => void) | null = null;

/** 从抓住的那一点跟手，不会一碰就跳；左右拖不会误删，往上下拖出去才算拿走。 */
const grab = (cup: Cup, event: PointerEvent) => {
  if (event.button !== 0 || cup.gone) return;
  const from = { x: event.clientX, y: event.clientY, off: inside(board.value!, event).x - xOf(cup.hand) };
  let moved = false;
  follow(event, (next) => {
    if (!moved) {
      if (Math.hypot(next.clientX - from.x, next.clientY - from.y) < 4) return;
      moved = true;
      chosen.value = null; draft.value = null; holding.value = cup;
    }
    cup.hand = timeOf(inside(board.value!, next).x - from.off);
    cup.at = Math.round(cup.hand / SNAP) * SNAP;
    leaving.value = onBoard(next, 46) ? null : cup;
    settle();
  }, (next) => {
    holding.value = null;
    leaving.value = null;
    if (!moved) { if (next.type === 'pointerup') choose(cup); return; }
    if (next.type === 'pointerup' && !onBoard(next, 46)) { toss(cup); return; }
    keep(cup);
    settle();
  });
};
const leaving = shallowRef<Cup | null>(null);
let keyed = 0;
const nudge = (cup: Cup, event: KeyboardEvent) => {
  const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); toss(cup); return; }
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(cup); return; }
  if (!by) return;
  event.preventDefault();
  cup.at = cup.hand = Math.min(1435, Math.max(first.value, cup.at + by * SNAP * (event.shiftKey ? 6 : 1)));
  settle();
  window.clearTimeout(keyed);
  keyed = window.setTimeout(() => keep(cup), 450);
};

/* ---------- 下面的托盘 ---------- */
/** 挑了一种、还没放上去。 */
const draft = ref<{ kind: DrinkKind; name: string; mg: number } | null>(null);
const editing = computed<{ kind: DrinkKind; cup: Cup | null } | null>(() => (chosen.value ? { kind: chosen.value.kind, cup: chosen.value } : draft.value ? { kind: draft.value.kind, cup: null } : null));
/** 收起的那一刻里面还留着上一次的内容，淡出时不会先空掉。 */
const shownEdit = shallowRef(editing.value);
watch(editing, (next) => { if (next) shownEdit.value = next; }, { flush: 'sync' });
/** 三只杯子从被点的那一格里分出来。 */
const sprout = ref(0);
const trayEl = ref<HTMLElement | null>(null);
const sproutFrom = (x: number) => { sprout.value = x; };
const closeTray = () => { chosen.value = null; draft.value = null; settle(); };
const pick = (kind: DrinkKind, el: HTMLElement) => {
  sproutFrom(el.offsetLeft + el.offsetWidth / 2);
  chosen.value = null;
  draft.value = { kind, name: '', mg: 100 };
};
const choose = (cup: Cup) => {
  if (chosen.value === cup) { closeTray(); return; }
  sproutFrom(cup.spot.x - (trayEl.value ? 0 : 0));
  draft.value = null;
  chosen.value = cup;
  settle();
};
const setMl = (cup: Cup, ml: number, store = true) => {
  cup.ml = ml;
  cup.mg = drinkCaffeine(cup.kind, ml);
  cup.dose.go(cup.mg);
  settle();
  if (store) keep(cup);
};
const setMg = (cup: Cup, mg: number) => { cup.mg = mg; cup.dose.go(mg); settle(); };
const rename = (cup: Cup, event: Event) => { cup.name = (event.target as HTMLInputElement).value.trim() || null; redraw(); keep(cup); };

/** 点一下就放：杯子从托盘里那只的位置飞上架子，落在「现在」。 */
const drop = async (kind: DrinkKind, ml: number | null, mg: number, name: string | null, source: HTMLElement | null) => {
  const cup = make(kind, name, ml, mg, nowAt);
  const from = source?.getBoundingClientRect();
  closeTray();
  shift([...cups.value, cup]);
  cup.dose.go(mg);
  settle();
  cup.spot.set(cup.spot.to);
  keep(cup);
  await nextTick();
  await new Promise((done) => requestAnimationFrame(done));
  const el = board.value?.querySelector<HTMLElement>(`[data-cup="${cup.uid}"] .art`);
  if (!el || !from || lessMotion()) return;
  const to = el.getBoundingClientRect();
  const k = board.value!.getBoundingClientRect().width / board.value!.offsetWidth || 1;
  const [dx, dy, s] = [(from.left + from.width / 2 - to.left - to.width / 2) / k, (from.bottom - to.bottom) / k, from.width / to.width];
  el.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
    { transform: `translate(${dx * 0.42}px, ${dy * 0.2 - 26}px) scale(${1 + (s - 1) * 0.4})`, offset: 0.5, easing: 'cubic-bezier(.3, 0, .2, 1)' },
    { transform: 'none' },
  ], { duration: 820, easing: 'cubic-bezier(.4, 0, .6, 1)' });
  (el.nextElementSibling as HTMLElement | null)?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: 820 });
};

/** 从托盘里拖一只出来：在架子外面跟着手，进了架子就站到那个时刻。 */
const fly = ref<{ kind: DrinkKind; px: number; x: number; y: number; back: boolean } | null>(null);
const carry = (kind: DrinkKind, size: number, event: PointerEvent, tap: (el: HTMLElement) => void) => {
  if (event.button !== 0) return;
  const el = event.currentTarget as HTMLElement;
  const ml = sizeMl(kind, size);
  const from = { x: event.clientX, y: event.clientY };
  const home = inside(root.value!, event);
  let moved = false;
  let cup: Cup | null = null;
  follow(event, (next) => {
    if (!moved && Math.hypot(next.clientX - from.x, next.clientY - from.y) < 6) return;
    moved = true;
    if (onBoard(next, 4)) {
      fly.value = null;
      if (!cup) { cup = make(kind, null, ml, drinkCaffeine(kind, ml), nowAt); shift([...cups.value, cup]); }
      cup.out = false;
      holding.value = cup;
      cup.hand = timeOf(inside(board.value!, next).x);
      cup.at = Math.round(cup.hand / SNAP) * SNAP;
      cup.dose.go(cup.mg);
      settle();
      return;
    }
    if (cup) { cup.out = true; cup.dose.go(0); }
    holding.value = null;
    settle();
    const at = inside(root.value!, next);
    const px = pxOf(kind, ml);
    fly.value = { kind, px, back: false, x: Math.min(root.value!.offsetWidth - px / 2, Math.max(px / 2, at.x)), y: Math.min(root.value!.offsetHeight - px / 2, Math.max(px / 2, at.y)) };
  }, (next) => {
    holding.value = null;
    if (!moved) { if (next.type === 'pointerup') tap(el); return; }
    if (cup && !cup.out && next.type === 'pointerup') { closeTray(); keep(cup); settle(); return; }
    if (cup) shift(cups.value.filter((each) => each !== cup));
    // 没放上去：回到托盘里原来那一格。
    if (fly.value) { fly.value = { ...fly.value, x: home.x, y: home.y, back: true }; window.setTimeout(() => { if (fly.value?.back) fly.value = null; }, lessMotion() ? 0 : 380); }
  });
};
const keyTap = (event: KeyboardEvent, tap: (el: HTMLElement) => void) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); tap(event.currentTarget as HTMLElement); } };

/* 按着曲线那一块左右看。 */
const scrub = (event: PointerEvent) => {
  if (event.button !== 0) return;
  const seek = (next: PointerEvent) => look(Math.min(end.value, Math.max(first.value, Math.round(((inside(board.value!, next).x - MARGIN) / (width.value - MARGIN * 2) * (end.value - first.value) + first.value) / 5) * 5)));
  seek(event);
  follow(event, seek, () => look(null));
};
const scrubKey = (event: KeyboardEvent) => {
  const by = { ArrowLeft: -15, ArrowRight: 15, PageUp: -120, PageDown: 120 }[event.key];
  if (event.key === 'Home' || event.key === 'Escape') { if (looking.value !== null) { event.stopPropagation(); look(null); } return; }
  if (!by) return;
  event.preventDefault();
  look(Math.min(end.value, Math.max(first.value, (looking.value ?? bedtime.value) + by)));
};
const outside = (event: PointerEvent) => {
  if (!editing.value) return;
  const target = event.target as Node;
  if (!trayEl.value?.contains(target) && !(target as Element).closest?.('[data-cup]')) closeTray();
};
const escape = (event: KeyboardEvent) => { if (editing.value) { event.stopPropagation(); closeTray(); } };

let sized: ResizeObserver | null = null;
onMounted(() => {
  const measure = () => { const next = board.value?.offsetWidth ?? 0; if (next && next !== width.value) { width.value = next; settle(true); } };
  measure();
  sized = new ResizeObserver(measure);
  sized.observe(board.value!);
});
onBeforeUnmount(() => {
  sized?.disconnect(); letGo?.(); cancelAnimationFrame(queued); peak.stop(); eye.stop();
  for (const cup of cups.value) { cup.spot.stop(); cup.dose.stop(); }
  if (keyed) window.clearTimeout(keyed);
});
</script>

<template>
  <div ref="root" class="caffeine-panel" @pointerdown="outside" @keydown.esc="escape">
    <PanelHead :title="t.caffeine" :back="t.back" @back="emit('back')"><UndoButton :label="t.undo" :show="canUndo" :busy="busy" @undo="undo" /></PanelHead>
    <div class="sums">
      <p><span>{{ says }}</span><strong><RollDigits :value="formatNumber(scene.left)" /> <small>mg</small></strong></p>
      <p class="day"><span>{{ t.dayTotal }}</span><b><RollDigits :value="formatNumber(total)" /> mg</b></p>
    </div>

    <div ref="board" class="board">
      <svg :viewBox="`0 0 ${width} 306`" aria-hidden="true">
        <defs><linearGradient id="caffeine-wash" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32" /><stop offset="1" stop-color="currentColor" stop-opacity="0" /></linearGradient></defs>
        <path :d="scene.area" fill="url(#caffeine-wash)" />
        <path :d="scene.line" class="line" />
        <path :d="`M${xOf(bedtime)} 8V${AXIS - 4}`" class="bed" />
        <circle :cx="scene.dot.x" :cy="scene.dot.y" r="7" class="dot" />
        <path :d="ticks.path" class="tick" />
        <path :d="`M${xOf(first)} ${AXIS}H${xOf(end)}`" class="axis" />
        <g v-for="leg in scene.legs" :key="leg.uid" :class="['leg', { on: leg.on }]" :opacity="leg.opacity"><path :d="leg.path" /><circle :cx="leg.x" :cy="AXIS" :r="leg.on ? 5 : 4" /></g>
        <text v-for="label in ticks.labels" :key="label.at" :x="xOf(label.at)" y="300" :class="{ now: label.bed }">{{ label.text }}</text>
      </svg>
      <div class="scrub" role="slider" tabindex="0" :aria-label="t.scrub" :aria-valuemin="first" :aria-valuemax="end" :aria-valuenow="looking ?? bedtime" :aria-valuetext="`${says} ${scene.left} mg`" @pointerdown="scrub" @keydown="scrubKey" @blur="look(null)" />
      <button v-for="{ cup, x, px, label, on, live } in scene.cups" v-show="!cup.out" :key="cup.uid" type="button" role="slider" :data-cup="cup.uid"
        :class="['cup', { on, live, gone: cup.gone, leaving: leaving === cup }]" :style="{ transform: `translateX(${x}px)` }" :disabled="cup.gone"
        :aria-label="nameOf(cup)" :aria-valuemin="first" :aria-valuemax="1435" :aria-valuenow="cup.at" :aria-valuetext="`${label} ${Math.round(cup.mg)} mg`" @pointerdown="grab(cup, $event)" @keydown="nudge(cup, $event)">
        <span class="art" :style="{ width: `${px}px`, height: `${px}px` }"><ObjectArt v-if="drinkArt(cup.kind)" :name="drinkArt(cup.kind)" :size="62" flat /><i v-else><Icon name="edit" :size="18" /></i></span>
        <b>{{ label }}</b>
      </button>
    </div>

    <div ref="trayEl" class="tray" :style="{ '--from': `${sprout}px` }">
      <div :class="['drinks', { off: editing }]" :inert="Boolean(editing) || undefined">
        <button v-for="drink in DRINKS" :key="drink.kind" type="button" @pointerdown="carry(drink.kind, 1, $event, (el) => pick(drink.kind, el))" @keydown="keyTap($event, (el) => pick(drink.kind, el))">
          <ObjectArt :name="drink.art" :size="52" flat /><span v-fit-words>{{ t.drinks[drink.kind] }}</span>
        </button>
        <button type="button" @click="pick('custom', $event.currentTarget as HTMLElement)"><i class="pencil"><Icon name="edit" :size="22" /></i><span v-fit-words>{{ t.drinks.custom }}</span></button>
      </div>
      <div v-if="shownEdit" :class="['sizes', { off: !editing, own: shownEdit.kind === 'custom', cupped: shownEdit.cup }]" :inert="!editing || undefined">
        <button type="button" class="round" :aria-label="t.back" :title="t.back" @click="closeTray"><Icon name="arrow-left" :size="20" /></button>
        <template v-if="shownEdit.kind === 'custom'">
          <input v-if="shownEdit.cup" :key="shownEdit.cup.uid" class="field" type="text" maxlength="40" :value="shownEdit.cup.name ?? ''" :placeholder="t.customName" :aria-label="t.customName" @change="rename(shownEdit.cup, $event)">
          <input v-else-if="draft" v-model="draft.name" class="field" type="text" maxlength="40" :placeholder="t.customName" :aria-label="t.customName">
          <span class="exact"><NumberDial v-if="shownEdit.cup" :model-value="(scene, shownEdit.cup.mg)" :min="1" :max="1000" :step="5" :label="t.content" :text="formatNumber(shownEdit.cup.mg)" @update:model-value="setMg(shownEdit.cup, $event)" @commit="keep(shownEdit.cup)" />
            <NumberDial v-else-if="draft" v-model="draft.mg" :min="1" :max="1000" :step="5" :label="t.content" :text="formatNumber(draft.mg)" /><small>mg</small></span>
          <button v-if="!shownEdit.cup && draft" type="button" class="button primary put" @click="drop('custom', null, draft.mg, draft.name.trim() || null, $event.currentTarget as HTMLElement)">{{ t.save }}</button>
        </template>
        <template v-else>
          <button v-for="(name, size) in t.sizes" :key="size" type="button" :class="['size', { on: shownEdit.cup && (scene, shownEdit.cup.ml === sizeMl(shownEdit.kind, size)) }]" :aria-pressed="shownEdit.cup ? shownEdit.cup.ml === sizeMl(shownEdit.kind, size) : undefined"
            @pointerdown="shownEdit.cup ? undefined : carry(shownEdit.kind, size, $event, (el) => drop(shownEdit!.kind, sizeMl(shownEdit!.kind, size), drinkCaffeine(shownEdit!.kind, sizeMl(shownEdit!.kind, size)), null, el.querySelector('img')))"
            @click="shownEdit.cup && setMl(shownEdit.cup, sizeMl(shownEdit.kind, size))"
            @keydown="shownEdit.cup ? undefined : keyTap($event, (el) => drop(shownEdit!.kind, sizeMl(shownEdit!.kind, size), drinkCaffeine(shownEdit!.kind, sizeMl(shownEdit!.kind, size)), null, el.querySelector('img')))">
            <ObjectArt :name="drinkArt(shownEdit.kind)" :size="[36, 48, 60][size]" flat />
            <span>{{ name }}<small>{{ drinkCaffeine(shownEdit.kind, sizeMl(shownEdit.kind, size)) }} mg</small></span>
          </button>
          <span v-if="shownEdit.cup" class="exact"><NumberDial :model-value="(scene, shownEdit.cup.ml ?? 0)" :min="10" :max="1500" :step="10" :label="t.amount" :text="formatNumber(shownEdit.cup.ml ?? 0)" @update:model-value="setMl(shownEdit.cup, $event, false)" @commit="keep(shownEdit.cup)" /><small>mL</small></span>
        </template>
        <button v-if="shownEdit.cup" type="button" class="round" :aria-label="t.remove(nameOf(shownEdit.cup))" :title="t.remove(nameOf(shownEdit.cup))" @click="toss(shownEdit.cup)"><Icon name="trash" :size="20" /></button>
      </div>
    </div>
    <p class="half"><span>{{ t.halfLife }}</span><b><NumberDial v-model="half" :min="2" :max="10" :step="0.5" :digits="1" :label="t.halfLife" :text="t.hours(formatNumber(half))" @commit="saveHalf" /></b></p>
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <ObjectArt v-if="fly" :class="['fly', { back: fly.back }]" :name="drinkArt(fly.kind)" :size="fly.px" flat :style="{ transform: `translate(${fly.x - fly.px / 2}px, ${fly.y - fly.px / 2}px)` }" />
  </div>
</template>

<style scoped>
.caffeine-panel { --amber: #cda277; position: relative; display: grid; gap: 14px; user-select: none; }
:root[data-theme='light'] .caffeine-panel { --amber: #8f6242; }
.sums { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px 20px; }
.sums p { display: grid; gap: 2px; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.sums strong { color: var(--ink); font-size: 44px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.sums small { color: var(--muted); font-size: 16px; font-weight: 600; }
.day { justify-items: end; text-align: end; }
.day b { color: var(--ink); font-size: var(--fs-xl); line-height: 1.5; }

.board { position: relative; z-index: 1; height: 306px; margin: 0 -8px; color: var(--amber); }
.board > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.line { fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.bed { fill: none; stroke: var(--subtle); stroke-width: 1.5; stroke-dasharray: 1 6; stroke-linecap: round; }
.dot { fill: currentColor; stroke: var(--mat-card-solid); stroke-width: 3; }
.tick { fill: none; stroke: var(--subtle); stroke-width: 1.5; stroke-linecap: round; opacity: .7; }
.axis { fill: none; stroke: color-mix(in srgb, var(--ink) 18%, transparent); stroke-width: 3; stroke-linecap: round; }
.leg path { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.leg circle { fill: currentColor; stroke: var(--mat-card-solid); stroke-width: 2; }
.leg.on { color: var(--ink); }
.leg.on path { stroke-width: 2; }
text { fill: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; text-anchor: middle; }
text.now { fill: var(--ink); font-weight: 700; }
.scrub { position: absolute; inset: 0 0 auto; height: 150px; border-radius: 16px; outline: none; cursor: ew-resize; touch-action: pan-y; }
.scrub:focus-visible { box-shadow: inset 0 0 0 2px var(--focus); }

.cup { position: absolute; top: 226px; left: 0; width: 0; height: 0; padding: 0; border: 0; background: none; color: var(--ink); font: inherit; outline: none; cursor: grab; touch-action: none; }
.cup:active { cursor: grabbing; }
.cup.live, .cup.on { z-index: 3; }
.art { position: absolute; bottom: 0; left: 0; display: grid; place-items: center; transform-origin: 50% 100%; translate: -50% 0; transition: width 600ms cubic-bezier(.22, 1, .36, 1), height 600ms cubic-bezier(.22, 1, .36, 1), opacity 250ms ease, scale 360ms ease; }
.art :deep(.object-art) { width: 100%; height: 100%; }
.art i { display: grid; width: 88%; height: 88%; place-items: center; border-radius: 50%; background: var(--amber); color: var(--mat-card-solid); }
.cup:hover .art { scale: 1.06; }
.cup.leaving .art { opacity: .3; scale: .9; }
.cup.gone { pointer-events: none; }
.cup.gone .art { opacity: 0; scale: .6; }
.cup.gone b { opacity: 0; }
.cup b { position: absolute; top: 4px; left: 0; padding: 0 6px; border-radius: 99px; color: var(--muted); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 19px; white-space: nowrap; transform: translateX(-50%); transition: background 300ms ease, color 300ms ease, scale 400ms cubic-bezier(.22, 1, .36, 1), opacity 200ms ease; }
.cup.on b, .cup.live b, .cup:focus-visible b { background: var(--ink); color: var(--mat-card-solid); }
.cup.live b { scale: 1.12; }

.tray { display: grid; }
.tray > * { grid-area: 1 / 1; min-width: 0; }
.drinks { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 8px; transition: opacity 360ms ease 100ms; }
.sizes { position: relative; display: grid; grid-template-columns: 44px repeat(3, minmax(0, 1fr)); gap: 8px; transition: opacity 180ms ease; }
.sizes.cupped { grid-template-columns: 44px repeat(3, minmax(0, 1fr)) minmax(0, .9fr) 44px; }
.sizes.own { grid-template-columns: 44px minmax(0, 1fr) auto auto; align-items: center; }
.off { opacity: 0; pointer-events: none; transition: opacity 200ms ease; }
.drinks button, .size { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; min-width: 0; min-height: 100px; padding: 6px 3px 9px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: 600 var(--fs-xs) / 1.25 var(--font-sans); text-align: center; cursor: grab; touch-action: none; transition: background 300ms ease, box-shadow 300ms ease; }
.drinks button:hover, .size:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.drinks button > span { display: grid; place-items: center; min-height: 2.5em; width: 100%; letter-spacing: -.01em; }
.size { font-size: var(--fs-sm); }
.size small, .exact small { margin-left: 5px; color: var(--muted); font-size: var(--fs-sm); font-weight: 400; }
.size.on { background: color-mix(in srgb, var(--ink) 13%, transparent); box-shadow: inset 0 0 0 2px var(--ink); }
.pencil { display: grid; width: 52px; height: 52px; place-items: center; }
/* 三只杯子从被点的那一格里分出来，收回时再并回去。 */
.size :deep(.object-art) { transition: transform 720ms cubic-bezier(.22, 1, .36, 1), opacity 300ms ease; }
.sizes.off :deep(.object-art) { opacity: 0; transform: translateX(calc((var(--from) - 50%) * .25)) scale(.7); }
.exact { display: flex; align-items: baseline; justify-content: center; align-self: center; font-size: 24px; font-weight: 700; }
.round { display: grid; width: 44px; height: 44px; place-items: center; align-self: center; border: 0; border-radius: 50%; background: none; color: var(--ink); cursor: pointer; }
.round:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.field { min-width: 0; min-height: 46px; padding: 0 18px; border: 0; border-radius: 23px; outline: none; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); font: inherit; user-select: text; }
.field:focus { background: color-mix(in srgb, var(--ink) 10%, transparent); }
.own { gap: 14px; }
.put { min-height: 44px; padding-inline: 24px; border-radius: 22px; }
.half { display: flex; align-items: baseline; justify-content: center; gap: 14px; margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.half b { color: var(--ink); }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
.fly { position: absolute; z-index: 5; top: 0; left: 0; pointer-events: none; }
.fly.back { opacity: 0; transition: transform 380ms cubic-bezier(.3, .8, .3, 1), opacity 200ms ease 180ms; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (max-width: 620px) {
  .drinks { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .sizes.cupped { grid-template-columns: 40px repeat(3, minmax(0, 1fr)) 40px; }
  .sizes.cupped .exact { grid-row: 2; grid-column: 2 / 5; }
  .sizes.own { grid-template-columns: 40px minmax(0, 1fr) auto; }
  .sizes.own .put { grid-column: 2 / 4; }
  .sums strong { font-size: 38px; }
}
@media (prefers-reduced-motion: reduce) { .art, .cup b, .drinks, .sizes, .off, .drinks button, .size, .size :deep(.object-art), .fly.back { transition: none; } }
</style>

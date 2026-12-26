<script setup lang="ts">
/*
 * 新手引导的聚光框 + 玻璃说明卡（状态在 composables/useTour.ts）。
 *
 * 10-13 重做（用户录屏：框乱跳、说明卡满屏飞、点「下一步」点空、动效一点都不丝滑）：
 * - 压暗是一张整屏 SVG，挖一个圆角洞（以前是 200vmax 的超大阴影，一层上万像素见方的纹理，挪一下就整屏重画）。
 *   换步时洞从上一处**缓入缓出**地挪到下一处（一条 520ms 的 ease-in-out），没有目标就收拢成一个点、整屏压暗。
 * - 说明卡不再在屏幕上滑来滑去：换步先淡出，新位置量好后在那里淡入（像页面切换的渐出渐入）。
 *   卡在原地不动时才能稳稳点到；指针停在卡上时，滚动引起的重量也先不挪它。
 * - 可以上手的步骤（换主题、拨语言、翻牌拖牌、点舞台上的牌）：洞里的点击直接落到页面上，洞外照旧挡住。
 * - 句子里的词是活的（12 月 26 日）：指着词，页面上那一处亮起来；指着页面上那一处，词也亮，旁边跟着指针出一句注释；
 *   带小开关的词点一下，等于点页面上的那一颗。词和东西的对应写在 lib/tour/chapters.ts 的 `parts`。
 * Esc 跳过（经 onMotionEscape 排在最前），← → 翻步。prefers-reduced-motion 下一律直接落位。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useTour, type TargetBox } from '../../composables/useTour';
import { inSandbox } from '../../lib/tour/sandbox';
import { useTourText } from './tour.i18n';
import { autoSupported } from '../../composables/ai/useAutoHandoff';
import { withPlatformKeys } from '../../lib/platformKeys';
import { onMotionEscape } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';

const t = useTourText();
const { active, box, settling, current, next, prev, skip } = useTour();
const sandbox = inSandbox();

const card = ref<HTMLElement | null>(null);
const cardSize = ref({ width: 360, height: 160 });
const viewport = ref({ width: window.innerWidth, height: window.innerHeight });
const reduced = () => lessMotion();

/* ---------- 说明卡上的字：只在卡藏起来的时候换（淡出途中不换字，不出现「旧卡新字」那一帧） ---------- */
type Snap = NonNullable<typeof current.value>;
const snap = shallowRef<Snap | null>(null);
type StepCopy = Record<string, string>;
const text = computed(() => {
  const now = snap.value;
  if (!now) return '';
  const copy = t.value.lines[now.chapter] as StepCopy;
  let line = copy[`s${now.step + 1}`] ?? '';
  // 交给 AI 第 3 步的后半句讲「全自动」开关：只有 Windows 有那个开关，别的系统不说。
  if (now.chapter === 'ai' && now.step === 2 && copy.s3Auto && autoSupported()) {
    line += /[\u3000-\u9fff]$/.test(line) ? copy.s3Auto : ` ${copy.s3Auto}`;
  }
  return withPlatformKeys(line);
});
/** 一句话拆成字和活的词：`[浅色](light)`。键不在这一步的 parts 里（译文写错了）就当普通字。 */
interface Word { text: string; key?: string; press?: string }
const words = computed<Word[]>(() => {
  const parts = snap.value?.parts ?? {};
  const out: Word[] = [];
  let at = 0;
  for (const found of text.value.matchAll(/\[([^\]]+)\]\((\w+)\)/g)) {
    if (found.index > at) out.push({ text: text.value.slice(at, found.index) });
    const part = parts[found[2]!];
    out.push(part ? { text: found[1]!, key: found[2]!, press: typeof part === 'string' ? undefined : part.press } : { text: found[1]! });
    at = found.index + found[0].length;
  }
  if (at < text.value.length) out.push({ text: text.value.slice(at) });
  return out;
});
const title = computed(() => (snap.value ? t.value.chapter[snap.value.chapter] : ''));
/** 只有一步的就地提示：只给一个「知道了」。 */
const single = computed(() => snap.value?.mode === 'inline' && snap.value.total === 1);

/* ---------- 聚光框：画出来的那一个洞（补间到 box） ---------- */
interface Hole { x: number; y: number; w: number; h: number }
const hole = shallowRef<Hole | null>(null);
const HOLE_MS = 520;
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
let tweenFrame = 0;
const holeOf = (target: TargetBox | null): Hole => (target
  ? { x: target.x, y: target.y, w: target.width, h: target.height }
  : { x: viewport.value.width / 2, y: viewport.value.height / 2, w: 0, h: 0 });
const tweenHole = (to: Hole) => {
  cancelAnimationFrame(tweenFrame);
  const from = hole.value;
  if (!from || reduced()) { hole.value = to; return; }
  const started = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - started) / HOLE_MS);
    const k = easeInOut(p);
    hole.value = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, w: from.w + (to.w - from.w) * k, h: from.h + (to.h - from.h) * k };
    if (p < 1) tweenFrame = requestAnimationFrame(step);
  };
  tweenFrame = requestAnimationFrame(step);
};

const roundRect = (h: Hole) => {
  const r = Math.min(16, h.w / 2, h.h / 2);
  const { x, y, w, h: hh } = h;
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + hh - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + hh}`
    + `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + hh - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};
const dimPath = computed(() => {
  const { width: vw, height: vh } = viewport.value;
  const h = hole.value;
  const outer = `M0 0H${vw}V${vh}H0Z`;
  const main = h && h.w > 1 && h.h > 1 ? roundRect(h) : '';
  // 词指着圈外的东西：在那儿再开一个洞。两个洞叠着会互相抵消，所以只在不相交时开。
  const extra = lit.value?.box;
  return `${outer}${main}${extra && h && apart(extra, h) ? roundRect(extra) : ''}`;
});
const ringPath = computed(() => (hole.value && hole.value.w > 1 && hole.value.h > 1 ? roundRect(hole.value) : ''));

/* ---------- 词 ↔ 页面上的东西 ---------- */
/** 正指着的那一样：`from` 是从词上指的，还是从页面上指的（注释跟着指针走）。 */
const lit = shallowRef<{ key: string; box: Hole; from: 'word' | 'page' } | null>(null);
/** 能从句子里点的那几颗，此刻哪颗是选中的。 */
const pressed = ref<Record<string, boolean>>({});
const apart = (a: Hole, b: Hole) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const cssOf = (key: string) => {
  const part = snap.value?.parts[key];
  return typeof part === 'string' ? part : part?.press ?? '';
};
const shownEls = (key: string) => {
  const css = cssOf(key);
  if (!css) return [];
  return [...document.querySelectorAll<HTMLElement>(css)].filter((el) => el.getClientRects().length > 0 && !el.closest('[class*="-leave-active"]'));
};
const PART_PAD = 5;
/** 露在顶栏以下、窗口以内的那一截；看不见就没有。 */
const partBox = (el: Element): Hole | null => {
  const r = el.getBoundingClientRect();
  const x = Math.max(r.left - PART_PAD, 2);
  const y = Math.max(r.top - PART_PAD, 2);
  const right = Math.min(r.right + PART_PAD, viewport.value.width - 2);
  const bottom = Math.min(r.bottom + PART_PAD, viewport.value.height - 2);
  return right - x > 8 && bottom - y > 8 ? { x, y, w: right - x, h: bottom - y } : null;
};
const union = (boxes: Hole[]): Hole => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};
const lightWord = (key: string) => {
  if (!cardShown.value) return;
  let boxes = shownEls(key).map(partBox).filter((b): b is Hole => b !== null);
  // 一页上有好几张同样的卡：只指圈里那一张的。圈里没有（指的是圈外的东西）才全算。
  const main = box.value ? holeOf(box.value) : null;
  const inside = main ? boxes.filter((b) => !apart(b, main)) : [];
  if (inside.length) boxes = inside;
  if (boxes.length) lit.value = { key, box: union(boxes), from: 'word' };
};
const lightOff = (from: 'word' | 'page') => { if (lit.value?.from === from) lit.value = null; };
/** 窗口窄时有的东西不在这一页上：那个词就当普通字，不做成点不出反应的样子。 */
const absent = ref(new Set<string>());
const readPressed = () => {
  absent.value = new Set(Object.keys(snap.value?.parts ?? {}).filter((key) => !shownEls(key).length));
  const now: Record<string, boolean> = {};
  for (const [key, part] of Object.entries(snap.value?.parts ?? {})) {
    if (typeof part === 'string') continue;
    now[key] = shownEls(key)[0]?.getAttribute('aria-checked') === 'true';
  }
  pressed.value = now;
};
/** 页面自己的动画、换页会晚一点才改选中：点过以后多看两眼。 */
let readTimers: number[] = [];
const readSoon = () => {
  readTimers.forEach((id) => window.clearTimeout(id));
  readTimers = [30, 420].map((ms) => window.setTimeout(readPressed, ms));
};
const press = (word: Word) => {
  if (word.press) shownEls(word.key!)[0]?.click();
  else if (word.key) lightWord(word.key);
};

/* 指针在页面上：落在哪一样东西上（一样套着一样时取最小的），词跟着亮，注释跟着指针。 */
const pointer = shallowRef({ x: 0, y: 0 });
const noteEl = ref<HTMLElement | null>(null);
const noteSize = ref({ width: 0, height: 0 });
const onPointer = (event: PointerEvent) => {
  if (!active.value) return;
  const onCard = card.value?.contains(event.target as Node);
  if (event.buttons || onCard || !cardShown.value) { lightOff('page'); return; }
  pointer.value = { x: event.clientX, y: event.clientY };
  let best: { key: string; box: Hole } | null = null;
  for (const key of Object.keys(snap.value?.parts ?? {})) {
    for (const el of shownEls(key)) {
      const b = partBox(el);
      if (!b || event.clientX < b.x || event.clientX > b.x + b.w || event.clientY < b.y || event.clientY > b.y + b.h) continue;
      if (!best || b.w * b.h < best.box.w * best.box.h) best = { key, box: b };
    }
  }
  if (!best) { lightOff('page'); return; }
  const was = lit.value;
  if (was?.from === 'page' && was.key === best.key && Math.abs(was.box.x - best.box.x) < 1 && Math.abs(was.box.y - best.box.y) < 1) return;
  lit.value = { ...best, from: 'page' };
};
/** 圈里可以上手时，拖、翻都行，但里面的链接不跳走：讲的就是眼前这一页。 */
const onPageClick = (event: MouseEvent) => {
  if (!active.value || !(event.target instanceof Element)) return;
  if (!event.target.closest('.tour-layer') && event.target.closest('a[href]')) {
    event.preventDefault();
    event.stopPropagation();
  }
  readSoon();
};
const dropLit = () => { lit.value = null; };
watch(lit, (now) => { if (!now) noteSize.value = { width: 0, height: 0 }; });

const note = computed(() => {
  const key = lit.value?.key;
  const chapter = snap.value?.chapter;
  if (!key || !chapter) return '';
  const copy = (t.value.notes as Record<string, StepCopy | undefined>)[chapter]?.[key];
  return copy ? withPlatformKeys(copy) : '';
});
watch([note, noteEl], () => {
  const el = noteEl.value;
  if (el) noteSize.value = { width: el.offsetWidth, height: el.offsetHeight };
}, { flush: 'post' });
/** 从页面上指的跟着指针；从词上指的贴着那样东西，挑一个不压住说明卡的边。 */
const noteAt = computed(() => {
  const now = lit.value;
  if (!now) return { x: 0, y: 0 };
  const { width: vw, height: vh } = viewport.value;
  const { width, height } = noteSize.value;
  const clampX = (x: number) => Math.min(Math.max(x, 10), vw - width - 10);
  if (now.from === 'page') {
    const below = pointer.value.y + 22;
    return { x: clampX(pointer.value.x + 14), y: below + height > vh - 10 ? pointer.value.y - height - 14 : below };
  }
  const x = clampX(now.box.x + now.box.w / 2 - width / 2);
  const cardBox: Hole = { x: cardAt.value.x, y: cardAt.value.y, w: cardSize.value.width, h: cardSize.value.height };
  const mid = Math.min(Math.max(now.box.y + now.box.h / 2 - height / 2, 8), vh - height - 8);
  const spots = [
    { x, y: now.box.y - height - 8 }, { x, y: now.box.y + now.box.h + 8 },
    { x: now.box.x + now.box.w + 8, y: mid }, { x: now.box.x - width - 8, y: mid }, { x, y: now.box.y + 8 },
  ].filter((at) => at.y >= 8 && at.y + height <= vh - 8 && at.x >= 8 && at.x + width <= vw - 8);
  return spots.find((at) => apart({ ...at, w: width, h: height }, cardBox)) ?? spots[0] ?? { x, y: 8 };
});

/** 洞外挡住点击：可以上手的步骤挡四块（洞里落到页面上），其余整屏挡。 */
const blockers = computed(() => {
  const h = hole.value;
  const { width: vw, height: vh } = viewport.value;
  if (!snap.value?.interactive || !box.value || !h || h.w < 2 || settling.value) return [{ left: 0, top: 0, width: vw, height: vh }];
  return [
    { left: 0, top: 0, width: vw, height: Math.max(0, h.y) },
    { left: 0, top: h.y + h.h, width: vw, height: Math.max(0, vh - h.y - h.h) },
    { left: 0, top: h.y, width: Math.max(0, h.x), height: h.h },
    { left: h.x + h.w, top: h.y, width: Math.max(0, vw - h.x - h.w), height: h.h },
  ];
});

/* ---------- 说明卡的位置 ---------- */
const GAP = 14;
const EDGE = 16;
/** 目标太大、只有旁边窄窄一条空着时，卡收窄一点站过去，不压住要上手的东西。 */
const CARD_WIDTH = 360;
const cardWidth = ref(CARD_WIDTH);
const fitWidth = (target: TargetBox | null) => {
  const { width: vw, height: vh } = viewport.value;
  const side = target ? Math.max(target.x, vw - target.x - target.width) - GAP - 8 : 0;
  const tall = target && target.y + target.height + GAP + 170 > vh - EDGE && target.y - GAP - 170 < EDGE;
  cardWidth.value = tall && side >= 256 && side < CARD_WIDTH + 8 ? Math.floor(side) : CARD_WIDTH;
};
const placeFor = (target: TargetBox | null) => {
  const { width: vw, height: vh } = viewport.value;
  const { width, height } = cardSize.value;
  if (!target) return { x: (vw - width) / 2, y: (vh - height) / 2 };
  const x = Math.min(Math.max(target.x + target.width / 2 - width / 2, EDGE), vw - width - EDGE);
  const below = target.y + target.height + GAP;
  const above = target.y - GAP - height;
  if (below + height <= vh - EDGE) return { x, y: below };
  if (above >= EDGE) return { x, y: above };
  // 上下放不下：先放到旁边（可以上手的那一块不该被卡挡住），竖直方向对着目标中间。
  const y = Math.min(Math.max(target.y + target.height / 2 - height / 2, EDGE), vh - height - EDGE);
  const side = width < CARD_WIDTH ? 8 : EDGE;
  if (target.x + target.width + GAP + width <= vw - side) return { x: target.x + target.width + GAP, y };
  if (target.x - GAP - width >= side) return { x: target.x - GAP - width, y };
  // 四周都放不下（目标几乎占满一屏）：贴在目标里面靠下，左中右和上沿里挑压住句子里那几样最少的一处。
  const low = Math.max(EDGE, Math.min(target.y + target.height - height - GAP, vh - height - EDGE));
  const high = Math.min(Math.max(target.y + GAP, EDGE), vh - height - EDGE);
  const parts = Object.keys(snap.value?.parts ?? {}).flatMap((key) => shownEls(key).slice(0, 12).map(partBox)).filter((b): b is Hole => b !== null);
  const covered = (at: { x: number; y: number }) => parts.reduce((sum, b) => sum
    + Math.max(0, Math.min(at.x + width, b.x + b.w) - Math.max(at.x, b.x)) * Math.max(0, Math.min(at.y + height, b.y + b.h) - Math.max(at.y, b.y)) / (b.w * b.h), 0);
  const spots = [low, high].flatMap((top) => [x, vw - width - EDGE, EDGE].map((left) => ({ x: left, y: top })));
  return spots.reduce((best, at) => (covered(at) < covered(best) - .02 ? at : best));
};
const cardAt = ref({ x: 0, y: 0 });
const cardShown = ref(false);
/** 卡停着时位置要小挪（滚动、窗口变化）：滑过去；换步时在藏着的时候直接摆好。 */
const gliding = ref(false);
let hovering = false;
let pendingPlace = false;
let hideTimer = 0;
let showTimer = 0;

const placeNow = (glide: boolean) => {
  const at = placeFor(box.value);
  if (Math.abs(at.x - cardAt.value.x) < 1 && Math.abs(at.y - cardAt.value.y) < 1) return;
  gliding.value = glide && !reduced();
  cardAt.value = at;
};

/* 换步：卡先淡出，字在藏好之后再换。 */
watch(() => current.value?.index, (index, before) => {
  dropLit();
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
  if (index === undefined) { cardShown.value = false; snap.value = null; return; }
  if (before === undefined || !cardShown.value) { snap.value = current.value; return; }
  cardShown.value = false;
  hideTimer = window.setTimeout(() => { snap.value = current.value; }, reduced() ? 0 : 180);
});

/* 量好了（不再 settling）：洞挪过去，卡在新位置淡入。 */
watch([settling, box], ([busy, target], [wasBusy]) => {
  if (!active.value) return;
  if (busy) return;
  // 第一次没有旧洞可挪：从目标外面一圈收进来。
  if (!hole.value && target && !reduced()) hole.value = { x: target.x - 24, y: target.y - 24, w: target.width + 48, h: target.height + 48 };
  tweenHole(holeOf(target));
  if (wasBusy || !cardShown.value) {
    window.clearTimeout(showTimer);
    showTimer = window.setTimeout(() => {
      if (settling.value || !active.value) return;
      snap.value = current.value;
      fitWidth(box.value);
      // 字和宽度都换好、量到新的高度再摆。
      void nextTick(() => {
        if (settling.value || !active.value) return;
        const el = card.value;
        if (el) cardSize.value = { width: el.offsetWidth, height: el.offsetHeight };
        placeNow(false);
        cardShown.value = true;
      });
    }, reduced() ? 0 : 200);
    return;
  }
  // 同一步里目标挪了（滚动、窗口变化）：指针在卡上就先别挪，移开再说。
  if (hovering) { pendingPlace = true; return; }
  placeNow(true);
});

const onCardEnter = () => { hovering = true; };
const onCardLeave = () => {
  hovering = false;
  if (pendingPlace) { pendingPlace = false; placeNow(true); }
};

/* 每换一步把焦点放回说明卡上的主按钮：键盘用户不用找。 */
watch(cardShown, (shown) => {
  if (!shown) return;
  readPressed();
  card.value?.querySelector<HTMLElement>('[data-primary]')?.focus({ preventScroll: true });
});

/* 引导开始 / 结束：整层淡入；第一次没有旧洞可挪，从目标稍大一圈收进来。 */
watch(active, (now, before) => {
  if (now && !before) {
    hole.value = null;
    cardShown.value = false;
    snap.value = current.value;
  }
  if (!now) {
    cancelAnimationFrame(tweenFrame);
    hole.value = null;
    dropLit();
  }
}, { immediate: true });

const onKey = (event: KeyboardEvent) => {
  if (!active.value) return;
  // Esc 不在这里：全局的动效打断、弹层都在更早的 window 捕获监听上，走 onMotionEscape 的 first 才排得到最前。
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    next();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    prev();
  } else if (event.key === 'Tab') {
    const buttons = [...(card.value?.querySelectorAll<HTMLElement>('button, [role="button"]') ?? [])];
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    const step = event.shiftKey ? -1 : 1;
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  }
};
const onResize = () => { viewport.value = { width: window.innerWidth, height: window.innerHeight }; };

let observer: ResizeObserver | null = null;
watch(card, (el) => {
  observer?.disconnect();
  if (!el) return;
  observer = new ResizeObserver(([entry]) => {
    const rect = entry!.target.getBoundingClientRect();
    cardSize.value = { width: rect.width, height: rect.height };
    if (cardShown.value && !hovering) placeNow(true);
  });
  observer.observe(el);
});

let releaseEscape: (() => void) | null = null;
onMounted(() => {
  releaseEscape = onMotionEscape(() => {
    if (!active.value) return false;
    skip();
    return true;
  }, { first: true });
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', onPointer, true);
  window.addEventListener('pointerup', readSoon, true);
  window.addEventListener('click', onPageClick, true);
  document.addEventListener('scroll', dropLit, { capture: true, passive: true });
});
onBeforeUnmount(() => {
  releaseEscape?.();
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('pointermove', onPointer, true);
  window.removeEventListener('pointerup', readSoon, true);
  window.removeEventListener('click', onPageClick, true);
  document.removeEventListener('scroll', dropLit, { capture: true });
  readTimers.forEach((id) => window.clearTimeout(id));
  observer?.disconnect();
  cancelAnimationFrame(tweenFrame);
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
});
</script>

<template>
  <div v-if="sandbox" class="tour-sample" :title="t.sampleHint" role="note">{{ t.sample }}</div>
  <Transition name="tour-fade">
    <div v-if="active" class="tour-layer">
      <svg class="tour-dim" :width="viewport.width" :height="viewport.height" aria-hidden="true">
        <path class="tour-shade" :d="dimPath" fill-rule="evenodd" />
        <Transition name="tour-part"><path v-if="lit" :key="`${snap?.index}.${lit.key}`" class="tour-part" :d="roundRect(lit.box)" /></Transition>
        <path v-if="ringPath" class="tour-ring" :class="{ live: snap?.interactive }" :d="ringPath" />
      </svg>
      <div v-for="(b, i) in blockers" :key="i" class="tour-block" :style="{ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` }"></div>
      <div class="tour-card-pos" :class="{ gliding }" :style="{ transform: `translate(${cardAt.x}px, ${cardAt.y}px)` }">
        <section
          v-if="snap"
          ref="card"
          class="tour-card"
          :style="{ '--card': `${cardWidth}px` }"
          :class="{ shown: cardShown, slim: cardWidth < CARD_WIDTH }"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-card-title"
          aria-describedby="tour-card-text"
          @pointerenter="onCardEnter"
          @pointerleave="onCardLeave"
        >
          <header class="tour-head">
            <p id="tour-card-title" class="tour-title">{{ title }}</p>
            <span v-if="!single" class="tour-progress">{{ t.progress(snap.index + 1, snap.total) }}</span>
          </header>
          <p id="tour-card-text" class="tour-text"><template v-for="(word, i) in words" :key="i"><span
            v-if="word.key" role="button" :tabindex="absent.has(word.key) ? -1 : 0" :class="['tour-word', { 'is-press': word.press, 'is-on': word.press && pressed[word.key], 'is-lit': lit?.key === word.key, 'is-short': word.press || word.text.length <= 12, 'is-absent': absent.has(word.key) }]"
            :aria-pressed="word.press ? pressed[word.key] === true : undefined"
            @pointerenter="lightWord(word.key)" @pointerleave="lightOff('word')" @focus="lightWord(word.key)" @blur="lightOff('word')"
            @click="press(word)" @keydown.enter.prevent="press(word)" @keydown.space.prevent="press(word)"><i v-if="word.press" aria-hidden="true"></i>{{ word.text }}</span><template v-else>{{ word.text }}</template></template></p>
          <footer class="tour-actions">
            <template v-if="single">
              <button type="button" class="button primary" data-primary :disabled="!cardShown" @click="next">{{ t.gotIt }}</button>
            </template>
            <template v-else>
              <button type="button" class="tour-skip" @click="skip">{{ t.skip }}</button>
              <span class="tour-spacer"></span>
              <button v-if="!snap.first" type="button" class="button secondary" :disabled="!cardShown" @click="prev">{{ t.prev }}</button>
              <button type="button" class="button primary" data-primary :disabled="!cardShown" @click="next">{{ snap.last ? t.done : t.next }}</button>
            </template>
          </footer>
        </section>
      </div>
      <Transition name="tour-note"><p v-if="note" ref="noteEl" class="tour-note" role="status" :style="{ left: `${noteAt.x}px`, top: `${noteAt.y}px` }">{{ note }}</p></Transition>
    </div>
  </Transition>
</template>

<style scoped>
.tour-layer { position: fixed; inset: 0; z-index: 9000; pointer-events: none; }
.tour-dim { position: fixed; inset: 0; overflow: visible; pointer-events: none; }
.tour-shade { fill: rgb(0 0 0 / .46); }
.tour-ring { fill: none; stroke: color-mix(in srgb, var(--accent) 70%, transparent); stroke-width: 2; }
/* 可以上手的那一圈亮一点、粗一点：一眼看得出「这里能动」。 */
.tour-ring.live { stroke: var(--accent); stroke-width: 2.5; filter: drop-shadow(0 0 10px color-mix(in srgb, var(--accent) 45%, transparent)); }
.tour-block { position: fixed; pointer-events: auto; }
.tour-card-pos { position: fixed; top: 0; left: 0; pointer-events: none; }
.tour-card-pos.gliding { transition: transform 360ms cubic-bezier(.45, 0, .2, 1); }
.tour-card {
  width: min(var(--card), calc(100vw - 32px));
  padding: 16px 18px 14px;
  border: 1px solid var(--mat-glass-line);
  border-radius: var(--radius-md);
  background: var(--mat-glass-strong);
  box-shadow: var(--mat-glass-shadow);
  backdrop-filter: blur(18px) saturate(1.2);
  color: var(--ink);
  opacity: 0;
  transform: translateY(8px) scale(.97);
  pointer-events: none;
  /* 渐出：快一点、往下沉一点；渐入：缓入缓出、稍晚一拍（洞先挪到位）。 */
  transition: opacity 180ms cubic-bezier(.4, 0, 1, 1), transform 180ms cubic-bezier(.4, 0, 1, 1);
}
.tour-card.shown {
  opacity: 1;
  transform: none;
  pointer-events: auto;
  transition: opacity 340ms cubic-bezier(.2, .7, .2, 1), transform 420ms cubic-bezier(.2, .8, .2, 1);
}
.tour-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; }
.tour-title { margin: 0; color: var(--accent); font-size: var(--fs-xs); font-weight: 700; letter-spacing: .04em; }
.tour-progress { margin-left: auto; color: var(--subtle); font-family: var(--font-num); font-size: var(--fs-2xs); }
.tour-text { margin: 0 0 14px; font-size: var(--fs-md); line-height: 1.8; }
/* 活的词：指得到的垫一块浅底；点得动的前面带一颗小开关。 */
.tour-word { margin: 0 2px; padding: 1px 6px 2px; border: 0; border-radius: 7px; background: color-mix(in srgb, var(--ink) 11%, transparent); color: inherit; font: inherit; font-weight: 650; cursor: help; -webkit-box-decoration-break: clone; box-decoration-break: clone; transition: background-color 160ms ease, color 160ms ease; }
.tour-word.is-short { white-space: nowrap; }
.tour-word.is-press { cursor: pointer; }
.tour-word.is-absent { margin: 0; padding: 0; background: none; box-shadow: none; font-weight: inherit; cursor: text; pointer-events: none; }
.tour-word i { position: relative; display: inline-block; width: 20px; height: 12px; margin-right: 6px; border-radius: 6px; background: color-mix(in srgb, var(--ink) 28%, transparent); vertical-align: -1px; transition: background-color 220ms ease; }
.tour-word i::after { content: ''; position: absolute; top: 2px; left: 2px; width: 8px; height: 8px; border-radius: 50%; background: var(--mat-card-solid); transition: transform 260ms cubic-bezier(.3, 1.3, .5, 1); }
.tour-word.is-on i { background: var(--accent); }
.tour-word.is-on i::after { transform: translateX(8px); }
.tour-word.is-lit { background: color-mix(in srgb, var(--accent) 30%, transparent); }
.tour-word:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.tour-part { fill: color-mix(in srgb, var(--accent) 9%, transparent); stroke: var(--accent); stroke-width: 1.75; stroke-dasharray: 5 4; }
.tour-part-enter-active, .tour-part-leave-active { transition: opacity 170ms ease; }
.tour-part-enter-from, .tour-part-leave-to { opacity: 0; }
.tour-note { position: fixed; z-index: 1; width: max-content; max-width: min(260px, calc(100vw - 20px)); margin: 0; padding: 7px 11px; border: 1px solid var(--mat-glass-line); border-radius: 10px; background: var(--mat-card-solid); box-shadow: var(--mat-glass-shadow); color: var(--ink); font-size: var(--fs-xs); line-height: 1.5; pointer-events: none; }
.tour-note-enter-active { transition: opacity 180ms ease, transform 220ms cubic-bezier(.2, .8, .2, 1); }
.tour-note-leave-active { transition: opacity 120ms ease; }
.tour-note-enter-from { opacity: 0; transform: translateY(5px); }
.tour-note-leave-to { opacity: 0; }
.tour-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.tour-spacer { flex: 1; }
.tour-actions .button { flex: none; }
.tour-skip { min-width: 0; text-align: start; }
.tour-card.slim { padding-inline: 14px; }
.tour-card.slim .tour-actions { gap: 6px; }
.tour-card.slim .button { padding-inline: 11px; }
.tour-skip { padding: 6px 4px; border: 0; background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); cursor: pointer; }
.tour-skip:hover { color: var(--ink); }
.tour-skip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
.tour-sample {
  /* 压在引导层下面：说明卡贴到左下角时字不会被它挡住（引导期间它被压暗，但仍看得见）。 */
  position: fixed; left: 16px; bottom: 16px; z-index: 8999;
  padding: 5px 12px; border: 1px solid var(--mat-glass-line); border-radius: 999px;
  background: var(--mat-card-solid); box-shadow: var(--mat-glass-shadow);
  color: var(--accent); font-size: var(--fs-xs); font-weight: 700; letter-spacing: .06em;
  pointer-events: none;
}
.tour-fade-enter-active { transition: opacity 360ms cubic-bezier(.2, .7, .2, 1); }
.tour-fade-leave-active { transition: opacity 260ms ease; }
.tour-fade-enter-from, .tour-fade-leave-to { opacity: 0; }
@media (max-width: 760px) { .tour-sample { bottom: 86px; } }
@media (prefers-reduced-motion: reduce) {
  .tour-card, .tour-card.shown, .tour-card-pos.gliding { transition: none; }
  .tour-fade-enter-active, .tour-fade-leave-active, .tour-part-enter-active, .tour-part-leave-active, .tour-note-enter-active, .tour-note-leave-active { transition: none; }
}
</style>

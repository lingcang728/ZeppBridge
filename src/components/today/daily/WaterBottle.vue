<script setup lang="ts">
/**
 * 水瓶：喝到目标正好到虚线，再喝往瓶颈里漫。加一杯是一道水从瓶口上方那只杯子里流下来，砸出波纹、水花和气泡；
 * 按住瓶子左右拖，水自己找平、荡来荡去。虚线旁边那个数是目标，由外面放进 `mark` 插槽。
 *
 * 目标调低，是瓶子变小，不是水变多。水画在一张小画布上、按瓶子的轮廓裁，怎么晃都不会画到瓶子外面；
 * 瓶子的轮廓是矢量，盖在水上面。水面静下来以后只剩一点微波，一秒画二十来次。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useTween } from '../../../composables/useTween';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { paced } from '../../../lib/motion/timing';
import { createWater } from './water';

/** `share`：喝到目标的几成，可以超过 1。 */
const props = defineProps<{ share: number; goalMl: number; label: string }>();

const BODY = 'M40 13V52C40 68 4 71 4 104V191Q4 220 33 220H95Q124 220 124 191V104C124 71 88 68 88 52V13Z';
const BOTTOM = 220;
const GOAL = 92;
const TOP = 46;
/** 画布比瓶子四周大一圈：倒水的那道水从瓶口上面落下来。 */
const PAD = { x: 30, top: 74, bottom: 6 };
const VIEW = { w: 128 + PAD.x * 2, h: 226 + PAD.top + PAD.bottom };
const POUR_MS = paced(760);

const level = useTween(() => [props.share], POUR_MS);
/** 目标越小瓶子越小；五升以上都是占满这一格高的那只瓶子。 */
const size = computed(() => 1.12 * Math.min(1.04, Math.max(0.52, (props.goalMl / 5000) ** 0.26)));

const canvas = ref<HTMLCanvasElement | null>(null);
const body = ref<HTMLElement | null>(null);
/** 杯口停在哪：瓶口右上方这一点，水从这里流出来。 */
const LIP = { x: 80, y: -16 };
const lip = ref<HTMLElement | null>(null);

const water = createWater();
let outline: Path2D | null = null;
/** 一道水能画到的地方：瓶子里面，加上瓶口以上。 */
let open: Path2D | null = null;
let paint: CanvasRenderingContext2D | null = null;
let tones = { deep: '', light: '', line: '', clear: '' };
const readTones = () => {
  const el = canvas.value;
  if (!el) return;
  const probe = document.createElement('i');
  el.parentElement!.append(probe);
  const read = (color: string) => { probe.style.color = color; return getComputedStyle(probe).color; };
  tones = { deep: read('color-mix(in srgb, var(--tone) 82%, var(--mat-card-solid))'), light: read('color-mix(in srgb, var(--tone) 46%, var(--mat-card-solid))'), line: read('color-mix(in srgb, var(--tone) 55%, #fff)'), clear: read('rgb(from color-mix(in srgb, var(--tone) 55%, #fff) r g b / 0)') };
  probe.remove();
};

/* 瓶子跟着手歪。水不跟：它只认哪边是下。 */
let lean = 0;
let leanSpeed = 0;
let hand = 0;
/** 一道水：什么时候开始倒、倒到什么时候、有多粗；停了以后还滴几滴。 */
interface Pour { from: number; until: number; wide: number; dripped: number }
const pours: Pour[] = [];
const pouring = ref(false);
/** 出了杯口往左下抛，越落越快。单位是瓶子自己的点和秒。 */
const PUSH = { x: -78, y: 40 };
const PULL = 3600;
const DRIPS = [{ after: 70, r: 2.5 }, { after: 170, r: 1.9 }, { after: 300, r: 1.4 }];
const flow = (age: number) => ({ x: LIP.x + PUSH.x * age, y: LIP.y + PUSH.y * age + (PULL * age * age) / 2, vx: PUSH.x, vy: PUSH.y + PULL * age });
/** 从杯口落到这么深要几秒。 */
const fallTo = (depth: number) => (-PUSH.y + Math.sqrt(PUSH.y ** 2 + 2 * PULL * (depth - LIP.y))) / PULL;
const surfaceNow = () => Math.max(TOP, BOTTOM - level.value[0]! * (BOTTOM - GOAL));

/** `delay` 毫秒后开始倒，倒 `ms` 毫秒。返回头一滴砸到水面还要多久。 */
const pour = (delay: number, ms: number, wide: number): number => {
  if (still) return 0;
  const from = performance.now() + delay;
  pours.push({ from, until: from + ms, wide, dripped: 0 });
  pouring.value = true;
  return delay + fallTo(surfaceNow()) * 1000;
};
defineExpose({ lip, pour });

/** 一道水的轮廓：头是圆的，越往下越快、越细，收尾时从上面断开、慢慢收尖。 */
const stream = (c: CanvasRenderingContext2D, now: number, one: Pour, fall: number, surface: number) => {
  const head = Math.min(fall, (now - one.from) / 1000), tail = Math.max(0, (now - one.until) / 1000);
  if (head > tail) {
    const left: [number, number][] = [], right: [number, number][] = [], glint: [number, number][] = [];
    for (let i = 0; i <= 26; i += 1) {
      const age = tail + ((head - tail) * i) / 26, born = now - age * 1000;
      const at = flow(age), speed = Math.hypot(at.vx, at.vy);
      const round = Math.sqrt(Math.min(1, Math.max(0, born - one.from) / 34)) * Math.sqrt(Math.min(1, Math.max(0, one.until - born) / 210)) * Math.sqrt(Math.min(1, (age + 0.006) / 0.03));
      const ripple = 1 + 0.1 * Math.sin(born * 0.021) + 0.07 * Math.sin(born * 0.047);
      const half = one.wide * Math.max(0.27, Math.sqrt(88 / speed)) * round * ripple;
      const [nx, ny] = [at.vy / speed, -at.vx / speed];
      left.push([at.x - nx * half, at.y - ny * half]);
      right.push([at.x + nx * half, at.y + ny * half]);
      glint.push([at.x - nx * half * 0.4, at.y - ny * half * 0.4]);
    }
    c.beginPath();
    for (const [x, y] of [...left, ...right.reverse()]) c.lineTo(x, y);
    c.closePath();
    const shade = c.createLinearGradient(0, LIP.y, 0, surface);
    shade.addColorStop(0, tones.line);
    shade.addColorStop(0.45, tones.light);
    shade.addColorStop(1, tones.light);
    c.globalAlpha = 0.92;
    c.fillStyle = shade;
    c.fill();
    c.globalAlpha = 0.4;
    c.strokeStyle = tones.deep;
    c.lineWidth = 0.8;
    c.stroke();
    c.beginPath();
    for (const [x, y] of glint.slice(2, -3)) c.lineTo(x, y);
    c.globalAlpha = 0.5;
    c.strokeStyle = '#fff';
    c.lineCap = 'round';
    c.stroke();
  }
  c.globalAlpha = 1;
  c.fillStyle = tones.light;
  for (const { after, r } of DRIPS) {
    const age = (now - one.until - after) / 1000;
    if (age < 0 || age > fall) continue;
    const at = flow(age);
    c.beginPath();
    c.ellipse(at.x, at.y, r * 0.9, r * (1 + Math.min(0.9, at.vy / 1100)), Math.atan2(-at.vx, at.vy), 0, Math.PI * 2);
    c.fill();
  }
};

/** 水砸进去的那团浅色，倒完慢慢散。 */
let plume = 0;
let plumeX = 60;
const draw = (now: number) => {
  const c = paint, el = canvas.value;
  if (!c || !el || !outline || !open) return;
  const surface = surfaceNow(), fall = fallTo(surface);
  const scale = el.width / VIEW.w;
  c.setTransform(scale, 0, 0, scale, PAD.x * scale, PAD.top * scale);
  c.clearRect(-PAD.x, -PAD.top, VIEW.w, VIEW.h);
  const wet = level.value[0]! > 0.001;
  c.save();
  c.clip(outline);
  if (wet) {
    const back = new Path2D();
    water.trace(back, surface - 3, 2.4, 1.6);
    back.lineTo(134, 260); back.lineTo(-6, 260); back.closePath();
    c.fillStyle = tones.light;
    c.fill(back);
  }
  c.restore();
  c.save();
  c.clip(open);
  for (const one of pours) stream(c, now, one, fall, surface);
  c.restore();
  if (!wet) return;
  c.save();
  c.clip(outline);
  const front = new Path2D(), line = new Path2D();
  water.trace(front, surface, 0, 1.3);
  water.trace(line, surface, 0, 1.3);
  front.lineTo(134, 260); front.lineTo(-6, 260); front.closePath();
  const shade = c.createLinearGradient(0, surface - 10, 0, BOTTOM);
  shade.addColorStop(0, tones.light);
  shade.addColorStop(0.16, tones.deep);
  shade.addColorStop(1, tones.deep);
  c.globalAlpha = 0.94;
  c.fillStyle = shade;
  c.fill(front);
  if (plume > 0.02) {
    c.save();
    c.clip(front);
    c.translate(plumeX, surface);
    c.scale(1, 2.1);
    const glow = c.createRadialGradient(0, 4, 0, 0, 4, 17);
    glow.addColorStop(0, tones.line);
    glow.addColorStop(1, tones.clear);
    c.globalAlpha = 0.55 * plume;
    c.fillStyle = glow;
    c.fillRect(-20, -14, 40, 40);
    c.restore();
  }
  c.globalAlpha = 0.75;
  c.strokeStyle = tones.line;
  c.lineWidth = 1.8;
  c.stroke(line);
  c.globalAlpha = 0.5;
  c.fillStyle = tones.line;
  for (const bubble of water.bubbles) { c.beginPath(); c.arc(water.sway(bubble), bubble.y, bubble.r, 0, Math.PI * 2); c.fill(); }
  c.globalAlpha = 0.9;
  c.fillStyle = tones.light;
  for (const drop of water.drops) { c.beginPath(); c.arc(drop.x, drop.y, drop.r, 0, Math.PI * 2); c.fill(); }
  c.restore();
};

let raf = 0;
let before = 0;
let drawn = 0;
const still = lessMotion();
const tick = (now: number) => {
  raf = requestAnimationFrame(tick);
  const dt = Math.min(0.05, before ? (now - before) / 1000 : 1 / 60);
  // 静着的时候慢一点画：眼睛看不出差别，风扇不转。
  const quiet = !pours.length && plume < 0.02 && !hand && Math.abs(lean) < 0.05 && Math.abs(leanSpeed) < 0.05 && water.calm();
  if (quiet && now - drawn < 40) return;
  before = drawn = now;
  leanSpeed = (leanSpeed + (hand - lean) * 90 * dt) * Math.exp(-11 * dt);
  lean += leanSpeed * dt;
  if (body.value) body.value.style.rotate = `${lean.toFixed(2)}deg`;
  const surface = surfaceNow(), fall = fallTo(surface) * 1000;
  const x = flow(fall / 1000).x;
  const hit = pours.find((one) => now >= one.from + fall && now < one.until + fall);
  if (hit) plumeX = x;
  plume += ((hit ? 1 : 0) - plume) * (1 - Math.exp(-dt * (hit ? 14 : 5)));
  for (const one of pours) {
    const next = DRIPS[one.dripped];
    if (next && now >= one.until + next.after + fall) { one.dripped += 1; water.poke(x, 30 * next.r); }
  }
  for (let i = pours.length - 1; i >= 0; i -= 1) if (pours[i]!.dripped === DRIPS.length) pours.splice(i, 1);
  if (pouring.value && !pours.length) pouring.value = false;
  water.step(dt, (lean * Math.PI) / 180 * 1.25, hit ? { x, force: hit.wide / 7 } : null, surface, BOTTOM);
  draw(now);
};
const themed = new MutationObserver(() => { readTones(); if (still) draw(0); });
onMounted(() => {
  const el = canvas.value!;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  el.width = Math.round(VIEW.w * ratio);
  el.height = Math.round(VIEW.h * ratio);
  paint = el.getContext('2d');
  outline = new Path2D(BODY);
  open = new Path2D(BODY);
  open.rect(-PAD.x, -PAD.top, VIEW.w, PAD.top + 14);
  readTones();
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (still) draw(0); else raf = requestAnimationFrame(tick);
});
watch(level, () => { if (still) draw(0); });
onBeforeUnmount(() => { cancelAnimationFrame(raf); themed.disconnect(); });

let grabbed: number | null = null;
const held = ref(false);
const onDown = (event: PointerEvent) => { if (event.button !== 0 || still) return; grabbed = event.clientX; held.value = true; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); };
const onMove = (event: PointerEvent) => { if (grabbed !== null) hand = Math.min(26, Math.max(-26, (event.clientX - grabbed) / 3.2)); };
const onUp = () => { grabbed = null; hand = 0; held.value = false; };
</script>

<template>
  <div class="bottle" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <div class="sized" role="img" :aria-label="label" :style="{ transform: `scale(${size.toFixed(4)})` }">
      <div ref="body" class="tilt">
        <svg viewBox="0 0 128 226" aria-hidden="true"><path :d="BODY" class="back" /></svg>
        <canvas ref="canvas" aria-hidden="true" />
        <svg viewBox="0 0 128 226" aria-hidden="true">
          <path d="M6 92H122" class="goal" />
          <path d="M14 112Q15 92 30 80M14 126V178" class="shine" />
          <path :d="BODY" class="edge" />
          <rect x="34" y="5" width="60" height="11" rx="5.5" :class="['cap', { off: pouring }]" />
        </svg>
        <i ref="lip" class="lip" :style="{ left: `${LIP.x}px`, top: `${LIP.y}px` }" />
      </div>
    </div>
    <span :class="['mark', { held }]" :style="{ transform: `translate(${(64 * size - 80).toFixed(1)}px, calc(${(-134 * size).toFixed(1)}px + 50%))` }"><slot name="mark" /></span>
  </div>
</template>

<style scoped>
.bottle { position: relative; align-self: end; width: 160px; height: 264px; cursor: grab; touch-action: pan-y; user-select: none; }
.bottle:active { cursor: grabbing; }
/* 目标变了瓶子跟着变大变小：底下不动，从瓶底往上长。 */
.sized { position: absolute; inset: auto 16px 0; height: 226px; transform-origin: 50% 100%; transition: transform 620ms var(--ease-out); }
.tilt { position: absolute; inset: 0; transform-origin: 50% 82%; }
.tilt > svg { position: absolute; inset: 0; width: 128px; height: 226px; overflow: visible; }
canvas { position: absolute; top: -74px; left: -30px; width: 188px; height: 306px; pointer-events: none; }
.back { fill: color-mix(in srgb, var(--tone) 9%, var(--mat-card-solid)); }
.edge, .cap { fill: none; stroke: color-mix(in srgb, var(--ink) 20%, var(--mat-card-solid)); stroke-width: 3; }
/* 倒水的时候盖子绕着左边那头掀开，倒完扣回来。 */
.cap { fill: var(--mat-card-solid); transform-box: fill-box; transform-origin: 0 100%; transition: transform 320ms var(--ease-out); }
.cap.off { transform: translate(-1px, -3px) rotate(-112deg); }
.goal { fill: none; stroke: var(--ink); stroke-width: 1.6; stroke-dasharray: 1 6; stroke-linecap: round; opacity: .55; }
.shine { fill: none; stroke: #fff; stroke-width: 5; stroke-linecap: round; opacity: .4; }
.lip { position: absolute; width: 0; height: 0; }
.mark { position: absolute; bottom: 0; left: calc(100% + 6px); white-space: nowrap; transition: transform 620ms var(--ease-out), opacity 200ms ease; }
.mark.held { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .sized, .mark, .cap { transition: none; } }
</style>

<script setup lang="ts">
/* 回顾里一张牌的正面。字号都跟着牌的宽度走（cqi）；大数字、地图、徽章都是像素画（lib/recap/pixel.ts）。
   内容一开始就全在，第一次翻开时像素从淡到亮点一遍。 */
import { computed, provide, ref } from 'vue';
import BuildText from '../BuildText.vue';
import PixelCanvas from './PixelCanvas.vue';
import SlotValue from './SlotValue.vue';
import type { RecapText } from './recap.i18n';
import type { RecapCardId, RecapView } from '../../lib/recap/view';
import type { BitmapName } from '../../lib/recap/bitmaps';
import { planTour } from '../../lib/recap/mapCamera';
import { summitTimes, climbed, peakLeft, PEAKS } from '../../lib/recap/climb';
import { bubbleSpot, drawFeat, roadMarks, trenchMarks, type Mark } from '../../lib/recap/featArt';
import type { FeatId } from '../../lib/recap/feats';
import { inkOf, lookOf } from '../../lib/recap/palette';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import { CALENDAR, drawBadge, drawBitmap, drawBurst, drawCalendar, drawVeil, drawFigure, drawMap, figureColumns, figureFits, FIGURE_ROWS } from '../../lib/recap/pixel';

const props = defineProps<{ id: Exclude<RecapCardId, 'poster'>; view: RecapView; t: RecapText; play: boolean; /** 已经翻到别的牌去了：没点完的像素直接点完。 */ passed?: boolean }>();
provide('pixelPassed', computed(() => props.passed));
type Draw = InstanceType<typeof PixelCanvas>['$props']['draw'];

const look = computed(() => lookOf(props.id, props.view.part?.key));
/** 第一次翻开前先藏着；翻开后带 `.step` 的按 `--d` 依次出现，数字转完再出日期和小结。 */
const waiting = computed(() => !props.play && !lessMotion());
const moving = computed(() => props.play && !lessMotion());
const after = (ms: number) => ({ '--d': `${paced(ms)}ms` });
/* 数字滚动只留给前两张有数字的牌：同一招连用四张会腻，也越等越烦。
   「年度之最」一行行揭开盖着的方块，「日常健康」图案先动、数字跟着浮上来，都在两秒内放完。 */
const veilAt = (index: number) => 380 + index * 270;
const bodyAt = (index: number) => 200 + index * 380;
/** 最长连续那一条灯亮稳了，句子弹出来；停半拍，皇冠再突然跳到数字头上。 */
const STREAK_AT = 2650;
const CROWN_AT = STREAK_AT + 620;
const GLYPHS = 'ZEPPBRIDGE';
const ICON = '/zeppbridge-icon.png';
const figure = (value: string, color: string): Draw => (ctx, width, height, lit) => {
  const cell = Math.min(width / figureColumns(value), height / FIGURE_ROWS);
  drawFigure(ctx, value, 0, 0, cell, { color, ink: GLYPHS, lit, base: 0.62 });
};
const picture = (name: BitmapName, across = false): Draw => (ctx, width, _height, lit) => drawBitmap(ctx, name, 0, 0, width / 13, inkOf(look.value), lit, across);
const GOLD = { '#': '#e2981f', o: '#d8452f', '+': '#ffe08a' };
const crown: Draw = (ctx, width, _height, lit) => drawBitmap(ctx, 'crown', 0, 0, width / 13, GOLD, lit);
const burst: Draw = (ctx, width, height, lit) => drawBurst(ctx, width, height, ['#e2981f', '#d8452f', '#4db87e', '#f29b45'], lit);
const veil: Draw = (ctx, width, height, lit) => drawVeil(ctx, width, height, look.value.accent, lit);

/** 牌面最大的那个数：点阵放得下就用点阵，放不下（别的数字写法）就用普通字。 */
const lead = computed(() => {
  if (props.id === 'places') return { value: props.view.places.count.big, unit: props.view.places.count.small };
  if (props.id === 'numbers') { const first = props.view.totals[0]; return first ? { value: first.value, unit: props.t.workoutUnit } : null; }
  return feat.value;
});
const leadDraw = computed(() => (lead.value && figureFits(lead.value.value) ? figure(lead.value.value, look.value.accent) : null));
const leadRatio = computed(() => (lead.value ? figureColumns(lead.value.value) / FIGURE_ROWS : 1));
/* 练得最多的几项和爬升：大数字直接在那儿，只有画里那条线在走；线停下，两句话接着出来。 */
const SCENE_AT = 250;
const SCENE_MS = 1700;
const feat = computed(() => props.view.feats[props.id as FeatId] ?? null);
const scene = computed<Draw>(() => (ctx, width, height, lit) => {
  if (feat.value) drawFeat(ctx, props.id as FeatId, { look: look.value, amount: feat.value.amount, china: props.view.china }, width, height, lit);
});
const marks = computed(() => {
  const amount = feat.value?.amount ?? 0;
  const text = props.t.feat;
  const named = (list: Mark[], names: Record<string, string>) => list.map((mark) => ({ ...mark, name: names[mark.key] ?? '' }));
  switch (props.id) {
    case 'climb': {
      const times = summitTimes(amount);
      return named(PEAKS.map((peak) => ({ key: peak.key, left: peakLeft(peak.key), top: 1, at: times[climbed(amount).done.indexOf(peak)] ?? 2 })), text.peak);
    }
    case 'run': return named(roadMarks(amount, props.view.china), text.stop);
    case 'swim': return named(trenchMarks(amount), text.ocean);
    default: return [];
  }
});
/** 潜水员停下来还在喘气：气泡一直往海面冒，翻到别的牌就停。 */
const bubbles = computed(() => {
  if (props.id !== 'swim' || !feat.value || !props.play || props.passed) return null;
  const { left, top, rise } = bubbleSpot(feat.value.amount);
  return rise > 0 ? { left: `${left * 100}%`, top: `${top * 100}%`, '--rise': rise, ...after(SCENE_AT + SCENE_MS) } : null;
});
const cover = computed<Draw>(() => {
  const year = String(props.view.year);
  return (ctx, width, _height, lit) => {
    const cell = width / 11;
    drawFigure(ctx, year.slice(0, 2), 0, 0, cell, { color: look.value.ink, ink: GLYPHS, lit, fine: 3 });
    drawFigure(ctx, year.slice(2), 0, cell * 8, cell, { color: look.value.accent, ink: GLYPHS, lit, fine: 3 });
  };
});
const MAP_ASPECT = 2;
const tour = computed(() => planTour(props.view.places.cells, MAP_ASPECT));
const map = computed<Draw>(() => (ctx, width, height, lit) => {
  const { camera, home, settled } = tour.value;
  drawMap(ctx, props.view.places.cells, 0, 0, width, { land: 'rgba(238, 247, 245, .3)', spot: look.value.accent }, { height, camera: camera(lit), lit: tour.value.lit(lit), home, framed: settled(lit) });
});
/** 地图推近时下面几行先空着位置，停稳了再依次出现：眼睛才会跟着地图走，也看得出它在推近。 */
const mapDone = ref(false);
const badge = computed<Draw>(() => (ctx, width, _height, lit) => { const part = props.view.part; if (part) drawBadge(ctx, part.key, part.trait, 0, 0, width, lit); });
const BODY_ART: Record<string, BitmapName> = { sleep: 'moon', rhr: 'heart', steps: 'shoe' };
const body = computed(() => props.view.body.filter((stat) => stat.key in BODY_ART).map((stat) => ({ ...stat, draw: picture(BODY_ART[stat.key]!, stat.key === 'steps') })));
const FONT = "'MiSans', 'Microsoft YaHei', 'Segoe UI', sans-serif";
const calendar = computed<Draw>(() => (ctx, width, height, lit) => drawCalendar(ctx, props.view.cells, props.view.months, width, height, { ink: look.value.ink, font: FONT, lit, streak: props.view.streak }));
/** 爬升有自己的牌时，足迹这张不重复。 */
const ledger = computed(() => props.view.travelled.filter((stat) => stat.key !== 'ascent' || !props.view.feats.climb));
/** 各个钟点运动过几次：最常运动的那两小时亮着。 */
const hours = computed(() => {
  const part = props.view.part;
  if (!part) return [];
  const most = Math.max(1, ...part.day.hours.map((one) => one.count));
  return part.day.hours.map(({ hour, count, on }) => ({ hour, on, blocks: count ? Math.max(1, Math.round(Math.sqrt(count / most) * 9)) : 0 }));
});
</script>

<template>
  <div :class="['face', `face-${id}`, { waiting, moving }]">
    <template v-if="id === 'cover'">
      <img class="brand" :src="ICON" alt="ZeppBridge" draggable="false">
      <div class="cover-year"><PixelCanvas :draw="cover" :play="play" :ms="1300" /></div>
      <h2 class="foot step" :style="after(900)">{{ t.name }}</h2>
    </template>

    <template v-else-if="id === 'places' || id === 'numbers'">
      <h2 class="eyebrow">{{ id === 'places' ? t.places : t.numbers }}</h2>
      <p v-if="lead" class="lead">
        <span v-if="leadDraw" class="lead-figure" :style="{ '--ratio': leadRatio }" role="img" :aria-label="lead.value"><PixelCanvas :draw="leadDraw" :play="play" /></span>
        <b v-else>{{ lead.value }}</b><span class="step" :style="after(700)">{{ lead.unit }}</span>
      </p>
      <template v-if="id === 'places'">
        <div class="map" :style="{ aspectRatio: MAP_ASPECT }"><PixelCanvas :draw="map" :play="play" :ms="tour.ms" @done="mapDone = true" /></div>
        <dl :class="['ledger', { waiting: !mapDone }]">
          <div v-for="(stat, index) in ledger" :key="stat.key" :style="{ '--i': index }"><dt>{{ stat.label }}</dt><dd><SlotValue :value="stat.value" :play="mapDone" :delay="index * 130" :ms="700 + index * 260" /><small>{{ stat.unit }}</small></dd></div>
        </dl>
      </template>
      <template v-else>
        <ul class="trio">
          <li v-for="(stat, index) in view.totals.slice(1)" :key="stat.key" class="step" :style="after(500)"><b><SlotValue :value="stat.value" :play="play" :delay="500" :ms="900 + index * 380" /><small v-if="stat.unit">{{ stat.unit }}</small></b><span>{{ stat.label }}</span></li>
        </ul>
        <div class="calendar" :style="{ '--calendar': CALENDAR.width / CALENDAR.height }"><PixelCanvas :draw="calendar" :play="play" :delay="400" :ms="2650" /></div>
        <ul class="legend">
          <li v-for="(item, index) in view.legend" :key="item.sport" class="step" :style="after(900 + index * 110)"><i :style="{ background: item.color }" />{{ item.label }}<b>{{ item.count }}</b></li>
        </ul>
        <p v-if="view.streak" :class="['streak', { crowned: view.streak.crowned, long: view.streak.before.length + view.streak.after.length > 32 }]" :style="after(STREAK_AT)">
          <span class="streak-copy">{{ view.streak.before }}<b>{{ view.streak.days }}<template v-if="view.streak.crowned"><span class="burst"><PixelCanvas :draw="burst" :play="play" :delay="CROWN_AT + 90" :ms="800" /></span><span class="crown" :style="after(CROWN_AT)"><PixelCanvas :draw="crown" /></span></template></b>{{ view.streak.after }}</span>
        </p>
      </template>
    </template>

    <template v-else-if="feat">
      <h2 class="eyebrow">{{ feat.title }}</h2>
      <p class="lead">
        <span v-if="leadDraw" class="lead-figure" :style="{ '--ratio': leadRatio }" role="img" :aria-label="feat.value"><PixelCanvas :draw="leadDraw" /></span>
        <b v-else>{{ feat.value }}</b><span>{{ feat.unit }}</span>
      </p>
      <div :class="['scene', `scene-${id}`]">
        <PixelCanvas :draw="scene" :play="play" :delay="SCENE_AT" :ms="SCENE_MS" />
        <span v-for="mark in marks" :key="mark.key" :class="['mark', { on: mark.at <= 1 }]" :style="{ left: `${mark.left * 100}%`, top: `${mark.top * 100}%`, ...after(SCENE_AT + Math.min(1, mark.at) * SCENE_MS) }">{{ mark.name }}</span>
        <template v-if="bubbles"><i v-for="n in 3" :key="n" class="bubble" :style="{ ...bubbles, '--n': n - 1 }" /></template>
      </div>
      <div class="saying">
        <p v-if="feat.line" class="step" :style="after(SCENE_AT + SCENE_MS)">{{ feat.line }}</p>
        <p v-if="feat.rest" :class="['step', { rest: feat.line }]" :style="after(SCENE_AT + SCENE_MS + 260)">{{ feat.rest }}</p>
        <p v-if="feat.extra" class="step extra" :style="after(SCENE_AT + SCENE_MS + 420)">{{ feat.extra }}</p>
      </div>
    </template>

    <template v-else-if="id === 'records'">
      <div class="with-art"><h2 class="eyebrow">{{ t.records }}</h2><span class="art"><PixelCanvas :draw="picture('trophy')" :play="play" /></span></div>
      <ol class="records">
        <li v-for="(record, index) in view.topRecords" :key="record.key"><span>{{ record.label }}</span><b>{{ record.value }}<PixelCanvas :draw="veil" :play="play" :delay="veilAt(index)" :ms="620" /></b><small class="step" :style="after(veilAt(index) + 480)">{{ record.date }}</small></li>
      </ol>
    </template>

    <template v-else-if="id === 'body'">
      <h2 class="eyebrow">{{ t.body }}</h2>
      <ul class="body-rows">
        <li v-for="(stat, index) in body" :key="stat.key" :style="after(bodyAt(index))">
          <span :class="['art', `art-${stat.key}`]"><PixelCanvas :draw="stat.draw" :play="play" :delay="bodyAt(index)" :ms="760" /></span>
          <span class="body-copy step" :style="after(bodyAt(index) + 280)">
            <b><template v-if="stat.parts"><template v-for="(part, at) in stat.parts" :key="at"><small v-if="part.u">{{ part.u }}</small><template v-else>{{ part.n }}</template></template></template><template v-else>{{ stat.value }}<small v-if="stat.unit">{{ stat.unit }}</small></template></b>
            <span>{{ stat.label }}</span>
          </span>
        </li>
      </ul>
      <p v-if="view.asleep || view.recorded" class="note step" :style="after(1700)">{{ view.asleep || view.recorded }}</p>
    </template>

    <template v-else-if="view.part">
      <h2 class="eyebrow">{{ t.badge }}</h2>
      <div class="badge"><PixelCanvas :draw="badge" :play="play" :ms="1500" /></div>
      <div class="verdict"><h3 class="step" :style="after(1500)">{{ view.part.title }}</h3><p><BuildText :text="view.part.why" :play="play" :delay="2000" /></p></div>
      <div class="day" aria-hidden="true">
        <span v-for="(hour, index) in hours" :key="hour.hour" :class="{ on: hour.on }"><i v-for="n in hour.blocks" :key="n" class="step" :style="after(2100 + index * 60 + (hour.blocks - n) * 40)" /></span>
        <b v-for="tick in view.part.day.ticks" :key="tick.at" :class="{ first: tick.at === 0, last: tick.at === 1 }" :style="{ left: `${tick.at * 100}%` }">{{ tick.label }}</b>
      </div>
    </template>
  </div>
</template>

<style scoped>
.face { position: relative; display: flex; flex-direction: column; box-sizing: border-box; width: 100%; height: 100%; padding: 7cqi; background: var(--card-bg); color: var(--card-ink); }
/* 整张牌一层极淡的点阵底，和像素画对得上。 */
.face::before { content: ''; position: absolute; inset: 0; background: radial-gradient(circle, currentColor 0 .22cqi, transparent .26cqi) 0 0 / 2.4cqi 2.4cqi; opacity: .1; pointer-events: none; }
.face > * { position: relative; }
h2, h3, p, ul, ol, dl, dd { margin: 0; padding: 0; }
ul, ol { list-style: none; }
.eyebrow { color: inherit; font-size: 6.4cqi; font-weight: 750; line-height: 1.2; letter-spacing: 0; text-transform: none; text-wrap: balance; }
/* 出现前后都占着位置，只动透明度和位移。 */
.step { transition: opacity 460ms ease var(--d, 0ms), translate 460ms cubic-bezier(.2, .8, .2, 1) var(--d, 0ms); }
.waiting .step.step { opacity: 0; translate: 0 1.4cqi; transition: none; }
.foot { color: inherit; font-size: 8cqi; font-weight: 750; line-height: 1.12; text-wrap: balance; }
small { margin: 0 .16em 0 .14em; font-size: .46em; font-weight: 650; }

.brand { display: block; width: 14cqi; height: 14cqi; margin: -1cqi 0 0 -1.4cqi; }
.cover-year, .lead-figure, .map, .calendar, .art, .badge { position: relative; }
.cover-year { width: 51cqi; aspect-ratio: 11 / 15; margin: auto 0 4.6cqi; }

.lead { display: flex; align-items: flex-end; gap: 2.6cqi; margin: 2.6cqi 0 0; }
.lead-figure { flex: none; height: 14cqi; aspect-ratio: var(--ratio); }
.lead b { font-size: 18cqi; font-weight: 800; line-height: .9; }
.lead > span:last-child { min-width: 0; font-size: 4.9cqi; font-weight: 700; line-height: 1.1; overflow-wrap: anywhere; }

.map { width: 100cqi; margin: auto -7cqi; }
.ledger { display: grid; gap: 1.2cqi; margin-top: auto; }
.ledger div { display: flex; align-items: baseline; justify-content: space-between; gap: 4cqi; padding-top: 1.2cqi; border-top: .3cqi dotted color-mix(in srgb, currentColor 34%, transparent); }
/* 位置一直留着，只改透明度，出现时牌面不跳。 */
.ledger div { transition: opacity 420ms ease calc(var(--i) * 130ms); }
.ledger.waiting div { opacity: 0; transition: none; }
.ledger dt { min-width: 0; font-size: 4.4cqi; font-weight: 600; opacity: .78; }
.ledger dd { font-size: 6.4cqi; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; white-space: nowrap; }

.trio { display: flex; gap: 3cqi; margin: auto 0; padding: 1.6cqi 0; }
.trio li { display: grid; flex: 1 1 0; gap: .4cqi; align-content: start; min-width: 0; }
.trio b { font-size: 8.6cqi; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.trio small { margin-right: 0; font-size: .38em; }
.trio li > span { font-size: 3.6cqi; font-weight: 600; line-height: 1.2; opacity: .74; }
/* 长语言标题、图例都会多折一行，由日历让出高度，最后一句才不会被顶出牌面。 */
.calendar { flex: 0 1 auto; width: 100%; min-height: 20cqi; aspect-ratio: var(--calendar); }
.legend { display: flex; flex-wrap: wrap; gap: .5cqi 3.2cqi; margin: 2.4cqi 0 0; }
.legend li { display: inline-flex; align-items: center; gap: 1.4cqi; font-size: 3.5cqi; font-weight: 600; line-height: 1.35; }
.legend i { width: 2.8cqi; height: 2.8cqi; }
.legend b { font-variant-numeric: tabular-nums; }
.note { margin-top: auto; padding-top: 1.8cqi; font-size: 4cqi; line-height: 1.3; font-weight: 700; }

/* 画铺满牌宽，高度由两边的字挤出来；长语言折行时让的是画。 */
.scene { position: relative; flex: 1 1 0; min-height: 34cqi; margin: 2.4cqi -7cqi 0; }
.scene-climb, .scene-run { margin-bottom: 6cqi; }
.scene-swim { margin-bottom: -.4cqi; }
.mark { position: absolute; font-size: 3.5cqi; font-weight: 650; line-height: 1.2; white-space: nowrap; opacity: .62; }
.mark.on { opacity: 1; font-weight: 750; }
.moving .mark.on { animation: mark-on 260ms ease var(--d) backwards; }
@keyframes mark-on { from { opacity: .62; } }
.waiting .mark.on { opacity: .62; }
.scene-climb .mark, .scene-run .mark { translate: -50% 1.2cqi; }
/* 最后一站靠着牌边，长地名往左让，不贴到边上。 */
.scene-run .mark:last-of-type { left: auto !important; right: 2.6cqi; translate: 0 1.2cqi; }
.scene-ride { min-height: 56cqi; margin-bottom: 2.2cqi; }
.scene-swim .mark { color: var(--card-ink); font-size: 3.2cqi; translate: 0 calc(-100% - 2cqi); }
.bubble { position: absolute; width: 1.7cqi; height: 1.7cqi; margin-left: calc(var(--n) * .9cqi); background: #d6f3ff; opacity: .7; transform: translateY(calc(var(--n) * var(--rise) * -.6cqi)); }
.moving .bubble { animation: bubble-up 2700ms linear calc(var(--d) + var(--n) * 900ms) infinite backwards; }
@keyframes bubble-up { from { opacity: 0; transform: translateY(0); } 12% { opacity: .95; } to { opacity: 0; transform: translateY(calc(var(--rise) * -1.92cqi)); } }
.saying { display: grid; gap: .9cqi; padding-top: 2.6cqi; }
.saying p { font-size: 5cqi; font-weight: 750; line-height: 1.22; text-wrap: balance; }
.saying .rest { font-size: 4.2cqi; font-weight: 600; }
.saying .extra { font-size: 3.6cqi; font-weight: 600; opacity: .7; }

/* 收尾：整句弹到位，皇冠再从数字背后窜出来，歪戴在它右上角。曲线冲过头再回来，只动透明度和位移缩放。 */
.streak { margin-top: auto; padding-top: 1.8cqi; font-size: 4.2cqi; font-weight: 700; line-height: 1.15; }
.crown { position: absolute; top: -.36em; right: -.4em; width: .72em; aspect-ratio: 1; rotate: 24deg; transition: opacity 60ms linear var(--d), translate 520ms cubic-bezier(.3, 2.1, .45, 1) var(--d), rotate 520ms cubic-bezier(.3, 2.1, .45, 1) var(--d), scale 420ms cubic-bezier(.3, 1.8, .45, 1) var(--d); }
.crowned { padding-top: 4.6cqi; }
.long { font-size: 3.5cqi; }
.streak-copy { display: inline-block; transform-origin: 0 60%; transition: opacity 140ms ease var(--d), scale 520ms cubic-bezier(.25, 2, .45, 1) var(--d); }
.streak b { position: relative; font-size: 1.2em; font-weight: 800; line-height: 1; }
.crowned b { margin-inline: .06em .06em; color: var(--card-accent); font-size: 2.6em; font-variant-numeric: tabular-nums; }
.burst { position: absolute; top: 0; left: 100%; width: 40cqi; height: 30cqi; translate: -50% -50%; pointer-events: none; }
.waiting .crown { opacity: 0; scale: .2; translate: -.3em .42em; rotate: -40deg; transition: none; }
.waiting .streak-copy { opacity: 0; scale: .55; transition: none; }

.with-art { display: flex; align-items: center; justify-content: space-between; gap: 4cqi; }
.art { display: block; flex: none; width: 14cqi; aspect-ratio: 1; }
/* 奖杯比标题高，往外溢一点，标题才和别的牌在同一条线上。 */
.with-art .art { margin-block: -3.6cqi -2.8cqi; }
.records { display: grid; flex: 1; align-content: space-evenly; }
.records li { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: .4cqi 3cqi; padding-top: 2cqi; border-top: .3cqi dotted color-mix(in srgb, currentColor 40%, transparent); }
.records li > span { grid-column: 1 / -1; font-size: 4.3cqi; font-weight: 650; opacity: .8; }
.records b { position: relative; justify-self: start; font-size: 11cqi; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; }
.records small { font-size: 4cqi; opacity: .78; }

.body-rows { display: grid; flex: 1; align-content: space-evenly; }
.body-rows li { display: flex; align-items: center; gap: 5cqi; }
.body-rows .art { width: 23cqi; }
.body-copy { display: grid; gap: .8cqi; min-width: 0; }
.body-copy b { font-size: 12.4cqi; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.body-copy b small { margin: 0 .2em 0 .1em; font-size: .4em; }
.body-copy > span { font-size: 4.6cqi; font-weight: 600; opacity: .78; }
/* 图案各有各的动法：脚印从左走到右（画布里点亮的顺序），月亮升上来，心跳两下。 */
.moving .art-sleep { animation: moon-up 900ms cubic-bezier(.2, .8, .2, 1) var(--d) both; }
.moving .art-rhr { animation: heart-beat 1100ms ease-in-out calc(var(--d) + 560ms) 1; }
@keyframes moon-up { from { transform: translateY(7cqi); } }
@keyframes heart-beat { 0%, 34%, 68%, 100% { transform: none; } 14% { transform: scale(1.13); } 48% { transform: scale(1.09); } }
.face-body .note { margin-top: 0; opacity: .78; }

.face-part { gap: 2.4cqi; }
.badge { flex: 0 1 50cqi; min-height: 34cqi; aspect-ratio: 1; margin: auto; }
.verdict { display: grid; gap: 1.8cqi; text-align: center; }
.verdict h3 { color: inherit; font-size: 7.6cqi; font-weight: 800; line-height: 1.16; text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; }
.verdict p { font-size: 4.2cqi; line-height: 1.45; opacity: .82; text-wrap: balance; }
.day { position: relative; display: flex; align-items: flex-end; gap: .8cqi; height: 22cqi; margin-top: auto; padding-bottom: 5.4cqi; }
.day span { display: flex; flex: 1; flex-direction: column; gap: .4cqi; opacity: .34; }
.day span.on { color: var(--card-accent); opacity: 1; }
.day i { height: 1.4cqi; background: currentColor; }
.day b { position: absolute; bottom: 0; font: 650 3.2cqi/1 var(--font-sans); white-space: nowrap; opacity: .7; translate: -50% 0; font-variant-numeric: tabular-nums; }
.day b.first { translate: 0 0; }
.day b.last { translate: -100% 0; }
</style>

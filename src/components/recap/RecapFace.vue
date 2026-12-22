<script setup lang="ts">
/* 回顾里一张牌的正面。字号都跟着牌的宽度走（cqi）；大数字、地图、徽章都是像素画（lib/recap/pixel.ts）。
   内容一开始就全在，第一次翻开时像素从淡到亮点一遍。 */
import { computed } from 'vue';
import PixelCanvas from './PixelCanvas.vue';
import type { RecapText } from './recap.i18n';
import type { RecapCardId, RecapView } from '../../lib/recap/view';
import type { BitmapName } from '../../lib/recap/bitmaps';
import { LAND_COLUMNS, LAND_ROWS } from '../../lib/recap/landDots';
import { inkOf, lookOf } from '../../lib/recap/palette';
import { drawBadge, drawBitmap, drawFigure, drawMap, figureColumns, figureFits, FIGURE_ROWS } from '../../lib/recap/pixel';

const props = defineProps<{ id: Exclude<RecapCardId, 'poster'>; view: RecapView; t: RecapText; play: boolean }>();
type Draw = InstanceType<typeof PixelCanvas>['$props']['draw'];

const look = computed(() => lookOf(props.id, props.view.part?.key));
const GLYPHS = 'ZEPPBRIDGE';
const figure = (value: string, color: string): Draw => (ctx, width, height, lit) => {
  const cell = Math.min(width / figureColumns(value), height / FIGURE_ROWS);
  drawFigure(ctx, value, 0, 0, cell, { color, ink: GLYPHS, lit, base: 0.62 });
};
const picture = (name: BitmapName): Draw => (ctx, width, _height, lit) => drawBitmap(ctx, name, 0, 0, width / 13, inkOf(look.value), lit);

/** 牌面最大的那个数：点阵放得下就用点阵，放不下（别的数字写法）就用普通字。 */
const lead = computed(() => {
  if (props.id === 'places') return { value: props.view.places.count.big, unit: props.view.places.count.small };
  if (props.id === 'numbers') { const first = props.view.totals[0]; return first ? { value: first.value, unit: first.label } : null; }
  return null;
});
const leadDraw = computed(() => (lead.value && figureFits(lead.value.value) ? figure(lead.value.value, look.value.accent) : null));
const leadRatio = computed(() => (lead.value ? figureColumns(lead.value.value) / FIGURE_ROWS : 1));
const cover = computed<Draw>(() => {
  const year = String(props.view.year);
  return (ctx, width, _height, lit) => {
    const cell = width / 11;
    drawFigure(ctx, year.slice(0, 2), 0, 0, cell, { color: look.value.ink, ink: GLYPHS, lit, fine: 3 });
    drawFigure(ctx, year.slice(2), 0, cell * 8, cell, { color: look.value.accent, ink: GLYPHS, lit, fine: 3 });
  };
});
const map = computed<Draw>(() => (ctx, width, _height, lit) => { drawMap(ctx, props.view.places.cells, 0, 0, width, { land: 'rgba(238, 247, 245, .3)', spot: look.value.accent }, lit); });
const badge = computed<Draw>(() => (ctx, width, _height, lit) => { const part = props.view.part; if (part) drawBadge(ctx, part.key, part.trait, 0, 0, width, lit); });
const BODY_ART: Record<string, BitmapName> = { sleep: 'moon', rhr: 'heart', steps: 'shoe' };
const body = computed(() => props.view.body.filter((stat) => stat.key in BODY_ART).map((stat) => ({ ...stat, draw: picture(BODY_ART[stat.key]!) })));
const worn = computed(() => props.view.body.find((stat) => stat.key === 'days'));
/** 一天 24 小时各出门几次：最常出门的那两小时亮着。 */
const hours = computed(() => {
  const part = props.view.part;
  if (!part) return [];
  const most = Math.max(1, ...part.hours);
  return part.hours.map((count, hour) => ({ hour, blocks: count ? Math.max(1, Math.round(Math.sqrt(count / most) * 6)) : 0, on: hour === part.from || hour === (part.from + 1) % 24 }));
});
</script>

<template>
  <div :class="['face', `face-${id}`]">
    <template v-if="id === 'cover'">
      <p class="eyebrow">ZeppBridge</p>
      <div class="cover-year"><PixelCanvas :draw="cover" :play="play" :ms="1300" /></div>
      <div class="foot"><h2>{{ t.invite(view.year) }}</h2><p>{{ view.range }}</p></div>
    </template>

    <template v-else-if="id === 'places' || id === 'numbers'">
      <h2 class="eyebrow">{{ id === 'places' ? t.places : t.numbers }}</h2>
      <p v-if="lead" class="lead">
        <span v-if="leadDraw" class="lead-figure" :style="{ '--ratio': leadRatio }" role="img" :aria-label="lead.value"><PixelCanvas :draw="leadDraw" :play="play" /></span>
        <b v-else>{{ lead.value }}</b><span>{{ lead.unit }}</span>
      </p>
      <template v-if="id === 'places'">
        <div class="map" :style="{ aspectRatio: `${LAND_COLUMNS} / ${LAND_ROWS}` }"><PixelCanvas :draw="map" :play="play" :ms="1500" /></div>
        <dl class="ledger">
          <div v-for="stat in view.travelled" :key="stat.key"><dt>{{ stat.label }}</dt><dd>{{ stat.value }}<small>{{ stat.unit }}</small></dd></div>
        </dl>
      </template>
      <template v-else>
        <ul class="trio">
          <li v-for="stat in view.totals.slice(1)" :key="stat.key"><b>{{ stat.value }}<small v-if="stat.unit">{{ stat.unit }}</small></b><span>{{ stat.label }}</span></li>
        </ul>
        <svg class="calendar" viewBox="0 0 354 124" aria-hidden="true">
          <text v-for="(month, index) in view.months" :key="month" x="0" :y="index * 10.4 + 7.4">{{ month }}</text>
          <rect v-for="cell in view.cells" :key="cell.date" :x="44 + (cell.day - 1) * 10" :y="cell.month * 10.4" width="8.4" height="8.4"
            :fill="cell.color ?? 'currentColor'" :opacity="cell.color ? 1 : cell.future ? 0.05 : 0.12" />
        </svg>
        <ul class="legend">
          <li v-for="item in view.legend" :key="item.sport"><i :style="{ background: item.color }" />{{ item.label }}<b>{{ item.count }}</b></li>
        </ul>
        <p v-if="view.streak" class="note">{{ view.streak }}</p>
      </template>
    </template>

    <template v-else-if="id === 'records'">
      <div class="with-art"><h2 class="eyebrow">{{ t.records }}</h2><span class="art"><PixelCanvas :draw="picture('trophy')" :play="play" /></span></div>
      <ol class="records">
        <li v-for="record in view.records" :key="record.key"><span>{{ record.label }}</span><b>{{ record.value }}</b><small>{{ record.date }}</small></li>
      </ol>
    </template>

    <template v-else-if="id === 'body'">
      <h2 class="eyebrow">{{ t.body }}</h2>
      <ul class="body-rows">
        <li v-for="stat in body" :key="stat.key">
          <span class="art"><PixelCanvas :draw="stat.draw" :play="play" /></span>
          <span class="body-copy">
            <b><template v-if="stat.parts"><template v-for="(part, at) in stat.parts" :key="at"><small v-if="part.u">{{ part.u }}</small><template v-else>{{ part.n }}</template></template></template><template v-else>{{ stat.value }}<small v-if="stat.unit">{{ stat.unit }}</small></template></b>
            <span>{{ stat.label }}</span>
          </span>
        </li>
      </ul>
      <p v-if="worn" class="note">{{ worn.value }} {{ worn.label }}</p>
    </template>

    <template v-else-if="view.part">
      <h2 class="eyebrow">{{ t.badge }}</h2>
      <div class="badge"><PixelCanvas :draw="badge" :play="play" :ms="1500" /></div>
      <div class="verdict"><h3>{{ view.part.title }}</h3><p>{{ view.part.why }}</p></div>
      <div class="day" aria-hidden="true">
        <span v-for="hour in hours" :key="hour.hour" :class="{ on: hour.on }"><i v-for="n in hour.blocks" :key="n" /></span>
        <b v-for="mark in [0, 6, 12, 18, 24]" :key="mark" :style="{ left: `${mark / 24 * 100}%` }">{{ mark }}</b>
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
.eyebrow { color: inherit; font-size: 4.6cqi; font-weight: 700; line-height: 1.3; letter-spacing: 0; text-transform: none; }
.foot { display: grid; gap: 1.2cqi; margin-top: auto; }
.foot h2 { color: inherit; font-size: 8cqi; font-weight: 750; line-height: 1.12; text-wrap: balance; }
.foot p { color: inherit; font-size: 4.2cqi; line-height: 1.5; opacity: .74; }
small { margin: 0 .16em 0 .14em; font-size: .46em; font-weight: 650; }

.cover-year { width: 56cqi; aspect-ratio: 11 / 15; margin: auto 0; }

.lead { display: flex; align-items: flex-end; gap: 2.6cqi; margin: 3cqi 0 0; }
.lead-figure { flex: none; height: 15cqi; aspect-ratio: var(--ratio); }
.lead b { font-size: 18cqi; font-weight: 800; line-height: .9; }
.lead > span:last-child { min-width: 0; font-size: 5.4cqi; font-weight: 700; line-height: 1.1; overflow-wrap: anywhere; }

.map { width: 100cqi; margin: auto -7cqi; }
.ledger { display: grid; gap: 1.6cqi; margin-top: auto; }
.ledger div { display: flex; align-items: baseline; justify-content: space-between; gap: 4cqi; padding-top: 1.6cqi; border-top: .3cqi dotted color-mix(in srgb, currentColor 34%, transparent); }
.ledger dt { min-width: 0; font-size: 4.4cqi; font-weight: 600; opacity: .78; }
.ledger dd { font-size: 9cqi; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; white-space: nowrap; }

.trio { display: flex; gap: 3cqi; margin: auto 0; }
.trio li { display: grid; flex: 1 1 0; gap: .4cqi; align-content: start; min-width: 0; }
.trio b { font-size: 9.4cqi; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.trio span { font-size: 3.9cqi; font-weight: 600; line-height: 1.25; opacity: .74; }
.calendar { width: 100%; overflow: visible; }
.calendar text { fill: currentColor; font-size: 8px; opacity: .66; }
.legend { display: flex; flex-wrap: wrap; gap: 1cqi 3.6cqi; margin: 3cqi 0 0; }
.legend li { display: inline-flex; align-items: center; gap: 1.4cqi; font-size: 3.7cqi; font-weight: 600; line-height: 1.4; }
.legend i { width: 2.8cqi; height: 2.8cqi; }
.legend b { font-variant-numeric: tabular-nums; }
.note { margin-top: auto; padding-top: 2.4cqi; font-size: 4.4cqi; font-weight: 700; }

.with-art { display: flex; align-items: flex-start; justify-content: space-between; gap: 4cqi; }
.art { display: block; flex: none; width: 19cqi; aspect-ratio: 1; }
.records { display: grid; flex: 1; align-content: space-evenly; }
.records li { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: .4cqi 3cqi; padding-top: 2cqi; border-top: .3cqi dotted color-mix(in srgb, currentColor 40%, transparent); }
.records span { grid-column: 1 / -1; font-size: 4.3cqi; font-weight: 650; opacity: .8; }
.records b { font-size: 11cqi; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; }
.records small { font-size: 4cqi; opacity: .78; }

.body-rows { display: grid; flex: 1; align-content: space-evenly; }
.body-rows li { display: flex; align-items: center; gap: 6cqi; }
.body-rows .art { width: 25cqi; }
.body-copy { display: grid; gap: .8cqi; min-width: 0; }
.body-copy b { font-size: 14.5cqi; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.body-copy b small { margin: 0 .2em 0 .1em; font-size: .4em; }
.body-copy > span { font-size: 4.6cqi; font-weight: 600; opacity: .78; }
.face-body .note { margin-top: 0; opacity: .78; }

.badge { width: 50cqi; aspect-ratio: 1; margin: auto; }
.verdict { display: grid; gap: 1.8cqi; text-align: center; }
.verdict h3 { color: inherit; font-size: 7.6cqi; font-weight: 800; line-height: 1.16; text-wrap: balance; }
.verdict p { font-size: 4.2cqi; line-height: 1.45; opacity: .82; text-wrap: balance; }
.day { position: relative; display: flex; align-items: flex-end; gap: .6cqi; height: 15cqi; margin-top: auto; padding-bottom: 5cqi; }
.day span { display: flex; flex: 1; flex-direction: column; gap: .4cqi; opacity: .34; }
.day span.on { color: var(--card-accent); opacity: 1; }
.day i { height: 1.2cqi; background: currentColor; }
.day b { position: absolute; bottom: 0; font: 650 3cqi/1 var(--font-sans); opacity: .7; translate: -50% 0; font-variant-numeric: tabular-nums; }
.day b:first-of-type { translate: 0 0; }
.day b:last-of-type { translate: -100% 0; }
</style>

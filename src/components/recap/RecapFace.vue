<script setup lang="ts">
/* 回顾里一张牌的正面。字号都跟着牌的宽度走（cqi），牌缩在旁边那一叠里时还是同一张牌。 */
import { computed } from 'vue';
import RecapMap from './RecapMap.vue';
import type { RecapText } from './recap.i18n';
import type { RecapCardId, RecapView } from '../../lib/recap/view';

const props = defineProps<{ id: Exclude<RecapCardId, 'poster'>; view: RecapView; t: RecapText }>();

const shapes = computed(() => props.view.places.shapes.slice(0, 24).map((shape) => ({
  id: shape.workout_id,
  d: shape.points.map(([x, y], index) => `${index ? 'L' : 'M'}${(x + (1 - shape.width) / 2).toFixed(3)} ${(y + (1 - shape.height) / 2).toFixed(3)}`).join(''),
})));
/* 出门钟点：一圈 24 根，零点在正上方。 */
const clock = computed(() => {
  const part = props.view.part;
  if (!part) return [];
  const most = Math.max(1, ...part.hours);
  return part.hours.map((count, hour) => ({
    hour, turn: hour * 15, length: 4 + Math.sqrt(count / most) * 20, on: hour === part.from || hour === (part.from + 1) % 24,
  }));
});
</script>

<template>
  <div :class="['face', `face-${id}`, id === 'part' && view.part && `part-${view.part.key}`]">
    <template v-if="id === 'cover'">
      <p class="eyebrow">ZeppBridge</p>
      <p class="cover-year" data-stacked><span>{{ String(view.year).slice(0, 2) }}</span><span>{{ String(view.year).slice(2) }}</span></p>
      <div class="foot"><h2>{{ view.title }}</h2><p>{{ view.range }}</p></div>
    </template>

    <template v-else-if="id === 'places'">
      <h2 class="eyebrow">{{ t.places }}</h2>
      <p class="lead"><b>{{ view.places.count.big }}</b><span>{{ view.places.count.small }}</span></p>
      <RecapMap :cells="view.places.cells" />
      <div v-if="shapes.length" class="routes">
        <p>{{ view.places.tracksText }}</p>
        <svg v-for="shape in shapes" :key="shape.id" viewBox="-.08 -.08 1.16 1.16" aria-hidden="true"><path :d="shape.d" /></svg>
      </div>
      <dl class="strip">
        <div v-for="stat in view.travelled" :key="stat.key"><dt>{{ stat.label }}</dt><dd>{{ stat.value }} <small>{{ stat.unit }}</small></dd></div>
      </dl>
    </template>

    <template v-else-if="id === 'numbers'">
      <h2 class="eyebrow">{{ t.numbers }}</h2>
      <ul class="numbers">
        <li v-for="stat in view.totals" :key="stat.key"><b>{{ stat.value }}<small v-if="stat.unit">{{ stat.unit }}</small></b><span>{{ stat.label }}</span></li>
      </ul>
    </template>

    <template v-else-if="id === 'days'">
      <h2 class="eyebrow">{{ t.everyDay }}</h2>
      <svg class="calendar" viewBox="0 0 354 136" aria-hidden="true">
        <text v-for="(month, index) in view.months" :key="month" x="0" :y="index * 11.4 + 7.6">{{ month }}</text>
        <rect v-for="cell in view.cells" :key="cell.date" :x="44 + (cell.day - 1) * 10" :y="cell.month * 11.4" width="8.2" height="8.6" rx="1.8"
          :fill="cell.color ?? 'currentColor'" :opacity="cell.color ? 1 : cell.future ? 0.04 : 0.1" />
      </svg>
      <ul class="legend">
        <li v-for="item in view.legend" :key="item.sport"><i :style="{ background: item.color }" /><span>{{ item.label }}</span><b>{{ item.count }}</b></li>
      </ul>
      <p v-if="view.streak" class="note">{{ view.streak }}</p>
    </template>

    <template v-else-if="id === 'records'">
      <h2 class="eyebrow">{{ t.records }}</h2>
      <ol class="records">
        <li v-for="record in view.records" :key="record.key"><span>{{ record.label }}</span><b>{{ record.value }}</b><small>{{ record.date }}</small></li>
      </ol>
    </template>

    <template v-else-if="id === 'body'">
      <h2 class="eyebrow">{{ t.body }}</h2>
      <ul class="numbers">
        <li v-for="stat in view.body" :key="stat.key"><b><template v-if="stat.parts"><template v-for="(part, at) in stat.parts" :key="at"><small v-if="part.u">{{ part.u }}</small><template v-else>{{ part.n }}</template></template></template><template v-else>{{ stat.value }}<small v-if="stat.unit">{{ stat.unit }}</small></template></b><span>{{ stat.label }}</span></li>
      </ul>
    </template>

    <template v-else-if="view.part">
      <svg class="clock" viewBox="-54 -54 108 108" aria-hidden="true">
        <g v-for="bar in clock" :key="bar.hour" :transform="`rotate(${bar.turn})`"><rect x="-2.1" :y="-22 - bar.length" width="4.2" :height="bar.length" rx="2.1" :class="{ on: bar.on }" /></g>
        <text v-for="mark in [[0, 0, -13], [6, 14, 0], [12, 0, 13], [18, -14, 0]]" :key="mark[0]" :x="mark[1]" :y="mark[2]">{{ mark[0] }}</text>
      </svg>
      <div class="foot"><h2>{{ view.part.title }}</h2><p v-for="line in view.part.lines" :key="line">{{ line }}</p></div>
    </template>
  </div>
</template>

<style scoped>
.face { display: flex; flex-direction: column; box-sizing: border-box; width: 100%; height: 100%; padding: 7.5cqi; background: var(--card-bg); color: var(--card-ink); }
h2, p, ul, ol, dl, dd { margin: 0; padding: 0; }
ul, ol { list-style: none; }
.eyebrow { color: inherit; font-size: 4.6cqi; font-weight: 650; line-height: 1.3; letter-spacing: 0; text-transform: none; }
.foot { display: grid; gap: 1.6cqi; margin-top: auto; }
.foot h2 { color: inherit; font-size: 10cqi; font-weight: 750; line-height: 1.12; text-wrap: balance; }
.foot p { color: inherit; font-size: 4.6cqi; line-height: 1.5; opacity: .78; }
small { font-size: .42em; font-weight: 600; }

.cover-year { display: grid; margin: auto 0; padding-top: 2cqi; font-size: 41cqi; font-weight: 800; line-height: .82; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
.cover-year span:last-child { color: var(--card-accent); }

.lead { display: flex; align-items: baseline; gap: 2cqi; margin: 1.6cqi 0 2.4cqi; }
.lead b { font-size: 18cqi; font-weight: 800; line-height: 1; }
.lead span { font-size: 6cqi; font-weight: 650; }
.routes { display: grid; grid-template-columns: repeat(12, 1fr); gap: 1.4cqi; margin-top: 2.6cqi; }
.routes p { grid-column: 1 / -1; font-size: 4cqi; font-weight: 650; }
.routes path { fill: none; stroke: var(--card-accent); stroke-width: .07; stroke-linecap: round; stroke-linejoin: round; }
.strip { display: flex; justify-content: space-between; gap: 3cqi; margin-top: auto; }
.strip dt { font-size: 3.4cqi; opacity: .72; }
.strip dd { font-size: 5.6cqi; font-weight: 750; line-height: 1.2; font-variant-numeric: tabular-nums; white-space: nowrap; }
.strip small { font-size: .56em; }

.numbers { display: grid; flex: 1; align-content: space-evenly; }
.numbers li { display: grid; gap: .2cqi; }
.numbers b { font-size: 17cqi; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.numbers small { margin: 0 .2em 0 .12em; }
.numbers span { font-size: 4.8cqi; font-weight: 600; opacity: .74; }
.face-body .numbers b { font-size: 15cqi; }

.calendar { width: 100%; margin: 5cqi 0 4.4cqi; overflow: visible; }
.calendar text { fill: currentColor; font-size: 8px; opacity: .62; }
.legend { display: grid; gap: 1.1cqi; }
.legend li { display: flex; align-items: center; gap: 2.4cqi; font-size: 4.2cqi; line-height: 1.4; }
.legend i { width: 3.4cqi; height: 3.4cqi; border-radius: 1cqi; }
.legend b { margin-left: auto; font-variant-numeric: tabular-nums; }
.note { margin-top: auto; padding-top: 3.4cqi; font-size: 4.6cqi; font-weight: 650; }

.records { display: grid; flex: 1; align-content: space-evenly; }
.records li { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: .4cqi 3cqi; }
.records span { grid-column: 1 / -1; font-size: 4.4cqi; font-weight: 600; opacity: .76; }
.records b { font-size: 11.5cqi; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; }
.records small { font-size: 4cqi; opacity: .72; }

.clock { flex: 0 1 auto; width: 88%; min-height: 0; margin: auto; }
.face-part .foot { padding-top: 3cqi; }
.face-part .foot h2 { font-size: 9cqi; }
.clock rect { fill: currentColor; opacity: .26; }
.clock rect.on { opacity: 1; }
.clock text { fill: currentColor; font-size: 6px; font-weight: 650; opacity: .6; text-anchor: middle; dominant-baseline: central; }
</style>

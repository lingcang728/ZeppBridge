<script setup lang="ts">
/* 「日」里的一行：图 | 名字和时间 | 公里 | 分钟 | 色条 | 轨迹。
   公里、分钟各占一栏右对齐；色条一样长、两头对齐，颜色是各档心率各占多少；没有心率区间就一根细线。
   同一天同类型的几次压成一行时，它是一枚按钮，点一下在原地展开每一次。 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { formatDistanceParts, formatDurationParts, formatTime } from '../../lib/format';
import { hrZoneColor } from '../../lib/metricTone';
import type { WorkoutEntry } from '../../lib/album/workoutAlbum';
import type { RouteShape } from '../../types/album';
import { useMessages } from '../../i18n';
import Icon from '../Icon.vue';
import ObjectArt from '../art/ObjectArt.vue';
import RouteGlyph from './RouteGlyph.vue';
import { albumMessages } from './album.i18n';

const props = defineProps<{ entry: WorkoutEntry; shape?: RouteShape; to?: object; /** 展开出来的单次记录。 */ part?: boolean; open?: boolean }>();
const t = useMessages(albumMessages);
const merged = computed(() => props.entry.parts.length > 1);
const distance = computed(() => formatDistanceParts(props.entry.meters));
/** 展开的单次以时间打头；自己起过名字、或是导入的，才在下面补一行。 */
const note = computed(() => [props.entry.title === props.entry.typeLabel ? '' : props.entry.title, props.entry.source].filter(Boolean).join(' · '));
const minuteUnit = computed(() => formatDurationParts(0)?.[1]?.u ?? '');
</script>

<template>
  <component :is="to ? RouterLink : merged ? 'button' : 'div'" :class="['row', { part }]" :to="to" :type="merged ? 'button' : undefined" :aria-expanded="merged ? open : undefined">
    <span v-if="part" />
    <span v-else class="plate" data-plate><ObjectArt :data-fly="`a:${entry.id}`" :name="entry.art" :size="40" flat /></span>
    <span class="who" data-late>
      <b>{{ part ? formatTime(entry.start) : entry.title }}</b>
      <small v-if="merged" class="times">{{ t.workouts(entry.parts.length) }}<Icon name="chevron-down" :size="14" :class="['turn', { open }]" /></small>
      <small v-else-if="!part">{{ formatTime(entry.start) }}<template v-if="entry.source"> · {{ entry.source }}</template></small>
      <small v-else-if="note">{{ note }}</small>
    </span>
    <span class="km" data-late><template v-if="distance">{{ distance.n }}<small>{{ distance.u }}</small></template></span>
    <span class="min" data-late><template v-if="entry.minutes">{{ Math.max(1, Math.round(entry.minutes)) }}<small>{{ minuteUnit }}</small></template></span>
    <span :class="['bar', { none: !entry.zones.length }]" data-grow="x" aria-hidden="true"><i v-for="zone in entry.zones" :key="zone.index" :style="{ flexGrow: zone.seconds, '--c': hrZoneColor(zone.index) }" /></span>
    <RouteGlyph v-if="shape" class="way" :data-fly="part ? undefined : `r:${entry.id}`" :data-late="part ? '' : undefined" :style="{ color: entry.tone }" :shape="shape" />
    <span v-else class="way" />
  </component>
</template>

<style scoped>
.row {
  display: grid; box-sizing: border-box; width: 100%; grid-template-columns: 48px minmax(120px, 250px) 116px 96px minmax(0, 1fr) 104px; align-items: center; gap: 18px;
  min-height: 72px; padding: 8px 10px; border: 0; border-radius: 16px; background: none; color: var(--ink); font: inherit; text-align: left; text-decoration: none; transition: background var(--dur-fast) ease;
}
a.row:hover, button.row:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
button.row { cursor: pointer; }
.row:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.plate { position: relative; display: grid; justify-self: center; place-items: center; width: 48px; height: 48px; }
.plate::before { position: absolute; inset: 0; content: ''; border-radius: 14px; background: var(--object-plate); }
.plate > * { position: relative; }
:deep(.object-art) { filter: drop-shadow(0 5px 4px var(--object-shadow)); }
.who { min-width: 0; }
.who b { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.25; font-size: var(--fs-md); font-weight: 700; overflow-wrap: anywhere; }
.who small { display: block; overflow: hidden; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
.who .times { display: flex; align-items: center; gap: 4px; }
.turn { flex: none; transition: rotate 300ms var(--ease-out); }
.turn.open { rotate: 180deg; }
.km, .min { font-family: var(--font-num); font-size: var(--fs-2xl); font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.km small, .min small { margin-left: 4px; color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-xs); font-weight: 400; }
.bar { display: flex; gap: 2px; height: 10px; transform-origin: 0 50%; }
.bar i { flex: 0 1 0; min-width: 4px; border-radius: 1.5px; background: linear-gradient(rgb(255 255 255 / .13), rgb(0 0 0 / .07)), var(--c); }
.bar i:first-child { border-radius: 4px 1.5px 1.5px 4px; }
.bar i:last-child { border-radius: 1.5px 4px 4px 1.5px; }
.bar i:only-child { border-radius: 4px; }
.bar.none { height: 2px; background: color-mix(in srgb, var(--ink) 14%, transparent); }
.way { display: block; width: 104px; height: 58px; padding: 2px; box-sizing: border-box; }
/* 展开出来的单次：各栏照样对齐，不重复画图，字小一号。 */
.part { min-height: 54px; padding-block: 5px; }
.part .who b { font-size: var(--fs-sm); font-weight: 400; font-variant-numeric: tabular-nums; }
.part .km, .part .min { font-size: var(--fs-md); }
.part .bar { height: 6px; }
.part .way { height: 40px; }
@media (max-width: 980px) {
  .row { grid-template-columns: 48px minmax(0, 1.2fr) 108px 88px minmax(0, 1fr); gap: 14px; }
  .way { display: none; }
}
@media (max-width: 680px) {
  .row { grid-template-columns: 44px minmax(0, 1fr) auto auto; gap: 8px 12px; padding: 10px 4px; }
  .plate { width: 44px; height: 44px; }
  .km, .min { font-size: var(--fs-md); }
  .bar { grid-row: 2; grid-column: 2 / 5; margin-bottom: 4px; }
}
/* 手机宽度：名字独占一行，公里、分钟、色条排在下面。 */
@media (max-width: 480px) {
  .row { grid-template-columns: 44px auto auto minmax(0, 1fr); }
  .who { grid-column: 2 / 5; }
  .km { grid-row: 2; grid-column: 2; }
  .min { grid-row: 2; grid-column: 3; }
  .km:empty + .min { grid-column: 2; }
  .bar { grid-row: 3; grid-column: 2 / 5; }
}
@media (prefers-reduced-motion: reduce) { .turn { transition: none; } }
</style>

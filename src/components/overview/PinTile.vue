<script setup lang="ts">
/* 「我的指标」的一块磁贴（PinnedMetrics）。内容按 id 从父组件注入的那张表里取：换语言、数据刷新时只有磁贴
 * 自己重渲染，外面那层 TransitionGroup 不动、不再整排量位置（性能审计 11）。 */
import { computed, inject } from 'vue';
import { RouterLink } from 'vue-router';
import RollingNumber from '../RollingNumber.vue';
import Sparkline from '../Sparkline.vue';
import UsualRange from '../ask/UsualRange.vue';
import { pinHref, pinNumberText } from '../../lib/pinnedMetrics';
import { useMessages } from '../../i18n';
import { pinnedMetricsMessages } from './PinnedMetrics.i18n';
import { PIN_TILES } from './pinTiles';
import Icon from '../Icon.vue';
import { CONNECT_ROUTE } from '../../lib/advancedOnly';
import { advancedLockMessages } from './advancedLock.i18n';

const props = defineProps<{ id: string }>();
const t = useMessages(pinnedMetricsMessages);
const lock = useMessages(advancedLockMessages);
const tiles = inject(PIN_TILES)!;
const tile = computed(() => tiles.value.get(props.id)!);
</script>

<template>
  <!-- 灰态：只连官方授权、官方给不了的那一项。不写「近 N 天无记录」，说清缺的是哪条连接，点了去连。 -->
  <RouterLink :to="tile.locked ? CONNECT_ROUTE : pinHref(tile.metric)" data-morph-card data-avoid
    :class="['pin-tile', 'tone-card', { 'is-empty': tile.value === '—', 'is-locked': tile.locked }]" :style="{ '--tone': tile.tone }"
    :aria-label="tile.locked ? lock.aria(tile.label) : t.tileAria(tile.label, tile.value)">
    <span class="pin-label"><i class="pin-dot" aria-hidden="true"></i>{{ tile.label }}</span>
    <span class="pin-value"><strong><RollingNumber :value="tile.value" arrive /></strong><small v-if="tile.unit && tile.value !== '—'">{{ tile.unit }}</small><UsualRange class="pin-usual" :metric="tile.id" :format="(v: number) => pinNumberText(tile.metric, v)" /></span>
    <!-- 今天的读数不用再说「今天」；不是今天的才写是哪天。 -->
    <span v-if="tile.locked || tile.when || !tile.spark.length" class="pin-when">{{ tile.locked ? lock.lock : tile.when ?? tile.coverage }}</span>
    <Sparkline v-if="tile.spark.length > 1" class="pin-spark" fill :values="tile.spark" :color="tile.tone" :label="`${tile.label} · ${tile.coverage}`" />
    <!-- 没有记录不画线（不编数据），留一块和曲线同高的浅槽，几块磁贴照样齐平。 -->
    <span v-else class="pin-spark pin-spark-empty" aria-hidden="true"><Icon v-if="tile.locked" name="key" :size="18" /></span>
  </RouterLink>
</template>

<style scoped>
/* 底色、描边走 .tone-card（styles/material.css）；曲线吃掉中间剩下的高度，同一行的两块齐平。 */
.pin-tile {
  position: relative; display: flex; flex-direction: column; gap: 4px; min-height: calc(var(--tile, 190px) + var(--grow, 0px) / var(--rows, 1)); padding: 16px 18px 14px;
  color: inherit; text-decoration: none; transition: translate var(--dur-base) var(--ease-out), box-shadow var(--dur-base) ease;
}
.pin-tile:hover { translate: 0 -2px; }
/* 鼠标避让起作用时（PinnedMetrics 的 v-avoid）位移逐帧由它写，抬起也由它给：这里的位移过渡让开，不然会被拖慢。 */
[data-avoiding] > .pin-tile { transition: box-shadow var(--dur-base) ease; }
.pin-tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pin-label { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; color: var(--muted); font-size: var(--fs-sm); text-overflow: ellipsis; white-space: nowrap; }
.pin-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--tone); box-shadow: 0 0 8px color-mix(in srgb, var(--tone) 60%, transparent); }
.pin-value { display: flex; align-items: baseline; gap: 5px; }
.pin-value strong { color: var(--ink); font-family: var(--font-num); font-size: 32px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: -.01em; line-height: 1.12; }
.pin-value small { color: var(--muted); font-size: var(--fs-sm); }
.pin-when { color: var(--subtle); font-size: var(--fs-xs); }
.pin-spark { flex: 1 1 64px; min-height: 64px; margin-top: 4px; }
.pin-spark-empty { display: grid; place-items: center; color: var(--subtle); border-radius: 10px;
  background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--ink) 4%, transparent) 0 6px, transparent 6px 12px); }
.pin-tile.is-empty { background: var(--mat-card); }
.pin-tile.is-empty .pin-value strong { color: var(--subtle); }
.pin-tile.is-locked .pin-label { color: var(--subtle); }
.pin-tile.is-locked .pin-dot { background: var(--subtle); }
.pin-tile.is-empty .pin-dot { box-shadow: none; opacity: .55; }

/* 新来的磁贴：先是一块灰底，类别色从底边往上漫满，再退成微光、内容浮上来。
   只动 transform（scaleY）和 opacity，合成器就能做。留下来的磁贴不重放。 */
.pin-tile::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(0deg, color-mix(in srgb, var(--tone) 34%, transparent), color-mix(in srgb, var(--tone) 12%, transparent));
  transform: scaleY(0); transform-origin: 50% 100%; opacity: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .just-pinned .pin-enter-active::after { animation: pin-flood 900ms cubic-bezier(.3, .7, .2, 1) both; }
  .just-pinned .pin-enter-active > * { animation: pin-content 900ms ease both; }
}
@keyframes pin-flood {
  0% { transform: scaleY(0); opacity: 1; }
  50% { transform: scaleY(1); opacity: 1; }
  100% { transform: scaleY(1); opacity: 0; }
}
@keyframes pin-content { 0%, 45% { opacity: 0; translate: 0 6px; } 100% { opacity: 1; translate: 0 0; } }

@media (max-width: 520px) { .pin-tile { min-height: 172px; padding: 14px; } }
.pin-usual { margin-left: 5px; }
</style>

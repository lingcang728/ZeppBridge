<script setup lang="ts">
/* 跟着手拨的数字：每一位是一根 0–9 竖条，值一变就滚过去，半路再变从此刻接着滚。
 * 数字以外的一段文字整段画，不逐字拆开：天城文这类字母拆开就连不上。
 * 和 RollingNumber 的分工：那边是读数换了、整段播一次；这里一秒可能变几十下，只靠 CSS 过渡，不量尺寸、不留旧影。 */
import { computed } from 'vue';

const props = defineProps<{ value: string }>();
const cells = computed(() => { const chars = props.value.match(/\d|\D+/g) ?? []; return chars.map((char, i) => ({ char, digit: /\d/.test(char) ? Number(char) : null, key: chars.length - i })); });
</script>

<template>
  <span class="roll-digits"><span class="said">{{ value }}</span><span class="cells" aria-hidden="true">
    <template v-for="cell in cells" :key="cell.key + (cell.digit === null ? cell.char : 'd')">
      <span v-if="cell.digit !== null" class="digit"><i :style="{ transform: `translateY(${-cell.digit * 10}%)` }"><b v-for="n in 10" :key="n">{{ n - 1 }}</b></i></span>
      <span v-else class="other">{{ cell.char }}</span>
    </template>
  </span></span>
</template>

<style scoped>
.roll-digits { position: relative; display: inline-block; line-height: 1.2; white-space: pre; }
.said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.cells { display: inline-flex; font-variant-numeric: tabular-nums; }
.digit { display: block; height: 1.2em; overflow: hidden; animation: digit-in 260ms ease; mask: linear-gradient(transparent, #000 14%, #000 86%, transparent); }
i { display: block; font-style: normal; transition: transform 700ms cubic-bezier(.22, 1, .36, 1); }
b { display: block; height: 1.2em; font-weight: inherit; text-align: center; }
.other { display: block; animation: digit-in 260ms ease; }
@keyframes digit-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { i { transition: none; } .digit, .other { animation: none; } }
</style>

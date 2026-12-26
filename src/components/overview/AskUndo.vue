<script setup lang="ts">
/* 刚回应的那张还能撤销五秒：「今天」标题右边的一枚小钮，图标外面那一圈走完就收起。
   标题那一行本来就空着，它来去不盖住卡，也不推动下面的内容。 */
import { ref, watch } from 'vue';
import Icon from '../Icon.vue';
import { answered, undo, UNDO_MS } from '../../composables/useAnswers';
import { useMessages } from '../../i18n';
import { askStackMessages } from './AskStack.i18n';

const t = useMessages(askStackMessages);
/** 接连回应两张：换成新的一枚，那一圈从头走。 */
const noteKey = ref(0);
watch(answered, () => { noteKey.value += 1; }, { flush: 'sync' });
let undoing = false;
const takeBack = async () => {
  if (undoing) return;
  undoing = true;
  try { await undo(); } finally { undoing = false; }
};
</script>

<template>
  <span class="undo-spot">
    <Transition name="undo">
      <button v-if="answered" :key="noteKey" type="button" class="ask-undo" :style="{ '--left': `${UNDO_MS}ms` }" @click="takeBack">
        <span class="ask-clock" aria-hidden="true"><svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" /><circle cx="15" cy="15" r="13" pathLength="1" class="left" /></svg><Icon name="undo" :size="13" /></span>{{ t.undo }}
      </button>
    </Transition>
  </span>
</template>

<style scoped>
.undo-spot { display: grid; margin-inline-start: auto; }
.ask-undo { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 16px 0 5px; border: 0; border-radius: 999px;
  background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: 700 var(--fs-sm) var(--font-sans); cursor: pointer; }
.ask-undo:hover { filter: brightness(1.06); }
.ask-undo:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 还能撤销多久：图标外面那一圈从头退到尾，退完就收起。一秒走十小步，不逐帧重画。 */
.ask-clock { position: relative; display: grid; place-items: center; width: 26px; height: 26px; }
.ask-clock > svg:first-child { position: absolute; inset: 0; rotate: -90deg; }
.ask-clock circle { fill: none; stroke: color-mix(in srgb, var(--ink) 12%, transparent); stroke-width: 2.5; }
.ask-clock .left { stroke: var(--accent); stroke-linecap: round; stroke-dasharray: 1 1; animation: undo-left var(--left) steps(50) both; }
@keyframes undo-left { to { stroke-dashoffset: 1; } }
.undo-enter-active, .undo-leave-active { transition: opacity var(--dur-base) ease, translate var(--dur-base) var(--ease-out), scale var(--dur-base) var(--ease-out); }
.undo-enter-from, .undo-leave-to { opacity: 0; translate: 10px 0; scale: .92; }
</style>

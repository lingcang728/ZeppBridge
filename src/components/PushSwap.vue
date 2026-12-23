<script setup lang="ts">
/* 换一项时，旧的往一边让开、新的从另一边挤进来：往后一项从右边来，往前一项从左边来。
   旧的先走掉大半，新的才亮起来，两份字不叠在一起。`at` 是第几项，`k` 变了才换。 */
import { ref, watch } from 'vue';

const props = defineProps<{ k: string | number; at: number }>();
const side = ref(1);
watch(() => props.at, (now, before) => { side.value = now < before ? -1 : 1; }, { flush: 'sync' });
</script>

<template>
  <div class="push-swap" :style="{ '--side': side }"><Transition name="push"><div :key="k" class="push-item"><slot /></div></Transition></div>
</template>

<style scoped>
.push-swap { display: grid; min-width: 0; }
.push-item { grid-area: 1 / 1; min-width: 0; }
.push-enter-active { transition: transform 420ms var(--ease-out) 70ms, opacity 240ms ease 110ms; }
.push-leave-active { transition: transform 200ms cubic-bezier(.5, 0, .8, .4), opacity 150ms ease; pointer-events: none; }
.push-enter-from { opacity: 0; transform: translateX(calc(var(--side) * 56px)); }
.push-leave-to { opacity: 0; transform: translateX(calc(var(--side) * -44px)); }
@media (prefers-reduced-motion: reduce) { .push-enter-active, .push-leave-active { transition: none; } }
</style>

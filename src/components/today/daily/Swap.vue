<script setup lang="ts">
/**
 * 面板里换一块内容（页签、步骤、挑了另一件事）：旧的让开、新的同时进来，中间没有空板。
 * 旧的那块脱离排版，高度一次到位，弹窗的玻璃自己走过去。`back`：往回走时从另一边进。
 * `cut`：外面已经有一段动画在换这一屏，这里直接换掉，不叠第二段。
 */
defineProps<{ id: string | number; back?: boolean; cut?: boolean }>();
</script>

<template>
  <div :class="['swap', { back }]">
    <Transition name="swap" :css="!cut"><div :key="id" class="swap-in"><slot /></div></Transition>
  </div>
</template>

<style scoped>
.swap { position: relative; display: grid; min-width: 0; --shift: 18px; }
.swap.back { --shift: -18px; }
.swap-in { min-width: 0; }
.swap-enter-active { transition: opacity 280ms ease 60ms, transform 420ms var(--ease-out); }
.swap-leave-active { position: absolute; inset: 0 0 auto; transition: opacity 180ms ease, transform 420ms var(--ease-out); pointer-events: none; }
.swap-enter-from { opacity: 0; transform: translateX(var(--shift)); }
.swap-leave-to { opacity: 0; transform: translateX(calc(var(--shift) * -1)); }
@media (prefers-reduced-motion: reduce) { .swap-enter-active, .swap-leave-active { transition: none; } }
</style>

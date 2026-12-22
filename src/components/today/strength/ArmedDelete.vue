<script setup lang="ts">
/* 删掉就没了的东西：第一下展开成「删除」，再点一下才删；三秒不点收回去。 */
import { onBeforeUnmount, ref } from 'vue';
import Icon from '../../Icon.vue';

defineProps<{ label: string; name: string; disabled?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const armed = ref(false);
let timer = 0;
const disarm = () => { armed.value = false; window.clearTimeout(timer); };
const press = () => {
  if (armed.value) { disarm(); emit('confirm'); return; }
  armed.value = true;
  window.clearTimeout(timer);
  timer = window.setTimeout(disarm, 3000);
};
onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <button type="button" :class="['armed-delete', { armed }]" :disabled="disabled" :aria-label="`${label} ${name}`" @click.stop="press" @blur="disarm">
    <Icon name="trash" :size="16" /><span v-if="armed" aria-hidden="true">{{ label }}</span>
  </button>
</template>

<style scoped>
.armed-delete { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; min-width: 34px; height: 34px; padding: 0 9px; border: 0; border-radius: 999px;
  background: transparent; color: var(--subtle); font: inherit; font-size: var(--fs-xs); white-space: nowrap; cursor: pointer; transition: background-color 180ms ease, color 180ms ease; }
.armed-delete:hover, .armed-delete:focus-visible, .armed-delete.armed { background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); }
.armed-delete:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.armed-delete:disabled { opacity: .5; cursor: default; }
@media (prefers-reduced-motion: reduce) { .armed-delete { transition: none; } }
</style>

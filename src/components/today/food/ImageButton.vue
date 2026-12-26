<script setup lang="ts">
/* 选一张图：点开系统的文件框，或者直接 Ctrl+V 粘贴截图。 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { imageIn } from '../../../lib/food/photo';

const props = defineProps<{ disabled?: boolean; /** 只认点，不接粘贴：同一屏上另有一处在收图。 */ clickOnly?: boolean }>();
const emit = defineEmits<{ picked: [file: File] }>();
const input = ref<HTMLInputElement | null>(null);
const chosen = () => {
  const file = input.value?.files?.[0];
  if (input.value) input.value.value = '';
  if (file) emit('picked', file);
};
const pasted = (event: ClipboardEvent) => {
  const file = props.disabled || props.clickOnly ? null : imageIn(event.clipboardData);
  if (file) { event.preventDefault(); emit('picked', file); }
};
onMounted(() => document.addEventListener('paste', pasted));
onBeforeUnmount(() => document.removeEventListener('paste', pasted));
</script>

<template>
  <button type="button" :disabled="disabled" @click="input?.click()">
    <slot />
    <input ref="input" class="file" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif" tabindex="-1" aria-hidden="true" @click.stop @change="chosen">
  </button>
</template>

<style scoped>
.file { display: none; }
</style>

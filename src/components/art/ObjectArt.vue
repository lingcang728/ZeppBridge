<script setup lang="ts">
/* 实物图：一张透明底的图，投影由 CSS 加，深浅主题共用一套图。
 * 小于 40px 时看不清细节，调用方应改用 Icon.vue 的线条图标。 */
import { computed } from 'vue';
import { OBJECT_ART } from '../../lib/objectArt';

defineOptions({ name: 'ObjectArt' });
const props = withDefaults(defineProps<{
  /** src/assets/objects 下的文件名（不带后缀），如 `drink-latte`。 */
  name: string;
  size?: number;
  /** 图旁边没有文字说明时才给；旁边已经写了名字就留空，读屏不重复念。 */
  alt?: string;
  flat?: boolean;
}>(), { size: 96, alt: '', flat: false });
const source = computed(() => OBJECT_ART[props.name]);
</script>

<template>
  <img v-if="source" :class="['object-art', { 'is-flat': flat }]" :src="source" :alt="alt" :width="size" :height="size" draggable="false" decoding="async">
</template>

<style scoped>
.object-art { display: block; flex: none; object-fit: contain; user-select: none; filter: drop-shadow(0 10px 10px var(--object-shadow)); }
.object-art.is-flat { filter: none; }
</style>

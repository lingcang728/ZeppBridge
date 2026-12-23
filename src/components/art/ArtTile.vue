<script setup lang="ts">
/* 实物图的小底座：一块中性浅板托着图，深色主题下黑色的器材也看得清轮廓。
 * 颜色只留给数据，底座不跟类别走。板是不透明的，压在线上时线从背后穿过去。 */
import ObjectArt from './ObjectArt.vue';

defineOptions({ name: 'ArtTile' });
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 48 });
</script>

<template>
  <span class="art-tile" :style="{ width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.3)}px` }" aria-hidden="true">
    <ObjectArt :name="name" :size="Math.round(size * 0.84)" flat />
  </span>
</template>

<style scoped>
.art-tile { display: inline-grid; flex: none; place-items: center; background: var(--object-plate); }
</style>

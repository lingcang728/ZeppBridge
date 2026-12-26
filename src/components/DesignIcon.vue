<script setup lang="ts">
/**
 * 品牌类图标：应用图标、品牌 Z 标、Zepp Cloud。
 * 应用图标和品牌 Z 标就是品牌本身，一律用原图（assets/design-icons），不重画。
 * Zepp Cloud 是一朵画好的云，前面叠品牌 Z 标原图。
 *
 * 类别图标不走这里：它们由 GlyphTile 用 Icon.vue 的图形画（lib/glyphs.ts）。DesignIconName 仍是
 * 那张表的键名，所以名字留着，但只有下面三个有图。
 */
import { computed } from 'vue';
import { OBJECT_ART } from '../lib/objectArt';
import appIcon from '../assets/design-icons/app-icon.png';
import brandMark from '../assets/design-icons/brand-mark.png';

export type DesignIconName =
  | 'ai-ready'
  | 'app-icon'
  | 'auto-sync'
  | 'body-activity'
  | 'calories'
  | 'brand-mark'
  | 'browser-login'
  | 'chevron-right'
  | 'cloud-output'
  | 'database'
  | 'document'
  | 'handoff'
  | 'health-watch'
  | 'heart-rate'
  | 'maintenance'
  | 'manual-entry'
  | 'outdoor-cycling'
  | 'outdoor-run'
  | 'overview'
  | 'pace'
  | 'power'
  | 'stride'
  | 'contact'
  | 'oscillation'
  | 'ratio'
  | 'ascent'
  | 'descent'
  | 'private'
  | 'profile'
  | 'recovery'
  | 'resting-heart-rate'
  | 'secure'
  | 'settings'
  | 'sleep'
  | 'sleep-waves'
  | 'steps'
  | 'structured-data'
  | 'training-load'
  | 'verified'
  | 'vo2-max'
  | 'zepp-cloud';

const props = withDefaults(defineProps<{
  name: DesignIconName;
  size?: number;
  alt?: string;
}>(), {
  size: 32,
  alt: '',
});

const isCloud = computed(() => props.name === 'zepp-cloud');
const source = computed(() => (props.name === 'app-icon' ? appIcon : brandMark));
</script>

<template>
  <svg
    v-if="isCloud"
    class="design-icon is-zepp-cloud"
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    :role="alt ? 'img' : undefined"
    :aria-label="alt || undefined"
    :aria-hidden="alt ? undefined : true"
    focusable="false"
  >
    <image :href="OBJECT_ART['zepp-cloud']" width="24" height="24" />
    <image :href="brandMark" x="6" y="6.9" width="12" height="12" />
  </svg>
  <img
    v-else
    class="design-icon"
    :src="source"
    :alt="alt"
    :width="size"
    :height="size"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :aria-hidden="alt ? undefined : true"
    draggable="false"
  />
</template>

<style scoped>
.design-icon {
  display: block;
  flex: 0 0 auto;
  max-width: none;
  object-fit: contain;
  overflow: visible;
  user-select: none;
  -webkit-user-drag: none;
}
</style>

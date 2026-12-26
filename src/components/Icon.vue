<script setup lang="ts">
import { computed } from 'vue';

export type IconName =
  | 'activity'
  | 'bike'
  | 'chevron-right'
  | 'gauge'
  | 'battery-heart'
  | 'wrench'
  | 'timeline-flag'
  | 'arrow-left'
  | 'arrow-right'
  | 'bars'
  | 'bell'
  | 'box'
  | 'cards'
  | 'braces'
  | 'dots'
  | 'edit'
  | 'globe'
  | 'help'
  | 'key'
  | 'mail'
  | 'map'
  | 'mountain'
  | 'pin'
  | 'plus'
  | 'ring'
  | 'search'
  | 'scissors'
  | 'send'
  | 'star'
  | 'table'
  | 'user'
  | 'training-load'
  | 'check'
  | 'book'
  | 'chevron-down'
  | 'circle-check'
  | 'clock'
  | 'calendar'
  | 'cloud'
  | 'compass'
  | 'copy'
  | 'database'
  | 'download'
  | 'eye-off'
  | 'export'
  | 'external'
  | 'file'
  | 'flame'
  | 'fit'
  | 'folder'
  | 'gear'
  | 'grid'
  | 'heart'
  | 'heart-rest'
  | 'heart-max'
  | 'hrv'
  | 'info'
  | 'link'
  | 'lock'
  | 'monitor'
  | 'moon'
  | 'pace'
  | 'refresh'
  | 'run'
  | 'shield'
  | 'sliders'
  | 'spark'
  | 'spo2'
  | 'steps'
  | 'stress'
  | 'sun'
  | 'theme-dark'
  | 'theme-light'
  | 'theme-system'
  | 'swim'
  | 'sync'
  | 'terminal'
  | 'trash'
  | 'undo'
  | 'vo2'
  | 'warning'
  | 'watch'
  | 'wifi'
  | 'bolt'
  | 'stride'
  | 'contact'
  | 'oscillation'
  | 'ratio'
  | 'ascent'
  | 'descent'
  | 'dumbbell'
  | 'x';

const props = withDefaults(defineProps<{ name: IconName; size?: number; stroke?: number }>(), {
  size: 18,
  stroke: 1.6,
});

// Keep the local icon family optically consistent while retaining the public
// `stroke` prop for callers that need a slightly lighter/heavier outline.
/** 健康和运动类图标是同一套单线画法：不填色、不分深浅、不带装饰，整个图标就是一条路径。 */
const LINES: Partial<Record<IconName, string>> = {
  run: 'M17.2 4.7a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0ZM7.2 10.8l2.7-2.9 4 1.1-2.5 4.6 3.2 2.6-.7 4.5M11.4 13.6l-1.5 3.6H5.8M13.9 9l1.9 2.8h3.3',
  bars: 'M4 19.5h16M6.5 16v-3M12 16V9M17.5 16V5',
  flame: 'M12.3 3.5c.6 3.2 4.9 5 4.9 9.9a5.2 5.2 0 0 1-10.4 0c0-2 .9-3.4 2.1-4.7.3 1.5.9 2.3 1.8 2.7-.2-3 .1-5.6 1.6-7.9Z',
  heart: 'M12 19.8s-8.3-4.9-8.3-10.6A4.5 4.5 0 0 1 12 6.8a4.5 4.5 0 0 1 8.3 2.4c0 5.7-8.3 10.6-8.3 10.6Z',
  'heart-rest': 'M12 19.8s-8.3-4.9-8.3-10.6A4.5 4.5 0 0 1 12 6.8a4.5 4.5 0 0 1 8.3 2.4c0 5.7-8.3 10.6-8.3 10.6ZM9.2 12.2h5.6',
  'heart-max': 'M12 19.8s-8.3-4.9-8.3-10.6A4.5 4.5 0 0 1 12 6.8a4.5 4.5 0 0 1 8.3 2.4c0 5.7-8.3 10.6-8.3 10.6Zm-2.7-6.3 2.7-2.7 2.7 2.7',
  moon: 'M20 14.4A8.2 8.2 0 1 1 9.6 4 6.6 6.6 0 0 0 20 14.4Z',
  spo2: 'M12 3.5c2 2.9 5.8 6.3 5.8 10.3a5.8 5.8 0 0 1-11.6 0c0-4 3.8-7.4 5.8-10.3ZM12 16.8a3 3 0 0 0 3-3',
  steps: 'M3.5 16.8V8.2c0-.7.9-1 1.3-.4.9 1.3 2.7 1.5 3.9.5l.9-.7 5.1 5.2c.6.6 1.3.9 2.1 1l1.7.2c1.2.2 2.1 1.2 2.1 2.4v.4a1.3 1.3 0 0 1-1.3 1.3H4.8a1.3 1.3 0 0 1-1.3-1.3ZM3.7 14.8h16.4M10.4 11.2l1.5-1.3M12.7 13.2l1.4-1.3',
  stress: 'M3 12c1.5-4.5 3-4.5 4.5 0s3 4.5 4.5 0 3-4.5 4.5 0 3 4.5 4.5 0',
  vo2: 'M12 3.5v7l-2.5 2M12 10.5l2.5 2M9.5 7.9c-.9-.7-2-.3-2.7.7-1.9 2.8-3.3 6-3.3 8.9 0 1.9 1.3 2.7 3 2.2l1.5-.4c.9-.3 1.5-1.1 1.5-2.1ZM14.5 7.9c.9-.7 2-.3 2.7.7 1.9 2.8 3.3 6 3.3 8.9 0 1.9-1.3 2.7-3 2.2l-1.5-.4c-.9-.3-1.5-1.1-1.5-2.1Z',
  watch: 'M9.5 6.5a3 3 0 0 0-3 3v5a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3v-5a3 3 0 0 0-3-3ZM9 6.5l.5-3h5l.5 3M9 17.5l.5 3h5l.5-3M12 9.8V12l1.6 1',
  'battery-heart': 'M6 7h10a2.5 2.5 0 0 1 2.5 2.5v5A2.5 2.5 0 0 1 16 17H6a2.5 2.5 0 0 1-2.5-2.5v-5A2.5 2.5 0 0 1 6 7ZM21 10.5v3M7 10.2v3.6M10 10.2v3.6M13 10.2v3.6',
  wrench: 'M15.2 4.4a4.4 4.4 0 0 0-5.3 5.6L4.6 15.3a1.9 1.9 0 0 0 2.7 2.7l5.3-5.3a4.4 4.4 0 0 0 5.6-5.3l-2.6 2.6-2.4-.5-.5-2.4 2.5-2.7Z',
  'timeline-flag': 'M3.5 19h17M12 19V5M12 5.5h6l-1.8 2.6 1.8 2.6h-6',
  dumbbell: 'M8.6 12h6.8M6.6 7H7a1.6 1.6 0 0 1 1.6 1.6v6.8A1.6 1.6 0 0 1 7 17h-.4A1.6 1.6 0 0 1 5 15.4V8.6A1.6 1.6 0 0 1 6.6 7ZM17 7h.4A1.6 1.6 0 0 1 19 8.6v6.8a1.6 1.6 0 0 1-1.6 1.6H17a1.6 1.6 0 0 1-1.6-1.6V8.6A1.6 1.6 0 0 1 17 7ZM2.5 10.2v3.6M21.5 10.2v3.6',
  activity: 'M17.2 4.7a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0ZM7.2 10.8l2.7-2.9 4 1.1-2.5 4.6 3.2 2.6-.7 4.5M11.4 13.6l-1.5 3.6H5.8M13.9 9l1.9 2.8h3.3',
  'training-load': 'M4 19.5h16M6.5 16v-3M12 16V9M17.5 16V5',
};

/** 取自 Lucide（ISC，见 NOTICE）。它画到 24 格的边，这里缩到和上面那套一样大，线宽照旧。 */
const LUCIDE: Partial<Record<IconName, string>> = {
  bolt: 'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z',
  stride: 'M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0ZM14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2',
  contact: 'M12 17V3M6 11l6 6 6-6M19 21H5',
  oscillation: 'M12 2v20M8 18l4 4 4-4M8 6l4-4 4 4',
  ratio: 'M19 5 5 19M9 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM20 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  mountain: 'm8 3 4 8 5-5 5 15H2L8 3z',
  ascent: 'M16 7h6v6M22 7l-8.5 8.5-5-5L2 17',
  scissors: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8.12 8.12 12 12M20 4 8.12 15.88M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM14.8 14.8 20 20',
  descent: 'M16 17h6v-6M22 17l-8.5-8.5-5 5L2 7',
};
const LUCIDE_SCALE = 0.86;

const stroke = computed(() => Math.min(1.75, Math.max(1.5, props.stroke)));
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
  >
    <path v-if="LINES[name]" :d="LINES[name]" :stroke-width="stroke" />
    <path v-else-if="LUCIDE[name]" :d="LUCIDE[name]" :stroke-width="stroke / LUCIDE_SCALE" :transform="`translate(12 12) scale(${LUCIDE_SCALE}) translate(-12 -12)`" />
    <path v-else-if="name === 'arrow-left'" d="M19 12H5m6-6-6 6 6 6" :stroke-width="stroke" />
    <path v-else-if="name === 'arrow-right'" d="M5 12h14m-6-6 6 6-6 6" :stroke-width="stroke" />
    <path v-else-if="name === 'book'" d="M12 6.2C10.4 4.9 7.6 4.4 4 4.6v13.2c3.6-.2 6.4.3 8 1.6 1.6-1.3 4.4-1.8 8-1.6V4.6c-3.6-.2-6.4.3-8 1.6Zm0 0v13.2" :stroke-width="stroke" />
    <path v-else-if="name === 'check'" d="m5 12 4 4L19 6" :stroke-width="stroke" />
    <path v-else-if="name === 'chevron-down'" d="m6 9 6 6 6-6" :stroke-width="stroke" />
    <g v-else-if="name === 'circle-check'">
      <circle cx="12" cy="12" r="8.5" :stroke-width="stroke" />
      <path d="m8.2 12 2.4 2.4 5.2-5.2" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'clock'">
      <circle cx="12" cy="12" r="8.2" :stroke-width="stroke" />
      <path d="M12 7.5V12l3.2 2" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'cloud'" d="M7.1 18h9.5a4.4 4.4 0 0 0 .6-8.76A5.5 5.5 0 0 0 6.6 8.5 4.75 4.75 0 0 0 7.1 18Z" :stroke-width="stroke" />
    <g v-else-if="name === 'compass'">
      <circle cx="12" cy="12" r="8.5" :stroke-width="stroke" />
      <path d="m15.5 8.5-5 2-2 5 5-2 2-5Z" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </g>
    <g v-else-if="name === 'copy'">
      <rect x="8" y="8" width="11" height="11" rx="2" :stroke-width="stroke" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'database'" d="M4 6c0-1.1 3.58-2 8-2s8 .9 8 2-3.58 2-8 2-8-.9-8-2Zm0 0v6c0 1.1 3.58 2 8 2s8-.9 8-2V6m-16 6v6c0 1.1 3.58 2 8 2s8-.9 8-2v-6" :stroke-width="stroke" />
    <path v-else-if="name === 'download'" d="M12 4v11m0 0 4-4M12 15 8 11M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" :stroke-width="stroke" />
    <path v-else-if="name === 'eye-off'" d="M4 4l16 16M9.9 5.9A9.6 9.6 0 0 1 12 5.6c5 0 8.2 4 9.2 6.4a12 12 0 0 1-2.7 3.7M6.3 7.6A12.3 12.3 0 0 0 2.8 12c1 2.4 4.2 6.4 9.2 6.4 1.5 0 2.9-.4 4.1-1M9.8 10a3 3 0 0 0 4.2 4.2" :stroke-width="stroke" />
    <path v-else-if="name === 'export'" d="M12 15V4m0 0 4 4M12 4 8 8M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" :stroke-width="stroke" />
    <path v-else-if="name === 'external'" d="M14 5h5v5m0-5-8 8M17 13v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4" :stroke-width="stroke" />
    <path v-else-if="name === 'file'" d="M6 3.5h8l4 4V20H6V3.5Zm8 0v4h4M9 12h6m-6 3h6" :stroke-width="stroke" />
    <path v-else-if="name === 'fit'" d="M4.5 9V6.2c0-.9.8-1.7 1.7-1.7H9m6 0h2.8c.9 0 1.7.8 1.7 1.7V9m0 6v2.8c0 .9-.8 1.7-1.7 1.7H15m-6 0H6.2c-.9 0-1.7-.8-1.7-1.7V15" :stroke-width="stroke" />
    <path v-else-if="name === 'folder'" d="M3.5 7.5h6l1.6 2h9.4v7.8a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.5Zm0 2h17" :stroke-width="stroke" />
    <g v-else-if="name === 'gear'">
      <circle cx="12" cy="12" r="3" :stroke-width="stroke" />
      <path d="M12 4.2 13.1 6.6l2.6.2 1.4 2.2-.9 2.4.9 2.4-1.4 2.2-2.6.2L12 19.8l-1.1-2.4-2.6-.2-1.4-2.2.9-2.4-.9-2.4 1.4-2.2 2.6-.2L12 4.2Z" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'sliders'" d="M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M10 16v4" :stroke-width="stroke" />
    <path v-else-if="name === 'grid'" d="M4.5 4.5h6v6h-6Zm9 0h6v6h-6Zm-9 9h6v6h-6Zm9 0h6v6h-6Z" :stroke-width="stroke" />
    <path v-else-if="name === 'hrv'" d="M3 13h3l2-5 3 10 2.5-6H21" :stroke-width="stroke" />
    <g v-else-if="name === 'info'">
      <circle cx="12" cy="12" r="8.5" :stroke-width="stroke" />
      <path d="M12 10.7v5m0-7.7v.1" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'link'" d="m9.5 14.5 5-5m-7.1 8.1-1 .1a3.5 3.5 0 0 1-3.2-5.8l2.2-2.2a3.5 3.5 0 0 1 5.8 1.1m1.3-3.5 1-.1a3.5 3.5 0 0 1 3.2 5.8l-2.2 2.2a3.5 3.5 0 0 1-5.8-1.1" :stroke-width="stroke" />
    <g v-else-if="name === 'lock'">
      <rect x="6" y="10" width="12" height="10" rx="2" :stroke-width="stroke" />
      <path d="M9 10V7.5a3 3 0 0 1 6 0V10" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'monitor'">
      <rect x="3.5" y="5" width="17" height="11" rx="2" :stroke-width="stroke" />
      <path d="M8 20h8M12 16v4" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'pace'">
      <circle cx="12" cy="13" r="7.2" :stroke-width="stroke" />
      <path d="M12 13 8.8 8.4M12 6V4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'refresh'" d="M20 11a8 8 0 0 0-13.7-4.9L4 8.4M4 4v4.4h4.4M4 13a8 8 0 0 0 13.7 4.9l2.3-2.3m0 4.4v-4.4h-4.4" :stroke-width="stroke" />
    <path v-else-if="name === 'shield'" d="M12 3.5 19 6v5.3c0 4.2-2.8 7.8-7 9.2-4.2-1.4-7-5-7-9.2V6l7-2.5Z" :stroke-width="stroke" />
    <path v-else-if="name === 'spark'" d="m12 3 1.2 5.8L19 10l-5.8 1.2L12 17l-1.2-5.8L5 10l5.8-1.2L12 3Zm6 13 .5 2.5L21 19l-2.5.5L18 22l-.5-2.5L15 19l2.5-.5L18 16Z" :stroke-width="stroke" />
    <!-- 主题三枚：填色的小图，太阳是暖黄、月亮是淡紫，跟随系统是两样各一半。 -->
    <g v-else-if="name === 'theme-light'" stroke="none">
      <path d="M12 .9 14 4.6l4-1.4-.5 4.2 4.1 1.1-2.4 3.5 2.4 3.5-4.1 1.1.5 4.2-4-1.4-2 3.7-2-3.7-4 1.4.5-4.2-4.1-1.1L4.8 12 2.4 8.5l4.1-1.1L6 3.2l4 1.4L12 .9Z" fill="#ffd27a" />
      <circle cx="12" cy="12" r="5.3" fill="#f59f1b" />
    </g>
    <g v-else-if="name === 'theme-dark'" stroke="none">
      <path d="M20.6 14.9A9.2 9.2 0 1 1 9.7 3.1a7.6 7.6 0 0 0 10.9 11.8Z" fill="#8f9bf0" />
      <path d="M18.2 3.2c.3 2 .9 2.6 2.9 2.9-2 .3-2.6.9-2.9 2.9-.3-2-.9-2.6-2.9-2.9 2-.3 2.6-.9 2.9-2.9Z" fill="#ffd27a" />
    </g>
    <g v-else-if="name === 'theme-system'" stroke="none">
      <path d="M12 2.6a9.4 9.4 0 0 0 0 18.8V2.6Z" fill="#f5ac35" />
      <path d="M12 2.6a9.4 9.4 0 0 1 0 18.8V2.6Z" fill="#6f7de0" />
      <path d="M12 7.4a4.6 4.6 0 0 0 0 9.2V7.4Z" fill="#ffe3ab" />
      <path d="M12 7.4a4.6 4.6 0 0 1 0 9.2V7.4Z" fill="#c9d0ff" />
    </g>
    <g v-else-if="name === 'sun'">
      <circle cx="12" cy="12" r="3.5" :stroke-width="stroke" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'sync'" d="M20 7v4h-4M4 17v-4h4m11.1-2A7.5 7.5 0 0 0 6.2 7L4 9m16 6-2.2 2a7.5 7.5 0 0 1-12.9-4" :stroke-width="stroke" />
    <path v-else-if="name === 'terminal'" d="m5 7 5 5-5 5m7 0h7" :stroke-width="stroke" />
    <!-- 日历上打个勾：计划已经接回来了。 -->
    <path v-else-if="name === 'calendar'" d="M5 6.5h14v13H5zM5 10.5h14M9 4v4m6-4v4m-6 6.8 2.1 2.1 4-4.1" :stroke-width="stroke" />
    <path v-else-if="name === 'trash'" d="M5 7h14m-9 4v5m4-5v5M9 7V4h6v3m-9 0 1 13h10l1-13" :stroke-width="stroke" />
    <path v-else-if="name === 'warning'" d="m12 3 9 16H3L12 3Zm0 6v4m0 3v.1" :stroke-width="stroke" />
    <path v-else-if="name === 'wifi'" d="M3.5 8.8a13.4 13.4 0 0 1 17 0M6.5 12a8.6 8.6 0 0 1 11 0M9.4 15.2a4 4 0 0 1 5.2 0M12 18.7v.1" :stroke-width="stroke" />
    <path v-else-if="name === 'chevron-right'" d="m9 6 6 6-6 6" :stroke-width="stroke" />
    <g v-else-if="name === 'swim'">
      <circle cx="16.6" cy="6.4" r="1.9" fill="currentColor" stroke="none" />
      <path d="m5.5 12.6 4.2-3.4 3.4 2.6 3.6-2.4M3 16.4c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M3 20c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0" :stroke-width="stroke" stroke-linecap="round" stroke-linejoin="round" />
    </g>
    <g v-else-if="name === 'bike'">
      <circle cx="6" cy="16" r="3.6" :stroke-width="stroke" />
      <circle cx="18" cy="16" r="3.6" :stroke-width="stroke" />
      <path d="M6 16 9.5 9h6L18 16M9.5 9 12 16h-6m6.5-10h2.5m-5 3-1-3" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'gauge'">
      <path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0" :stroke-width="stroke" />
      <path d="m12 13.5 4-5" :stroke-width="stroke" />
      <circle cx="12" cy="13.8" r="1.4" fill="currentColor" stroke="none" />
    </g>
    <path v-else-if="name === 'x'" d="m6 6 12 12M18 6 6 18" :stroke-width="stroke" />
    <path v-else-if="name === 'undo'" d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" :stroke-width="stroke" />
    <path v-else-if="name === 'bell'" d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6Zm-8 9a2.2 2.2 0 0 0 4 0" :stroke-width="stroke" />
    <g v-else-if="name === 'help'">
      <circle cx="12" cy="12" r="8.5" :stroke-width="stroke" />
      <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2-2.4 3.4m0 2.9v.1" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'user'">
      <circle cx="12" cy="8.4" r="3.4" :stroke-width="stroke" />
      <path d="M5.2 19.6c.7-3.5 3.3-5.4 6.8-5.4s6.1 1.9 6.8 5.4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'plus'" d="M12 5v14M5 12h14" :stroke-width="stroke" />
    <g v-else-if="name === 'globe'">
      <circle cx="12" cy="12" r="8.5" :stroke-width="stroke" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5s1.2-6.2 3.6-8.5Z" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'edit'">
      <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5" :stroke-width="stroke" />
      <path d="M17.7 3.9a2 2 0 0 1 2.8 2.8L12 15.2l-3.7.9.9-3.7 8.5-8.5Z" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'mail'">
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.4" :stroke-width="stroke" />
      <path d="m4.2 7 7.8 5.8L19.8 7" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'key'">
      <circle cx="8" cy="15" r="4" :stroke-width="stroke" />
      <path d="m11 12 8.5-8.5M16 6l2.5 2.5M13.5 8.5 16 11" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="6.5" :stroke-width="stroke" />
      <path d="m20 20-4.4-4.4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'star'" d="m12 3.5 2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7L12 3.5Z" :stroke-width="stroke" />
    <path v-else-if="name === 'send'" d="m4.5 11 15-6.5-4.5 15-3.4-6.1L4.5 11Zm7.1 2.4 7.9-8.9" :stroke-width="stroke" />
    <g v-else-if="name === 'dots'" fill="currentColor" stroke="none">
      <circle cx="6" cy="12" r="1.15" />
      <circle cx="12" cy="12" r="1.15" />
      <circle cx="18" cy="12" r="1.15" />
    </g>
    <path v-else-if="name === 'braces'" d="M8.5 4.5C7 4.5 6.5 5.5 6.5 7v2.5c0 1.2-.7 2-2 2.5 1.3.5 2 1.3 2 2.5V17c0 1.5.5 2.5 2 2.5m7-15c1.5 0 2 1 2 2.5v2.5c0 1.2.7 2 2 2.5-1.3.5-2 1.3-2 2.5V17c0 1.5-.5 2.5-2 2.5" :stroke-width="stroke" />
    <g v-else-if="name === 'table'">
      <rect x="4" y="5" width="16" height="14" rx="2" :stroke-width="stroke" />
      <path d="M4 10h16M10 10v9" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'map'">
      <path d="m9 4.5-5 2v13l5-2 6 2 5-2v-13l-5 2-6-2Zm0 0v13m6-11v13" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'pin'">
      <path d="M12 21s6.5-5.3 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.7 12 21 12 21Z" :stroke-width="stroke" />
      <circle cx="12" cy="10.3" r="2.3" :stroke-width="stroke" />
    </g>
    <g v-else-if="name === 'ring'">
      <circle cx="12" cy="12" r="8" :stroke-width="stroke" />
      <circle cx="12" cy="12" r="4.4" :stroke-width="stroke" />
    </g>
    <!-- 一叠牌：前面一张带方块花色，后面一张只露出左边和底边（线不交叉，小尺寸也干净）。 -->
    <g v-else-if="name === 'cards'" :stroke-width="stroke">
      <rect x="8.5" y="3.5" width="11.5" height="15" rx="2.2" />
      <path d="M8.5 7H6.2A2.2 2.2 0 0 0 4 9.2v10.6A2.2 2.2 0 0 0 6.2 22H14a2.2 2.2 0 0 0 2.2-2.2v-1.3" />
      <path d="m14.25 7.6 2.1 3.4-2.1 3.4-2.1-3.4 2.1-3.4Z" />
    </g>
    <g v-else-if="name === 'box'">
      <path d="M12 3.3 20 7.5v9L12 20.7 4 16.5v-9L12 3.3Zm-8 4.2 8 4.2 8-4.2M12 11.7v9" :stroke-width="stroke" />
    </g>
  </svg>
</template>

<style scoped>
svg {
  display: block;
  flex: 0 0 auto;
  overflow: visible;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>

<script setup lang="ts">
import { computed } from 'vue';

export type IconName =
  | 'activity'
  | 'bike'
  | 'chevron-right'
  | 'gauge'
  | 'battery-heart'
  | 'wrench'
  | 'week-bars'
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
  | 'cloud'
  | 'compass'
  | 'copy'
  | 'database'
  | 'download'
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
  | 'x';

const props = withDefaults(defineProps<{ name: IconName; size?: number; stroke?: number }>(), {
  size: 18,
  stroke: 1.6,
});

// Keep the local icon family optically consistent while retaining the public
// `stroke` prop for callers that need a slightly lighter/heavier outline.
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
    <g v-if="name === 'activity' || name === 'run'" fill="currentColor" stroke="none">
      <circle cx="15.8" cy="4.7" r="1.8" />
      <path d="M11.3 7.3c.4-.7 1.3-1 2-.6l3.1 1.8 2.2-.3c.9-.1 1.6.5 1.7 1.3.1.8-.5 1.6-1.3 1.7l-2.8.4-1.5-.8 1.3 2.1 2.3 2.8c.5.6.4 1.5-.2 2-.6.5-1.5.4-2-.2l-2.5-3-1.2 2.4 2.2 3.1c.5.7.3 1.6-.4 2.1-.7.5-1.6.3-2.1-.4l-2.7-3.9c-.3-.5-.3-1.1 0-1.6l2.1-4.3-1.6.8-1.1 2.3c-.4.8-1.3 1.1-2.1.7-.8-.4-1.1-1.3-.7-2.1l1.6-3.4c.1-.2.3-.4.5-.5l3.5-2.1Z" />
    </g>
    <path v-else-if="name === 'arrow-left'" d="M19 12H5m6-6-6 6 6 6" :stroke-width="stroke" />
    <path v-else-if="name === 'arrow-right'" d="M5 12h14m-6-6 6 6-6 6" :stroke-width="stroke" />
    <g v-else-if="name === 'bars' || name === 'training-load'" fill="currentColor" stroke="none">
      <rect x="4" y="13" width="4" height="7" rx="1" />
      <rect x="10" y="9" width="4" height="11" rx="1" />
      <rect x="16" y="5" width="4" height="15" rx="1" />
      <path d="m4.6 10.8 3.5-2.7 3 1.5 5.8-5" fill="none" stroke="currentColor" :stroke-width="stroke" />
    </g>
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
    <path v-else-if="name === 'export'" d="M12 15V4m0 0 4 4M12 4 8 8M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" :stroke-width="stroke" />
    <path v-else-if="name === 'external'" d="M14 5h5v5m0-5-8 8M17 13v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4" :stroke-width="stroke" />
    <path v-else-if="name === 'file'" d="M6 3.5h8l4 4V20H6V3.5Zm8 0v4h4M9 12h6m-6 3h6" :stroke-width="stroke" />
    <path v-else-if="name === 'flame'" d="M12 3s5 5.2 5 9.2A5 5 0 0 1 7 12c0-2.2 1.5-4.2 3-5.6-.2 1.8.4 3-1 4.2 2.4-.2 4.6-2 3-7.6Z" fill="currentColor" stroke="none" />
    <path v-else-if="name === 'fit'" d="M4.5 9V6.2c0-.9.8-1.7 1.7-1.7H9m6 0h2.8c.9 0 1.7.8 1.7 1.7V9m0 6v2.8c0 .9-.8 1.7-1.7 1.7H15m-6 0H6.2c-.9 0-1.7-.8-1.7-1.7V15" :stroke-width="stroke" />
    <path v-else-if="name === 'folder'" d="M3.5 7.5h6l1.6 2h9.4v7.8a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.5Zm0 2h17" :stroke-width="stroke" />
    <g v-else-if="name === 'gear'">
      <circle cx="12" cy="12" r="3" :stroke-width="stroke" />
      <path d="M12 4.2 13.1 6.6l2.6.2 1.4 2.2-.9 2.4.9 2.4-1.4 2.2-2.6.2L12 19.8l-1.1-2.4-2.6-.2-1.4-2.2.9-2.4-.9-2.4 1.4-2.2 2.6-.2L12 4.2Z" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'sliders'" d="M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M10 16v4" :stroke-width="stroke" />
    <path v-else-if="name === 'grid'" d="M4.5 4.5h6v6h-6Zm9 0h6v6h-6Zm-9 9h6v6h-6Zm9 0h6v6h-6Z" :stroke-width="stroke" />
    <path v-else-if="name === 'heart' || name === 'heart-rest'" d="M20.6 8.8c0 5-8.6 10-8.6 10s-8.6-5-8.6-10A4.6 4.6 0 0 1 12 6.3a4.6 4.6 0 0 1 8.6 2.5Z" fill="currentColor" stroke="none" />
    <g v-else-if="name === 'heart-max'" stroke="none">
      <path d="M20.6 8.8c0 5-8.6 10-8.6 10s-8.6-5-8.6-10A4.6 4.6 0 0 1 12 6.3a4.6 4.6 0 0 1 8.6 2.5Z" fill="currentColor" />
      <path d="M17.4 3.8v4.4m-2.2-2.2h4.4" fill="none" stroke="currentColor" :stroke-width="stroke" />
    </g>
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
    <g v-else-if="name === 'moon'">
      <path d="M16.8 13.6A6.4 6.4 0 0 1 8.6 5.2a6.8 6.8 0 1 0 9.4 9.6 6.2 6.2 0 0 1-1.2-1.2Z" fill="currentColor" stroke="none" />
      <path d="M16.4 5.2l.55 1.35L18.3 7.1l-1.35.55-.55 1.35-.55-1.35-1.35-.55 1.35-.55L16.4 5.2Z" fill="currentColor" stroke="none" />
      <path d="M20.2 9.1l.35.85.85.35-.85.35-.35.85-.35-.85-.85-.35.85-.35.35-.85Z" fill="currentColor" stroke="none" />
    </g>
    <g v-else-if="name === 'pace'">
      <circle cx="12" cy="13" r="7.2" :stroke-width="stroke" />
      <path d="M12 13 8.8 8.4M12 6V4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'refresh'" d="M20 11a8 8 0 0 0-13.7-4.9L4 8.4M4 4v4.4h4.4M4 13a8 8 0 0 0 13.7 4.9l2.3-2.3m0 4.4v-4.4h-4.4" :stroke-width="stroke" />
    <path v-else-if="name === 'shield'" d="M12 3.5 19 6v5.3c0 4.2-2.8 7.8-7 9.2-4.2-1.4-7-5-7-9.2V6l7-2.5Z" :stroke-width="stroke" />
    <path v-else-if="name === 'spark'" d="m12 3 1.2 5.8L19 10l-5.8 1.2L12 17l-1.2-5.8L5 10l5.8-1.2L12 3Zm6 13 .5 2.5L21 19l-2.5.5L18 22l-.5-2.5L15 19l2.5-.5L18 16Z" :stroke-width="stroke" />
    <g v-else-if="name === 'spo2'" stroke="none">
      <path d="M12 3.8c1.8 2.7 5.4 6.1 5.4 9.6a5.4 5.4 0 1 1-10.8 0c0-3.5 3.6-6.9 5.4-9.6Z" fill="currentColor" />
      <path d="M9.3 14.2c1.3 1.1 4.1 1.1 5.4 0" fill="none" stroke="currentColor" :stroke-width="stroke" />
    </g>
    <!-- 一左一右两只脚印：后面那只淡一档（双色），小尺寸也看得出是「走」。 -->
    <g v-else-if="name === 'steps'" fill="currentColor" stroke="none">
      <path d="M7.6 4.6c1.7 0 2.7 1.8 2.7 4.3 0 2.1-.8 3.4-1 4.8-.2 1.3.6 2.3.6 3.6a2.1 2.1 0 0 1-4.2.3c-.2-1.9-1.3-3.5-1.3-6.6 0-3.4 1.5-6.4 3.2-6.4Z" opacity=".38" />
      <path d="M16.4 2.6c-1.7 0-2.7 1.8-2.7 4.3 0 2.1.8 3.4 1 4.8.2 1.3-.6 2.3-.6 3.6a2.1 2.1 0 0 0 4.2.3c.2-1.9 1.3-3.5 1.3-6.6 0-3.4-1.5-6.4-3.2-6.4Z" />
    </g>
    <g v-else-if="name === 'stress'" fill="currentColor" stroke="none">
      <circle cx="12" cy="7" r="2.2" />
      <path d="M5.8 19c.4-3.9 2.5-6.1 6.2-6.1s5.8 2.2 6.2 6.1H5.8Z" />
    </g>
    <g v-else-if="name === 'sun'">
      <circle cx="12" cy="12" r="3.5" :stroke-width="stroke" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'sync'" d="M20 7v4h-4M4 17v-4h4m11.1-2A7.5 7.5 0 0 0 6.2 7L4 9m16 6-2.2 2a7.5 7.5 0 0 1-12.9-4" :stroke-width="stroke" />
    <path v-else-if="name === 'terminal'" d="m5 7 5 5-5 5m7 0h7" :stroke-width="stroke" />
    <path v-else-if="name === 'trash'" d="M5 7h14m-9 4v5m4-5v5M9 7V4h6v3m-9 0 1 13h10l1-13" :stroke-width="stroke" />
    <g v-else-if="name === 'vo2'">
      <path d="M3.8 7.1h2l2.1 8.2L10 7.1h2l-3 10H6.8l-3-10Z" fill="currentColor" stroke="none" />
      <circle cx="16.7" cy="13.8" r="3.1" :stroke-width="stroke" />
    </g>
    <path v-else-if="name === 'warning'" d="m12 3 9 16H3L12 3Zm0 6v4m0 3v.1" :stroke-width="stroke" />
    <!-- 手表（2026-10-12）：双色填充带高光——表带浅、表身实、表盘压暗，指针和左上角一道高光。 -->
    <g v-else-if="name === 'watch'" stroke="none">
      <path d="M8.7 3.4h6.6l.7 3.4H8Zm-.7 13.8h8l-.7 3.4H8.7Z" fill="currentColor" opacity=".42" />
      <rect x="6.2" y="6" width="11.6" height="12" rx="3.2" fill="currentColor" />
      <rect x="8" y="7.8" width="8" height="8.4" rx="2" fill="#000" opacity=".3" />
      <path d="M12 9.6V12l1.7 1.1" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M7.5 9.4a2.6 2.6 0 0 1 2.1-2.2" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.1" stroke-linecap="round" />
    </g>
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
    <!-- 身体状态：电量里一颗心——「恢复了多少」，不是刷新。 -->
    <g v-else-if="name === 'battery-heart'">
      <rect x="3.5" y="7" width="15" height="10" rx="2.6" :stroke-width="stroke" />
      <path d="M21 10.4v3.2" :stroke-width="stroke" />
      <rect x="5.6" y="9.1" width="10.8" height="5.8" rx="1.3" fill="currentColor" stroke="none" opacity=".28" />
      <path d="M11 14.2s-2.5-1.4-2.5-3.2A1.35 1.35 0 0 1 11 10.3a1.35 1.35 0 0 1 2.5.7c0 1.8-2.5 3.2-2.5 3.2Z" fill="currentColor" stroke="none" />
    </g>
    <!-- 高级与维护：扳手（维护）+ 一个小加号（更多选项）；设置本身仍是齿轮。 -->
    <g v-else-if="name === 'wrench'">
      <path d="M15.2 4.4a4.4 4.4 0 0 0-5.3 5.6L4.6 15.3a1.9 1.9 0 0 0 2.7 2.7l5.3-5.3a4.4 4.4 0 0 0 5.6-5.3l-2.6 2.6-2.4-.5-.5-2.4 2.5-2.7Z" fill="currentColor" stroke="none" opacity=".28" />
      <path d="M15.2 4.4a4.4 4.4 0 0 0-5.3 5.6L4.6 15.3a1.9 1.9 0 0 0 2.7 2.7l5.3-5.3a4.4 4.4 0 0 0 5.6-5.3l-2.6 2.6-2.4-.5-.5-2.4 2.5-2.7Z" :stroke-width="stroke" />
      <path d="M17 15.5v5m-2.5-2.5h5" :stroke-width="stroke" />
    </g>
    <!-- 这一周：七根柱子，最后一根（今天）实色加粗、顶上一个点。 -->
    <g v-else-if="name === 'week-bars'">
      <path d="M4.5 19.6h15" :stroke-width="stroke" />
      <path d="M5.5 17v-3M8 17v-5M10.5 17v-2.4M13 17v-6M15.5 17v-4" :stroke-width="stroke" opacity=".55" />
      <path d="M18.5 17V6.5" stroke-width="2.2" />
      <circle cx="18.5" cy="4.2" r=".9" fill="currentColor" stroke="none" />
    </g>
    <!-- 生活事件：时间线上立起一面小旗。 -->
    <g v-else-if="name === 'timeline-flag'">
      <path d="M3.5 18h17M12 18V5.5" :stroke-width="stroke" />
      <circle cx="6" cy="18" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="18" cy="18" r="1.5" fill="currentColor" stroke="none" />
      <path d="M12 6h5.2l-1.6 2.3 1.6 2.3H12" fill="currentColor" stroke="none" opacity=".28" />
      <path d="M12 6h5.2l-1.6 2.3 1.6 2.3H12" :stroke-width="stroke" />
    </g>
    <!-- 功率：一道闪电，淡填充加实线，和扳手同一套双色。 -->
    <g v-else-if="name === 'bolt'">
      <path d="M13.4 2.6 6.2 13h4.4l-1.2 8.4 8.4-11.6h-4.6l.2-7.2Z" fill="currentColor" opacity=".28" stroke="none" />
      <path d="M13.4 2.6 6.2 13h4.4l-1.2 8.4 8.4-11.6h-4.6l.2-7.2Z" :stroke-width="stroke" stroke-linejoin="round" />
    </g>
    <!-- 步幅：后脚淡、前脚实，底下一条尺。 -->
    <g v-else-if="name === 'stride'">
      <path d="M6.4 5.2c1.35 0 2.15 1.4 2.15 3.3 0 1.6-.65 2.6-.85 3.7-.15 1 .4 1.7.4 2.65a1.55 1.55 0 0 1-3.1.2c-.15-1.4-1-2.6-1-4.9 0-2.55 1.15-4.95 2.4-4.95Z" fill="currentColor" opacity=".38" stroke="none" />
      <path d="M16.8 3.4c-1.55 0-2.45 1.6-2.45 3.75 0 1.85.75 3 .95 4.2.2 1.1-.5 2-.5 3.15a1.85 1.85 0 0 0 3.7.25c.2-1.65 1.2-3.05 1.2-5.75 0-2.95-1.4-5.6-2.9-5.6Z" fill="currentColor" stroke="none" />
      <path d="M5.2 20.6h13.6M5.2 19.1v1.5M18.8 19.1v1.5" :stroke-width="stroke" stroke-linecap="round" />
    </g>
    <!-- 触地：地上一条线、淡一块接触面、上面一只实心脚。 -->
    <g v-else-if="name === 'contact'">
      <path d="M3.6 19.2h16.8" :stroke-width="stroke" stroke-linecap="round" />
      <ellipse cx="12.2" cy="17.5" rx="5.4" ry="1.45" fill="currentColor" opacity=".28" stroke="none" />
      <path d="M14.8 3.6c-1.6 0-2.55 1.65-2.55 3.9 0 1.95.75 3.1.95 4.4.18 1.15-.55 2.1-.55 3.25a1.95 1.95 0 0 0 3.9.28c.2-1.7 1.2-3.15 1.2-5.95 0-3.05-1.4-5.88-2.95-5.88Z" fill="currentColor" stroke="none" />
    </g>
    <!-- 垂直振幅：淡的竖轴、实心的双箭头和中点。 -->
    <g v-else-if="name === 'oscillation'">
      <path d="M12 5.4v13.2" :stroke-width="stroke" opacity=".4" stroke-linecap="round" />
      <path d="M12 3.2 9.3 6.1M12 3.2l2.7 2.9M12 20.8 9.3 17.9M12 20.8l2.7-2.9" :stroke-width="stroke" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none" />
    </g>
    <!-- 垂直比：基线上两根柱，高的淡、矮的实。 -->
    <g v-else-if="name === 'ratio'">
      <path d="M3.8 19.4h16.4" :stroke-width="stroke" stroke-linecap="round" />
      <rect x="6.2" y="5.4" width="4.4" height="14" rx="1.5" fill="currentColor" opacity=".32" stroke="none" />
      <rect x="13.2" y="10.6" width="4.4" height="8.8" rx="1.5" fill="currentColor" stroke="none" />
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
    <path v-else-if="name === 'mountain'" d="m3.5 18.5 5.5-9.5 3.2 5.4 2.3-3.4 6 7.5h-17Z" :stroke-width="stroke" />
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

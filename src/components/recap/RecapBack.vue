<script setup lang="ts">
/* 牌背：每张牌自己的像素图案。请柬上那叠小牌也用它。 */
import PixelCanvas from './PixelCanvas.vue';
import { inkOf, type CardLook } from '../../lib/recap/palette';
import { drawBack } from '../../lib/recap/pixel';

const props = defineProps<{ look: CardLook }>();
const draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => drawBack(ctx, width, height, props.look.art, inkOf(props.look));
</script>

<template><span class="recap-back" :style="{ background: look.bg }"><PixelCanvas :key="look.art + look.bg" :draw="draw" /></span></template>

<style scoped>
.recap-back { position: relative; display: block; width: 100%; height: 100%; }
</style>

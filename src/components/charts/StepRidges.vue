<script setup lang="ts">
/**
 * 步数的山（画法见 lib/stepRidges.ts）：量好自己有多大、等页面动画放完再长出来、把指针指着的那一格告诉外面。
 * 山占满给它的高度，默认插槽是山脚下的刻度，宽度和山对齐。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { formatNumber } from '../../lib/format';
import { afterMotion } from '../../lib/motion/budget';
import { createRidgeScene, DOT, type Ridge, type RidgeScene } from '../../lib/stepRidges';

const props = withDefaults(defineProps<{
  ridges: Ridge[];
  /** 选中的是第几座山（0 是最近的）。 */
  layer?: number;
  /** 每天的步数目标：给了就是一天一座峰，走到目标的那天才有雪。 */
  target?: number;
  lift?: number;
}>(), { layer: 0, target: undefined, lift: undefined });
const hovered = defineModel<number | null>('hovered', { default: null });

const frame = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const tags = ref<HTMLElement[]>([]);
/** 横竖各摆得下几颗点；取整到整颗点，刻度才对得准。 */
const size = ref({ columns: 0, rows: 0 });
let scene: RidgeScene | null = null;
const format = (value: number) => formatNumber(Math.round(value));
const measure = () => {
  const columns = Math.floor((frame.value?.clientWidth ?? 0) / DOT);
  const rows = Math.floor((frame.value?.clientHeight ?? 0) / DOT);
  if (columns && rows && (columns !== size.value.columns || rows !== size.value.rows)) size.value = { columns, rows };
};
const sized = new ResizeObserver(measure);
const build = () => {
  if (!canvas.value) return;
  scene?.dispose();
  scene = createRidgeScene(canvas.value, tags.value, format, { target: props.target, lift: props.lift });
  scene.resize(size.value.columns, size.value.rows);
  scene.pick(props.layer);
  scene.setRidges(props.ridges);
};
watch(frame, (el) => {
  if (!el) return;
  measure();
  sized.observe(el);
  void nextTick(() => afterMotion(() => { if (!scene) build(); }));
}, { flush: 'post' });
watch(size, (next) => scene?.resize(next.columns, next.rows));
watch(() => props.ridges, (next) => { scene?.setRidges(next); scene?.pick(props.layer); });
watch(() => props.layer, (next) => scene?.pick(next));
watch(() => props.target, () => { if (scene) build(); });
watch(hovered, (next) => scene?.point(next));
onBeforeUnmount(() => { sized.disconnect(); scene?.dispose(); });

const onMove = (event: PointerEvent) => {
  const box = canvas.value?.getBoundingClientRect();
  const count = props.ridges[0]?.cells.length ?? 0;
  if (!box?.width) return;
  const at = Math.floor(((event.clientX - box.left) / box.width) * count);
  hovered.value = at >= 0 && at < count ? at : null;
};
</script>

<template>
  <div class="ridges" @pointermove="onMove" @pointerleave="hovered = null">
    <div ref="frame" class="ridge-frame">
      <div class="ridge-plot" :style="{ width: `${size.columns * DOT}px`, height: `${size.rows * DOT}px` }" aria-hidden="true">
        <canvas ref="canvas" />
        <span v-for="tag in 4" :key="tag" ref="tags" class="ridge-tag"><b /></span>
      </div>
    </div>
    <div class="ridge-foot" :style="{ width: `${size.columns * DOT}px` }"><slot /></div>
  </div>
</template>

<style scoped>
.ridges { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-width: 0; min-height: 0; user-select: none; }
.ridge-frame { position: relative; min-width: 0; min-height: 0; }
.ridge-plot { position: absolute; bottom: 0; left: 0; }
.ridge-plot canvas { display: block; width: 100%; height: 100%; }
.ridge-tag { position: absolute; top: 0; left: 0; opacity: 0; pointer-events: none; transition: opacity .22s ease; }
.ridge-tag.show { opacity: 1; }
.ridge-tag b { position: absolute; bottom: 6px; left: 0; padding: 4px 9px; border-radius: 10px; background: var(--mat-card-solid); color: var(--ink); font: 700 var(--fs-sm)/1.1 var(--font-num); font-variant-numeric: tabular-nums; white-space: nowrap; transform: translateX(-50%); }
/* 山脚这一条就是坐标轴。 */
.ridge-foot { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); margin-top: 4px; border-top: 1px solid var(--mat-line-hover); }
@media (prefers-reduced-motion: reduce) { .ridge-tag { transition: none; } }
</style>

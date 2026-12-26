<script setup lang="ts">
/**
 * 交给 AI 舞台上的二级页（已保存的任务 / 寄出前检查 / 往返记录）开成一张浮起来的玻璃大卡（10-08 H18）。
 *
 * 已保存任务不再用遮罩硬切打开，而是卡片平滑展开、背景带高斯模糊。
 * 以前这几页是整页路由，用页面形变（usePageMorph）从胶囊长成整屏——垫底是一块不透明的底色，看上去就是一层黑幕盖过来。
 * 现在它们是 /ai 的子路由：舞台留在原处，身后一层**静态**毛玻璃 + 暗色只淡入淡出它自己；大卡从被点的那枚胶囊
 * 形变出来、关的时候原路形变回那枚胶囊——和履历页弹窗同一套窗口形变（lib/motion/sheet.ts，10-29 对齐）。点卡外、Esc、顶栏返回都是关。
 * 在大卡里从列表点进详情（往返记录 → 某一次）：卡不动，里面交叉淡化换内容。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import { onMotionEscape } from '../../lib/motion/interrupt';
import { openSheet } from '../../lib/motion/sheet';
import { useBridgeText } from './bridge/bridge.i18n';

const props = defineProps<{ name: string }>();
const router = useRouter();
const t = useBridgeText();
const root = ref<HTMLElement | null>(null);
const close = () => { void router.push('/ai'); };

/* 在 setup 里就登记：后登记的先问，里面的页（挑选、改名）自己的 Esc 要排在「关大卡」前面。
   光标在输入框里时不关：这一下是给输入框的（放弃改名、收起编辑），再按一次才关。 */
const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLElement && !!root.value?.contains(el) && el.matches('textarea, input[type="text"]');
};
const releaseEscape = onMotionEscape(() => {
  if (typing()) return false;
  close();
  return true;
});
onMounted(() => {
  if (root.value) openSheet(root.value, props.name);
});
onBeforeUnmount(releaseEscape);

const label = computed(() => t.value.close);
</script>

<template>
  <div ref="root" class="ai-sheet" role="dialog" aria-modal="true" :data-sheet-name="name">
    <div class="sheet-veil" aria-hidden="true" @click="close"></div>
    <section class="sheet-panel">
      <button type="button" class="sheet-close" :aria-label="label" @click="close"><Icon name="x" :size="16" /></button>
      <div class="sheet-body"><slot /></div>
    </section>
  </div>
</template>

<style scoped>
/* 盖住内容区、压在顶栏下面（顶栏 z-index 30，仍然能点：返回、换页都是关）。 */
.ai-sheet { position: fixed; inset: 0; z-index: 25; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; align-items: start; padding: 84px 24px 24px; pointer-events: none; }
/* 静态模糊 + 暗色：只淡入淡出它自己（祖先不做 opacity，免得变成模糊的取样边界）。 */
.sheet-veil { position: absolute; inset: 0; pointer-events: auto; background: color-mix(in srgb, var(--canvas) 46%, transparent);
  -webkit-backdrop-filter: blur(18px) saturate(1.1); backdrop-filter: blur(18px) saturate(1.1); }
.sheet-panel { position: relative; display: flex; width: min(960px, 100%); max-height: 100%; min-height: 0; pointer-events: auto; border: 1px solid var(--mat-glass-line); border-radius: 28px;
  background: var(--mat-glass-strong); box-shadow: var(--mat-glass-shadow), 0 40px 90px -40px rgb(var(--drop) / calc(.7 * var(--drop-k))); transform-origin: 50% 50%; }
/* 滚动区上下各让出圆角那么高；滚动条全局藏起来了（2026-11-13）。 */
.sheet-body { flex: 1 1 auto; min-width: 0; margin: 18px 6px 18px 0; overflow-y: auto; overscroll-behavior: contain; border-radius: 0;
  scrollbar-width: none; }
/* 里面的页照旧是「页」的版式，去掉整页才需要的上下留白。 */
.sheet-body :deep(.page) { padding-top: 4px; padding-bottom: 10px; }
/* 窄窗口里内容贴到卡边，标题行给右上角的关闭按钮让出位置。 */
@media (max-width: 1000px) { .sheet-body :deep(.page-header) { padding-inline-end: 36px; } }
.sheet-close { position: absolute; top: 14px; right: 14px; z-index: 2; display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 1px solid var(--mat-glass-line);
  border-radius: 50%; background: var(--mat-glass-strong); color: var(--muted); cursor: pointer; transition: color 140ms ease, scale 160ms ease; }
.sheet-close:hover { color: var(--ink); scale: 1.06; }
.sheet-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (max-width: 700px) { .ai-sheet { padding: 76px 10px 10px; } .sheet-panel { border-radius: 22px; } }
</style>
<!-- 大卡开着、收回还没落地时被点的那枚胶囊藏起来（lib/motion/sheet.ts）：窗口里有它的拷贝，不叠两份字。 -->
<style>
[data-sheet-source] { opacity: 0 !important; transition: none !important; }
</style>

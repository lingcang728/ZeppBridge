<script setup lang="ts">
import { onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue';
import { imeBusy } from '../lib/ime';
import { dialogFlight, originOf, type FlightOrigin } from '../lib/motion/dialogFlight';

const props = defineProps<{
  labelledby: string;
  maxWidth?: number;
  /** 从哪个元素长出来、缩回哪里（舞台上被点的那张牌）。不给就用打开它时聚焦的元素 / 最近一次按下的位置。
      牌是按 pointerdown 拖的、点开时焦点不在它身上：不显式给的话，关的时候会缩进刚点的「收起」按钮，看上去是凭空消失（10-13）。 */
  origin?: HTMLElement | null;
  /** 不画玻璃面板、不留内边距：信封这类自己就是「物件」的浮层用（components/letters/LetterEnvelope.vue）。 */
  bare?: boolean;
  /** 面板本身就是一块凹槽输入框（底色、圆角和页面里的输入框一样，没有内边距）：从一段文字原地展开成输入框用，
      比如运动详情里的 Zepp 备注（workout/WorkoutZeppNote.vue）。面板里不再套第二个带圆角的框，形变时窗口裁切
      只裁到这一个圆角矩形，不会把里面那块框的下沿切成一条直边、长够了才冒出圆角。 */
  field?: boolean;
}>();
const emit = defineEmits<{ (event: 'close'): void }>();
const panel = ref<HTMLElement | null>(null);
const backdrop = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;
let origin: FlightOrigin | null = null;
let leaving: { backdrop: HTMLElement; panel: HTMLElement } | null = null;

const isTopmost = () => {
  const dialogs = document.querySelectorAll('[data-modal-dialog]');
  return dialogs[dialogs.length - 1] === panel.value;
};
const focusableElements = () => Array.from(panel.value?.querySelectorAll<HTMLElement>(
  'button, a[href], input, select, textarea, [tabindex]',
) ?? []).filter((element) => element.tabIndex >= 0
  && !element.matches(':disabled') && !element.closest('[inert]') && element.getClientRects().length > 0);

const onKeydown = (event: KeyboardEvent) => {
  /* 输入法组字时的 Esc 是撤掉候选、Tab 可能是选词：交给输入法，不关弹窗、不挪焦点。 */
  if (!isTopmost() || imeBusy(event)) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  } else if (event.key === 'Tab') {
    const elements = focusableElements();
    const first = elements[0];
    const last = elements[elements.length - 1];
    if (!first) {
      event.preventDefault();
      panel.value?.focus();
    } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
};
const keepFocusInside = (event: FocusEvent) => {
  if (isTopmost() && !panel.value?.contains(event.target as Node)) panel.value?.focus();
};

watch(() => props.origin, (next) => {
  if (next) origin = originOf(next);
});

onMounted(() => {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // 从打开它的那个按钮里长出来，关的时候缩回去（lib/motion/dialogFlight.ts）。
  origin = originOf(props.origin ?? returnFocus);
  if (backdrop.value && panel.value) void dialogFlight.open(backdrop.value, panel.value, origin, () => emit('close'));
  // Start at the heading/content instead of scrolling a long dialog to its first action.
  panel.value?.focus({ preventScroll: true });
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('focusin', keepFocusInside);
});
onBeforeUnmount(() => {
  // 模板 ref 在卸载时会被清成 null，先把节点记下来留给 onUnmounted。
  leaving = backdrop.value && panel.value ? { backdrop: backdrop.value, panel: panel.value } : null;
  document.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('focusin', keepFocusInside);
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
});
/* 卸载以后节点已经被 Vue 摘下来了，但它还是完整的（输入框里的字也还在）：
   挂回去放完收起的动画再真正移除。 */
onUnmounted(() => {
  if (leaving) dialogFlight.close(leaving.backdrop, leaving.panel, origin);
  leaving = null;
});
</script>

<template>
  <Teleport to="body">
    <div ref="backdrop" class="dialog-backdrop" @click.self="emit('close')">
      <section ref="panel" :class="['dialog-panel', { 'is-bare': bare, 'is-field': field }]" :style="maxWidth ? { maxWidth: `${maxWidth}px` } : undefined" data-modal-dialog role="dialog" aria-modal="true"
        :aria-labelledby="labelledby" tabindex="-1">
        <span class="dialog-glass" aria-hidden="true"></span>
        <div class="dialog-scroll"><slot /></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* 两层毛玻璃（全屏遮罩的模糊、面板的磨砂）都画在**垫底的一层**上，不画在遮罩 / 面板自己身上：
   祖先只要带 backdrop-filter，里面胶囊和日期滚轮的液态玻璃透镜就看不见背后、挂不上（lib/glassLens.ts、
   composables/useGlassLens.ts），弹窗里的选中块只剩一块不透明的深色胶囊（「添加事件」
   里的分类和日期滚轮要的是液态玻璃）。和顶栏图标组的 .glass-control.is-lens-host 同一个做法。 */
/* 暗色和模糊都在 ::before 上、淡入淡出也只动它：遮罩自己一旦带 opacity，就成了模糊的取样边界，
   淡入期间页面清楚、结束才「啪」地糊掉（lib/motion/dialogFlight.ts 头注释）。 */
.dialog-backdrop { position: fixed; inset: 0; z-index: 2100; display: grid; place-items: center; padding: 20px; }
/* 背后虚化得更深一点（10-08 H8「缺少背景高斯模糊」）：静态模糊，只淡入淡出这一层。 */
.dialog-backdrop::before { content: ''; position: absolute; inset: 0; z-index: 0; pointer-events: none; background: rgba(0, 0, 0, .5); -webkit-backdrop-filter: blur(14px) saturate(1.1); backdrop-filter: blur(14px) saturate(1.1); }
.dialog-backdrop.is-ghost-panel-only::before { opacity: 0 !important; backdrop-filter: none; -webkit-backdrop-filter: none; }
/* 阴影画在 .dialog-glass 上、跟着它淡入：画在面板自己身上的话，面板还隐身等着的时候阴影先在最终位置闪出一个框（10-08 H3）。 */
.dialog-panel { position: relative; z-index: 1; isolation: isolate; display: flex; width: 100%; max-width: 560px; min-width: 0; max-height: calc(100vh / var(--ui-scale, 1) - 40px); border-radius: var(--radius-lg); color: var(--ink); overflow-wrap: anywhere; }
/* 面板本身只是焦点的落脚点（打开时 focus 它，读屏会念标题），不是控件。启动时弹出的更新提示前面没有
   任何鼠标操作，Chromium 把这次程序聚焦当成键盘聚焦，全局 :focus-visible 就给整块弹窗描了一圈浅色框。
   里面按钮的焦点框照常。 */
.dialog-panel:focus, .dialog-panel:focus-visible { outline: none; }
.dialog-glass { position: absolute; inset: 0; z-index: 0; border: 1px solid var(--mat-glass-line); border-radius: inherit; background: var(--mat-glass-strong); -webkit-backdrop-filter: var(--mat-glass-blur); backdrop-filter: var(--mat-glass-blur); box-shadow: var(--mat-glass-shadow); pointer-events: none; }
.dialog-scroll { position: relative; z-index: 1; flex: 1 1 auto; min-width: 0; overflow-y: auto; overflow-x: clip; overscroll-behavior: contain; padding: 20px; border-radius: inherit; }
.is-bare > .dialog-glass { display: none; }
.is-bare > .dialog-scroll { padding: 0; overflow: visible; }
/* 飞行期间衬在 .dialog-glass 底下一层与源卡同色系的实底（z-index: -1，不盖玻璃描边），落地后淡出交还给静态毛玻璃。 */
.dialog-panel::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--mat-card-solid); z-index: -1; pointer-events: none; opacity: 0; transition: opacity 160ms ease-out; }
.dialog-panel.is-flying::after { opacity: 1; transition: none; }
/* 弹窗里换面板（today/usePanelStage.ts）也一样：玻璃每帧变大小，带着模糊就要逐帧重算整块。 */
.is-flying > .dialog-glass, .is-flying :deep(.segment-glass), .is-swapping > .dialog-glass, .is-swapping :deep(.segment-glass) { backdrop-filter: none; -webkit-backdrop-filter: none; }
/* 来处比面板宽 / 高（跑鞋那一行）：飞行时窗口裁切伸出面板盒子，底跟着撑大，不然收回途中右下角缺一块（dialogFlight.ts 设变量）。 */
.is-flying > .dialog-glass, .dialog-panel.is-flying::after { right: auto; bottom: auto; width: var(--flight-w, 100%); height: var(--flight-h, 100%); }
.is-bare::after { display: none; }
/* 输入框面板：底色是凹槽色（和来处那段备注同色，飞行期间垫的实底也是），圆角取中号（和来处同一个，形变整段一个圆角），
   外面一层浮起的投影；背后的遮罩照样虚化。 */
.dialog-panel.is-field { border-radius: var(--radius-md); }
.is-field > .dialog-glass { border-color: transparent; background: var(--mat-inset); -webkit-backdrop-filter: none; backdrop-filter: none;
  box-shadow: var(--mat-inset-shadow), 0 18px 44px -16px rgb(var(--drop) / calc(.35 * var(--drop-k))); }
.dialog-panel.is-field::after { background: var(--mat-inset); }
.is-field > .dialog-scroll { padding: 0; }
</style>

<style>
/* 弹窗从它长出来、还没缩回落地的那段时间，来处藏着（lib/motion/dialogFlight.ts 的 hideSource；替身是窗口里那份拷贝）。 */
[data-dialog-source]:not([data-dialog-source='fading']) { opacity: 0 !important; transition: none !important; }
/* 关到最后真按钮在面板底下亮起来：透明度交给 dialogFlight 的那段动画（lib/motion/dialogFlight.ts）。 */
[data-dialog-source='fading'] { transition: none !important; }
</style>

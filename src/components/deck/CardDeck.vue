<script setup lang="ts" generic="C extends { id: string; tone?: string; title: string; narrow?: boolean }">
/* 设置卡组：三种形态，同一批卡在它们之间形变过去。
 *
 *   coverflow（默认）：正中一张立着，左右叠在两边，左右拖动挑一张。
 *   卡包（「展开全部」）：像 Apple Wallet 的卡包——卡纵向叠放、每张只露出卡头，
 *       指针停在哪张，它下面的卡就往下让一让；点一张像抽卡一样长成整页。底部
 *       居中一枚「收起」，卡自下而上叠回第一张身后，再换成 coverflow。
 *   打开（/settings/:card）：那张卡从它在总览里的位置长成整页；总览不消失，而是
 *       往后退一层——缩小、按深度变糊、往下渐隐——看得出卡是从哪一层里抽出来的。
 *       关掉时卡缩回原位，总览从模糊里浮回来。打开以后仍可左右拖卡头翻到相邻
 *       一张（整张甩出去）、←/→ 或下面的圆点跳过去，Esc / × / 点卡片外面的空白处关掉。
 *
 * 形变都是 Web Animations 直接动真实的卡（composables/useDeckMorph.ts），所以随时
 * 可以打断：打开到一半关掉就原路倒回，展开到一半收起就从半路飞回去。
 * 卡的内容和卡头都由调用方通过插槽给；这里只管排布、手势和过渡。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteUpdate } from 'vue-router';
import Icon from '../Icon.vue';
import DeckCoverflow from './DeckCoverflow.vue';
import { useCardDeck } from '../../composables/useCardDeck';
import { useDeckMorph } from '../../composables/useDeckMorph';
import { staggerOrder } from '../../lib/deck/morph';
import { revealTop } from '../../lib/deck/revealTop';
import { wrapIndex } from '../../lib/deck/physics';
import { onMotionEscape } from '../../lib/motion/interrupt';
import { defineMessages, useMessages } from '../../i18n';
import { lessMotion } from '../../lib/motion/lessMotion';

const messages = defineMessages(
  {
    stackLabel: '设置分组',
    previous: '上一张',
    next: '下一张',
    close: '收起，回到全部设置',
    goTo: (index: number, total: number) => `第 ${index} 张，共 ${total} 张`,
    dragHint: '按住卡头左右拖可翻到相邻一张',
    unbox: '展开全部',
    collapse: '收起',
    listLabel: '全部设置分组',
  },
  {
    stackLabel: 'Settings groups',
    previous: 'Previous card',
    next: 'Next card',
    close: 'Close and show all settings',
    goTo: (index: number, total: number) => `Card ${index} of ${total}`,
    dragHint: 'Drag the card header sideways to flip cards',
    unbox: 'Show all',
    collapse: 'Collapse',
    listLabel: 'All settings groups',
  },
  {
    stackLabel: 'Grupos de configuración',
    previous: 'Tarjeta anterior',
    next: 'Tarjeta siguiente',
    close: 'Cerrar y ver toda la configuración',
    goTo: (index: number, total: number) => `Tarjeta ${index} de ${total}`,
    dragHint: 'Mantén la cabecera y arrastra a los lados para pasar a la tarjeta vecina',
    unbox: 'Ver todas',
    collapse: 'Contraer',
    listLabel: 'Todos los grupos de configuración',
  },
  'components/deck/CardDeck',
);
const t = useMessages(messages);

const props = defineProps<{
  cards: C[];
  /** 展开的是哪一张；为空时显示总览。 */
  activeId: string | null;
  /** 不预热的卡（挂载时有副作用、不该在用户没打开时就跑的）。默认全部预热。 */
  warmExclude?: readonly string[];
}>();
const emit = defineEmits<{
  open: [id: string];
  close: [];
  /** 翻到相邻一张。调用方负责换内容，返回的 Promise 结束时新内容应已渲染。 */
  change: [id: string, done: () => void];
  /** 总览现在是平铺还是卡组（页头的说明按它换一句）。挂载时报一次，切换后再报。 */
  layout: [layout: 'cover' | 'list'];
}>();

defineSlots<{
  /** coverflow 里那张立着的卡的正面。 */
  face(props: { card: C; centered: boolean }): unknown;
  head(props: { card: C; expanded: boolean }): unknown;
  body(props: { card: C }): unknown;
  quick?(props: { card: C }): unknown;
}>();

const reducedMotion = () => lessMotion();

/* —— 总览形态：coverflow 还是平铺。记在本机，下次进来还是用户上次选的那种。
   默认平铺：coverflow 一次只读得清中间三张（正对面那张完全透明），只想改个保留时间的人
   得先学会这套翻法。卡组留给选过它的人。 —— */
type Layout = 'cover' | 'list';
const LAYOUT_KEY = 'zeppbridge-settings-layout';
const readLayout = (): Layout => {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'cover' ? 'cover' : 'list';
  } catch {
    return 'list';
  }
};
const layout = ref<Layout>(readLayout());
watch(layout, (value) => emit('layout', value), { immediate: true });

const root = ref<HTMLElement | null>(null);
const overview = ref<HTMLElement | null>(null);
const stage = ref<HTMLElement | null>(null);
const cardEl = ref<HTMLElement | null>(null);
/** coverflow 第一帧就按真实宽度摆，形变量出来的终点才准。 */
const deckWidth = ref(0);

/** coverflow 停在哪一张。打开过的卡关掉以后，coverflow 仍停在它上面。 */
const centerId = ref<string | null>(props.activeId ?? props.cards[0]?.id ?? null);

const morph = useDeckMorph({ overview, card: cardEl, reducedMotion });

/* 卡包 ↔ coverflow：像洗牌一样——先记下每张卡此刻在画面上的位置（半路打断时就是它们
   正飞到的位置），换形态，再让每张卡从那儿飞到新位置：抽出来时从正中那张往两边依次出发，
   插回去时反过来。（上一版改成了「叠起 / 发牌」，用户更喜欢这种飞出、收拢。）
   随时可以再按一次：从每张卡此刻的位置接着飞回去。
   过渡期间整组卡不接指针（is-switching）；展开以后，指针要真的挪动过一段，卡包的悬停
   让位才生效（armed）——否则「展开全部」那一下指针正好落在某张卡上，后面的卡立刻往下
   一让，看上去就是点完闪一下、排版跳一下。 */
const switching = ref(false);
const armed = ref(false);
let armFrom: { x: number; y: number } | null = null;
let switchToken = 0;
const switchLayout = async (next: Layout) => {
  if (next === layout.value) return;
  const mine = ++switchToken;
  switching.value = true;
  armed.value = false;
  armFrom = null;
  const before = morph.snapshot();
  deckWidth.value = root.value?.clientWidth ?? deckWidth.value;
  layout.value = next;
  await nextTick();
  const landed = morph.fly(before, staggerOrder(props.cards.map((card) => card.id), centerId.value, next === 'cover'));
  void landed.then(() => { if (mine === switchToken) switching.value = false; });
  try {
    window.localStorage.setItem(LAYOUT_KEY, next);
  } catch {
    // 记不住就算了，下次还是默认的平铺。
  }
};

/* —— 打开态 —— */
/** 正在关上的那张：关卡动画放完之前它还得留在画面上。 */
const closingId = ref<string | null>(null);
/** 关到一半又点开另一张：关的那张压缩收完之前，台上还是它。 */
const holdId = ref<string | null>(null);
const shownId = computed(() => holdId.value ?? props.activeId ?? closingId.value);
const shownIndex = computed(() => props.cards.findIndex((card) => card.id === shownId.value));
const shownCard = computed(() => (shownIndex.value >= 0 ? props.cards[shownIndex.value] : null));

/* —— 卡体预热：大卡那一层常驻（没打开时「停放」：照常排版、高度 0、看不见），调用方在 body 插槽里
   用 KeepAlive 缓存内容，空闲时把各张卡的内容一张张先挂进去。打开时就是激活一份已经挂好的内容，
   不再在动画中途才挂载、长高；关上再开也不用重挂（以前关卡会把整层连同 KeepAlive 一起拆掉）。
   试过把挂过的卡体全留在层里各自停放（省掉激活后的重新排版），结果每次样式重算都要扫全部表单，
   CPU 降速 4× 下开合的长任务反而翻倍，所以只留当前那一份在文档里。 —— */
const warmId = ref<string | null>(null);
const warmed = ref<string[]>([]);
const markWarm = (id: string) => {
  if (!warmed.value.includes(id)) warmed.value = [...warmed.value, id];
};
const stageCard = computed(() => shownCard.value
  ?? props.cards.find((card) => card.id === warmId.value)
  ?? null);

let warmHandle = 0;
const idle = (fn: () => void) => (typeof window.requestIdleCallback === 'function'
  ? window.requestIdleCallback(fn, { timeout: 1500 })
  : window.setTimeout(fn, 120));
const cancelIdle = (handle: number) => {
  if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(handle);
  else window.clearTimeout(handle);
};
const warmNext = () => {
  warmHandle = 0;
  if (shownCard.value) {
    // 有卡开着就先不动：它要的是那一张，不是预热。关上以后接着来。
    warmHandle = idle(warmNext);
    return;
  }
  const skip = new Set(props.warmExclude ?? []);
  const next = props.cards.find((card) => !warmed.value.includes(card.id) && !skip.has(card.id));
  if (!next) return;
  markWarm(next.id);
  warmId.value = next.id;
  warmHandle = idle(warmNext);
};
const activeIndex = computed(() => props.cards.findIndex((card) => card.id === props.activeId));

/** 这次换卡是卡组自己发起的（拖着甩、圆点跳）：按目标 id 登记，watch 里不用再补一段。 */
const ownSwapIds = new Set<string>();
const step = (direction: -1 | 1) => new Promise<void>((resolve) => {
  const next = props.cards[wrapIndex(activeIndex.value + direction, props.cards.length)];
  if (!next) { resolve(); return; }
  morph.settleNow();
  ownSwapIds.add(next.id);
  emit('change', next.id, () => { revealTop(cardEl.value); resolve(); });
});

const {
  dragging, busy: flinging, cycle, reset, onPointerDown: rawPointerDown, onPointerMove, onPointerUp, onPointerCancel,
} = useCardDeck({ stage, card: cardEl, step, reducedMotion });
const onPointerDown = (event: PointerEvent) => {
  morph.settleNow();
  rawPointerDown(event);
};

/* 开 / 关不设连点保护：开到一半再点是掉头、原路回去，点几下就来回翻几下，
   停在最后一次要的那一头（composables/useDeckMorph.ts）。以前 320ms 内的第二下直接吞掉，快点时就是「点了没反应」。 */
const requestOpen = (id: string) => emit('open', id);
const requestClose = () => emit('close');

const jumpTo = (id: string) => {
  if (id === props.activeId) return;
  morph.settleNow();
  reset();
  // 圆点跳转也带方向：往后跳从右边滑进来，往前跳从左边。
  const target = props.cards.findIndex((card) => card.id === id);
  const direction: -1 | 1 = target < activeIndex.value ? -1 : 1;
  ownSwapIds.add(id);
  // 在长卡的底下点圆点：新的一张从卡头看起，不停在上一张滚到的地方。
  emit('change', id, () => { revealTop(cardEl.value); morph.swap(direction); });
};

/* 开卡、关卡都从人刚才看到的位置出发：路由一换，滚动区就被拉回顶部（lib/returnScroll.ts），
   所以要在路由真正换过去之前记下——关卡记大卡此刻的位置，开卡记每张小卡此刻的位置（卡包往下滚过以后
   点开一张，以前板是从「跳回顶部以后」那张卡的位置长出来的）。 */
let closeFromTop: number | null = null;
let layerFromTop: number | null = null;
let openFrom: ReturnType<typeof morph.seenBoxes> | null = null;
/* 卡包（展开全部）往下滚过再点开：记下滚到哪了。关卡时路由先把滚动区拉回顶部、returnScroll 下一帧才滚回来，
   形变正好夹在中间——终点按滚动 0 量，放到第二三帧整页又被滚回去一截，大卡和源卡一起跳（10-09 录屏「隐私」
   「高级与维护」：越靠下跳得越多，源卡被拉出屏幕时干脆原地淡掉）。关卡前先同步滚回去再量。 */
let listScroll = 0;
const scroller = () => document.getElementById('main-content');
/** 关卡那一刻滚动区停在哪：正在打开时关（掉头），路由钩子会先把滚动区滚回总览的位置，掉头期间要按住它。 */
let closeScroll = 0;
onBeforeRouteUpdate(() => {
  closeFromTop = props.activeId && cardEl.value ? cardEl.value.getBoundingClientRect().top : null;
  layerFromTop = props.activeId && overview.value ? overview.value.getBoundingClientRect().top : null;
  if (props.activeId) closeScroll = scroller()?.scrollTop ?? 0;
  openFrom = props.activeId ? null : morph.seenBoxes();
  if (!props.activeId) listScroll = scroller()?.scrollTop ?? 0;
});

const onListPointerMove = (event: PointerEvent) => {
  if (armed.value || switching.value) return;
  if (!armFrom) { armFrom = { x: event.clientX, y: event.clientY }; return; }
  if (Math.hypot(event.clientX - armFrom.x, event.clientY - armFrom.y) > 14) armed.value = true;
};

watch(() => props.activeId, async (id, previous) => {
  if (id) centerId.value = id;
  if (id && !previous) {
    ownSwapIds.clear();
    const from = openFrom?.get(id) ?? null;
    openFrom = null;
    // 另一张还在关：先在很短的时间里把它收完（压缩，不是硬切），收完那一刻再开这张；关的那张先留在台上。
    const leaving = closingId.value;
    if (leaving && leaving !== id && morph.closing()) {
      holdId.value = leaving;
      await morph.compress();
      if (props.activeId !== id) return;
      holdId.value = null;
    }
    // 正在关的就是这张：原路掉头。关卡的动画是按滚回总览以后的版面算的，掉头期间按住那个滚动位置，落地那一刻再还回去。
    const turning = leaving === id && morph.closing();
    const root = scroller();
    if (turning && root) root.scrollTop = listScroll;
    closingId.value = null;
    reset();
    markWarm(id);
    await nextTick();
    morph.open(id, from, turning ? () => { const at = scroller(); if (at) at.scrollTop = closeScroll; } : undefined);
  } else if (!id && previous) {
    ownSwapIds.clear();
    reset();
    closingId.value = previous;
    const fromTop = closeFromTop;
    closeFromTop = null;
    const layerTop = layerFromTop;
    layerFromTop = null;
    // 正在打开就关：原路掉头。滚动区等落回原处那一刻再滚回去（打开时总览带着同样的位移补偿，两者正好抵消）。
    const turning = morph.opening(previous);
    const scrollBack = listScroll;
    listScroll = 0;
    const restoreScroll = () => {
      const root = scroller();
      if (root && scrollBack > 0 && Math.abs(root.scrollTop - scrollBack) > 1) root.scrollTop = scrollBack;
    };
    if (turning) {
      // 路由钩子（lib/returnScroll.ts）已经把滚动区滚回总览的位置了：掉头的整段动画是按打开时的版面算的，
      // 先按回去，落地那一刻再滚过去。
      const root = scroller();
      if (root && Math.abs(root.scrollTop - closeScroll) > 1) root.scrollTop = closeScroll;
    }
    await nextTick();
    if (!turning) restoreScroll();
    morph.close(previous, () => {
      if (turning) restoreScroll();
      if (closingId.value === previous) closingId.value = null;
    }, fromTop, layerTop);
  } else if (id && previous && id !== previous) {
    if (ownSwapIds.delete(id)) return;
    // 卡里的链接把人带到另一张卡（隐私卡「去设置」→ 高级卡的本机 API），或从那里按返回回来：
    // 以前是一帧硬换内容。和圆点跳转一样，新卡从它所在的那一侧滑进来。
    morph.settleNow();
    reset();
    markWarm(id);
    const from = props.cards.findIndex((card) => card.id === previous);
    const to = props.cards.findIndex((card) => card.id === id);
    await nextTick();
    revealTop(cardEl.value);
    morph.swap(to < from ? -1 : 1);
  }
});

const FORM_TARGET = 'input, textarea, select, [contenteditable], [role="radiogroup"], [role="combobox"], [role="listbox"], [role="slider"]';
const onKeydown = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (document.querySelector('[data-modal-dialog]')) return;
  const target = event.target as Element | null;
  if (target?.closest(FORM_TARGET)) return;
  if (!props.activeId) {
    if (event.key === 'Escape' && layout.value === 'list') {
      event.preventDefault();
      void switchLayout('cover');
    }
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
  } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
    event.preventDefault();
    morph.settleNow();
    void cycle(1);
  } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    morph.settleNow();
    void cycle(-1);
  }
};

/* 点卡片外面的空白处也能关：卡是从后面那一层抽出来的，点回后面那一层就是「放回去」。
   只认按下和松开都在卡外、落点不是任何控件的那一下——从卡里拖出来选字、点页头的
   提示条按钮、点滚动条、弹窗开着，都不算。 */
const CONTROL = 'button, a, input, select, textarea, label, summary, [role="button"], [role="switch"], [role="slider"], [contenteditable]';
let downOutside = false;
const outsideCard = (event: MouseEvent) => {
  const target = event.target as Element | null;
  const main = document.getElementById('main-content');
  if (!target || !main || !main.contains(target)) return false;
  if (target.closest('.open-card, .deck-dots, .shell-head, [data-modal-dialog]') || target.closest(CONTROL)) return false;
  // 滚动条那一条：落点在滚动区可视宽度以外。
  const box = main.getBoundingClientRect();
  return event.clientX < box.left + main.clientWidth;
};
const onDocPointerDown = (event: PointerEvent) => {
  downOutside = Boolean(props.activeId) && event.button === 0 && outsideCard(event);
};
const onDocClick = (event: MouseEvent) => {
  const wasOutside = downOutside;
  downOutside = false;
  if (!wasOutside || !props.activeId || !outsideCard(event)) return;
  if (document.querySelector('[data-modal-dialog]') || window.getSelection()?.toString()) return;
  requestClose();
};

/* 打开到一半按 Esc：不开了——大卡原路掉头缩回源卡（lib/motion/interrupt.ts 先问这里）。
   关到一半按 Esc：已经在往回走了，这一下吞掉就好——不然全局的 settleMotion 会把总览回位的过渡压成一下跳，
   卡包里还会被当成「收起全部」。 */
let forgetEscape: (() => void) | null = null;

onMounted(() => {
  forgetEscape = onMotionEscape(() => {
    if (!props.activeId && morph.closing()) return true;
    if (!props.activeId || !morph.opening()) return false;
    emit('close');
    return true;
  });
  deckWidth.value = root.value?.clientWidth ?? 0;
  if (props.activeId) markWarm(props.activeId);
  warmHandle = idle(warmNext);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('click', onDocClick);
});
onBeforeUnmount(() => {
  forgetEscape?.();
  if (warmHandle) cancelIdle(warmHandle);
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('click', onDocClick);
});
</script>

<template>
  <div ref="root" :class="['card-deck', `deck-mode-${layout}`, { 'has-open': activeId, 'is-closing': !activeId && closingId, 'is-switching': switching }]">
    <!-- 总览：coverflow 或卡包。打开一张卡时它整体往后退一层（不消失、不收起高度——
         以前退到底会把高度收成 0，关卡时再撑开，页面跳一下就是「切回去闪一下」）。 -->
    <div ref="overview" :class="['deck-overview', { 'is-receded': activeId }]" :inert="activeId ? true : undefined">
      <DeckCoverflow
        v-if="layout === 'cover'"
        v-model="centerId"
        :cards="cards"
        :initial-width="deckWidth"
        @open="requestOpen"
      >
        <template #face="{ card, centered }"><slot name="face" :card="card" :centered="centered" /></template>
        <template v-if="$slots.quick" #quick="{ card }"><slot name="quick" :card="card" /></template>
        <template #actions>
          <button type="button" class="deck-unbox glass-control" @click="switchLayout('list')">
            <Icon name="grid" :size="16" />{{ t.unbox }}
          </button>
        </template>
      </DeckCoverflow>

      <template v-else>
        <ol :class="['deck-list', { 'is-armed': armed }]" :aria-label="t.listLabel" @pointermove.passive="onListPointerMove">
          <li
            v-for="(card, index) in cards"
            :key="card.id"
            class="deck-card list-card"
            :data-deck-card="card.id"
            :style="{ '--card-tone': card.tone, zIndex: index + 1 }"
          >
            <button type="button" class="list-open" :aria-label="t.goTo(index + 1, cards.length)" @click="requestOpen(card.id)"></button>
            <div class="deck-head">
              <slot name="head" :card="card" :expanded="false" />
              <div class="list-quick">
                <slot name="quick" :card="card" />
                <Icon name="chevron-right" :size="18" class="list-chevron" />
              </div>
            </div>
          </li>
        </ol>
        <div class="deck-collapse-dock">
          <button type="button" class="deck-collapse glass-control" @click="switchLayout('cover')">
            <Icon name="chevron-down" :size="16" class="flip" />{{ t.collapse }}
          </button>
        </div>
      </template>
    </div>

    <!-- 打开：一张放大，从它在总览里的位置长出来。 -->
    <div
      v-if="stageCard"
      ref="stage"
      :class="['deck-stage', { 'is-parked': !shownCard, 'is-dragging': dragging, 'is-moving': dragging || flinging }]"
      :inert="shownCard ? undefined : true"
      :aria-hidden="shownCard ? undefined : 'true'"
    >
      <!-- 拖着大卡、甩出去、下一张滑进来的这段时间，身后那一层变暗：视线落在手里这张卡上。
           只盖卡组这一格、不模糊，只动它的不透明度。 -->
      <div class="deck-backdrop" aria-hidden="true"></div>
      <article
        ref="cardEl"
        :class="['deck-card', 'open-card', { 'is-narrow': stageCard.narrow }]"
        :data-deck-open="stageCard.id"
        :style="{ '--card-tone': stageCard.tone }"
        :aria-roledescription="t.goTo(shownIndex + 1, cards.length)"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @lostpointercapture="onPointerCancel"
      >
        <header class="deck-head open-head" :title="t.dragHint" @pointerdown="onPointerDown">
          <span class="deck-grip" aria-hidden="true"></span>
          <slot name="head" :card="stageCard" :expanded="true" />
          <button type="button" class="deck-close" :aria-label="t.close" :title="t.close" @click="requestClose">
            <Icon name="x" :size="16" />
          </button>
        </header>
        <div class="deck-body">
          <slot name="body" :card="stageCard" />
        </div>
      </article>
      <nav class="deck-dots" :aria-label="t.stackLabel">
        <button
          v-for="(card, index) in cards"
          :key="card.id"
          type="button"
          :class="['deck-dot', { on: card.id === stageCard.id }]"
          :aria-label="t.goTo(index + 1, cards.length)"
          :title="card.title"
          :aria-current="card.id === stageCard.id ? 'true' : undefined"
          @click="jumpTo(card.id)"
        ></button>
      </nav>
    </div>
  </div>
</template>

<style scoped src="./CardDeck.css"></style>

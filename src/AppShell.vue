<script setup lang="ts">
/* 桌面外壳：顶栏、导航、切页动效、同步控制器、更新检查。落地页不经过这里——
   App.vue 按落地模式二选一，浏览器访客因此不下载这一整块。 */
import { getVersion } from '@tauri-apps/api/app';
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterView, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { DesignIconName } from './components/DesignIcon.vue';
import GlyphTile from './components/GlyphTile.vue';
import Icon from './components/Icon.vue';
import { backDestination, historyBackPath, navigationBranch, pageMotion, type PageMotion, canGoBack } from './lib/navigation';
import AppTopBar from './components/shell/AppTopBar.vue';
import SegmentTrack from './components/SegmentTrack.vue';
import OverlayScrollbar from './components/scroll/OverlayScrollbar.vue';
import { usePageMorph } from './composables/usePageMorph';
import { useTabFade } from './composables/useTabFade';
import { installMotionInterrupt, settleMotion } from './lib/motion/interrupt';
import { installPrefetch, preloadOnOpen } from './lib/motion/prefetch';
import { installGlassTips } from './lib/glassTip';
import { whenFramesSteady } from './lib/motion/steady';
import { useSyncController } from './composables/useSyncController';
import { useFeedbackToast } from './composables/useFeedbackToast';
import { loadAuthorCompose, useAuthorCompose } from './composables/useAuthorCompose';
import { useLetterBoxSheet } from './composables/useLetterBoxSheet';
import { useDayJournal } from './composables/useDayJournal';
import { useRecordParam } from './composables/useRecordParam';
import { useUiScale } from './composables/useUiScale';
import { backend, backendLate, isDesktop, whenBackendReady } from './lib/bridge';
import { isWebMode, webRouteReady } from './lib/webMode';
import { locale, useMessages } from './i18n';
import { messages } from './App.i18n';
import { FALLBACK_APP_VERSION } from './lib/appVersion';
import { formatBytes } from './lib/format';
import { setSystemRegion } from './lib/dateTime';

const LifeEventEditor = defineAsyncComponent(() => import('./components/LifeEventEditor.vue'));
/* 收集箱（精修批次 7.3）：全局悬浮在右下角，空的时候不出现；后端就绪后才挂（它要读上次留下的牌）。 */
const CollectionBox = defineAsyncComponent(() => import('./components/cards/CollectionBox.vue'));
/* 新手引导（聚光框、沙盒第一屏、首次启动的判断）：后端就绪后才挂，见 components/tour/TourLayer.vue。 */
const TourLayer = defineAsyncComponent(() => import('./components/tour/TourLayer.vue'));
const UpdateNotice = defineAsyncComponent(() => import('./components/shell/UpdateNotice.vue'));
const ConfirmHost = defineAsyncComponent(() => import('./components/shell/ConfirmHost.vue'));
/* 写给作者的信封（顶栏的笔、设置里的卡、信匣里的空信封都开它）：第一次打开才加载。 */
const AuthorComposeLayer = defineAsyncComponent(loadAuthorCompose);
const { writing: authorWriting } = useAuthorCompose();
/* 信匣浮层（顶栏长按信件）：背后的页面不卸载，返回时不重画（composables/useLetterBoxSheet.ts）。 */
const LetterBoxLayer = defineAsyncComponent(() => import('./components/letters/LetterBoxLayer.vue'));
const { box: letterBoxOpen } = useLetterBoxSheet();
/* 今日日记（咖啡因、饮食、力量、饮水、睡前、心情）：第一次打开才加载。 */
const DayJournalDialog = defineAsyncComponent(() => import('./components/today/DayJournalDialog.vue'));
const { request: journalRequest, open: openJournal } = useDayJournal();

const t = useMessages(messages);

// 桌面端从 Tauri 运行时读取版本（与 tauri.conf.json 单一来源），
// 浏览器预览环境回退到 lib/appVersion.ts 里的常量。
/* 构建标识。同一个版本号会构建很多次，光看版本号分不清手上是哪一个。 */
const BUILD_STAMP = __BUILD_STAMP__;
const APP_VERSION = ref(FALLBACK_APP_VERSION);
const desktopRuntime = isDesktop();
const web = isWebMode();
/* 后端就绪以前（迁移备份、排队恢复那一小段）顶栏挂一条说明，
   不然那几秒里窗口画了壳却所有数字都是空的，看起来像卡死。
   浏览器预览没有后端，直接当真就绪。 */
const backendReady = ref(!desktopRuntime);
if (desktopRuntime) {
  void getVersion()
    .then((version) => {
      APP_VERSION.value = version;
    })
    .catch(() => {
      // Keep the fallback when the runtime version is unavailable.
    });
}

const route = useRoute();
const router = useRouter();
useRecordParam(router, (panel) => openJournal(panel));
const trayHint = ref(false);
const {
  statusError,
  compacting, compactionPending, compactionSaved, replaying, replayPercent, syncDeferred, syncMessage,
  dataReady, pickUpReady,
  initialize, dispose: disposeSyncController, refreshStatus, markDataChanged,
} = useSyncController();
// 跑后打分：窗口不在眼前时，同步落地后发一条系统通知（Windows 上带五档按钮）。
useFeedbackToast();

/* 「数据已备好」一进交给 AI 就算取走了：不管是点胶囊进来的、点导航进来的，
   还是同步落地时人本来就在这一页。 */
watch(
  () => [route.path, dataReady.value.phase] as const,
  ([path, phase]) => {
    if (phase === 'ready' && navigationBranch(path) === '/ai') pickUpReady('pickup');
  },
  { immediate: true },
);
/* 这个组件自己注册的 Tauri 监听器的解绑函数。

   `backend.listen` 返回的是一个 unlisten——以前这里直接 `void` 掉了。单次
   启动感觉不到，但 HMR 和窗口重建会让同一个事件挂上第二个监听器，托盘提示
   就会连着弹两次。 */
const ownUnlisteners: Array<() => void> = [];
let unmounted = false;
const { initializeScale, bumpScale, resetScale } = useUiScale();

/* 「数据健康」不在主导航里。
 *
 * 它回答的是「这条数据流为什么没同步过来」，属于出问题时才找的排查工具，
 * 而不是日常三个入口之一。路由 /health-check 仍然有效，入口在
 * 「设置 → 高级与维护」，需要的人找得到，不需要的人不用天天看见它。 */
const navigation = computed(() => [
  { to: '/', label: t.value.navOverview, icon: 'overview' as DesignIconName },
  { to: '/ai', label: t.value.navHandoff, icon: 'handoff' as DesignIconName },
  { to: '/settings', label: t.value.navSettings, icon: 'settings' as DesignIconName },
].filter((item) => !web || webRouteReady(item.to)));

/* 只在内容真的滚到顶栏下面时才显示滚动边缘效果。只在越过阈值时写一次 ref，
   滚动本身不触发渲染。 */
const contentUnderBar = ref(false);

/* 左上角返回键：只在二级页出现；它回到来处（history 里的上一页），标签跟着说回哪儿。 */
const showBack = computed(() => {
  void route.fullPath;
  return canGoBack(route.path, historyBackPath());
});
const backLabel = computed(() => {
  void route.fullPath;
  const target = backDestination(route.fullPath, historyBackPath());
  const tab = navigation.value.find((item) => item.to === target.path);
  return t.value.quickReturn(tab ? tab.label : t.value.previousPage);
});

/* 切页动效。
 *
 * 新旧两页同时在场（不再 out-in）：out-in 中间那一拍空白就是更早以前的「闪一下」。
 * 也不再让两页各自变糊：整屏 blur 在 4K 高分屏上每帧重画，叠在一起的那几帧整个窗口
 * 发暗发糊，还是「闪一下」。现在只动 transform / clip-path / opacity：从一张卡点进去，
 * 新页从那张卡长成整页、返回时缩回去（usePageMorph）；没有来处的就轻轻浮上来。
 *
 * 旧页离场时会被绝对定位，而路由钩子紧接着把滚动区拉回顶部——不处理的话，
 * 旧页会在淡出的那一瞬跳回它自己的顶部。离场前把它按当时的滚动距离往上垫，
 * 画面就停在用户最后看到的那一帧上。 */
const motion = ref<PageMotion | 'fade'>('none');
const pageMorph = usePageMorph({ back: () => router.back(), open: (path) => { void router.push(path); } });
/* 换入口（概览 / 交给 AI / 设置互切，或从二级页直接点顶栏）：旧页淡出、淡完新页淡入，不位移（composables/useTabFade.ts）。
   10-29 先后试过从标签扩散的涟漪和光环水波，用户都否了（乱飞、错位；水波丑）。 */
const tabFade = useTabFade({ viewport: () => document.getElementById('main-content') });
const isSwitch = (value: PageMotion) => value === 'left' || value === 'right' || value === 'dismiss';
const morphing = computed(() => motion.value === 'expand' || motion.value === 'collapse');
/* 其余走 CSS animation 的切页：等它们自己的动画真放完再告诉 Vue（显式 done）。Vue 自己按墙钟算
   （animation 时长 + 1ms），而这几种会先停在第一帧等帧稳——计时器先到，旧页没淡完就被整块撤掉（10-29）。 */
const whenCssDone = (el: Element, done: () => void) => requestAnimationFrame(() => {
  const own = el.getAnimations().filter((animation) => animation instanceof CSSAnimation);
  if (!own.length) { done(); return; }
  Promise.all(own.map((animation) => animation.finished)).then(done, done);
});
const enterHook = computed(() => {
  if (morphing.value) return pageMorph.onMorphEnter;
  if (motion.value === 'fade') return (el: Element, done: () => void) => { pageMorph.onEnter(el); tabFade.onEnter(el, done); };
  return (el: Element, done: () => void) => { pageMorph.onEnter(el); whenCssDone(el, done); };
});
const leaveHook = computed(() => {
  if (morphing.value) return pageMorph.onMorphLeave;
  if (motion.value === 'fade') return (el: Element, done: () => void) => { pageMorph.onLeave(el); tabFade.onLeave(el, done); };
  return (el: Element, done: () => void) => { pageMorph.onLeave(el); whenCssDone(el, done); };
});
let leavingScroll = 0;
// 留着移除函数：HMR / 外壳重挂载时不卸掉，守卫会一层层叠上去。
const removeBeforeEach = router.beforeEach(async (to, from) => {
  // 上一段切页动效还没放完又切页：先让它收尾，免得旧的幽灵板压在新页上。
  // 同一页里只换参数（设置卡叠 /settings/:card 的开合、圆点切卡）不收：卡叠的飞行自己会掉头，
  // 快进只会把它和总览回位的过渡压成一下跳（否则设置卡收起时会被截断）。
  if (!to.matched[0] || to.matched[0] !== from.matched[0]) settleMotion();
  // 同一页里的子路由（交给 AI 的玻璃大卡 /ai/tasks 等，10-08 H18）：外层页面不换，不做切页动效，大卡自己长出来。
  if (to.matched.length > 1 && from.matched[0] && to.matched[0] === from.matched[0]) { motion.value = 'none'; return; }
  if (from.matched.length > 1 && to.matched[0] && to.matched[0] === from.matched[0]) { motion.value = 'none'; return; }
  const decided = pageMorph.decide(from, to, pageMotion(from.path, to.path));
  if (decided === 'expand') heldPage.value = pageNameOf(from);
  else if (heldPage.value && pageNameOf(to) === heldPage.value) releaseHeldAfterEnter = true;
  else heldPage.value = null;
  motion.value = isSwitch(decided) ? 'fade' : decided;
  leavingScroll = document.getElementById('main-content')?.scrollTop ?? 0;
  // 走 CSS 动画的几种切页：先停在第一帧，等新页上屏、帧稳了再放（见下面 afterEach 和 shell.css）。换入口的淡入淡出自己等。
  pageHold.value = motion.value !== 'expand' && motion.value !== 'collapse' && motion.value !== 'fade';
  // 从卡片展开：新页首屏的数据多半悬停时已经读好，当场就过；没读好的最多等一小会儿，长出来的就是内容而不是空骨架。
  if (motion.value === 'expand') await preloadOnOpen(to.fullPath);
  // 旧页当场开始淡出，并且让这一帧先交出去：接着挂新页要占住主线程一两百毫秒，不让这一帧的话淡出也跟着晚那么久。
  if (motion.value === 'fade') {
    tabFade.arm();
    // 窗口藏着的时候没有帧，兜底放行，导航不能卡住。
    await new Promise<void>((resolve) => { requestAnimationFrame(() => { window.setTimeout(resolve); }); window.setTimeout(resolve, 60); });
  }
});
/* 切页动效先停在第一帧（.page-host.holding），新页挂上去、帧节奏恢复后再放：滚到页底再换页时整屏重新光栅化，
   GPU 一卡就是一两百毫秒，按时间走的动画会被这一下吞掉，看上去就是硬切（10-13 录屏）。最多等 320ms。 */
const pageHold = ref(false);
let holdSeq = 0;
const removeAfterEach = router.afterEach((_to, _from, failure) => {
  if (failure) tabFade.disarm();
  // 回到了临时缓存的那一页：它已经从缓存里激活，等这一轮渲染完再从名单里拿掉（当前页不会被修剪掉，离开时正常卸载）。
  if (releaseHeldAfterEnter) {
    releaseHeldAfterEnter = false;
    void nextTick().then(() => nextTick()).then(() => { heldPage.value = null; });
  }
  // 新页已经换上：被打断的那段形变里没被这次切页用到的页各自收场（usePageMorph.settle）。
  void nextTick().then(() => pageMorph.settle());
  if (!pageHold.value) return;
  const mine = ++holdSeq;
  void nextTick()
    .then(() => whenFramesSteady(320))
    .then(() => { if (mine === holdSeq) pageHold.value = false; });
});
const onPageBeforeLeave = (el: Element) => {
  (el as HTMLElement).style.top = `${-leavingScroll}px`;
  // 焦点还在离场的页里：它一撤掉，浏览器会把滚动区归零，刚回到原处的页又跳回顶部。先放开。
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && el.contains(focused)) focused.blur();
};
/* 滚动中（html[data-scrolling]，停下 160ms 后撤）：顶栏玻璃外沿只留模糊、摘掉 SVG 折射，内容暂不接指针（shell.css）。
   内容在顶栏底下每帧都在动，折射就要每帧重算一遍——降速实测首页滚动 30 帧，摘掉后回到 60 帧。 */
let scrollIdle = 0;
const markScrolling = () => {
  const root = document.documentElement;
  if (!root.hasAttribute('data-scrolling')) root.setAttribute('data-scrolling', '');
  window.clearTimeout(scrollIdle);
  scrollIdle = window.setTimeout(() => root.removeAttribute('data-scrolling'), 160);
};
const onMainScroll = (event: Event) => {
  markScrolling();
  const under = (event.target as HTMLElement).scrollTop > 2;
  // 换入口开跑以前滚动区归零了，旧页还垫在原来的位置从顶栏下面经过：顶栏的模糊先别退（useTabFade 放开它）。
  if (!under && tabFade.holdEdge.value) return;
  if (under !== contentUnderBar.value) contentUnderBar.value = under;
};
watch(tabFade.holdEdge, (held) => {
  if (!held) contentUnderBar.value = (document.getElementById('main-content')?.scrollTop ?? 0) > 2;
});

/* 组件名要和 defineOptions({ name }) 对得上，KeepAlive 才认得出来。
   只缓存没有图表的页面：身体 / 训练页各有十几张 ECharts 画布，缓存着就一直占着
   内存，而它们从本机库重读只要几十毫秒。列表页缓存是为了返回时保住滚动位置。 */
const CACHED_PAGES = [
  'Overview',
  'SleepList',
  'WorkoutList',
  // Keep the selected year and open workout card when returning from a workout.
  'Rings',
];
/* 刚离开、马上可能回来的那一页（2026-11-13 用户录屏：在心率页从某个按钮形变进「交给 AI」/ 履历，返回时心率页整页重挂、
   所有图表重画）：从一页**展开**进另一页时，把来处页临时加进缓存；回到它、页面重新激活以后放掉；去了别处也放掉。
   只多留这一页，带图表的页不会越攒越多。 */
const heldPage = ref<string | null>(null);
const cachedPages = computed(() => (heldPage.value && !CACHED_PAGES.includes(heldPage.value) ? [...CACHED_PAGES, heldPage.value] : CACHED_PAGES));
const pageNameOf = (location: RouteLocationNormalized): string | null => {
  const view = location.matched[0]?.components?.default as { name?: string; __name?: string } | undefined;
  const name = view?.name || view?.__name;
  return typeof name === 'string' && name ? name : null;
};
let releaseHeldAfterEnter = false;

const versionTitle = computed(() => `ZeppBridge v${APP_VERSION.value} · build ${BUILD_STAMP}`);
const browserPreview = computed(() => !desktopRuntime);
const routeNotice = computed(() => route.query.notice === 'not-found');

/* 动效放到一半按 Esc：快进收尾（lib/motion/interrupt.ts）。全局只装这一处。 */
let disposeMotionInterrupt: (() => void) | null = null;
/* 指针移到页面里的链接上就先把那一页的代码块取回来：点下去时形变不用等 import()。 */
let disposePrefetch: (() => void) | null = null;
let disposeTips: (() => void) | null = null;

const onDocumentKeydown = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement | null;
  if (target && target.closest('input, textarea, select, [contenteditable]')) return;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.key === '=' || event.key === '+' || event.code === 'NumpadAdd') {
    event.preventDefault();
    bumpScale(1);
  } else if (event.key === '-' || event.code === 'NumpadSubtract') {
    event.preventDefault();
    bumpScale(-1);
  } else if (event.key === '0' || event.code === 'Numpad0') {
    event.preventDefault();
    resetScale();
  }
};

/* 托盘菜单是原生的，建起来的时候前端还没加载，只能先按系统语言猜一次。
   界面语言一确定（以及之后每次切换）就把它校正过来——不然英文用户右键
   托盘看到的还是中文。 */
const syncTrayLocale = () => {
  if (!desktopRuntime) return;
  void backend.setTrayLocale(locale.value).catch(() => {
    // 托盘文案不是关键路径，失败就算了，不该弹错给用户。
  });
};

watch(locale, syncTrayLocale);

/* 「跟随系统地区」要的是操作系统的区域格式，不是界面语言；探一次就够（lib/dateTime.ts）。 */
const loadSystemRegion = () => {
  if (!desktopRuntime) return;
  void backend.systemRegionLocale().then(setSystemRegion).catch(() => {
    // 老后端或探不到：留在 null，日期照旧按界面语言排。
  });
};

onMounted(() => {
  syncTrayLocale();
  loadSystemRegion();
  initializeScale();
  void whenBackendReady().then(() => {
    backendReady.value = true;
    // 就绪晚于一分钟兜底：这期间各页和状态读取都以「还在准备」失败过，现在重读一遍。
    if (backendLate()) {
      void refreshStatus();
      markDataChanged();
    }
    // 静默更新：一打开就查，有新版本在后台下载（services/updateService.ts；设置里关了自动更新就不查）。走裸 `invoke`，得等后端就绪再发。
    void import('./services/updateService').then(({ bootDesktopUpdate }) => bootDesktopUpdate());
    // 信匣：启动一会儿后补寄没寄出的回信、取回执（只有寄过信的人才联网）；动效档位首启量帧、看电源。
    // 两样都不在首屏关键路径上，就绪后再按需加载（首屏体积预算）。
    void import('./services/letterBox').then((letterBox) => letterBox.scheduleLetterBoxSync());
    // 来信提醒：作者回信、新一周的来信、到期的胶囊会让左上角的 Z 变成信封（services/mailStatus.ts）。
    void import('./services/mailStatus').then((mail) => mail.startMailWatch());
    void import('./lib/motion/performanceSensing').then((sensing) => sensing.startMotionSensing());
  });
  void initialize();
  document.addEventListener('keydown', onDocumentKeydown);
  disposeMotionInterrupt = installMotionInterrupt();
  disposePrefetch = installPrefetch(router);
  disposeTips = installGlassTips();
  if (route.query.notice === 'not-found') {
    window.setTimeout(() => {
      const query = { ...route.query };
      delete query.notice;
      void router.replace({ path: route.path, query });
    }, 8000);
  }
  if (desktopRuntime) {
    void backend.listen('app://hidden-to-tray', () => {
      if (window.localStorage.getItem('zeppbridge-tray-hint') === '1') return;
      window.localStorage.setItem('zeppbridge-tray-hint', '1');
      trayHint.value = true;
      window.setTimeout(() => { trayHint.value = false; }, 6000);
    }).then((unlisten) => {
      if (typeof unlisten !== 'function') return;
      // 卸载之后才回来的监听立刻撤掉，不留孤儿订阅。
      if (unmounted) unlisten();
      else ownUnlisteners.push(unlisten);
    }).catch(() => {
      // 托盘提示不是关键路径。
    });
  }
});
onUnmounted(() => {
  unmounted = true;
  removeBeforeEach();
  removeAfterEach();
  document.removeEventListener('keydown', onDocumentKeydown);
  disposeMotionInterrupt?.();
  disposePrefetch?.();
  disposeTips?.();
  pageMorph.dispose();
  tabFade.dispose();
  for (const unlisten of ownUnlisteners.splice(0)) unlisten();
  // 同步控制器是模块级单例，它的监听器和那个每分钟一跳的定时器都挂在
  // `initialize()` 上。这个组件卸载时不放，下一次挂载就会多出一份。
  disposeSyncController();
});
</script>

<template>
  <LifeEventEditor />
  <CollectionBox v-if="backendReady && !web" />
  <TourLayer v-if="backendReady && !web" />
  <UpdateNotice v-if="backendReady" />
  <ConfirmHost />
  <AuthorComposeLayer v-if="authorWriting" />
  <LetterBoxLayer v-if="letterBoxOpen" />
  <DayJournalDialog v-if="journalRequest" />
  <a class="skip-link" href="#page-content">{{ t.skipToContent }}</a>

  <div class="app-body">
    <main id="main-content" class="main-content" tabindex="-1" @scroll.passive="onMainScroll">
      <!-- 顶栏和提示条粘在滚动区顶上：页面内容从玻璃顶栏下面滚过去。 -->
      <div :class="['shell-head', { 'is-scrolled': contentUnderBar }]">
        <AppTopBar :items="navigation" :nav-aria-label="t.mainNav" :version-title="versionTitle" :back-to="showBack ? navigationBranch(route.path) : undefined" :back-label="backLabel" />

        <!-- 这几枚状态胶囊出现、消失、互换都淡入淡出，占的那一截高度跟着收放（shell.css 的 .notice-*）：
             以前一帧冒出来把整页往下推一截、消失时整页往上弹一截——启动时的「正在准备数据…」每次都这样。 -->
        <Transition name="notice">
          <div v-if="!backendReady" class="sync-feedback" role="status" aria-live="polite">
            <Icon name="database" :size="14" class="spinning" />
            <span>{{ t.preparingData }}</span>
          </div>
        </Transition>
        <Transition name="notice">
          <div v-if="statusError" class="sync-feedback tone-failed" role="alert">
            <Icon name="warning" :size="14" />
            <span>{{ statusError }}</span>
          </div>
        </Transition>
        <!-- 装完新版本第一次启动时的一次性后台维护。压的时候说一声，压完自己走。 -->
        <Transition name="notice" mode="out-in">
          <div v-if="compacting" key="compacting" class="sync-feedback" role="status" aria-live="polite">
            <Icon name="database" :size="14" class="spinning" />
            <span>{{ t.compacting(compactionPending) }}</span>
          </div>
          <div v-else-if="replaying" key="replaying" class="sync-feedback" role="status">
            <Icon name="database" :size="14" class="spinning" />
            <span>{{ t.replaying }}</span>
            <span v-if="replayPercent !== null" class="replay-percent" aria-hidden="true">{{ replayPercent }}%</span>
          </div>
          <div v-else-if="compactionSaved" key="compacted" class="sync-feedback tone-updated" role="status">
            <Icon name="circle-check" :size="14" />
            <span>{{ t.compacted(formatBytes(compactionSaved)) }}</span>
          </div>
        </Transition>
        <!-- 同步让路了（启动时撞上整库重放 / 压缩，或者别的进程在写）：说一声，做完自己重跑（10-13）。
             以前这句话只在同步胶囊的悬停提示里，用户看到的是「点同步没反应」。压缩那条已经在上面说了。 -->
        <Transition name="notice">
          <div v-if="syncDeferred && !compacting && !replaying" class="sync-feedback" role="status" aria-live="polite">
            <Icon name="database" :size="14" class="spinning" />
            <span>{{ syncMessage }}</span>
          </div>
        </Transition>
        <Transition name="notice">
          <div v-if="trayHint" class="sync-feedback" role="status">{{ t.trayHint }}</div>
        </Transition>

        <div v-if="browserPreview" class="preview-banner" role="status">
          <Icon name="terminal" :size="16" />
          <span>{{ t.browserPreview }}</span>
        </div>
        <Transition name="notice">
          <div v-if="routeNotice" class="route-notice" role="status">
            <Icon name="info" :size="16" />{{ t.routeNotFound }}
          </div>
        </Transition>
      </div>

      <!-- 主要页面缓存起来，切回去不再重新查库。
           以前每次切页都重新挂载一遍组件，于是每次都把那一页的全部查询重跑
           一遍——首页一次就是六条命令，而命令侧共用一把数据库锁，它们只能
           排队。缓存之后，页面只在首次进入和同步产生新数据（dataRevision
           变化，各页都在监听）时才重新读库。

           详情页不缓存：它们按 URL 参数取数，缓存一堆实例既没收益又占内存。 -->
      <!-- 「跳到主要内容」落在这里而不是 #main-content：顶栏导航也在 main 里，落到 main 下一次 Tab 又回到导航。 -->
      <div id="page-content" :class="['page-host', { holding: pageHold }]" tabindex="-1">
      <RouterView v-slot="{ Component }">
        <Transition :name="`page-${motion}`" @before-leave="onPageBeforeLeave" :on-enter="enterHook" :on-leave="leaveHook" @after-leave="pageMorph.onAfterLeave">
          <!-- 上限和名单一样长：以前名单 5 页、上限 4，年轮页会被挤出缓存，从运动详情返回时卡片已经关了。 -->
          <KeepAlive :include="cachedPages" :max="cachedPages.length">
            <component :is="Component" />
          </KeepAlive>
        </Transition>
      </RouterView>
      </div>
    </main>
    <OverlayScrollbar viewport="main-content" />

    <nav class="bottom-nav" :aria-label="t.bottomNav">
      <SegmentTrack
        class="bottom-track"
        variant="glass"
        fill
        :items="navigation.map((item) => ({ value: item.to, label: item.label }))"
        :model-value="navigationBranch(route.path)"
        :aria-label="t.bottomNav"
        @update:model-value="(to) => router.push(String(to))"
      >
        <template #default="{ item }">
          <GlyphTile :name="navigation.find((entry) => entry.to === String(item.value))?.icon ?? 'overview'" :size="22" />
          <span>{{ item.label }}</span>
        </template>
      </SegmentTrack>
    </nav>
  </div>
</template>


<!-- 外壳布局、切页过渡、底部导航：跟着外壳一起懒加载，不进落地页的首屏（见 shell.css 头注释）。 -->
<style src="./styles/shell.css"></style>

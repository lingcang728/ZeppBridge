import { isTauriRuntime as isDesktop } from './bridge/ipc';
import { isWebMode } from './webMode';

/**
 * 这一次页面加载显示的是不是落地页：浏览器里打开、且没带 `?app-preview`。
 *
 * 同一份 dist 两种形态（桌面应用与官网落地页共用）；落地页里嵌的演示（`demo=1`，
 * 见 demo/early.ts）显示的是真应用外壳，也不是落地页。判断只在启动时
 * 做一次，路由器和 App.vue 必须用同一个结论——路由器据此决定要不要挂真正的页面，
 * App.vue 据此决定渲染落地页还是桌面外壳。
 */
export const isLandingMode = (): boolean =>
  !isDesktop() && !isWebMode() && !new URLSearchParams(window.location.search).has('app-preview') && window.__ZB_DEMO__?.demo !== true;

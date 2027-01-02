import { isWebMode } from './webMode';

/** Detail routes keep the tab they were opened from. */
export const navigationBranch = (path: string): string => {
  if (isWebMode()) return '/'; // 网页版只有概览这一个入口
  if (path === '/ai' || path.startsWith('/ai/')) return '/ai';
  if (path === '/settings' || path.startsWith('/settings/') || path === '/health-check' || path.startsWith('/devices')) return '/settings';
  return '/';
};

/** 从路由记录里读「上一页」：vue-router 把它放在 history.state.back。 */
export const historyBackPath = (): string | null => {
  const back = (window.history.state as { back?: unknown } | null)?.back;
  return typeof back === 'string' && back ? back : null;
};

export interface BackDestination {
  path: string;
  /** true：走 router.back()，历史里退一格；false：push 这个路径（没有来处可回）。 */
  viaHistory: boolean;
}

/**
 * 返回键回到哪儿：从哪里来回哪里去。
 *
 * 从概览的「数据来源 · 管理」点进设置的某张卡，左上角返回回到概览，而不是设置首页；
 * 从最近记录点进睡眠详情，返回回到最近记录。只有直接打开的深链接（没有来处）
 * 才退到所在入口的根。
 */
export const backDestination = (current: string, back: string | null): BackDestination => (
  back && back !== current ? { path: back, viaHistory: true } : { path: navigationBranch(current), viaHistory: false }
);

/**
 * 关掉一张设置卡（× 或 Esc）去哪儿：从卡组里打开的回卡组；从别处（概览的「管理」、
 * 数据健康页的「去重新连接」）直接打开的，回那一处。上一页是另一张卡时（翻卡用的是
 * replace，一般不会出现）回卡组。
 */
export const cardCloseDestination = (back: string | null): BackDestination => {
  if (!back || /^\/settings\/[^/?#]+/.test(back)) return { path: '/settings', viaHistory: false };
  return { path: back, viaHistory: true };
};

/** 三个主入口在导航胶囊里的顺序。 */
export const TAB_ORDER = ['/', '/ai', '/settings'] as const;

/** expand / collapse：从某张卡展开成详情页、返回时缩回那张卡（composables/usePageMorph.ts）。 */
export type PageMotion = 'forward' | 'back' | 'left' | 'right' | 'expand' | 'collapse' | 'dismiss' | 'none';

const isTabRoot = (path: string) => (TAB_ORDER as readonly string[]).includes(path);

/** 左上角要不要放返回键：详情页都有；从某个详情页「问 AI」过来的，交给 AI 页也有，不然那一页就回不去了。 */
export const canGoBack = (path: string, back: string | null): boolean => {
  if (!isTabRoot(path)) return true;
  if (path !== '/ai' || !back) return false;
  const from = back.split(/[?#]/)[0]!;
  return !isTabRoot(from) && navigationBranch(from) === '/';
};

/**
 * 切页时画面往哪儿走。
 *
 * 同一个入口里往深处走（概览 → 睡眠详情）是「聚焦进去」，回来是「退出来」；
 * 换入口返回 left / right（按导航胶囊里的左右顺序）；AppShell 把它和下面的 dismiss 都换成单出单入的
 * 淡入淡出（composables/useTabFade.ts，10-29），方向仍然留着给测试和以后用。
 *
 * 从某个详情页直接跳到别的入口（睡眠详情 → 设置）是 dismiss：那张卡回不去了（来处页
 * 不在这条路上），所以也不形变回卡，同样淡入淡出。
 */
export const pageMotion = (from: string, to: string): PageMotion => {
  if (from === to) return 'none';
  const a = navigationBranch(from);
  const b = navigationBranch(to);
  if (a === b) {
    const da = isTabRoot(from) ? 0 : 1;
    const db = isTabRoot(to) ? 0 : 1;
    if (db > da) return 'forward';
    if (db < da) return 'back';
    return 'forward';
  }
  if (!isTabRoot(from)) return 'dismiss';
  return TAB_ORDER.indexOf(b as (typeof TAB_ORDER)[number]) > TAB_ORDER.indexOf(a as (typeof TAB_ORDER)[number])
    ? 'left'
    : 'right';
};

export interface SegmentStop<T = string> {
  left: number;
  width: number;
  value: T;
  /** 折行时每一项所在的行：顶边和高度（布局像素）。不折行时可以不给。 */
  top?: number;
  height?: number;
}

export function dragThumb<T>(stops: SegmentStop<T>[], center: number, velocity = 0) {
  if (!stops.length) return { left: 0, width: 0 };
  const centers = stops.map((stop) => stop.left + stop.width / 2);
  const clamped = Math.max(centers[0], Math.min(centers[centers.length - 1], center));
  const right = Math.max(1, centers.findIndex((value) => value >= clamped));
  const a = stops[right - 1];
  const b = stops[right] ?? a;
  const span = (centers[right] ?? centers[right - 1]) - centers[right - 1] || 1;
  const fraction = Math.max(0, Math.min(1, (clamped - centers[right - 1]) / span));
  const width = a.width + (b.width - a.width) * fraction + Math.min(10, Math.abs(velocity) * 6);
  const maxLeft = stops[stops.length - 1].left + stops[stops.length - 1].width - width;
  return { left: Math.max(stops[0].left, Math.min(maxLeft, clamped - width / 2)), width };
}

/** 快速一甩才算「甩」：低于这个速度（布局像素 / 毫秒）松手就停在滑块所在的那一项。 */
export const FLICK_VELOCITY = 0.6;

export function snapStop<T>(stops: SegmentStop<T>[], center: number, velocity: number): SegmentStop<T> {
  const nearestTo = (x: number) => stops.reduce((best, stop) =>
    Math.abs(stop.left + stop.width / 2 - x) < Math.abs(best.left + best.width / 2 - x) ? stop : best);
  const here = nearestTo(center);
  // 慢慢拖到某一项上松手就是那一项——以前松手瞬间带一点速度也会被往前投射，越过去一格（「慢拖跳步」）。
  if (Math.abs(velocity) < FLICK_VELOCITY) return here;
  // 甩出去最多再走一格，不会一下飞过两项。
  const from = stops.indexOf(here);
  const to = stops.indexOf(nearestTo(center + Math.max(-90, Math.min(90, velocity * 110))));
  return stops[from + Math.max(-1, Math.min(1, to - from))] ?? here;
}


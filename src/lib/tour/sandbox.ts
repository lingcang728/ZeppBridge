/*
 * 新手引导的进度，以及「示例沙盒」的进出。
 *
 * 沙盒 = 整页重新载入成 `?demo=1&tour=…`：demo/early.ts 在一切之前把后端换成演示运行时
 * （demo/runtime.ts），localStorage 也换成内存里的一份。于是引导期间读的是示例数据、写什么都
 * 落不到真实库，结束时再载入回来，真实的应用从头起。
 *
 * 进度存在**真实的** localStorage：沙盒里那份是内存的、一载入就没了，所以 early.ts 在换掉之前
 * 把真实的那份挂在 `window.__ZB_REAL_STORAGE__` 上，只有这里读它。不存后端偏好：沙盒里后端是
 * 假的，存后端还得新增 command；以前的一次性提示（CoachTip）也一直存在这里。
 */
import { INTRO, isTourChapter, type TourChapterId } from './chapters';
import { TOUR_VERSION, needsRetour } from './progress';

declare global {
  interface Window { __ZB_REAL_STORAGE__?: Storage }
}

const SEEN_KEY = 'zeppbridge.tour.seen';
const FIRST_LAUNCH_KEY = 'zeppbridge.tour.firstLaunch';
/** 引导内容的版本（lib/tour/progress.ts 的 TOUR_VERSION）。老安装落后就告诉一声，不自动放。 */
const VERSION_KEY = 'zeppbridge.tour.version';
/** 右上角信件圆钮改版后的一次性轻量聚光提示（intro 或 letters 看过即视为已知）。 */
const LETTER_PILL_KEY = 'zeppbridge.tour.letterPill';
/** 老安装更新后只收到一句告知：各板块第一次打开时不再自己讲，想看就去地图上点。 */
const QUIET_KEY = 'zeppbridge.tour.quiet';
/** 引导地图上已经亮给人看过的那几处：新走过的下次打开地图时才亮起来。 */
const MAP_KEY = 'zeppbridge.tour.mapLit';
/** 今日日记里已经讲过的那几块面板（咖啡因、记一餐、力量、饮水）：点哪块讲哪块，各讲一次。 */
const PANELS_KEY = 'zeppbridge.tour.diaryPanels';
const THEME_KEY = 'zeppbridge-theme';
const LOCALE_KEY = 'zeppbridge-locale';

const realStorage = (): Storage | null => {
  try {
    return window.__ZB_REAL_STORAGE__ ?? window.localStorage;
  } catch {
    return null;
  }
};

export const letterPillSeen = (): boolean => {
  try {
    return realStorage()?.getItem(LETTER_PILL_KEY) === '1';
  } catch {
    return true;
  }
};

export const markLetterPillSeen = (): void => {
  try {
    realStorage()?.setItem(LETTER_PILL_KEY, '1');
  } catch {
    // 存不下：下次再提示一次，不算坏事。
  }
};

export const forgetLetterPillSeen = (): void => {
  try {
    realStorage()?.removeItem(LETTER_PILL_KEY);
  } catch {
    // 同上。
  }
};

export const seenPanels = (): Set<string> => {
  try {
    const parsed = JSON.parse(realStorage()?.getItem(PANELS_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
};
export const markPanelsSeen = (ids: readonly string[]): void => {
  try {
    realStorage()?.setItem(PANELS_KEY, JSON.stringify([...new Set([...seenPanels(), ...ids])]));
  } catch {
    // 存不下：下次再讲一次。
  }
};

const readChapters = (key: string): Set<string> => {
  const seen = new Set<string>();
  try {
    const parsed = JSON.parse(realStorage()?.getItem(key) ?? '[]') as unknown;
    if (Array.isArray(parsed)) for (const item of parsed) if (typeof item === 'string' && isTourChapter(item)) seen.add(item);
  } catch {
    // 读不到就当都没看过。
  }
  return seen;
};
export const seenChapters = (): Set<string> => readChapters(SEEN_KEY);
export const mapLit = (): Set<string> => readChapters(MAP_KEY);
export const keepMapLit = (ids: Iterable<string>): void => {
  try {
    realStorage()?.setItem(MAP_KEY, JSON.stringify([...ids]));
  } catch {
    // 存不下：下次打开地图再亮一遍。
  }
};

export const markSeen = (ids: readonly string[]): void => {
  const seen = seenChapters();
  for (const id of ids) seen.add(id);
  try {
    realStorage()?.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    // 存不下：下次还会再提示一次，不算坏事。
  }
  if (ids.includes(INTRO) || ids.includes('letters')) markLetterPillSeen();
};

/** 设置里「全部重新提示」。 */
export const forgetSeen = (ids: readonly string[]): void => {
  const seen = seenChapters();
  for (const id of ids) seen.delete(id);
  try {
    realStorage()?.setItem(SEEN_KEY, JSON.stringify([...seen]));
    // 主动要「重新提示」，就不再安静。
    realStorage()?.removeItem(QUIET_KEY);
    if (ids.includes('diary')) realStorage()?.removeItem(PANELS_KEY);
  } catch {
    // 同上。
  }
  if (ids.includes(INTRO) || ids.includes('letters')) forgetLetterPillSeen();
};

/** 首次启动的那一问已经处理过（看了、跳过了、或者是老用户点了「以后再说」）。 */
export const firstLaunchHandled = (): boolean => {
  try {
    return realStorage()?.getItem(FIRST_LAUNCH_KEY) === '1';
  } catch {
    return true;
  }
};

export const markFirstLaunchHandled = (): void => {
  try {
    realStorage()?.setItem(FIRST_LAUNCH_KEY, '1');
  } catch {
    // 存不下就每次启动问一次，比不问强。
  }
};

/** 老安装、引导版本落后：该告诉一声引导重做过了（新装走首次启动，不算）。 */
export const retourDue = (): boolean => {
  try {
    const storage = realStorage();
    return needsRetour(storage?.getItem(FIRST_LAUNCH_KEY) === '1', storage?.getItem(VERSION_KEY) ?? null);
  } catch {
    return false;
  }
};

/** 告知收下了（去看地图、或以后再说）：看过的照旧亮着，往后各板块也不自己讲。 */
export const settleRetour = (): void => {
  try {
    const storage = realStorage();
    storage?.setItem(QUIET_KEY, '1');
    storage?.setItem(VERSION_KEY, String(TOUR_VERSION));
  } catch {
    // 存不下：下次启动再告诉一次。
  }
};
export const tourQuiet = (): boolean => {
  try {
    return realStorage()?.getItem(QUIET_KEY) === '1';
  } catch {
    return true;
  }
};

/** 马上要整页载入进总览（首次启动还没处理），或告知还没收下：这时不出就地讲解。 */
export const introPending = (): boolean => !firstLaunchHandled() || retourDue();

/** 记下引导已是当前版本；`fresh` 时连带清空看过（首次启动用）。 */
export const markTourVersion = (fresh = false): void => {
  try {
    const storage = realStorage();
    if (fresh) {
      storage?.removeItem(SEEN_KEY);
      storage?.removeItem(LETTER_PILL_KEY);
    }
    storage?.setItem(VERSION_KEY, String(TOUR_VERSION));
  } catch {
    // 存不下：下次启动还会再走一遍，不算坏事。
  }
};

export interface SandboxFlags {
  chapters: TourChapterId[];
  welcome: boolean;
  /** 结束后回到哪一页。 */
  ret: string;
}

const safePath = (value: string | null | undefined, fallback: string): string =>
  value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;

/** 这一次载入是不是引导沙盒；不是就 null。 */
export const sandboxFlags = (): SandboxFlags | null => {
  const flags = window.__ZB_DEMO__;
  if (!flags?.demo || !flags.tour) return null;
  const chapters = flags.tour.split(',').filter(isTourChapter);
  if (!chapters.length && !flags.welcome) return null;
  return { chapters, welcome: flags.welcome === true, ret: safePath(flags.ret, '/') };
};

export const inSandbox = (): boolean => sandboxFlags() !== null;

/** 整页载入回某一页的地址：只能载入根路径，页面放在 `route` 参数里（见 demo/early.ts）。 */
export const reloadUrl = (path: string | null | undefined): string => {
  const target = safePath(path, '/');
  return target === '/' ? '/' : `/?${new URLSearchParams({ route: target }).toString()}`;
};

const carryProgress = (params: URLSearchParams): void => {
  params.set('seen', [...seenChapters()].join(','));
  params.set('lit', [...mapLit()].join(','));
};

/** 进沙盒：整页载入成示例模式。`route` 是第一步所在的页，载入时直接落在那里。 */
export const enterSandbox = (options: { chapters: TourChapterId[]; welcome?: boolean; ret: string; route: string; theme: string; locale: string }): void => {
  const params = new URLSearchParams({
    demo: '1',
    tour: options.chapters.join(','),
    ret: safePath(options.ret, '/'),
    route: safePath(options.route, '/'),
    theme: options.theme,
    lang: options.locale,
  });
  if (options.welcome) params.set('welcome', '1');
  // 从演示里进的：看完回到演示，走过的几章也带着，不碰这个浏览器里真实的那份。
  if (window.__ZB_DEMO__?.demo && !inSandbox()) {
    params.set('back', 'demo');
    carryProgress(params);
  }
  window.location.assign(`/?${params.toString()}`);
};

/** 出沙盒：沙盒里换过的语言和主题带回真实设置，再载入回真实应用。 */
export const leaveSandbox = (ret: string): void => {
  const real = window.__ZB_REAL_STORAGE__;
  const flags = window.__ZB_DEMO__;
  if (flags?.back) {
    const params = new URLSearchParams({
      demo: '1', route: safePath(ret, '/'),
      theme: window.localStorage.getItem(THEME_KEY) ?? 'light', lang: window.localStorage.getItem(LOCALE_KEY) ?? 'en',
    });
    carryProgress(params);
    window.location.replace(`/?${params.toString()}`);
    return;
  }
  try {
    const memory = window.localStorage;
    const locale = memory.getItem(LOCALE_KEY);
    const theme = memory.getItem(THEME_KEY);
    if (real && locale && locale !== flags?.lang) real.setItem(LOCALE_KEY, locale);
    if (real && theme && theme !== flags?.theme) real.setItem(THEME_KEY, theme);
  } catch {
    // 带不回来就沿用原来的设置。
  }
  window.location.replace(reloadUrl(ret));
};

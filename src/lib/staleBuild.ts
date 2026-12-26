import type { Router } from 'vue-router';

/** 网页部署了新版以后，旧标签页要的页面文件已经不在了：点了没反应。
 *  换页失败时看一眼线上的首页，确实换过版本就载入新版并落到要去的那一页；没换版本（断网、页面自己出错）不动，也就不会反复刷新。 */
const replaced = async (): Promise<boolean> => {
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split('/').pop();
  if (!entry) return false;
  const response = await fetch('/', { cache: 'no-store' });
  return response.ok && !(await response.text()).includes(entry);
};

/** 整页载入只能落在根路径（base 是 './'），要去的页写在 route 里；演示模式的参数一起带上。 */
const freshUrl = (route: string): string => {
  const params = new URLSearchParams();
  const demo = window.__ZB_DEMO__;
  if (demo) {
    params.set('demo', '1');
    for (const [key, stored] of [['theme', 'zeppbridge-theme'], ['lang', 'zeppbridge-locale'], ['unit', 'zeppbridge-distance-unit']] as const) {
      const value = localStorage.getItem(stored);
      if (value) params.set(key, value);
    }
    if (demo.embed) params.set('embed', '1');
    if (demo.showcase) params.set('showcase', '1');
    if (demo.scene) params.set('scene', demo.scene);
  }
  params.set('route', route);
  return `/?${params}`;
};

export const installStaleBuildReload = (router: Router): void => {
  router.onError((_error, to) => {
    if (window.__ZB_DEMO__?.tour !== undefined) return;
    void replaced().then((yes) => { if (yes) window.location.assign(freshUrl(to.fullPath)); }, () => undefined);
  });
};

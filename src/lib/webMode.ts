/**
 * 网页版（`zeppbridge-cli web`）：同一份界面跑在浏览器里，数据来自那台机器上的只读查询。
 *
 * 服务端在首页里写一行 `<meta name="zeppbridge-runtime" content="web">`，demo/early.ts 在
 * 路由器创建之前读它、记在 window 上；运行时本体在 web/runtime.ts，只有网页版才下载。
 */
declare global {
  interface Window { __ZB_WEB__?: true }
}

export const isWebMode = (): boolean => typeof window !== 'undefined' && window.__ZB_WEB__ === true;

/** 网页版目前接好的页面；别的路由先不让进，免得进去只看到一屏报错。 */
const READY_ROUTES = [/^\/$/, /^\/sleep(\/[^/]+)?$/];
export const webRouteReady = (path: string): boolean => READY_ROUTES.some((route) => route.test(path));

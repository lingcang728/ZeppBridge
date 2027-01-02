/*
 * 应用自己的 invoke / listen：平时就是 @tauri-apps/api 那两个，演示运行时装上以后改走它。
 *
 * 为什么不直接盖掉 `window.__TAURI_INTERNALS__`：浏览器里（落地页演示）可以，但桌面里 Tauri
 * 在页面脚本之前就用 defineProperty 把它定死了（不可写、不可重配，它上面的 invoke 也是），
 * 赋值会直接抛错。新手引导的示例沙盒要在 exe 里跑，只能在我们自己这一层分流：演示运行时
 * 把自己挂在 `window.__ZB_IPC__`（demo/runtime.ts），这里每次调用都先看它在不在。
 *
 * 只有经 bridge（和 dragOut）的调用会被分流；插件自带的调用（打开网址、文件对话框、更新）
 * 仍然到真的后端——它们都不写库。
 */
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen, type EventCallback, type UnlistenFn } from '@tauri-apps/api/event';

export interface PageIpc {
  /** 认得出这是演示运行时：引导沙盒挂载前要核对真的换上了它（main.ts）。 */
  __zbDemo?: true;
  /** 网页版的运行时（web/runtime.ts）：命令发给本机的 zeppbridge-cli web。 */
  __zbWeb?: true;
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  transformCallback(callback: (event: { event: string; id: number; payload: unknown }) => void): number;
}

declare global {
  interface Window { __ZB_IPC__?: PageIpc }
}

/**
 * 是否跑在 Tauri 里。整个 bridge 只有这一份判断（`index.ts` 的 isDesktop 就是它）。
 * 放在这里而不是 tauri.ts：首屏只要这一句判断时，不必带上全部命令和错误文案。
 */
export const isTauriRuntime = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  return Boolean(host.__TAURI_INTERNALS__ || host.__TAURI__);
};

const pageIpc = (): PageIpc | undefined => (typeof window === 'undefined' ? undefined : window.__ZB_IPC__);

/** 演示运行时是否真的接管了 bridge。 */
export const demoIpcActive = (): boolean => pageIpc()?.__zbDemo === true;

export const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const page = pageIpc();
  return page ? (page.invoke(command, args) as Promise<T>) : tauriInvoke<T>(command, args);
};

export const listen = async <T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> => {
  const page = pageIpc();
  if (!page) return tauriListen<T>(event, handler);
  const handlerId = page.transformCallback(handler as (event: { event: string; id: number; payload: unknown }) => void);
  const eventId = await page.invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler: handlerId });
  return () => { void page.invoke('plugin:event|unlisten', { event, eventId }).catch(() => undefined); };
};

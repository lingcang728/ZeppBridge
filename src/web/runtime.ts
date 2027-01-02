/**
 * 网页版运行时：把 bridge 的每个命令变成一次 `POST /ipc/<命令>`（见 lib/bridge/ipc.ts 的 __ZB_IPC__）。
 *
 * 服务端只认一张只读清单（crates/core/src/ui/mod.rs），别的命令回 501，这里换成
 * DesktopUnavailableError——页面本来就认得它。下面 LOCAL 里的几个是启动时问「这台电脑」的，
 * 在浏览器里没有对应的东西，或者是写操作的空位：就地作答，不发请求。
 */
import { DesktopUnavailableError } from '../lib/bridge/errors';
import type { PageIpc } from '../lib/bridge/ipc';
import { FALLBACK_APP_VERSION } from '../lib/appVersion';
import './web.css';

type EventCallback = (event: { event: string; id: number; payload: unknown }) => void;

const LOCAL: Record<string, () => unknown> = {
  app_is_ready: () => true,
  'plugin:app|version': () => FALLBACK_APP_VERSION,
  // 服务端不推事件：订阅是无害的空操作。
  'plugin:event|listen': () => 0,
  'plugin:event|unlisten': () => null,
  // 托盘和定时同步是桌面的事。
  set_tray_locale: () => null,
  set_auto_sync_prefs: () => null,
  system_region_locale: () => navigator.language || null,
  get_login_status: () => ({ state: 'idle', message: '', page_url: '' }),
  // 信件、打卡和跑后打分都要写库：网页版里当作没有。
  letters_state: () => ({ outbox: [], sent: [], receipts: [], receipts_checked_at: null }),
  data_letters_mail_status: () => ({ first_letter_id: null }),
  sleep_journal_prompt: () => null,
  // 只为了让人接着点、换一版才读：网页版里不能改，就不问。
  sleep_journal_auto: () => [],
  list_sleep_versions: () => [],
  workout_feedback_prompt: () => null,
};

const signIn = () => {
  const here = window.location.pathname + window.location.search;
  window.location.assign(`/login?route=${encodeURIComponent(here)}`);
};

const invoke = async (command: string, args: Record<string, unknown> = {}): Promise<unknown> => {
  const local = LOCAL[command];
  if (local) return local();
  if (command.startsWith('plugin:')) throw new DesktopUnavailableError();
  const response = await fetch(`/ipc/${encodeURIComponent(command)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    signIn();
    // 页面马上就换掉了：不让这一刻闪出一排报错。
    return new Promise(() => undefined);
  }
  if (response.status === 501) throw new DesktopUnavailableError();
  const body: unknown = await response.json();
  if (!response.ok) throw body;
  return body;
};

export const installWebRuntime = () => {
  let nextId = 1;
  const callbacks = new Map<number, EventCallback>();
  const ipc: PageIpc = {
    __zbWeb: true,
    invoke,
    transformCallback(callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
  };
  Object.defineProperty(window, '__ZB_IPC__', { configurable: false, writable: false, value: ipc });
  // isDesktop() 和 @tauri-apps/api 自己的调用（取版本号）也落到这里。
  Object.assign(window, {
    __TAURI_INTERNALS__: {
      ...ipc,
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      unregisterCallback: (id: number) => { callbacks.delete(id); },
      convertFileSrc: (path: string) => path,
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
  });
};

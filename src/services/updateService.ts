/**
 * 静默更新的界面一侧（2026-10-14）。流程全在后端（src-tauri/src/updates/silent.rs）：
 * 打开应用就查，有新版本就在后台下载、验签，下好了等用户点「更新」，不点就在退出应用时装好。这里只做三件事：
 *
 * - 打开时叫一次 `update_start`，之后听 `update://state` 把状态抄进 `updateState`；
 * - 左上角标志（BrandMark 外圈）和设置页那一行都读这一份；
 * - 用户点「更新」时叫 `update_apply`（后端会先等同步 / 补拉结束）。
 *
 * 失败一律安静：标志保持原样，原因只在设置页里说。新手引导的示例沙盒里（演示运行时接管了 bridge）
 * 什么都不做，不会去碰真的更新。
 */
import { reactive, ref } from 'vue';
import { FALLBACK_APP_VERSION } from '../lib/appVersion';
import { demoIpcActive, invoke, listen } from '../lib/bridge/ipc';
import { isWebMode } from '../lib/webMode';
import { toUserMessage } from '../lib/bridge';
import { pendingUpdateNotice, rememberUpdate, restoreUpdateNotice } from './updateNotice';

export type UpdatePhase =
  | 'idle' | 'checking' | 'downloading' | 'ready' | 'applying' | 'up_to_date' | 'failed' | 'unsupported';

/** 和后端 `UpdateView` 同形。 */
export interface UpdateView {
  phase: UpdatePhase;
  version: string | null;
  notes: string | null;
  date: string | null;
  downloaded: number;
  total: number | null;
  waiting_for_sync: boolean;
  portable: boolean;
  error_code: string | null;
  /** 不自己更新时新版本从哪来（Linux）：AppImage 换文件，其余重装。 */
  manual_kind?: 'appimage' | 'linux' | null;
  /** 紧急修复：窗口不在眼前时自己装，不等用户点（src-tauri/src/updates/urgent.rs）。 */
  urgent?: boolean;
}

export interface UpdateUiState extends UpdateView {
  currentVersion: string;
  /** 点「更新」失败时的那句话（已按界面语言取好）。 */
  applyError: string;
}

const initial = (): UpdateView => ({
  phase: 'idle', version: null, notes: null, date: null, downloaded: 0, total: null,
  waiting_for_sync: false, portable: false, error_code: null,
});

export const updateState = reactive<UpdateUiState>({ ...initial(), currentVersion: '', applyError: '' });

/** 下载进度 0–1；拿不到总大小时为 null（界面画不出一圈准的就不画假的）。 */
export const downloadRatio = (view: Pick<UpdateView, 'downloaded' | 'total'>): number | null =>
  view.total && view.total > 0 ? Math.min(1, Math.max(0, view.downloaded / view.total)) : null;

const isDesktopRuntime = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !demoIpcActive() && !isWebMode();

/** 浏览器里的演示（引导沙盒不算：那里跑的是真应用）：版本照写，查更新总是「已是最新」。 */
const webDemo = () => typeof window !== 'undefined'
  && (window as { __TAURI_INTERNALS__?: { __zbDemo?: boolean } }).__TAURI_INTERNALS__?.__zbDemo === true;
const answerWebDemo = (checked: boolean) => {
  if (!webDemo()) return;
  updateState.currentVersion = FALLBACK_APP_VERSION;
  if (!checked) { if (updateState.phase === 'idle') updateState.phase = 'up_to_date'; return; }
  updateState.phase = 'checking';
  window.setTimeout(() => { updateState.phase = 'up_to_date'; }, 900);
};

/* 上一次点「更新」失败的那句话，到重新查 / 重新下 / 下好新包时就过时了：不清掉，「已就绪」旁边还挂着旧红字。 */
const MOVED_ON: ReadonlySet<UpdatePhase> = new Set(['checking', 'downloading', 'ready', 'up_to_date']);
const apply = (view: UpdateView) => {
  Object.assign(updateState, view);
  if (MOVED_ON.has(view.phase)) updateState.applyError = '';
};

let listening: Promise<void> | null = null;
const listenOnce = () => {
  // 挂监听失败（IPC 还没就绪）不能记成「挂过了」：下次调用再挂，不然这次运行一直收不到进度。
  listening ??= Promise.all([
    listen<UpdateView>('update://state', (event) => apply(event.payload)),
    listen<null>('update://auto-apply', () => { if (!somethingUnfinished()) void applyDesktopUpdate(); }),
  ]).then(() => undefined, () => { listening = null; });
  return listening;
};

/** 重启会丢掉的东西：开着的弹窗、没寄出的长文字、正在填的输入框。有就先不装，后端过一分钟再问。 */
const somethingUnfinished = (): boolean => {
  if (document.querySelector('[data-modal-dialog], [role="dialog"][aria-modal="true"], dialog[open]')) return true;
  if ([...document.querySelectorAll('textarea')].some((field) => field.value.trim() !== '')) return true;
  return document.activeElement?.matches('input, [contenteditable="true"]') ?? false;
};

/** 库里记着点过「知道了」的版本（updateNotice.ts 的 restoreUpdateNotice）；读不到或太慢就当没有，不拖住来信。 */
const librarySeen = (): Promise<string | null> => Promise.race([
  invoke<string | null>('update_notice_seen', { seen: null }).catch(() => null),
  new Promise<null>((resolve) => { setTimeout(() => resolve(null), 3000); }),
]);

let versionLoading: Promise<void> | null = null;
const loadCurrentVersion = (): Promise<void> => {
  if (updateState.currentVersion) return Promise.resolve();
  versionLoading ??= (async () => {
    try {
      const { getVersion } = await import('@tauri-apps/api/app');
      updateState.currentVersion = await getVersion();
      restoreUpdateNotice(updateState.currentVersion, pendingUpdateNotice() ? await librarySeen() : null);
    } catch {
      // Reading the version must not prevent an update; allow a later retry.
    } finally { versionLoading = null; }
  })();
  return versionLoading;
};

/**
 * 打开应用时（和设置页的「检查更新」）调用。后端在查 / 在下 / 下好了时原样返回，不会重复开；
 * 上一次是「已是最新」或失败时重新查一次。
 */
export async function startDesktopUpdate(retries = 2): Promise<void> {
  if (!isDesktopRuntime()) { answerWebDemo(true); return; }
  await listenOnce();
  void loadCurrentVersion();
  try {
    apply(await invoke<UpdateView>('update_start'));
  } catch {
    // IPC 还没就绪（启动早期、刚从新手引导的沙盒回来）：过几秒再试，不让这次打开一直停在「没查过」。
    if (retries > 0) window.setTimeout(() => { void startDesktopUpdate(retries - 1); }, 3000);
  }
}

/*
 * 自动更新开关（设置「同步」卡版本那一行，2026-10-21 用户）。默认开；关掉以后打开应用不再自己查、托盘常驻时的
 * 定时复查也停（后端 `update_set_auto`），只有手动「检查更新」才查。存在本机，和自动同步一样。
 */
const AUTO_KEY = 'zeppbridge.update.auto';
const readAuto = () => {
  try { return window.localStorage.getItem(AUTO_KEY) !== 'false'; } catch { return true; }
};
export const autoUpdate = ref(typeof window === 'undefined' ? true : readAuto());

/** 打开应用、后端就绪后调用一次：开着就查（有新版本在后台下载），关着只把选择告诉后端。 */
export async function bootDesktopUpdate(retries = 2): Promise<void> {
  if (autoUpdate.value) return startDesktopUpdate(retries);
  if (!isDesktopRuntime()) return;
  await listenOnce();
  void loadCurrentVersion();
  try {
    await invoke('update_set_auto', { enabled: false });
  } catch {
    if (retries > 0) window.setTimeout(() => { void bootDesktopUpdate(retries - 1); }, 3000);
  }
}

export async function setAutoUpdate(enabled: boolean): Promise<void> {
  autoUpdate.value = enabled;
  try { window.localStorage.setItem(AUTO_KEY, String(enabled)); } catch { /* 隐私模式存不下：这次运行照样生效。 */ }
  if (!isDesktopRuntime()) return;
  try { await invoke('update_set_auto', { enabled }); } catch { /* 下次打开时再告诉后端。 */ }
  if (enabled) void startDesktopUpdate();
}

let watching = false;
/**
 * 顶栏挂上时调用：先补一次当前状态，之后窗口每次回到前台再补一次。事件是主通道，这只是兜底——
 * 页面重载、事件在监听挂上之前推过，都不会让标志停在旧样子。只问本机，不联网。
 */
export function watchDesktopUpdate(): void {
  void refreshDesktopUpdate();
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('focus', () => { void refreshDesktopUpdate(); });
}

/** 页面晚挂上时补一次当前状态（事件可能在它挂上之前就推过了）。 */
export async function refreshDesktopUpdate(): Promise<void> {
  if (!isDesktopRuntime()) { answerWebDemo(false); return; }
  await listenOnce();
  void loadCurrentVersion();
  try {
    apply(await invoke<UpdateView>('update_view'));
  } catch {
    // 同上。
  }
}

/** 用户点了「更新」。成功时应用会退出 / 重启，这个 Promise 不会再回来。 */
let applying = false;
export async function applyDesktopUpdate(): Promise<void> {
  if (updateState.phase !== 'ready' || applying) return;
  applying = true;
  // Disable every entry immediately, before IPC or version lookup can yield.
  updateState.phase = 'applying';
  updateState.applyError = '';
  try {
    await loadCurrentVersion();
    if (updateState.version && updateState.currentVersion) {
      rememberUpdate({ from: updateState.currentVersion, version: updateState.version, notes: updateState.notes ?? '' });
    }
    await invoke('update_apply');
  } catch (error) {
    // The backend consumes the staged package; a failure must offer a fresh check/download.
    updateState.phase = 'failed';
    updateState.applyError = toUserMessage(error, '');
  } finally { applying = false; }
}

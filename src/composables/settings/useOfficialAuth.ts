import { computed, ref, watch } from 'vue';
import { backend, toUserMessage } from '../../lib/bridge';
import { useMessages } from '../../i18n';
import { errorTextFor } from '../../i18n/errors';
import { backendText } from '../../i18n/backendText';
import { credentialRecoveryMessages } from '../../components/CredentialRecovery.i18n';
import { settingsMessages } from '../../views/Settings.i18n';
import type { AccountPair, OfficialStatus } from '../../types';
import type { SettingsFeedback } from './useSettingsFeedback';
import { applyOfficialStatus } from '../sync/run';
import { confirmDialog } from '../useConfirm';

const idle = (): OfficialStatus => ({
  state: 'idle', message_code: null, message: null, user_id_masked: null, nickname: null, connected_at: null,
  authorize_url: null,
});

/**
 * Zepp 官方授权：在系统浏览器里授权（Google / 小米 / Facebook / Apple 都能用），
 * 桌面端自己去中转站领令牌。和旧通道的网页登录是两套，互不影响。
 */
export const createOfficialAuth = (feedback: SettingsFeedback) => {
  const t = useMessages(settingsMessages);
  const recoveryText = useMessages(credentialRecoveryMessages);
  const status = ref<OfficialStatus>(idle());
  /** 连没连上已经问到过一次。之前的 idle 只是还不知道，不能当成没连。 */
  const known = ref(false);
  const busy = ref(false);
  /** 已经按码本地化好的失败说明（后端原文只兜底）。 */
  const failureText = ref<string | null>(null);
  /** 失败的码；授权到了和高级数据 / 库主人不同的账号时，设置页顶上给出「从头开始」。 */
  const failureCode = ref<string | null>(null);
  /** 授权到的账号和高级数据不是同一个时，两边各是谁。 */
  const failureConflict = ref<AccountPair | null>(null);
  watch(failureText, (value) => {
    if (!value) {
      failureCode.value = null;
      failureConflict.value = null;
    }
  });
  watch(() => errorTextFor(failureCode.value), (text, previous) => {
    if (text && previous && failureText.value === previous) failureText.value = text;
  });
  const accountConflict = computed(() => (
    failureCode.value === 'err.official.other_account' || failureCode.value === 'err.core.account_mismatch'
  ));
  /** 等待中附带的一句（连不上中转站、手动查过还没结果），按码取当前语言。 */
  const waitingText = ref<string | null>(null);
  /** 「立即检查」刚点过，等结果从 official://status 回来。 */
  const checking = ref(false);
  let unlisten: (() => void) | undefined;
  /** 挂载代次：detach 一次就作废之前所有还没回来的 attach（R16）。 */
  let attachGen = 0;
  let copiedTimer: number | undefined;
  /** 授权回调落在 zeppbridge.pages.dev；有的网络连不上它（#160）。等了这么久还没领到，就提示。 */
  const CALLBACK_SLOW_MS = 45_000;
  const callbackSlow = ref(false);
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  const trackWaiting = (waitingNow: boolean) => {
    if (!waitingNow) {
      clearTimeout(slowTimer);
      slowTimer = undefined;
      callbackSlow.value = false;
    } else if (slowTimer === undefined && !callbackSlow.value) {
      slowTimer = setTimeout(() => { callbackSlow.value = true; }, CALLBACK_SLOW_MS);
    }
  };

  const waiting = computed(() => status.value.state === 'waiting');
  /** 浏览器没打开授权页（打开失败，或中转站一直没见到这次授权）：「复制授权链接」顶到前面（#156）。 */
  const browserTrouble = computed(() => waiting.value && Boolean(status.value.authorize_url) && (
    status.value.message_code === 'err.official.browser'
    || status.value.message_code === 'err.official.browser_not_opened'
  ));
  const connected = computed(() => status.value.state === 'connected');
  const needsReauth = computed(() => status.value.state === 'needs_reauth');

  let statusRevision = 0;
  const apply = (next: OfficialStatus) => {
    statusRevision += 1;
    status.value = next;
    known.value = true;
    trackWaiting(next.state === 'waiting');
    // 全局状态（顶栏、自动同步、首次同步）由同步控制器统一处理，这里只渲染。
    applyOfficialStatus(next);
    waitingText.value = next.state === 'waiting' && next.message_code ? errorTextFor(next.message_code) ?? null : null;
    if (next.state !== 'waiting' || next.message_code) checking.value = false;
    if (next.state === 'failed' || (next.state === 'needs_reauth' && next.message_code)) {
      // 后端的中文原文只兜底；先按码取当前语言的说法。
      failureText.value = errorTextFor(next.message_code ?? undefined)
        ?? backendText(next.message ?? '', t.value.officialFailed);
      failureCode.value = next.message_code ?? null;
      failureConflict.value = next.conflict ?? null;
    } else if (next.state !== 'idle') {
      failureText.value = null;
    }
  };

  const start = async () => {
    failureText.value = null;
    busy.value = true;
    try {
      apply(await backend.startOfficialLogin());
    } catch (cause) {
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    } finally {
      busy.value = false;
    }
  };

  const cancel = async () => {
    busy.value = true;
    try {
      failureText.value = null;
      apply(await backend.cancelOfficialLogin());
    } catch (cause) {
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    } finally {
      busy.value = false;
    }
  };

  const recover = async (storage: 'system' | 'file') => {
    busy.value = true;
    try {
      const next = await backend.recoverOfficialCredentials(storage);
      apply(next);
      if (next.state === 'connected' && storage === 'file') {
        feedback.dataMessage.value = recoveryText.value.savedFile;
      }
    } catch (cause) {
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    } finally {
      busy.value = false;
    }
  };

  /** 「我已在网页授权，立即检查」：叫醒后台轮询马上领一次，结果照常经事件回来。 */
  const checkNow = async () => {
    checking.value = true;
    try {
      await backend.checkOfficialLoginNow();
      // 一次领取最多 20 秒（再加备用地址）；万一事件没回来，别让按钮一直转。
      window.setTimeout(() => { checking.value = false; }, 45_000);
    } catch (cause) {
      checking.value = false;
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    }
  };

  const disconnect = async () => {
    if (!(await confirmDialog({ text: t.value.officialDisconnectConfirm, confirm: 'disconnect', danger: true }))) return;
    busy.value = true;
    try {
      apply(await backend.disconnectOfficial());
      feedback.dataMessage.value = t.value.officialDisconnected;
    } catch (cause) {
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    } finally {
      busy.value = false;
    }
  };

  /** 「复制授权链接」：在无痕窗口里打开就能换一个 Zepp 账号登录。 */
  const linkCopied = ref(false);
  const copyLink = async () => {
    const url = status.value.authorize_url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      linkCopied.value = true;
      window.clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => { linkCopied.value = false; }, 2400);
    } catch (cause) {
      failureText.value = toUserMessage(cause, t.value.officialFailed);
    }
  };

  /* 设置页卸载时 listen 可能还没回来：回来时发现代次已变，就立刻把刚挂上的监听撤掉，
     不留一份没人管的订阅（以前卸载后才完成的 attach 会把监听永久挂在那里）。 */
  const attach = async () => {
    detach();
    const gen = attachGen;
    try {
      const off = await backend.listen<OfficialStatus>('official://status', apply);
      if (gen !== attachGen) { off(); return; }
      unlisten = off;
      // A slow keyring read must not replace a newer login/recovery event.
      const revision = statusRevision;
      const current = await backend.getOfficialStatus();
      if (gen === attachGen && revision === statusRevision) apply(current);
    } catch {
      // 浏览器预览没有桌面端命令。
      if (gen === attachGen) known.value = true;
    }
  };
  const detach = () => {
    attachGen += 1;
    unlisten?.();
    unlisten = undefined;
    clearTimeout(copiedTimer);
    trackWaiting(false);
  };

  return {
    status, known, busy, failureText, accountConflict, failureConflict, waitingText, checking, waiting, browserTrouble, callbackSlow, connected, needsReauth, linkCopied,
    start, cancel, recover, checkNow, disconnect, copyLink, attach, detach,
  };
};

export type OfficialAuth = ReturnType<typeof createOfficialAuth>;

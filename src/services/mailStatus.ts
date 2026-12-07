/**
 * 来信提醒：两样新东西会让左上角的 Z 变成信封——
 *
 *   作者一对一回信（`letterBox.ts` 的 hasNewAuthorReply，拆开那封就算看过）；
 *   第一封来信（第一次同步完成后寄，没拆过就一直提醒；老库不会有这一封）。
 *
 * 回执盖章不提醒。结果写进 `mailState`，顶栏只读那一格。
 */
import { reactive, watch, watchEffect } from 'vue';
import { backend, isDesktop } from '../lib/bridge';
import { useSyncController } from '../composables/useSyncController';
import { hasNewAuthorReply, loadLetterBox } from './letterBox';
import { mailState } from './mailState';

const FIRST_SEEN_KEY = 'zeppbridge.letters.firstSeen';

const readFirstSeen = (): string | null => {
  try { return window.localStorage.getItem(FIRST_SEEN_KEY); } catch { return null; }
};

const status = reactive<{ first: number | null; firstSeen: string | null }>({ first: null, firstSeen: null });

const firstUnseen = () => status.first !== null && status.firstSeen !== String(status.first);

/** 问一次后端（第一封来信该寄就顺手寄出）。读不到就维持原样，不因为一次失败把信封收回去。 */
export async function refreshMail(): Promise<void> {
  if (!isDesktop()) return;
  try {
    const next = await backend.dataLettersMailStatus();
    status.first = next.first_letter_id ?? null;
  } catch { /* 下次再问 */ }
}

/** 拆开了第一封来信。 */
export function markFirstSeen(id: number): void {
  status.firstSeen = String(id);
  try { window.localStorage.setItem(FIRST_SEEN_KEY, String(id)); } catch { /* 存不了就只在这次打开里 */ }
}

let started = false;
/** 后端就绪后调一次：读本机信匣、问一次状态；之后每次同步落地、窗口回到眼前（隔十分钟以上）再问。 */
export function startMailWatch(): void {
  if (started || !isDesktop()) return;
  started = true;
  status.firstSeen = readFirstSeen();
  watchEffect(() => {
    mailState.first = firstUnseen();
    mailState.tab = hasNewAuthorReply() ? 'replies' : firstUnseen() ? 'letters' : null;
  });
  void loadLetterBox().then(refreshMail);
  const { dataRevision } = useSyncController();
  watch(dataRevision, () => { void refreshMail(); });
  let lastAsked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastAsked < 10 * 60_000) return;
    lastAsked = Date.now();
    void refreshMail();
  });
}

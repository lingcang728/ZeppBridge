/**
 * 信匣的界面一侧（批次 6）：本机的待寄出 / 已寄出 / 回执（后端 commands/letters.rs），加上回信草稿。
 *
 * - 草稿只在本机浏览器存储里（一版一份），写着写着关掉也还在；寄出后清掉。
 * - 寄信连不上时后端把它放进待寄出；应用启动一会儿后、打开信匣时补寄并取回执（`syncLetterBox`）。
 * - 回执有变化（新读了、归了类、标了哪版修）时，信匣入口亮一个点，看过就灭。
 */
import { reactive } from 'vue';
import { backend, isDesktop } from '../lib/bridge';
import type { LetterBoxView, LetterReplyInput, LetterSendResult, SentLetterReply } from '../types/letters';

export const LETTER_REPLY_MAX = 5000;
/** 已经写了几个字（按码点数，和截断规则一致）；信纸底下一直写着「149 / 5000」。 */
export const replyCharCount = (text: string): number => Array.from(text).length;

/* 空格类：半角空格、制表符、全角空格。 */
const GAP = '[ \\t\\u3000]';
/**
 * 边写边收：寄出去时后端（core letters::sanitize_reply）本来就会把连续空白收成一个、空行最多留一行、
 * 头尾的空白去掉；这里在信纸上就照样收，免得光按回车、空格能空出一大片，寄出去又和看到的不一样。
 * - 开头不能是空行或空格；
 * - 连着的空格收成一个；
 * - 段落之间最多空一行（连按回车只留一个空行）。
 * 只收、不截断，截断仍按 LETTER_REPLY_MAX。
 */
export function tidyReplyInput(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(new RegExp(`^(?:${GAP}|\\n)+`), '')
    .replace(new RegExp(`${GAP}{2,}`, 'g'), ' ')
    .replace(new RegExp(`\\n${GAP}*\\n(?:${GAP}*\\n)+`, 'g'), '\n\n');
}

/**
 * 信纸 textarea 的 input：收紧、截断，并把光标放回它在收紧后的位置（直接改 value 光标会跳到末尾）。
 * 返回要写回草稿的文字。
 *
 * `composing`：输入法正在组字时原样返回、一个字都不改——这时改 value 会打断组字，
 * 空框里组字串带个空格就被「开头不留空格」吃掉，之后怎么打都上不了屏。等 compositionend 再收。
 */
export function tidyTextarea(el: HTMLTextAreaElement, composing = false): string {
  const raw = el.value;
  if (composing) return raw;
  const caret = el.selectionStart ?? raw.length;
  const next = Array.from(tidyReplyInput(raw)).slice(0, LETTER_REPLY_MAX).join('');
  if (next !== raw) {
    const before = Array.from(tidyReplyInput(raw.slice(0, caret))).join('');
    const at = Math.min(before.length, next.length);
    el.value = next;
    el.setSelectionRange(at, at);
  }
  return next;
}
const DRAFT_KEY = (version: string) => `zeppbridge.letters.draft.${version}`;
/* 已读 / 未读不给用户看（2026-10-29 用户：把已读未读相关的都关掉）：回执只说处理结果，入口也不再亮未读的点。 */
export const letterBox = reactive<{ view: LetterBoxView; loaded: boolean }>({
  view: { outbox: [], sent: [], receipts: [], receipts_checked_at: null },
  loaded: false,
});

const apply = (view: LetterBoxView) => {
  letterBox.view = view;
  letterBox.loaded = true;
};

export async function loadLetterBox(): Promise<void> {
  if (!isDesktop()) return;
  try { apply(await backend.lettersState()); } catch { /* 信匣读不到不影响别的 */ }
}

/** 补寄待寄出、取回执。连不上时后端原样返回本机的。 */
export async function syncLetterBox(): Promise<void> {
  if (!isDesktop()) return;
  try { apply(await backend.lettersSync()); } catch { /* 同上 */ }
}

let scheduled = false;
/** 启动后过一会儿再联网（别和启动同步抢）；只有寄过信的人才需要。 */
export function scheduleLetterBoxSync(delayMs = 25_000): void {
  if (scheduled || !isDesktop()) return;
  scheduled = true;
  window.setTimeout(async () => {
    await loadLetterBox();
    if (letterBox.view.outbox.length || letterBox.view.sent.length) await syncLetterBox();
  }, delayMs);
}

export async function sendLetterReply(input: LetterReplyInput): Promise<LetterSendResult> {
  const result = await backend.lettersSendReply(input);
  apply(result.view);
  return result;
}

export interface ReplyDraft {
  localId: string;
  text: string;
  allowQuote: boolean;
  alsoHit: string[];
  report?: { id: string; category: string };
}

const newLocalId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function loadDraft(version: string): ReplyDraft {
  try {
    const raw = JSON.parse(window.localStorage.getItem(DRAFT_KEY(version)) ?? 'null') as Partial<ReplyDraft> | null;
    if (raw && typeof raw.localId === 'string' && typeof raw.text === 'string') {
      return {
        localId: raw.localId,
        text: raw.text.slice(0, LETTER_REPLY_MAX),
        allowQuote: raw.allowQuote === true,
        ...(typeof raw.report?.id === 'string' && typeof raw.report.category === 'string' ? { report: raw.report } : {}),
        alsoHit: Array.isArray(raw.alsoHit) ? raw.alsoHit.filter((id): id is string => typeof id === 'string') : [],
      };
    }
  } catch { /* 坏了就从空的开始 */ }
  return { localId: newLocalId(), text: '', allowQuote: false, alsoHit: [] };
}

export function saveDraft(version: string, draft: ReplyDraft): void {
  try { window.localStorage.setItem(DRAFT_KEY(version), JSON.stringify(draft)); } catch { /* 存不了就只在这次打开里 */ }
}

export function clearDraft(version: string): void {
  try { window.localStorage.removeItem(DRAFT_KEY(version)); } catch { /* 无妨 */ }
}

/*
 * 作者的一对一回复：新来的（没拆开看过的）在设置的信匣那一行和「我的回信」分栏上提一句，拆开那封就算看过。
 * 看过的按「回信 id @ 回复时间」记在本机，作者改了回复会再提一次。
 */
const AUTHOR_SEEN_KEY = 'zeppbridge.letters.authorRepliesSeen';
const authorKey = (sent: SentLetterReply) => `${sent.reply_id}@${sent.author_reply_at ?? ''}`;
const readSeen = (): string[] => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(AUTHOR_SEEN_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((key): key is string => typeof key === 'string') : [];
  } catch { return []; }
};
const authorSeen = reactive<{ keys: string[] | null }>({ keys: null });
const seenKeys = () => (authorSeen.keys ??= typeof window === 'undefined' ? [] : readSeen());

export const isNewAuthorReply = (sent: SentLetterReply): boolean => Boolean(sent.author_reply) && !seenKeys().includes(authorKey(sent));
export const hasNewAuthorReply = (): boolean => letterBox.view.sent.some(isNewAuthorReply);

export function markAuthorReplySeen(sent: SentLetterReply): void {
  if (!isNewAuthorReply(sent)) return;
  const keys = [...seenKeys().filter((key) => !key.startsWith(`${sent.reply_id}@`)), authorKey(sent)].slice(-200);
  authorSeen.keys = keys;
  try { window.localStorage.setItem(AUTHOR_SEEN_KEY, JSON.stringify(keys)); } catch { /* 存不了就只在这次打开里 */ }
}

/** 这一版有没有寄过（含待寄出）：寄过就不再把空白回信栏当成「没写完」。 */
export const repliedTo = (version: string): boolean =>
  letterBox.view.sent.some((s) => s.letter_version === version) || letterBox.view.outbox.some((p) => p.letter_version === version);

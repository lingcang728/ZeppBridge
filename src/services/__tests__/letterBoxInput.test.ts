import { describe, expect, it, vi } from 'vitest';
import { LETTER_REPLY_MAX, replyCharCount, tidyReplyInput, tidyTextarea } from '../letterBox';
import { imeBusy, keyDone } from '../../lib/ime';

describe('信纸边写边收', () => {
  it('光按回车空不出一大片：开头不留空行，段落之间最多空一行', () => {
    expect(tidyReplyInput('\n\n\n  你好')).toBe('你好');
    expect(tidyReplyInput('第一段\n\n\n\n\n第二段')).toBe('第一段\n\n第二段');
    expect(tidyReplyInput('第一段\n  \n 　\n第二段')).toBe('第一段\n\n第二段');
    // 正在打第二段：先按出来的一个空行留着。
    expect(tidyReplyInput('第一段\n\n')).toBe('第一段\n\n');
    expect(tidyReplyInput('第一段\n\n\n')).toBe('第一段\n\n');
  });

  it('连着的空格收成一个，单个空格和换行照旧', () => {
    expect(tidyReplyInput('a     b\t\tc　　d')).toBe('a b c d');
    expect(tidyReplyInput('Hello world\nnext line')).toBe('Hello world\nnext line');
    expect(tidyReplyInput('\r\n\r\nx\r\ny')).toBe('x\ny');
  });

  it('输入法组字时一个字都不改，组完再收', () => {
    /* 只模拟 tidyTextarea 用到的那几样：value、selectionStart、setSelectionRange。 */
    const box = (value: string) => {
      const el = { value, selectionStart: value.length, setSelectionRange: vi.fn() };
      return el as unknown as HTMLTextAreaElement & { setSelectionRange: ReturnType<typeof vi.fn> };
    };
    // 空框里组字串带开头空格（某些输入法如此）：以前被「开头不留空格」改掉，组字当场断掉。
    const composing = box(' ni');
    expect(tidyTextarea(composing, true)).toBe(' ni');
    expect(composing.value).toBe(' ni');
    expect(composing.setSelectionRange).not.toHaveBeenCalled();
    // 日文组字串里两个空格同理。
    const kana = box('に  ほ');
    expect(tidyTextarea(kana, true)).toBe('に  ほ');
    expect(kana.value).toBe('に  ほ');
    // compositionend 之后照常收。
    const done = box(' 你好');
    expect(tidyTextarea(done)).toBe('你好');
    expect(done.value).toBe('你好');
  });

  it('组字中的按键不当快捷键：Chromium 报 229，WebKit 报 isComposing', () => {
    const key = (init: Partial<KeyboardEvent>) => ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), keyCode: 13, isComposing: false, ...init }) as unknown as KeyboardEvent;
    expect(imeBusy(key({ keyCode: 229 }))).toBe(true);
    expect(imeBusy(key({ isComposing: true }))).toBe(true);
    expect(imeBusy(key({}))).toBe(false);
    const action = vi.fn();
    const composingEnter = key({ isComposing: true });
    keyDone(composingEnter, action);
    expect(action).not.toHaveBeenCalled();
    expect(composingEnter.preventDefault).not.toHaveBeenCalled();
    const plainEnter = key({});
    keyDone(plainEnter, action, { stop: true });
    expect(action).toHaveBeenCalledOnce();
    expect(plainEnter.preventDefault).toHaveBeenCalled();
    expect(plainEnter.stopPropagation).toHaveBeenCalled();
  });

  it('字数按码点数，表情算一个字', () => {
    expect(replyCharCount('你好👋')).toBe(3);
    expect(replyCharCount('x'.repeat(LETTER_REPLY_MAX))).toBe(LETTER_REPLY_MAX);
  });
});

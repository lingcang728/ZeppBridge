import { describe, expect, it } from 'vitest';
import { markdownPlainText, parseInline, parseMarkdown, splitEmoji } from '../markdown';

describe('回信 Markdown：块', () => {
  it('空行分段，段内换行保留', () => {
    expect(parseMarkdown('第一行\n第二行\n\n第二段')).toEqual([
      { t: 'p', c: [{ t: 'text', v: '第一行' }, { t: 'br' }, { t: 'text', v: '第二行' }] },
      { t: 'p', c: [{ t: 'text', v: '第二段' }] },
    ]);
  });

  it('标题、列表、引用、代码块、分隔线', () => {
    const blocks = parseMarkdown('# 标题\n我有几个问题：\n1. 同步\n2. 导出\n   接着写\n\n- 甲\n* 乙\n\n> 引用\n续行\n\n```\nconst a = **b**;\n```\n\n---');
    expect(blocks.map((b) => b.t)).toEqual(['h', 'p', 'ol', 'ul', 'quote', 'pre', 'hr']);
    expect(blocks[2]).toEqual({ t: 'ol', start: 1, items: [[{ t: 'text', v: '同步' }], [{ t: 'text', v: '导出' }, { t: 'br' }, { t: 'text', v: '接着写' }]] });
    expect(blocks[4]).toEqual({ t: 'quote', c: [{ t: 'p', c: [{ t: 'text', v: '引用' }, { t: 'br' }, { t: 'text', v: '续行' }] }] });
    expect(blocks[5]).toEqual({ t: 'pre', v: 'const a = **b**;' });
  });

  it('不是记号的写法照原文：#180、-5°C、—— 落款、2.5 公里', () => {
    expect(parseMarkdown('见 #180\n-5°C 也能跑\n2.5 公里\n—— 凌苍').map((b) => b.t)).toEqual(['p']);
  });

  it('有序列表保留起始编号', () => {
    expect(parseMarkdown('3. 第三条')).toEqual([{ t: 'ol', start: 3, items: [[{ t: 'text', v: '第三条' }]] }]);
  });
});

describe('回信 Markdown：行内', () => {
  it('加粗、斜体、删除线、代码', () => {
    expect(parseInline('**粗** *斜* ~~删~~ `a*b*`')).toEqual([
      { t: 'strong', c: [{ t: 'text', v: '粗' }] }, { t: 'text', v: ' ' },
      { t: 'em', c: [{ t: 'text', v: '斜' }] }, { t: 'text', v: ' ' },
      { t: 'del', c: [{ t: 'text', v: '删' }] }, { t: 'text', v: ' ' },
      { t: 'code', v: 'a*b*' },
    ]);
  });

  it('下划线只在词边界起作用，snake_case 不变斜体', () => {
    expect(parseInline('heart_rate_zone')).toEqual([{ t: 'text', v: 'heart_rate_zone' }]);
    expect(parseInline('看 _这里_ 吧')[1]).toEqual({ t: 'em', c: [{ t: 'text', v: '这里' }] });
  });

  it('不成对的记号照原文：5 * 3、单个 **', () => {
    expect(parseInline('5 * 3 = 15')).toEqual([{ t: 'text', v: '5 * 3 = 15' }]);
    expect(parseInline('**没收尾')).toEqual([{ t: 'text', v: '**没收尾' }]);
  });

  it('只有 http(s) / mailto 链接变成链接，javascript: 照原文', () => {
    expect(parseInline('[文档](https://zeppbridge.com/a_(b))')).toEqual([{ t: 'link', href: 'https://zeppbridge.com/a_(b)', c: [{ t: 'text', v: '文档' }] }]);
    expect(parseInline('[x](javascript:alert(1))')).toEqual([{ t: 'text', v: '[x](javascript:alert(1))' }]);
  });

  it('裸写的链接：末尾标点和中文标点不算进去', () => {
    expect(parseInline('看 https://zeppbridge.com/faq。')).toEqual([
      { t: 'text', v: '看 ' }, { t: 'link', href: 'https://zeppbridge.com/faq', c: [{ t: 'text', v: 'https://zeppbridge.com/faq' }] }, { t: 'text', v: '。' },
    ]);
    expect(parseInline('(see https://example.com).')[1]).toMatchObject({ href: 'https://example.com' });
  });

  it('反斜杠转义', () => {
    expect(parseInline('\\*不是斜体\\*')).toEqual([{ t: 'text', v: '*不是斜体*' }]);
  });

  it('HTML 只是文字', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ t: 'text', v: '<img src=x onerror=alert(1)>' }]);
  });
});

describe('回信 Markdown：emoji', () => {
  it('常见 emoji、肤色、ZWJ 组合、国旗、键帽各成一个节点', () => {
    const parts = splitEmoji('好😀👍🏽👨‍👩‍👧🇯🇵1️⃣❤️✔️');
    expect(parts).toEqual([
      { t: 'text', v: '好' },
      { t: 'emoji', v: '😀' }, { t: 'emoji', v: '👍🏽' }, { t: 'emoji', v: '👨‍👩‍👧' },
      { t: 'emoji', v: '🇯🇵' }, { t: 'emoji', v: '1️⃣' }, { t: 'emoji', v: '❤️' }, { t: 'emoji', v: '✔️' },
    ]);
  });

  it('© ® ™、普通数字和 # 照文字排', () => {
    expect(splitEmoji('© 2026 ™ #1')).toEqual([{ t: 'text', v: '© 2026 ™ #1' }]);
  });

  it('加粗里的 emoji 也认得', () => {
    expect(parseInline('**好耶🎉**')).toEqual([{ t: 'strong', c: [{ t: 'text', v: '好耶' }, { t: 'emoji', v: '🎉' }] }]);
  });
});

describe('回信 Markdown：纯文字', () => {
  it('去掉记号，换行和分块留成换行', () => {
    expect(markdownPlainText('# 你好\n**谢谢** [文档](https://a.com) 🎉\n第二行\n\n- 一\n- 二')).toBe('你好\n谢谢 文档 🎉\n第二行\n一\n二');
  });
});

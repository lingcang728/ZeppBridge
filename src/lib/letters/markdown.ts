/**
 * 回信与来信正文的 Markdown：作者回信、用户寄给作者的信都按它排版；作者读信、回信的工具用的是同一份解析，两边排出来一样。
 *
 * 只解析成一棵树，由组件逐个节点渲染：不生成 HTML 字符串、不认内嵌 HTML，所以正文里写什么都不会变成脚本。
 * 认的写法：段落（段内换行保留）、# 标题、- / 1. 列表、> 引用、``` 代码块、--- 分隔线，
 * 行内的 **加粗**、*斜体*、~~删除线~~、`代码`、[文字](https://…) 和裸写的 https 链接；反斜杠转义。
 * 只有 http(s) 和 mailto 链接会变成链接，别的协议照原文显示。
 * emoji 单独成一个节点：渲染时换成彩色 emoji 字体，不让信纸的衬线 / 手写字体把 ❤️ ☀️ 画成黑白字形。
 */

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'code'; v: string }
  | { t: 'emoji'; v: string }
  | { t: 'strong'; c: MdInline[] }
  | { t: 'em'; c: MdInline[] }
  | { t: 'del'; c: MdInline[] }
  | { t: 'link'; href: string; c: MdInline[] };

export type MdBlock =
  | { t: 'p'; c: MdInline[] }
  | { t: 'h'; level: 1 | 2 | 3; c: MdInline[] }
  | { t: 'ul'; items: MdInline[][] }
  | { t: 'ol'; start: number; items: MdInline[][] }
  | { t: 'quote'; c: MdBlock[] }
  | { t: 'pre'; v: string }
  | { t: 'hr' };

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*(\d{1,9})[.)]\s+(.*)$/;

const startsBlock = (line: string): boolean =>
  FENCE.test(line) || HR.test(line) || HEADING.test(line) || QUOTE.test(line) || BULLET.test(line) || ORDERED.test(line);

export function parseMarkdown(source: string): MdBlock[] {
  return parseLines(source.replace(/\r\n?/g, '\n').split('\n'));
}

function parseLines(lines: string[]): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i += 1; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1]!;
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith(mark)) { body.push(lines[i]!); i += 1; }
      i += 1;
      blocks.push({ t: 'pre', v: body.join('\n') });
      continue;
    }
    if (HR.test(line)) { blocks.push({ t: 'hr' }); i += 1; continue; }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: 'h', level: Math.min(heading[1]!.length, 3) as 1 | 2 | 3, c: parseInline(heading[2]!) });
      i += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && lines[i]!.trim()) {
        const quoted = QUOTE.exec(lines[i]!);
        // 引用里没加 > 的续行也算引用（惰性续行），遇到别的块就停。
        if (!quoted && startsBlock(lines[i]!)) break;
        inner.push(quoted ? quoted[1]! : lines[i]!);
        i += 1;
      }
      blocks.push({ t: 'quote', c: parseLines(inner) });
      continue;
    }

    const ordered = ORDERED.exec(line);
    if (BULLET.test(line) || ordered) {
      const marker = ordered ? ORDERED : BULLET;
      const items: string[] = [];
      while (i < lines.length && lines[i]!.trim()) {
        const current = lines[i]!;
        const item = marker.exec(current);
        if (item) items.push(item[ordered ? 2 : 1]!);
        else if (startsBlock(current)) break;
        else items[items.length - 1] += `\n${current.trim()}`;
        i += 1;
      }
      const parsed = items.map((item) => parseInline(item));
      blocks.push(ordered ? { t: 'ol', start: Number(ordered[1]), items: parsed } : { t: 'ul', items: parsed });
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && (para.length === 0 || !startsBlock(lines[i]!))) {
      para.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ t: 'p', c: parseInline(para.join('\n')) });
  }
  return blocks;
}

const SAFE_HREF = /^(?:https?:\/\/[^\s]+|mailto:[^\s]+)$/i;
/** 裸写的链接：遇到空白、尖括号、中文标点就断；末尾的英文标点和右括号不算进链接。 */
const BARE_URL = /^https?:\/\/[^\s<>"'，。、；：！？（）「」『』【】《》]+/i;
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!~>|]/;
const WORD = /[\p{L}\p{N}]/u;
/**
 * 一个 emoji：默认就是彩色的（Emoji_Presentation），或带了 FE0F 变体选择符；可带肤色，可用 ZWJ 连成一组；
 * 两个区域指示符是国旗；数字 / # / * 加 FE0F 20E3 是键帽；黑旗后面的标签字符是英格兰、苏格兰这类区旗。
 * © ® ™ 这类不带 FE0F 的照普通文字排。
 */
const EMOJI = /\p{Regional_Indicator}{2}|[0-9#*]️?⃣|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}️)\p{Emoji_Modifier}?(?:‍\p{Extended_Pictographic}️?\p{Emoji_Modifier}?)*[\u{E0020}-\u{E007F}]*/gu;

/** 纯文字切成文字段和 emoji 段。 */
export function splitEmoji(text: string): MdInline[] {
  const out: MdInline[] = [];
  let last = 0;
  for (const match of text.matchAll(EMOJI)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ t: 'text', v: text.slice(last, at) });
    out.push({ t: 'emoji', v: match[0] });
    last = at + match[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

function trimUrl(url: string): string {
  let end = url.length;
  while (end > 0 && /[.,;:!?)\]'"]/.test(url[end - 1]!)) {
    // 括号成对出现在链接里时保留（维基百科那种 …_(disambiguation)）。
    if (url[end - 1] === ')' && url.slice(0, end).split('(').length > url.slice(0, end).split(')').length - 1) break;
    end -= 1;
  }
  return url.slice(0, end);
}

/** 从 start 往后找成对的收尾记号；内容不能以空白开头或结尾，也不能跨空行。 */
function findClose(text: string, start: number, mark: string): number {
  if (start >= text.length || /\s/.test(text[start]!)) return -1;
  let j = start;
  while (j < text.length) {
    const at = text.indexOf(mark, j);
    if (at < 0) return -1;
    if (text.slice(start, at).includes('\n\n')) return -1;
    if (at > start && !/\s/.test(text[at - 1]!) && text[at - 1] !== '\\') {
      // * 和 _ 单个时，别把 ** 的一半当成收尾。
      if (mark.length === 1 && text[at + 1] === mark) { j = at + 2; continue; }
      if (mark[0] === '_' && WORD.test(text[at + mark.length] ?? '')) { j = at + mark.length; continue; }
      return at;
    }
    j = at + mark.length;
  }
  return -1;
}

export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  let buffer = '';
  const flush = () => { if (buffer) { out.push(...splitEmoji(buffer)); buffer = ''; } };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const rest = text.slice(i);

    if (ch === '\\' && i + 1 < text.length && ESCAPABLE.test(text[i + 1]!)) { buffer += text[i + 1]; i += 2; continue; }
    if (ch === '\n') { flush(); out.push({ t: 'br' }); i += 1; continue; }

    if (ch === '`') {
      const run = /^`+/.exec(rest)![0];
      const close = text.indexOf(run, i + run.length);
      if (close > i + run.length) {
        flush();
        out.push({ t: 'code', v: text.slice(i + run.length, close).replace(/\n/g, ' ').trim() || text.slice(i + run.length, close) });
        i = close + run.length;
        continue;
      }
      buffer += run;
      i += run.length;
      continue;
    }

    if (ch === '[') {
      const link = /^\[([^\]\n]+)\]\(\s*([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\s*\)/.exec(rest);
      if (link && SAFE_HREF.test(link[2]!)) {
        flush();
        out.push({ t: 'link', href: link[2]!, c: parseInline(link[1]!) });
        i += link[0].length;
        continue;
      }
    }

    if ((ch === 'h' || ch === 'H') && !WORD.test(text[i - 1] ?? '')) {
      const bare = BARE_URL.exec(rest);
      if (bare) {
        const url = trimUrl(bare[0]);
        if (/^https?:\/\/[^/\s]+\.[^/\s]/i.test(url)) {
          flush();
          out.push({ t: 'link', href: url, c: [{ t: 'text', v: url }] });
          i += url.length;
          continue;
        }
      }
    }

    const pair = rest.startsWith('**') ? '**' : rest.startsWith('__') ? '__' : rest.startsWith('~~') ? '~~' : null;
    if (pair && (pair !== '__' || !WORD.test(text[i - 1] ?? ''))) {
      const close = findClose(text, i + 2, pair);
      if (close > i + 2) {
        flush();
        const inner = parseInline(text.slice(i + 2, close));
        out.push(pair === '~~' ? { t: 'del', c: inner } : { t: 'strong', c: inner });
        i = close + 2;
        continue;
      }
    }

    if ((ch === '*' || ch === '_') && !(ch === '_' && WORD.test(text[i - 1] ?? '')) && text[i + 1] !== ch) {
      const close = findClose(text, i + 1, ch);
      if (close > i + 1) {
        flush();
        out.push({ t: 'em', c: parseInline(text.slice(i + 1, close)) });
        i = close + 1;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }
  flush();
  return out;
}

const inlineText = (nodes: MdInline[]): string => nodes.map((node) => {
  if (node.t === 'text' || node.t === 'code' || node.t === 'emoji') return node.v;
  if (node.t === 'br') return '\n';
  return inlineText(node.c);
}).join('');

/** 去掉记号后的纯文字（列表预览、搜索摘要用）：换行和分块都留成换行，第一行仍是第一行。 */
export function markdownPlainText(source: string): string {
  const walk = (blocks: MdBlock[]): string[] => blocks.flatMap((block) => {
    if (block.t === 'p' || block.t === 'h') return [inlineText(block.c)];
    if (block.t === 'ul' || block.t === 'ol') return block.items.map(inlineText);
    if (block.t === 'quote') return walk(block.c);
    if (block.t === 'pre') return [block.v];
    return [];
  });
  return walk(parseMarkdown(source)).join('\n').trim();
}

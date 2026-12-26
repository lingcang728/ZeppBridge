/**
 * 说明浮层（指标的「?」、实验室各行的「?」）里的长段落拆成一句一行：一整块小字挤在一起读不下去。
 *
 * 不改文案、不分语言写规则：按句末标点断开——中日文的句号、叹号、问号、分号，天城文的「।」直接断；
 * 西文的「. ! ? ;」后面跟空白才断（「1.5」「v3.4」这类不断）。分号断开后句末换成句号，读着是完整的一句。
 * 西文分号后面那句首字母大写（「; it stays」→「It stays」）。
 * 括号里的句号（「（……。）」）不断，免得把括号拆成两半。
 */
// 叹号写成转义：界面字体子集只收界面里出现的字（tests/fonts 的门禁会扫源码）。
const CJK_END = /[。\uFF01？；।]/;
const LATIN_END = /[.!?;]/;

const closeSemicolon = (sentence: string): string => sentence.replace(/；$/, '。').replace(/;$/, '.');

/** 自己写了换行的先按行分。 */
export const sentencesOf = (text: string): string[] => text.split('\n').flatMap(split);

const split = (text: string): string[] => {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let afterSemicolon = false;
  const push = (piece: string) => {
    const text = afterSemicolon ? piece.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase()) : piece;
    afterSemicolon = /[;；]$/.test(piece);
    out.push(closeSemicolon(text));
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '（') depth += 1;
    else if ((ch === ')' || ch === '）') && depth > 0) depth -= 1;
    if (depth > 0) continue;
    const cjk = CJK_END.test(ch);
    const latin = !cjk && LATIN_END.test(ch) && (i + 1 === text.length || /\s/.test(text[i + 1]));
    if (!cjk && !latin) continue;
    // 连着的句末标点（「？」「...」）留在同一句里。
    let end = i + 1;
    while (end < text.length && (CJK_END.test(text[end]) || LATIN_END.test(text[end]) || text[end] === '」' || text[end] === '”' || text[end] === '"')) end += 1;
    const piece = text.slice(start, end).trim();
    if (piece) push(piece);
    start = end;
    i = end - 1;
  }
  const rest = text.slice(start).trim();
  if (rest) push(rest);
  return out.length ? out : [text];
};

/**
 * 官网的作者来信归档：zeppbridge.com/letters（信是发版流程的一部分，
 * 就算应用里的信封界面以后不在了，信也照常寄出、公开可查）。
 *
 * 原稿在 docs/releases/letters/<版本>/<locale>.md（格式见 docs/releases/README.md「第一步：先写信」）。
 * 这里只做纯渲染：段落 + `**加粗**` + 落款，其余一律按文本转义，不认链接、不认 HTML。
 * 由 finish-dist.mjs 在部署前写进 .site-cache/site-dist/letters/。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** 官网可展示的语言；第二列是 <html lang>，第三列是语言自称。 */
export const LETTER_LANGUAGES = [
  ['en', 'en', 'English'], ['zh', 'zh-CN', '简'], ['es', 'es', 'Español'], ['nl', 'nl', 'Nederlands'],
  ['pt-BR', 'pt-BR', 'Português (Brasil)'], ['pt-PT', 'pt-PT', 'Português (Portugal)'], ['de', 'de', 'Deutsch'],
  ['ru', 'ru', 'Русский'], ['hi-IN', 'hi-IN', 'हिन्दी'], ['fr', 'fr', 'Français'], ['it', 'it', 'Italiano'], ['pl', 'pl', 'Polski'],
  ['ko', 'ko', '한국어'], ['ca', 'ca', 'Català'], ['ja', 'ja', '日本語'], ['zh-TW', 'zh-Hant', '繁'],
];

const VERSION = /^\d+\.\d+\.\d+$/;
export const escape = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const strong = (text) => escape(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const byVersionDesc = (a, b) => b.localeCompare(a, 'en', { numeric: true });

/* 作者亲手写的签名（凌苍 / LingCang）的矢量轮廓，和应用里 components/signature 用的是同一份。 */
const SIGNATURES = JSON.parse(readFileSync(new URL('../../src/assets/signature/signatures.json', import.meta.url), 'utf8'));
/** 落款是作者本人就落那枚手写签名，别的署名照旧排斜体字。规则同 components/signature/signature.ts。 */
export const signatureHtml = (signature) => {
  const name = signature.trim();
  const script = name === '凌苍' ? 'zh' : /^ling\s?cang$/i.test(name) ? 'en' : null;
  if (!script) return `<p class="signature">— ${strong(signature)}</p>`;
  const { width, height, d } = SIGNATURES[script];
  return `<p class="signature hand"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(SIGNATURES[script].name)}"><path fill="currentColor" fill-rule="evenodd" d="${d}"/></svg></p>`;
};

/** 一封信 → 段落数组；最后一段以破折号开头就是落款。和应用里 lib/letters.ts 的 parseLetter 同一套规则。 */
export function parseLetter(text) {
  const paragraphs = text.replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim().replace(/\s*\n\s*/g, ' ')).filter(Boolean);
  const last = paragraphs.at(-1);
  const signature = last && /^[—–-]{1,2}\s*/.test(last) && last.length <= 60 ? last.replace(/^[—–-]{1,2}\s*/, '') : null;
  return { paragraphs: signature ? paragraphs.slice(0, -1) : paragraphs, signature };
}

/** 语言切换：原生 <details> 收成一颗胶囊，展开是一张不透明的语言表（不靠脚本，也不在页尾铺一排小字链接）。
 *  items：[{ href, hreflang, name, current }]。 */
export const languageMenu = (items) => {
  const current = items.find((item) => item.current) ?? items[0];
  if (!current || items.length < 2) return '';
  return `<details class="lang-menu"><summary><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" /></svg>${escape(current.name)}<svg class="chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary><div class="lang-list">`
    + items.map((item) => `<a href="${item.href}" hreflang="${item.hreflang}"${item.current ? ' aria-current="page"' : ''}>${escape(item.name)}</a>`).join('')
    + '</div></details>';
};

/** 页面顶上的标题区：可选的返回链接（眉题）、大标题、右侧的语言胶囊。 */
export const hero = ({ back = '', title, menu = '' }) => `<header class="hero"><div>${back}<h1>${title}</h1></div>${menu}</header>`;

/* 和官网首页同一套：顶栏 76px、品牌字 19px、MiSans 子集字体；正文信纸用衬线。 */
export const page = ({ lang, title, body, style = '' }) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">`
  + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<title>${escape(title)}</title><link rel="icon" href="/favicon.png">`
  + '<style>'
  + "@font-face{font-family:'ZeppBridge Site';src:url('/landing/fonts/Landing-CJK-400.woff2') format('woff2');font-weight:400;font-display:swap;unicode-range:U+2E80-2FFF,U+3000-31FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF}"
  + "@font-face{font-family:'ZeppBridge Site';src:url('/landing/fonts/Landing-CJK-700.woff2') format('woff2');font-weight:600 800;font-display:swap;unicode-range:U+2E80-2FFF,U+3000-31FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF}"
  + ":root{color-scheme:light dark;--bg:#f4f1ea;--paper:#fffdf8;--ink:#23231f;--muted:#6c6a62;--line:#ddd6c7;--accent:#3f7a2a;--accent-bg:#2f6b47;--accent-ink:#fff;--sans:'ZeppBridge Site','Segoe UI',system-ui,-apple-system,'Microsoft YaHei UI',sans-serif;--shadow:0 24px 60px -24px rgba(31,41,52,.22)}"
  + '@media (prefers-color-scheme:dark){:root{--bg:#05070a;--paper:#11151b;--ink:#f0f1ec;--muted:#9aa19a;--line:#262c34;--accent:#8fc24a;--accent-bg:#8fc24a;--accent-ink:#0b1208;--shadow:0 24px 60px -24px rgba(0,0,0,.6)}}'
  + '*{box-sizing:border-box}html{background:var(--bg);color:var(--ink);font:18px/1.85 Georgia,"Songti SC","Noto Serif CJK SC","Source Han Serif SC",serif;-webkit-font-smoothing:antialiased}'
  + 'body{margin:0}a{color:var(--accent)}'
  + '.site-head{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:16px;height:76px;padding:0 max(32px,calc((100vw - 1480px)/2 + 32px));background:color-mix(in srgb,var(--bg) 92%,transparent);-webkit-backdrop-filter:blur(20px) saturate(1.3);backdrop-filter:blur(20px) saturate(1.3);border-bottom:1px solid var(--line);font-family:var(--sans)}'
  + '.brand{display:inline-flex;align-items:center;gap:10px;color:var(--ink);font-size:19px;font-weight:600;letter-spacing:-.03em;text-decoration:none}.brand img{width:32px;height:32px}'
  + '.head-actions{display:flex;align-items:center;gap:10px;margin-left:auto}'
  + '.round{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--line);border-radius:50%;color:var(--muted);transition:color .18s,background .18s}.round:hover{color:var(--ink);background:var(--paper)}'
  + '.round.primary{border-color:transparent;background:var(--accent-bg);color:var(--accent-ink)}.round.primary:hover{background:color-mix(in srgb,var(--accent-bg) 86%,var(--ink));color:var(--accent-ink)}'
  + 'main{max-width:720px;margin:0 auto;padding:72px 24px 120px}'
  + '.hero{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin:0 0 40px;font-family:var(--sans)}'
  + '.hero h1{margin:0;font-size:clamp(34px,5vw,48px);line-height:1.15;letter-spacing:-.035em;font-weight:650;color:var(--ink)}'
  + '.back{display:inline-flex;align-items:center;gap:6px;margin:0 0 14px;font-size:15px;font-weight:600;text-decoration:none}.back:hover{text-decoration:underline;text-underline-offset:4px}'
  + '.lang-menu{position:relative;flex:none;font:15px/1.4 var(--sans)}'
  + '.lang-menu summary{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:999px;color:var(--ink);cursor:pointer;list-style:none;user-select:none}'
  + '.lang-menu summary::-webkit-details-marker{display:none}.lang-menu svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.lang-menu .chev{color:var(--muted);transition:transform .2s}.lang-menu[open] .chev{transform:rotate(180deg)}'
  + '.lang-menu summary:hover,.lang-menu[open] summary{background:var(--paper)}'
  + '.lang-list{position:absolute;right:0;top:calc(100% + 8px);z-index:5;display:grid;grid-template-columns:repeat(2,minmax(180px,1fr));gap:2px;padding:8px;background:var(--paper);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow)}'
  + '.lang-list a{padding:8px 12px;border-radius:10px;color:var(--ink);text-decoration:none}.lang-list a:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}.lang-list [aria-current]{color:var(--accent);font-weight:650}'
  + '.sheet{background:var(--paper);border:1px solid var(--line);border-radius:22px;padding:56px clamp(24px,7vw,64px)}'
  + 'p{margin:0 0 1.1em}.signature{text-align:right;font-style:italic;margin-top:2em}.signature.hand svg{display:inline-block;height:64px;width:auto;color:var(--ink)}'
  + 'ul.list{list-style:none;padding:0;margin:0;font-family:var(--sans)}'
  + 'ul.list a{display:block;padding:24px 0;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}ul.list li:last-child a{border-bottom:1px solid var(--line)}'
  + 'ul.list strong{display:block;font-size:20px;font-weight:650;letter-spacing:-.01em}ul.list span{display:block;margin-top:6px;color:var(--muted);font-size:16px;line-height:1.65}ul.list a:hover strong{color:var(--accent)}'
  + '@media (max-width:640px){.site-head{height:62px;padding:0 16px}.brand{font-size:16px}.brand img{width:28px;height:28px}main{padding:48px 16px 88px}.hero{flex-direction:column;align-items:flex-start}.lang-list{right:auto;left:0}.sheet{padding:36px 22px}}'
  + style + '</style></head><body>'
  + '<header class="site-head"><a class="brand" href="/"><img src="/favicon.png" alt="">ZeppBridge</a><div class="head-actions">'
  + `<a class="round" href="https://github.com/lingcang728/ZeppBridge" target="_blank" rel="noopener noreferrer" aria-label="GitHub"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5a3.9 3.9 0 0 1 1-2.7 3.6 3.6 0 0 1 .1-2.7s.8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7a3.9 3.9 0 0 1 1 2.7c0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2Z" /></svg></a>`
  + '<a class="round primary" href="/#download" aria-label="Download"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg></a>'
  + '</div></header><main>' + body + '</main></body></html>\n';

/** 读出所有已写好的信：{ version → { locale → 原文 } }。缺语言的版本照样收录，只是少几个语言链接。 */
export function readLetters(root) {
  if (!existsSync(root)) return new Map();
  const letters = new Map();
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !VERSION.test(entry.name)) continue;
    const texts = {};
    for (const [code] of LETTER_LANGUAGES) {
      const file = join(root, entry.name, `${code}.md`);
      if (existsSync(file) && readFileSync(file, 'utf8').trim()) texts[code] = readFileSync(file, 'utf8');
    }
    if (Object.keys(texts).length) letters.set(entry.name, texts);
  }
  return letters;
}

/** 归档的所有页面：{ 站内路径 → HTML }。英文是每封信的默认页，其余语言 /letters/<版本>/<locale>.html。 */
export function renderLetterArchive(letters) {
  const files = new Map();
  const versions = [...letters.keys()].sort(byVersionDesc);
  /* 目录里的摘要：跳过开头的称呼（「致各位朋友：」「To all my friends,」），从正文接着取，凑够一两行。 */
  const opening = (text) => {
    const paragraphs = parseLetter(text).paragraphs.map((p) => p.replace(/\*\*/g, ''));
    while (paragraphs.length > 1 && paragraphs[0].length <= 60 && /[,，:：]$/.test(paragraphs[0])) paragraphs.shift();
    let plain = '';
    for (const p of paragraphs) { plain = plain ? `${plain} ${p}` : p; if (plain.length >= 80) break; }
    return plain.length > 140 ? `${plain.slice(0, 137)}…` : plain;
  };
  const items = versions.map((v) => {
    const texts = letters.get(v);
    const preview = texts.en ?? texts.zh ?? Object.values(texts)[0];
    return `<li><a href="/letters/${v}/"><strong>ZeppBridge ${v}</strong><span>${escape(opening(preview))}</span></a></li>`;
  }).join('');
  files.set('letters/index.html', page({
    lang: 'en',
    title: 'Letters · ZeppBridge',
    body: hero({ title: 'Letters from the author' })
      + (items ? `<ul class="list">${items}</ul>` : '<p>No letters yet.</p>'),
  }));
  for (const v of versions) {
    const texts = letters.get(v);
    for (const [code, lang] of LETTER_LANGUAGES) {
      const label = code === 'ca' ? 'Carta' : code === 'ja' ? '著者からの手紙' : 'Letter';
      const archiveLabel = code === 'ca' ? 'Cartes' : code === 'ja' ? '手紙の一覧' : 'Letters';
      if (!texts[code]) continue;
      const { paragraphs, signature } = parseLetter(texts[code]);
      const href = (c) => (c === 'en' ? `/letters/${v}/` : `/letters/${v}/${c}.html`);
      const menu = languageMenu(LETTER_LANGUAGES.filter(([c]) => texts[c]).map(([c, l, name]) => ({ href: href(c), hreflang: l, name, current: c === code })));
      files.set(code === 'en' ? `letters/${v}/index.html` : `letters/${v}/${code}.html`, page({
        lang,
        title: `ZeppBridge ${v} · ${label}`,
        body: hero({ back: `<a class="back" href="/letters/">← ${archiveLabel}</a>`, title: `ZeppBridge ${v}`, menu })
          + `<article class="sheet">${paragraphs.map((p) => `<p>${strong(p)}</p>`).join('')}`
          + (signature ? signatureHtml(signature) : '')
          + '</article>',
      }));
    }
  }
  return files;
}

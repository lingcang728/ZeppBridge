#!/usr/bin/env node
/**
 * 给构建好的网站（.site-cache/site-dist）补上线所需的几个文件。`build:web` 末尾和 `site:deploy` 开头都会跑，
 * 重复跑结果一样。
 *
 * - robots.txt：允许收录（2026-10-14 zeppbridge.com 转正，去掉预览期的 noindex）。
 * - _headers：基础安全头；不再带 X-Robots-Tag。
 * - 404.html：没有它时 Pages 会把任何未知路径回落成 index.html（200），/api/* 的拼错地址也会「看起来存在」。
 * - year-in-review.html：年度回顾页的入口，分享卡片是它自己的（见 review.mjs）。
 * - letters/、changelog/：作者来信归档与更新日志（静态页，见 letters.mjs、changelog.mjs）。
 * - _routes.json：只有 /、/index.html、/api/* 进函数（functions/_middleware.js 的域名跳转 + 接口），
 *   静态资源直接出，不占函数调用额度。
 *
 * 部署：`npm run site:deploy`，在仓库根目录执行，wrangler 会把 functions/ 和 wrangler.jsonc 的 D1 绑定一起带上。
 * 部署前先看 `npx wrangler d1 migrations list zeppbridge-feedback --remote`，有没跑的迁移先 apply。
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReleaseNotes, renderChangelog } from './changelog.mjs';
import { readLetters, renderLetterArchive } from './letters.mjs';
import { renderReviewPage } from './review.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const site = join(repo, '.site-cache/site-dist');
if (!existsSync(join(site, 'index.html'))) throw new Error(`No website build at ${site}; run npm run build:web first.`);

// Vite has publicDir disabled for the landing build, so copy standalone static
// assets (privacy policy, Open Graph cover) explicitly into the Pages output.
const privacySource = join(repo, 'public/privacy/index.html');
const privacyTarget = join(site, 'privacy/index.html');
mkdirSync(dirname(privacyTarget), { recursive: true });
copyFileSync(privacySource, privacyTarget);
const ogCoverSource = join(repo, 'public/og-cover.png');
if (existsSync(ogCoverSource)) copyFileSync(ogCoverSource, join(site, 'og-cover.png'));

copyFileSync(join(repo, 'public/landing/year-in-review-cover.png'), join(site, 'year-in-review-cover.png'));
// 年度回顾页（/year-in-review）：同一个单页应用，只换分享卡片用的标题、说明和图。
writeFileSync(join(site, 'year-in-review.html'), renderReviewPage(readFileSync(join(site, 'index.html'), 'utf8')));

writeFileSync(join(site, 'robots.txt'), 'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://zeppbridge.com/sitemap.xml\n');
writeFileSync(join(site, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n');
writeFileSync(join(site, '_routes.json'), `${JSON.stringify({ version: 1, include: ['/', '/index.html', '/api/*'], exclude: [] }, null, 2)}\n`);
writeFileSync(
  join(site, '404.html'),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Page not found · ZeppBridge</title><link rel="icon" href="/favicon.png">'
    + '<style>:root{color-scheme:dark;--bg:#090b0e;--panel:#12161b;--ink:#f0f3ee;--muted:#9aa3ad;--line:#262d36;--accent:#a4d65e}'
    + '*{box-sizing:border-box}html{background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}'
    + 'body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 0,#18241d 0,transparent 48%),var(--bg)}'
    + 'main{width:min(440px,100%);padding:36px 28px;border:1px solid var(--line);border-radius:18px;background:var(--panel);text-align:center}'
    + 'h1{margin:0;font-size:48px;line-height:1.1;letter-spacing:-.04em}p{margin:10px 0 22px;color:var(--muted)}'
    + 'nav{display:flex;flex-wrap:wrap;justify-content:center;gap:10px 16px}a{color:var(--accent);text-decoration:none;text-underline-offset:3px}a:hover{text-decoration:underline}</style></head>'
    + '<body><main><h1>404</h1><p>This page does not exist on zeppbridge.com.</p>'
    + '<nav><a href="/">Home</a><a href="/changelog/">Changelog</a><a href="/letters/">Letters</a><a href="https://github.com/lingcang728/ZeppBridge">GitHub</a></nav></main></body></html>\n',
);
// 作者来信归档（/letters）：每封信一页静态 HTML，不进函数。
const letters = renderLetterArchive(readLetters(join(repo, 'docs/releases/letters')));
// 更新日志（/changelog）：只收已经打了 v<版本> 标签的版本，没发的不会提前上网。
const tags = new Map(execFileSync('git', ['for-each-ref', 'refs/tags/v*', '--format=%(refname:short) %(creatordate:short)'], { cwd: repo, encoding: 'utf8' })
  .split('\n').map((line) => line.trim().split(' ')).filter(([tag]) => /^v\d+\.\d+\.\d+$/.test(tag ?? '')).map(([tag, date]) => [tag.slice(1), date ?? '']));
// 一个标签都没有多半是浅克隆：宁可报错，也不发一张空日志。
if (!tags.size) throw new Error('No v* tags found; fetch tags (git fetch --tags) before finishing the website.');
const changelog = renderChangelog(readReleaseNotes(join(repo, 'docs/releases')), tags);
for (const [path, html] of [...letters, ...changelog]) {
  mkdirSync(dirname(join(site, path)), { recursive: true });
  writeFileSync(join(site, path), html);
}
const toUrl = (rel) => (rel.endsWith('/index.html') ? `https://zeppbridge.com/${rel.slice(0, -'index.html'.length)}` : `https://zeppbridge.com/${rel}`);
const sitemapUrls = [
  'https://zeppbridge.com/',
  'https://zeppbridge.com/privacy/',
  'https://zeppbridge.com/year-in-review',
  ...[...letters.keys(), ...changelog.keys()].sort().map(toUrl),
];
writeFileSync(
  join(site, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map((url) => `  <url><loc>${url}</loc></url>`).join('\n')}\n</urlset>\n`,
);
console.log(`Website files ready for production: ${site} (${letters.size} letter pages, ${changelog.size} changelog pages, ${sitemapUrls.length} sitemap URLs)`);

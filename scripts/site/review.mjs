/**
 * 年度回顾页（/year-in-review）的入口文档：和首页同一份构建，只换掉分享卡片读的那几项。
 * 贴链接时抓取的是这份静态 HTML，不跑脚本，所以要在部署前写好；年份不写死，免得每年都要改。
 */
const URL_ = 'https://zeppbridge.com/year-in-review';
const TITLE = 'Your year in Amazfit data, one card at a time · ZeppBridge';
const DESCRIPTION = 'Flip through a sample year in review: where you went, how much you moved, your longest day and what kind of mover you are. Free for Windows, macOS and Linux, worked out on your own computer.';
const IMAGE = 'https://zeppbridge.com/year-in-review-cover.png';

const META = {
  'name="description"': DESCRIPTION,
  'property="og:url"': URL_,
  'property="og:title"': TITLE,
  'property="og:description"': DESCRIPTION,
  'property="og:image"': IMAGE,
  'name="twitter:title"': TITLE,
  'name="twitter:description"': DESCRIPTION,
  'name="twitter:image"': IMAGE,
};

export const renderReviewPage = (index) => {
  let html = index;
  const swap = (pattern, value) => {
    if (!pattern.test(html)) throw new Error(`index.html no longer has ${pattern}`);
    html = html.replace(pattern, value);
  };
  for (const [key, content] of Object.entries(META)) swap(new RegExp(`<meta ${key} content="[^"]*"`), `<meta ${key} content="${content}"`);
  swap(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`);
  swap(/<\/head>/, `  <link rel="canonical" href="${URL_}" />\n  </head>`);
  return html;
};

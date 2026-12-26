// 准备一个紧急修复版：改版本号、写紧急标记和中英更新说明的底稿。流程见 docs/releases/README.md「紧急修复」。
//
//   node scripts/release/prepare-hotfix.mjs 3.5.1 "授权页打不开"
//
// 只改工作区文件，不提交、不打标签、不推送。已经写好的更新说明不覆盖。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isPatchVersion, urgentPath } from './release-core.mjs';

const [version, reason] = process.argv.slice(2);
if (!version || !isPatchVersion(version) || !reason?.trim()) {
  console.error('用法：node scripts/release/prepare-hotfix.mjs <补丁版本，如 3.5.1> "<为什么紧急>"');
  process.exit(1);
}

execFileSync(process.execPath, ['scripts/release/check-version-consistency.mjs', version], { stdio: 'inherit' });

/** 上面那一步不管的几处：两个锁文件里的自家版本，和 AppStream 的发布日期。 */
function rewrite(path, pattern, replacement, times) {
  const text = readFileSync(path, 'utf8');
  const found = text.match(pattern)?.length ?? 0;
  if (found !== times) throw new Error(`${path} 里该有 ${times} 处要改，找到 ${found} 处`);
  writeFileSync(path, text.replace(pattern, replacement));
}
const now = new Date();
const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
rewrite('src-tauri/Cargo.lock', /(name = "zeppbridge(?:-cli|-core|-mcp)?"\r?\nversion = ")[^"]+/g, `$1${version}`, 4);
rewrite('package-lock.json', /("name": "zeppbridge",\r?\n\s*"version": ")[^"]+/g, `$1${version}`, 2);
rewrite('packaging/flatpak/com.zeppbridge.app.metainfo.xml', new RegExp(`(<release version="${version.replaceAll('.', '\\.')}" date=")[^"]+`, 'g'), `$1${today}`, 1);

const notice = 'src/services/updateNotice.ts';
const source = readFileSync(notice, 'utf8');
const updated = source
  .replace(/BUNDLED_VERSION = '[^']+'/, `BUNDLED_VERSION = '${version}'`)
  .replace(/docs\/releases\/\d+\.\d+\.\d+\/\*\.md/, `docs/releases/${version}/*.md`);
if (!updated.includes(`BUNDLED_VERSION = '${version}'`) || !updated.includes(`docs/releases/${version}/*.md`)) {
  throw new Error(`${notice} 的写法变了，没能换成 ${version}`);
}
writeFileSync(notice, updated);

mkdirSync(`docs/releases/${version}`, { recursive: true });
writeFileSync(urgentPath(version), `${reason.trim()}\n`);
for (const [locale, line] of [['zh', '- 修复：**TODO**：'], ['en', '- Fixed: **TODO**: ']]) {
  const path = `docs/releases/${version}/${locale}.md`;
  if (!existsSync(path)) writeFileSync(path, `${line}\n`);
}
console.log(`${version} 已准备好。接下来写完 docs/releases/${version}/zh.md 和 en.md，再跑门禁。`);

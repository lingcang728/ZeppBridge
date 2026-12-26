import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NOTE_LOCALES, echoPath, echoProblems, isUrgent, needsLetter, tagMessage, urgentPath } from '../scripts/release/release-core.mjs';

test('the tag body is the title plus this version’s changes, never the author letter', () => {
  assert.equal(tagMessage('3.1.1', '- Added: **X**.\n'), '# ZeppBridge 3.1.1\n\n- Added: **X**.\n');
  assert.equal(tagMessage('3.1.1', '\n\n- Fixed: **Y**.  \n\n'), '# ZeppBridge 3.1.1\n\n- Fixed: **Y**.\n');
});

test('every version from 3.0.7 needs a letter, patches included', () => {
  assert.equal(needsLetter('3.0.6'), false);
  assert.equal(needsLetter('3.0.7'), true);
  assert.equal(needsLetter('3.1.1'), true);
});

test('only a patch version with a written reason is an urgent fix', () => {
  const only = (version, text) => (path) => (path === urgentPath(version) ? text : null);
  assert.equal(isUrgent('3.5.1', only('3.5.1', 'sign-in is broken\n')), true);
  assert.equal(isUrgent('3.5.1', only('3.5.1', ' \n')), false);
  assert.equal(isUrgent('3.5.2', only('3.5.1', 'sign-in is broken')), false);
  assert.throws(() => isUrgent('3.6.0', only('3.6.0', 'x')), /不是补丁版/);
});

test('an ordinary release never tells apps to install themselves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zb-latest-'));
  try {
    const entry = { signature: 's', url: 'https://example.test/x' };
    const latest = join(dir, 'latest.json');
    const signature = join(dir, 'mac.sig');
    writeFileSync(signature, 'mac');
    writeFileSync(latest, JSON.stringify({ version: '3.4.1', platforms: {
      'windows-x86_64': entry, 'windows-x86_64-portable-cli': entry, 'windows-x86_64-portable': entry,
    } }));
    execFileSync(process.execPath, ['scripts/release/merge-latest-json.mjs', '--windows-latest', latest, '--mac-signature', signature,
      '--mac-asset', 'x.app.tar.gz', '--version', '3.4.1', '--repo', 'o/r', '--out', latest], { stdio: 'pipe' });
    const merged = JSON.parse(readFileSync(latest, 'utf8'));
    assert.equal('urgent' in merged, false);
    assert.equal(merged.platforms['darwin-aarch64'].signature, 'mac');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an echo is optional, but once written every language carries the same #ids', () => {
  const files = new Map();
  const show = (path) => files.get(path) ?? null;
  assert.deepEqual(echoProblems('3.1.0', show), []);
  const zh = '上一版收到 3 封回信。\n- next #backfill-stuck: **补拉卡住**：先修。\n- asking #watch-faces: **表盘**？';
  for (const locale of NOTE_LOCALES) files.set(echoPath('3.1.0', locale), zh);
  assert.deepEqual(echoProblems('3.1.0', show), []);
  files.set(echoPath('3.1.0', 'de'), '- next #backfill-stuck: x\n- asking #faces: y');
  files.set(echoPath('3.1.0', 'fr'), '- soon #backfill-stuck: x');
  files.delete(echoPath('3.1.0', 'pl'));
  const problems = echoProblems('3.1.0', show).join('\n');
  assert.match(problems, /echo\/de\.md 的 #id 和中文原稿对不上/);
  assert.match(problems, /echo\/fr\.md 这一行不是回音格式/);
  assert.match(problems, /缺上期回音 .*echo\/pl\.md/);
});

test('from 3.4.0 every release ships 16 languages, Traditional Chinese, Korean, Catalan and Japanese included', () => {
  assert.equal(NOTE_LOCALES.length, 16);
  assert.ok(NOTE_LOCALES.includes('zh-TW'));
  assert.ok(NOTE_LOCALES.includes('ko'));
  assert.ok(NOTE_LOCALES.includes('ca'));
  assert.ok(NOTE_LOCALES.includes('ja'));
});

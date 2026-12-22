import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return ['__tests__', 'locales', 'landing'].includes(entry.name) ? [] : files(path);
  return /\.(ts|vue)$/.test(entry.name) ? [path] : [];
});
const list = (source, name) => [...source.match(new RegExp(`${name} = \\[([\\s\\S]*?)\\] as const`))[1]
  .matchAll(/'([^']+)'/g)].map((match) => match[1]);

test('every stored key is either carried to a new computer or explicitly left behind', () => {
  const source = readFileSync('src/lib/transfer/preferences.ts', 'utf8');
  const known = [...list(source, 'PORTABLE_KEYS'), ...list(source, 'LOCAL_KEYS')];
  assert.equal(new Set(known).size, known.length, '同一个键只能归一类');
  const used = new Set();
  for (const file of files('src')) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('localStorage')) continue;
    for (const match of text.matchAll(/(?:localStorage\.\w+Item\(\s*|\b[A-Z_]*(?:KEY|STORE)[A-Z_]*\s*=\s*)['"]((?:zb|zeppbridge)[.\-:][^'"]*)['"]/g)) used.add(match[1]);
  }
  assert.ok(used.size > 30, `只找到 ${used.size} 个键，匹配规则可能失效了`);
  const missing = [...used].filter((key) => !known.some((name) => (name.endsWith('*') ? key.startsWith(name.slice(0, -1)) : name === key)));
  assert.deepEqual(missing, [], '这些本机键还没在 src/lib/transfer/preferences.ts 归类');
});

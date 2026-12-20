import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITES,
  VERSION_RE,
  checkVersionConsistency,
  updateVersionConsistency,
} from '../scripts/release/check-version-consistency.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function makeFixtureRepo(version, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'zb-version-'));
  const files = {
    'package.json': `{\n  "name": "zeppbridge",\n  "version": "${version}"\n}\n`,
    'src-tauri/tauri.conf.json': `{\n  "version": "${version}"\n}\n`,
    'src-tauri/Cargo.toml': `[package]\nname = "zeppbridge"\nversion = "${version}"\n`,
    'src-tauri/crates/core/Cargo.toml': `[package]\nname = "zeppbridge-core"\nversion = "${version}"\n`,
    'src-tauri/crates/cli/Cargo.toml': `[package]\nname = "zeppbridge-cli"\nversion = "${version}"\n`,
    'src-tauri/crates/mcp/Cargo.toml': `[package]\nname = "zeppbridge-mcp"\nversion = "${version}"\n`,
    'src/lib/appVersion.ts': `export const FALLBACK_APP_VERSION = '${version}';\n`,
    'docs/reference/architecture.md': `This page describes the product boundaries and current implementation of [v${version}](https://example.com).\n`,
    'docs/reference/architecture.zh-CN.md': `本文描述 v${version} 的产品边界与当前实现。\n`,
    'packaging/flatpak/com.zeppbridge.app.metainfo.xml': `<releases><release version="${version}" date="2026-12-20"/></releases>\n`,
    ...overrides,
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

test('VERSION_RE accepts release and prerelease semver and rejects invalid forms', () => {
  for (const ok of ['3.4.1', '3.5.0-beta.1', '4.0.0-rc.2', '10.20.30-alpha-1.2']) {
    assert.equal(VERSION_RE.test(ok), true, ok);
  }
  for (const bad of ['', 'v3.4.1', '3.4', '3.4.1+build', '3.4.1 beta', 'abc']) {
    assert.equal(VERSION_RE.test(bad), false, bad);
  }
});

test('checkVersionConsistency passes for release and prerelease versions across all 10 sites', () => {
  for (const ver of ['3.4.1', '3.5.0-beta.1', '4.0.0-rc.2']) {
    const dir = makeFixtureRepo(ver);
    try {
      const res = checkVersionConsistency(dir);
      assert.equal(res.ok, true, `${ver}: ${JSON.stringify(res)}`);
      assert.equal(res.found.length, SITES.length);
      assert.deepEqual(res.versions, [ver]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('checkVersionConsistency fails on mismatched versions or missing version patterns', () => {
  const mismatchDir = makeFixtureRepo('3.4.1', {
    'docs/reference/architecture.zh-CN.md': '本文描述 v3.4.0 的产品边界与当前实现。\n',
  });
  try {
    const res = checkVersionConsistency(mismatchDir);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'mismatch');
    assert.deepEqual(res.versions.sort(), ['3.4.0', '3.4.1']);
  } finally {
    rmSync(mismatchDir, { recursive: true, force: true });
  }

  const missingDir = makeFixtureRepo('3.4.1', {
    'docs/reference/architecture.md': '# Architecture without version sentence\n',
  });
  try {
    const res = checkVersionConsistency(missingDir);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'missing');
    assert.equal(res.missingSite, 'docs/reference/architecture.md');
  } finally {
    rmSync(missingDir, { recursive: true, force: true });
  }
});

test('updateVersionConsistency updates all sites cleanly to a prerelease and back without touching release date', () => {
  const dir = makeFixtureRepo('3.4.1');
  try {
    assert.equal(updateVersionConsistency(dir, 'v3.5.0').ok, false);
    const toBeta = updateVersionConsistency(dir, '3.5.0-beta.1');
    assert.equal(toBeta.ok, true);
    assert.equal(toBeta.changed.length, SITES.length);
    assert.equal(checkVersionConsistency(dir).ok, true);
    assert.match(
      readFileSync(join(dir, 'packaging/flatpak/com.zeppbridge.app.metainfo.xml'), 'utf8'),
      /version="3\.5\.0-beta\.1" date="2026-12-20"/,
    );

    const toRelease = updateVersionConsistency(dir, '3.5.0');
    assert.equal(toRelease.ok, true);
    assert.deepEqual(checkVersionConsistency(dir).versions, ['3.5.0']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('live repository version sites are consistent', () => {
  const res = checkVersionConsistency(repoRoot);
  assert.equal(res.ok, true, `Version mismatch: ${res.versions.join(', ')}`);
  assert.equal(res.found.length, 10);
});

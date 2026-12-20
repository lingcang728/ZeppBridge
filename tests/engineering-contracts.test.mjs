import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkRepoContracts,
  extractDefinedTauriCommands,
  extractFrontendInvokedCommands,
  extractRegisteredCommands,
  extractSharedReadCommands,
  findDirectTauriInvokeImports,
  findRemovedCaptureSymbols,
} from '../scripts/verify/check-contracts.mjs';
import {
  checkIntlLocaleUsage,
  checkLightTokenSymmetry,
  checkMotionCssLockstep,
  checkNeutralFocusOutlines,
  checkNoBareSelect,
  checkNoForbiddenKeyframeProps,
  checkNoRawSegmentedControls,
  checkNoStaticDarkChartColors,
  checkNoUniversalHtmlAttrSelectors,
  checkRepoUiGuards,
  checkStaticGraphForbidsModules,
  checkUseThemeCanvasLockstep,
  checkVChartBindings,
} from '../scripts/verify/check-ui-guards.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'zb-guards-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('extractRegisteredCommands handles cfg attributes, module paths, comments, and missing macro', () => {
  const sample = `
    fn run() {
      let builder = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
          get_app_status,
          // commented_out_cmd,
          #[cfg(feature = "github-updater")]
          updates::silent::update_start,
          local_api::get_local_api_status,
        ]);
    }
  `;
  const parsed = extractRegisteredCommands(sample);
  assert.equal(parsed.found, true);
  assert.deepEqual([...parsed.commands].sort(), ['get_app_status', 'get_local_api_status', 'update_start']);

  assert.equal(extractRegisteredCommands('fn run() {}').found, false);
});

test('extractDefinedTauriCommands handles multiline attributes, doc comments, and pub(crate)', () => {
  const defined = extractDefinedTauriCommands([
    {
      path: 'src-tauri/src/commands/sync.rs',
      content: `
        #[tauri::command(rename_all = "camelCase")]
        #[allow(clippy::too_many_arguments)]
        /// Doc comment before fn
        pub(crate) async fn start_incremental_sync() {}

        #[tauri::command]
        fn set_tray_locale() {}

        fn helper_not_a_command() {}
      `,
    },
  ]);
  assert.deepEqual([...defined.keys()].sort(), ['set_tray_locale', 'start_incremental_sync']);
});

test('extractFrontendInvokedCommands handles nested generics and skips plugin commands and comments', () => {
  const invoked = extractFrontendInvokedCommands([
    {
      path: 'src/lib/bridge/tauri.ts',
      content: `
        const a = call<Page<Workout>>('get_hidden_workout_page', { limit });
        const b = call<Record<string, Array<number>>>('get_app_status');
        const c = call<string>('plugin:clipboard-manager|read_text');
        // call('commented_command');
      `,
    },
  ]);
  assert.deepEqual([...invoked.keys()].sort(), ['get_app_status', 'get_hidden_workout_page']);
});

test('extractSharedReadCommands parses SHARED set cleanly', () => {
  const cmds = extractSharedReadCommands(`
    const SHARED = new Set([
      'get_app_status',
      "list_backups",
    ]);
  `);
  assert.deepEqual(cmds, ['get_app_status', 'list_backups']);
  assert.deepEqual(extractSharedReadCommands('const OTHER = 1;'), []);
});

test('findDirectTauriInvokeImports allows ipc.ts, Channel imports, type imports, and tests; blocks direct invoke', () => {
  const clean = findDirectTauriInvokeImports([
    { path: 'src/lib/bridge/ipc.ts', content: "import { invoke as tauriInvoke } from '@tauri-apps/api/core';" },
    { path: 'src/lib/dragOut.ts', content: "import { Channel } from '@tauri-apps/api/core';" },
    { path: 'src/lib/types.ts', content: "import type { InvokeArgs } from '@tauri-apps/api/core';" },
    { path: 'src/services/__tests__/updateService.test.ts', content: "import { invoke } from '@tauri-apps/api/core';" },
    { path: 'src/views/foo.test.ts', content: "import { invoke } from '@tauri-apps/api/core';" },
  ]);
  assert.deepEqual(clean, []);

  const bad = findDirectTauriInvokeImports([
    { path: 'src/views/Overview.vue', content: "import { invoke } from '@tauri-apps/api/core';" },
    { path: 'src/composables/useFoo.ts', content: "import * as core from '@tauri-apps/api/core';" },
  ]);
  assert.equal(bad.length, 2);
});

test('findRemovedCaptureSymbols blocks start_capture in app code but ignores comments and test files', () => {
  const allowed = findRemovedCaptureSymbols([
    { path: 'src/views/Settings.vue', content: '// start_capture was removed in v3' },
    { path: 'tests/legacy.test.mjs', content: 'const cmd = "start_capture";' },
    { path: 'src-tauri/crates/core/src/tests.rs', content: 'fn test_no_start_capture() {}' },
  ]);
  assert.deepEqual(allowed, []);

  const blocked = findRemovedCaptureSymbols([
    { path: 'src/lib/bridge/tauri.ts', content: "call('start_capture');" },
    { path: 'src-tauri/src/commands/capture.rs', content: 'pub fn mitm_proxy() {}' },
  ]);
  assert.equal(blocked.length, 2);
});

test('checkLightTokenSymmetry catches light-only orphan tokens and passes symmetric tokens', () => {
  const good = `
    :root { --bg: #0C0E11; --bench-dim: brightness(.8); }
    html[data-theme="light"] { --bg: #EDECE8; --bench-dim: brightness(.97); }
  `;
  assert.deepEqual(checkLightTokenSymmetry(good), []);

  const orphan = `
    :root { --bg: #0C0E11; }
    html[data-theme="light"] { --bg: #EDECE8; --orphan-light: #fff; }
  `;
  const errs = checkLightTokenSymmetry(orphan);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /--orphan-light/);
});

test('checkUseThemeCanvasLockstep and checkMotionCssLockstep catch drift and pass matching values', () => {
  const tokens = `
    :root {
      --canvas: #0D0F12;
      --clock-yield: 160ms;
      --clock-develop: 680ms;
      --dur-slow: 680ms;
      --ease-leave: cubic-bezier(.4, 0, .2, 1);
    }
    html[data-theme="light"] { --canvas: #F6F5F2; }
  `;
  const material = `
    html[data-ash-morph]::view-transition-group(ash-nav) { animation-duration: 1050ms; }
    html[data-ash-morph]::view-transition-old(ash-nav) { animation: ash-nav-out 1050ms linear both; }
  `;
  const timing = `
    export const YIELD_MS = 160;
    export const DEVELOP_MS = 680;
    export const DEVELOP_EASE = 'cubic-bezier(.4, 0, .2, 1)';
    export const LOCALE_REVEAL_MS = 1050;
  `;
  assert.deepEqual(
    checkUseThemeCanvasLockstep(tokens, "const THEME_COLORS = { dark: '#0D0F12', light: '#F6F5F2' };"),
    [],
  );
  assert.equal(
    checkUseThemeCanvasLockstep(tokens, "const THEME_COLORS = { dark: '#0D0F12', light: '#F4F6F3' };").length,
    1,
  );
  assert.deepEqual(checkMotionCssLockstep(tokens, material, timing), []);
  assert.equal(
    checkMotionCssLockstep(tokens, material.replaceAll('1050ms', '900ms'), timing).length,
    2,
  );
});

test('checkStaticGraphForbidsModules detects transitive ECharts imports while allowing import type and directory index', () => {
  withTempDir((dir) => {
    mkdirSync(join(dir, 'src/views'), { recursive: true });
    mkdirSync(join(dir, 'src/lib/i18n'), { recursive: true });
    writeFileSync(
      join(dir, 'src/views/Overview.vue'),
      `<script setup lang="ts">
        import type { ChartPalette } from 'echarts';
        import { helper } from '../lib/i18n';
        const lazy = () => import('echarts');
      </script>`,
    );
    writeFileSync(join(dir, 'src/lib/i18n/index.ts'), 'export const helper = 1;');

    const matchers = [/^echarts(?:\/|$)/, /^vue-echarts(?:\/|$)/];
    assert.deepEqual(checkStaticGraphForbidsModules(dir, 'src/views/Overview.vue', matchers), []);

    writeFileSync(join(dir, 'src/lib/i18n/index.ts'), "import * as echarts from 'echarts/core'; export const helper = echarts;");
    const errs = checkStaticGraphForbidsModules(dir, 'src/views/Overview.vue', matchers);
    assert.equal(errs.length, 1);
    assert.match(errs[0], /echarts\/core/);
  });
});

test('checkVChartBindings enforces theme, key (except SwapChart.vue), role, and aria-label', () => {
  const good = checkVChartBindings([
    {
      path: 'src/views/BodyStatus.vue',
      content: '<template><VChart :key="CHART_THEME" :theme="CHART_THEME" role="img" :aria-label="t.a" /></template>',
    },
    {
      path: 'src/components/SwapChart.vue',
      content: '<template><VChart :theme="CHART_THEME" role="img" :aria-label="label" /></template>',
    },
  ]);
  assert.deepEqual(good, []);

  const bad = checkVChartBindings([
    { path: 'src/views/BadChart.vue', content: '<template><VChart :option="opt" /></template>' },
  ]);
  assert.equal(bad.length, 4);
});

test('checkNeutralFocusOutlines blocks green/undefined focus rings while allowing neutral --focus and hover styles', () => {
  const good = checkNeutralFocusOutlines([
    {
      path: 'src/components/Card.vue',
      content: `<style scoped>
        .btn:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
        .btn:focus-visible { outline: 2px solid var(--focus); }
        .handle:focus-visible i { box-shadow: 0 0 0 2px var(--accent), 0 0 0 5px var(--focus); }
      </style>`,
    },
  ]);
  assert.deepEqual(good, []);

  const bad = checkNeutralFocusOutlines([
    {
      path: 'src/components/BadFocus.vue',
      content: `<style scoped>
        .a:focus-visible { outline: 2px solid var(--accent); }
        .b:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); }
        .c:focus-visible { outline: none; box-shadow: inset 0 0 0 2px #7DA33E; }
      </style>`,
    },
  ]);
  assert.equal(bad.length, 3);
});

test('checkNoBareSelect blocks <select> in components and ignores comments and tests', () => {
  assert.deepEqual(
    checkNoBareSelect([
      { path: 'src/components/Good.vue', content: '<template><!-- <select></select> --><SegmentTrack /></template>' },
      { path: 'src/components/__tests__/Fixture.vue', content: '<template><select><option>a</option></select></template>' },
    ]),
    [],
  );
  assert.equal(
    checkNoBareSelect([{ path: 'src/components/Bad.vue', content: '<template><select v-model="x"></select></template>' }]).length,
    1,
  );
});

test('checkNoUniversalHtmlAttrSelectors blocks html[attr] * while allowing material.css lite exemption and [class*=...]', () => {
  const good = checkNoUniversalHtmlAttrSelectors([
    { path: 'src/styles/material.css', content: 'html[data-effects="lite"] *, html[data-effects="lite"] *::before { backdrop-filter: none; }' },
    { path: 'src/styles/shell.css', content: "html[data-motion] [class*='page-'] { pointer-events: none; }" },
  ]);
  assert.deepEqual(good, []);

  const bad = checkNoUniversalHtmlAttrSelectors([
    { path: 'src/styles/shell.css', content: 'html[data-motion] * { transition: none; }' },
    { path: 'src/views/Page.vue', content: '<style>:root[data-theme="light"] > * { color: red; }</style>' },
  ]);
  assert.equal(bad.length, 2);
});

test('checkNoForbiddenKeyframeProps blocks filter/backdrop-filter/mask in app CSS while allowing landing film and transform/opacity', () => {
  const good = checkNoForbiddenKeyframeProps([
    { path: 'src/components/Ok.vue', content: '<style>@keyframes pop { 0% { opacity: 0; transform: scale(.9); } 100% { opacity: 1; } }</style>' },
    { path: 'src/views/landing/film/film.css', content: '@keyframes film-k { 50% { filter: brightness(1.1); } }' },
  ]);
  assert.deepEqual(good, []);

  const bad = checkNoForbiddenKeyframeProps([
    { path: 'src/components/Bad.vue', content: '<style>@keyframes glow { 50% { filter: blur(4px); backdrop-filter: blur(2px); } }</style>' },
    { path: 'src/styles/bad.css', content: '@keyframes wipe { to { mask-image: linear-gradient(#000, transparent); } }' },
  ]);
  assert.equal(bad.length, 3);
});

test('checkIntlLocaleUsage catches literal locales, undefined, locale.value, and module-level Intl caching', () => {
  const good = checkIntlLocaleUsage([
    { path: 'src/i18n/index.ts', content: "const fmt = new Intl.NumberFormat('zh-CN');" },
    { path: 'src/views/Foo.i18n.ts', content: "export const x = 'zh-CN';" },
    { path: 'src/components/Good.vue', content: '<script setup lang="ts">const f = () => new Intl.NumberFormat(intlLocale()).format(n); const g = (v: number) => v.toLocaleString(intlLocale());</script>' },
  ]);
  assert.deepEqual(good, []);

  const bad = checkIntlLocaleUsage([
    {
      path: 'src/lib/badIntl.ts',
      content: [
        "const cached = new Intl.NumberFormat(intlLocale());",
        "export const a = (d: Date) => new Intl.DateTimeFormat('zh-CN').format(d);",
        'export const b = (n: number) => n.toLocaleString();',
        'export const c = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });',
        'export const d = (n: number) => new Intl.NumberFormat(locale.value).format(n);',
      ].join('\n'),
    },
  ]);
  assert.equal(bad.length, 5);
});

test('checkNoStaticDarkChartColors blocks static zeppSemanticColors in views while allowing echartsTheme and type imports', () => {
  const good = checkNoStaticDarkChartColors([
    { path: 'src/lib/echartsTheme.ts', content: "import { zeppSemanticColors } from './echartsTheme';" },
    { path: 'src/lib/metricTone.ts', content: "import { chartPalettes, type ZeppSemanticColors } from './echartsTheme';" },
    { path: 'src/views/TrainingStatus.vue', content: "<script setup lang='ts'>import { chartPalette } from '../lib/echartsSetup';</script>" },
  ]);
  assert.deepEqual(good, []);

  const bad = checkNoStaticDarkChartColors([
    { path: 'src/views/TrainingStatus.vue', content: "<script setup lang='ts'>import { zeppSemanticColors } from '../lib/echartsTheme';</script>" },
  ]);
  assert.equal(bad.length, 1);
});

test('extractRegisteredCommands detects duplicate handler registrations', () => {
  const dup = extractRegisteredCommands(`
    tauri::generate_handler![
      commands::get_health_overview,
      commands::get_nightly_vitals_window,
      commands::get_nightly_vitals_window,
    ]
  `);
  assert.equal(dup.found, true);
  assert.deepEqual(dup.duplicates, ['get_nightly_vitals_window']);
});

test('checkNoRawSegmentedControls blocks raw button-secondary toggles and radio inputs while allowing SegmentTrack and CredentialRecovery', () => {
  const good = checkNoRawSegmentedControls([
    { path: 'src/components/Good.vue', content: '<template><SegmentTrack v-model="mode" :items="modes" /><button class="chip" :aria-pressed="on">Tag</button></template>' },
    { path: 'src/components/CredentialRecovery.vue', content: '<template><input type="radio" value="system" /></template>' },
    { path: 'src/components/__tests__/Fixture.vue', content: '<template><button class="button button-secondary" :aria-pressed="true">x</button></template>' },
  ]);
  assert.deepEqual(good, []);

  const bad = checkNoRawSegmentedControls([
    { path: 'src/components/BadToggle.vue', content: '<template><button class="button button-secondary" :aria-pressed="mode === \'a\'">A</button></template>' },
    { path: 'src/components/BadRadio.vue', content: '<template><input type="radio" name="g" value="1" /></template>' },
  ]);
  assert.equal(bad.length, 2);
});

test('live repository passes all Tauri contract and UI engineering guards', () => {
  const contracts = checkRepoContracts(repoRoot);
  assert.deepEqual(contracts.errors, [], contracts.errors.join('\n'));
  assert.ok(contracts.stats.registered > 100);

  const ui = checkRepoUiGuards(repoRoot);
  assert.deepEqual(ui.errors, [], ui.errors.join('\n'));
});

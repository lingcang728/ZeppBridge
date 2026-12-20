#!/usr/bin/env node
/**
 * Executable UI, design-token, motion, and i18n formatting guards.
 *
 * Converts enforceable visual, control, motion, and localization invariants into deterministic checks.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function walkFiles(dir, extensions, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extensions, out);
    else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractVueSection(vueSource, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'g');
  return [...vueSource.matchAll(re)].map((m) => m[1]).join('\n');
}

function extractBalancedBlock(source, openBraceIndex) {
  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openBraceIndex + 1, i);
    }
  }
  return null;
}

/** Parse `--token: value;` declarations from `:root` and `html[data-theme="light"]` blocks. */
export function parseThemeTokens(tokensCss) {
  const clean = stripCssComments(tokensCss);
  const parseBlock = (selectorRe) => {
    const match = selectorRe.exec(clean);
    if (!match) return {};
    const body = extractBalancedBlock(clean, match.index + match[0].length - 1) ?? '';
    const map = {};
    for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      map[m[1]] = m[2].trim();
    }
    return map;
  };
  const dark = parseBlock(/(?:^|\n)\s*:root\s*\{/);
  const light = parseBlock(/(?:^|\n)\s*html\[data-theme=["']light["']\]\s*\{/);
  return { dark, light };
}

/** Resolve CSS `var(--other)` aliases within a single token map. */
export function resolveCssToken(tokenMap, name, depth = 0) {
  if (depth > 8) return undefined;
  const raw = tokenMap[name];
  if (!raw) return undefined;
  const alias = /^var\(--([a-z0-9-]+)\)$/i.exec(raw);
  return alias ? resolveCssToken(tokenMap, alias[1], depth + 1) : raw;
}

/** Every token overridden in `html[data-theme="light"]` must have a dark base definition in `:root`. */
export function checkLightTokenSymmetry(tokensCss) {
  const { dark, light } = parseThemeTokens(tokensCss);
  const errors = [];
  for (const key of Object.keys(light)) {
    if (!(key in dark)) {
      errors.push(`src/styles/tokens.css: light-only token "--${key}" is missing its base definition in :root`);
    }
  }
  return errors;
}

/** Verify `useTheme.ts` THEME_COLORS stays in lockstep with `--canvas` in `tokens.css`. */
export function checkUseThemeCanvasLockstep(tokensCss, useThemeSource) {
  const { dark, light } = parseThemeTokens(tokensCss);
  const errors = [];
  const match = /const\s+THEME_COLORS\b[^=]*=\s*\{([^}]+)\}/.exec(useThemeSource);
  if (!match) return ['src/composables/useTheme.ts: missing THEME_COLORS constant'];
  const darkHex = /dark\s*:\s*['"](#[0-9a-fA-F]{6})['"]/.exec(match[1])?.[1];
  const lightHex = /light\s*:\s*['"](#[0-9a-fA-F]{6})['"]/.exec(match[1])?.[1];
  const darkCanvas = resolveCssToken(dark, 'canvas');
  const lightCanvas = resolveCssToken(light, 'canvas');
  if (!darkHex || !darkCanvas || darkHex.toLowerCase() !== darkCanvas.toLowerCase()) {
    errors.push(`useTheme.ts THEME_COLORS.dark (${darkHex}) != tokens.css :root --canvas (${darkCanvas})`);
  }
  if (!lightHex || !lightCanvas || lightHex.toLowerCase() !== lightCanvas.toLowerCase()) {
    errors.push(`useTheme.ts THEME_COLORS.light (${lightHex}) != tokens.css light --canvas (${lightCanvas})`);
  }
  return errors;
}

/** Verify `timing.ts` constants match `tokens.css` and `material.css` durations/curves. */
export function checkMotionCssLockstep(tokensCss, materialCss, timingSource) {
  const { dark } = parseThemeTokens(tokensCss);
  const errors = [];
  const numConst = (name) => {
    const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*(\\d+)\\s*;`).exec(timingSource);
    return m ? Number(m[1]) : null;
  };
  const strConst = (name) => {
    const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['"]([^'"]+)['"]\\s*;`).exec(timingSource);
    return m ? m[1] : null;
  };

  const yieldMs = numConst('YIELD_MS');
  const developMs = numConst('DEVELOP_MS');
  const localeRevealMs = numConst('LOCALE_REVEAL_MS');
  const developEase = strConst('DEVELOP_EASE');

  if (`${yieldMs}ms` !== dark['clock-yield']) {
    errors.push(`timing.ts YIELD_MS (${yieldMs}ms) != tokens.css --clock-yield (${dark['clock-yield']})`);
  }
  if (`${developMs}ms` !== dark['clock-develop']) {
    errors.push(`timing.ts DEVELOP_MS (${developMs}ms) != tokens.css --clock-develop (${dark['clock-develop']})`);
  }
  if (`${developMs}ms` !== dark['dur-slow']) {
    errors.push(`timing.ts DEVELOP_MS (${developMs}ms) != tokens.css --dur-slow (${dark['dur-slow']})`);
  }
  if (developEase !== dark['ease-leave']) {
    errors.push(`timing.ts DEVELOP_EASE (${developEase}) != tokens.css --ease-leave (${dark['ease-leave']})`);
  }

  const cleanMaterial = stripCssComments(materialCss);
  const ashMatches = [...cleanMaterial.matchAll(/ash-nav(?:-[a-z]+)?\b[^{]*\{[^}]*?(\d+)ms/g)].map((m) => Number(m[1]));
  if (ashMatches.length === 0) {
    errors.push('src/styles/material.css: missing ash-nav transition duration rules');
  } else {
    for (const ms of ashMatches) {
      if (ms !== localeRevealMs) {
        errors.push(`material.css ash-nav duration (${ms}ms) != timing.ts LOCALE_REVEAL_MS (${localeRevealMs}ms)`);
      }
    }
  }
  return errors;
}

/**
 * Recursively walk static non-type imports starting from `entryFile` and forbid reaching
 * `echarts`, `vue-echarts`, or `echartsSetup` (Overview cold-start budget).
 */
export function checkStaticGraphForbidsModules(repoRoot, entryRelPath, forbiddenMatchers) {
  const visited = new Set();
  const errors = [];
  const staticImportRe = /(?:^|[\r\n;])\s*(?:import|export)\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  const resolveRelative = (fromAbs, spec) => {
    const base = resolve(dirname(fromAbs), spec);
    const candidates = [base, `${base}.ts`, `${base}.js`, `${base}.mjs`, `${base}.vue`, join(base, 'index.ts'), join(base, 'index.js')];
    return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
  };

  const visit = (absPath, trail) => {
    if (visited.has(absPath)) return;
    visited.add(absPath);
    const content = readFileSync(absPath, 'utf8');
    const script = absPath.endsWith('.vue') ? extractVueSection(content, 'script') : content;
    const stripped = script.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    for (const match of stripped.matchAll(staticImportRe)) {
      const spec = match[1];
      if (forbiddenMatchers.some((re) => re.test(spec))) {
        errors.push(`Forbidden static import "${spec}" reachable via ${[...trail, relative(repoRoot, absPath).replace(/\\/g, '/')].join(' -> ')}`);
        continue;
      }
      if (spec.startsWith('.')) {
        const next = resolveRelative(absPath, spec);
        if (next) visit(next, [...trail, relative(repoRoot, absPath).replace(/\\/g, '/')]);
      }
    }
  };

  const entryAbs = join(repoRoot, entryRelPath);
  if (!existsSync(entryAbs)) {
    return [`Entry file not found: ${entryRelPath}`];
  }
  visit(entryAbs, []);
  return errors;
}

/** Every `<VChart>` binds `:theme="CHART_THEME"`, `:key="CHART_THEME"` (exempt: SwapChart.vue), `role="img"`, and `aria-label`. */
export function checkVChartBindings(sources) {
  const errors = [];
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (!norm.endsWith('.vue')) continue;
    const tpl = extractVueSection(content, 'template');
    for (const match of tpl.matchAll(/<VChart\b[\s\S]*?(?:\/>|>)/g)) {
      const tag = match[0];
      if (!/:theme=["']CHART_THEME["']/.test(tag)) {
        errors.push(`${norm}: <VChart> must bind :theme="CHART_THEME"`);
      }
      if (!norm.endsWith('/SwapChart.vue') && !/:key=["']CHART_THEME["']/.test(tag)) {
        errors.push(`${norm}: <VChart> must bind :key="CHART_THEME" so theme changes rebuild canvas chrome`);
      }
      if (!/\brole=["']img["']/.test(tag)) {
        errors.push(`${norm}: <VChart> must declare role="img"`);
      }
      if (!/:?aria-label=/.test(tag)) {
        errors.push(`${norm}: <VChart> must declare an aria-label`);
      }
    }
  }
  return errors;
}

/** Focus outlines must use neutral `--focus`, never brand green (`--accent`, `--brand`, `#7DA33E`, `#2F6B4F`, or undefined `--focus-ring`). */
export function checkNeutralFocusOutlines(sources) {
  const errors = [];
  const forbiddenColorRe = /var\(--(?:accent|brand|focus-ring)\b|(?:#7DA33E|#2F6B4F)\b/i;
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    const css = norm.endsWith('.vue') ? extractVueSection(content, 'style') : content;
    const clean = stripCssComments(css);
    let i = 0;
    while (i < clean.length) {
      const brace = clean.indexOf('{', i);
      if (brace < 0) break;
      const header = clean.slice(i, brace).trim();
      const body = extractBalancedBlock(clean, brace);
      if (body === null) break;
      i = brace + body.length + 2;
      if (header.startsWith('@media') || header.startsWith('@supports') || header.startsWith('@layer')) {
        // Check rules nested inside at-rules recursively.
        errors.push(...checkNeutralFocusOutlines([{ path: norm, content: body }]));
        continue;
      }
      if (header.startsWith('@')) continue;
      if (!/:focus(?:-visible|-within)?\b/.test(header)) continue;
      for (const decl of body.split(';')) {
        const trimmed = decl.trim();
        if (!trimmed) continue;
        if (/^(?:outline(?:-color)?|box-shadow)\s*:/i.test(trimmed) && forbiddenColorRe.test(trimmed)) {
          // Allow compound handle focus ring that explicitly pairs neutral `--focus` halo with accent ring only if no bare accent outline.
          if (/^box-shadow\s*:/i.test(trimmed) && /var\(--focus\)/.test(trimmed)) continue;
          errors.push(`${norm}: focus ring "${header}" uses forbidden brand/undefined color (${trimmed})`);
        }
      }
    }
  }
  return errors;
}

/** Forbid bare `<select>` dropdowns in Vue templates (use SegmentTrack / CapsuleWheel / TypePicker). */
export function checkNoBareSelect(sources) {
  const errors = [];
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (!norm.endsWith('.vue') || /(^|\/)__tests__\//.test(norm)) continue;
    const tpl = extractVueSection(content, 'template').replace(/<!--[\s\S]*?-->/g, '');
    if (/<select(?:\s|>)/i.test(tpl)) {
      errors.push(`${norm}: bare <select> is forbidden; use SegmentTrack or CapsuleWheel`);
    }
  }
  return errors;
}

/**
 * Forbid raw segmented button hacks (`button-secondary` + `aria-pressed`) and bare `<input type="radio">`
 * outside the legacy credential consent modal (`CredentialRecovery.vue`); use `<SegmentTrack>`.
 */
export function checkNoRawSegmentedControls(sources) {
  const errors = [];
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (!norm.endsWith('.vue') || /(^|\/)__tests__\//.test(norm)) continue;
    const tpl = extractVueSection(content, 'template').replace(/<!--[\s\S]*?-->/g, '');
    if (norm !== 'src/components/CredentialRecovery.vue' && /<input\b[^>]*\btype=["']radio["']/i.test(tpl)) {
      errors.push(`${norm}: bare <input type="radio"> is forbidden; use SegmentTrack`);
    }
    for (const match of tpl.matchAll(/<button\b[^>]*>/gi)) {
      const tag = match[0];
      if (/\bbutton-secondary\b/.test(tag) && /:?\baria-pressed=/.test(tag)) {
        errors.push(`${norm}: raw .button-secondary toggle with aria-pressed is forbidden; use SegmentTrack`);
        break;
      }
    }
  }
  return errors;
}

/** Forbid `html[attr] *` / `:root[attr] *` universal descendant selectors (except intentional `data-effects="lite"` in material.css). */
export function checkNoUniversalHtmlAttrSelectors(sources) {
  const errors = [];
  const universalRe = /(?:html|:root)\[([^\]]+)\][^{]*?(?:^|[\s>+~])\*(\b|::|[\s,{]|$)/;
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    const css = norm.endsWith('.vue') ? extractVueSection(content, 'style') : content;
    const clean = stripCssComments(css);
    let i = 0;
    while (i < clean.length) {
      const brace = clean.indexOf('{', i);
      if (brace < 0) break;
      const header = clean.slice(i, brace).trim();
      const body = extractBalancedBlock(clean, brace);
      if (body === null) break;
      i = brace + body.length + 2;
      if (header.startsWith('@media') || header.startsWith('@supports')) {
        errors.push(...checkNoUniversalHtmlAttrSelectors([{ path: norm, content: body }]));
        continue;
      }
      if (header.startsWith('@')) continue;
      for (const selector of header.split(',')) {
        const sel = selector.trim();
        const m = universalRe.exec(sel);
        if (!m) continue;
        // Intentional exemption: low-effects mode disables backdrop-filter tree-wide once on toggle.
        if (norm === 'src/styles/material.css' && /data-effects=["']lite["']/.test(m[1])) continue;
        errors.push(`${norm}: universal html[attr] * selector "${sel}" triggers full-tree restyle`);
      }
    }
  }
  return errors;
}

/** Forbid per-frame `filter`, `backdrop-filter`, and `mask` in desktop app CSS `@keyframes`. */
export function checkNoForbiddenKeyframeProps(sources) {
  const errors = [];
  const kfRe = /@keyframes\s+([a-zA-Z0-9_-]+)\s*\{/g;
  const forbiddenProps = ['backdrop-filter', '-webkit-backdrop-filter', 'filter', 'mask', 'mask-image', '-webkit-mask-image'];
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (norm.startsWith('src/views/landing/')) continue;
    const css = norm.endsWith('.vue') ? extractVueSection(content, 'style') : content;
    const clean = stripCssComments(css);
    let match;
    while ((match = kfRe.exec(clean)) !== null) {
      const body = extractBalancedBlock(clean, match.index + match[0].length - 1);
      if (body === null) break;
      for (const prop of forbiddenProps) {
        if (new RegExp(`(?:^|[;{\\s])${prop}\\s*:`, 'i').test(body)) {
          errors.push(`${norm}: @keyframes ${match[1]} animates forbidden property "${prop}"`);
        }
      }
    }
  }
  return errors;
}

/**
 * Enforce `intlLocale()` for `Intl.*` and `toLocale*String`, and ban module-scope cached `Intl.*` instances.
 */
export function checkIntlLocaleUsage(sources) {
  const errors = [];
  const exemptFiles = new Set(['src/i18n/index.ts', 'src/lib/dateTime.ts', 'src/lib/format.ts']);
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (
      exemptFiles.has(norm)
      || norm.startsWith('src/i18n/')
      || /(^|\/)__tests__\//.test(norm)
      || /\.test\.[cm]?[jt]s$/.test(norm)
      || /\.i18n\.ts$/.test(norm)
    ) {
      continue;
    }
    const script = norm.endsWith('.vue') ? extractVueSection(content, 'script') : content;
    const clean = script
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
      .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    const lines = clean.split(/\r?\n/);

    let braceDepth = 0;
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      if (braceDepth === 0 && /^\s*(?:export\s+)?(?:const|let|var)\s+\w+\s*=\s*new\s+Intl\./.test(line)) {
        errors.push(`${norm}:${idx + 1}: module-scope Intl formatter pins locale at load time`);
      }
      for (const m of line.matchAll(/\bnew\s+Intl\.\w+\(\s*([^,)]*)/g)) {
        const arg = m[1].trim();
        if (!arg || arg === 'undefined' || /^['"][a-z]{2}(?:-[A-Za-z0-9]+)*['"]$/.test(arg) || /\blocale\.value\b/.test(arg)) {
          errors.push(`${norm}:${idx + 1}: pass intlLocale() to new Intl.* instead of ${arg || 'default locale'}`);
        }
      }
      for (const m of line.matchAll(/\.toLocale(?:Date|Time)?String\(\s*([^,)]*)/g)) {
        const arg = m[1].trim();
        if (!arg || arg === 'undefined' || /^['"][a-z]{2}(?:-[A-Za-z0-9]+)*['"]$/.test(arg) || /\blocale\.value\b/.test(arg)) {
          errors.push(`${norm}:${idx + 1}: pass intlLocale() to toLocale*String() instead of ${arg || 'default locale'}`);
        }
      }
      for (const ch of line) {
        if (ch === '{') braceDepth += 1;
        else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
      }
    }
  }
  return errors;
}

/** Forbid importing dark-only `zeppSemanticColors` in views/components; use reactive `chartPalette.value.series`. */
export function checkNoStaticDarkChartColors(sources) {
  const errors = [];
  const importRe = /import\s+(?!type\b)\{[^}]*\bzeppSemanticColors(?:Light)?\b[^}]*\}\s+from\s+['"][^'"]*echartsTheme['"]/;
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (norm === 'src/lib/echartsTheme.ts' || /(^|\/)__tests__\//.test(norm) || /\.test\.[cm]?[jt]s$/.test(norm)) {
      continue;
    }
    const script = norm.endsWith('.vue') ? extractVueSection(content, 'script') : content;
    const clean = script.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    if (importRe.test(clean)) {
      errors.push(`${norm}: do not import static zeppSemanticColors; read reactive chartPalette.value.series`);
    }
  }
  return errors;
}

export function checkRepoUiGuards(repoRoot) {
  const errors = [];
  const tokensCss = readFileSync(join(repoRoot, 'src', 'styles', 'tokens.css'), 'utf8');
  const materialCss = readFileSync(join(repoRoot, 'src', 'styles', 'material.css'), 'utf8');
  const useThemeSource = readFileSync(join(repoRoot, 'src', 'composables', 'useTheme.ts'), 'utf8');
  const timingSource = readFileSync(join(repoRoot, 'src', 'lib', 'motion', 'timing.ts'), 'utf8');

  errors.push(...checkLightTokenSymmetry(tokensCss));
  errors.push(...checkUseThemeCanvasLockstep(tokensCss, useThemeSource));
  errors.push(...checkMotionCssLockstep(tokensCss, materialCss, timingSource));
  errors.push(
    ...checkStaticGraphForbidsModules(repoRoot, 'src/views/Overview.vue', [
      /^echarts(?:\/|$)/,
      /^vue-echarts(?:\/|$)/,
      /(?:^|\/)echartsSetup(?:\.ts)?$/,
    ]),
  );

  const srcFiles = walkFiles(join(repoRoot, 'src'), ['.ts', '.vue', '.css']).map((full) => ({
    path: relative(repoRoot, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  const styleFiles = srcFiles.filter(({ path: p }) => p.endsWith('.css') || p.endsWith('.vue'));
  const scriptFiles = srcFiles.filter(({ path: p }) => p.endsWith('.ts') || p.endsWith('.vue'));

  errors.push(...checkVChartBindings(scriptFiles));
  errors.push(...checkNeutralFocusOutlines(styleFiles));
  errors.push(...checkNoBareSelect(scriptFiles));
  errors.push(...checkNoRawSegmentedControls(scriptFiles));
  errors.push(...checkNoUniversalHtmlAttrSelectors(styleFiles));
  errors.push(...checkNoForbiddenKeyframeProps(styleFiles));
  errors.push(...checkIntlLocaleUsage(scriptFiles));
  errors.push(...checkNoStaticDarkChartColors(scriptFiles));

  return { ok: errors.length === 0, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const result = checkRepoUiGuards(repoRoot);
  if (!result.ok) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    process.exit(1);
  }
  console.log('UI guards OK: tokens, motion lockstep, Overview ECharts isolation, VChart, focus rings, controls, keyframes, and Intl.');
}

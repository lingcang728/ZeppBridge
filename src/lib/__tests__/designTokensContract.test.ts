import { describe, expect, it } from 'vitest';
import {
  chartPalettes,
  zeppSemanticColors,
  zeppSemanticColorsLight,
} from '../echartsTheme';
import { hrZoneColor } from '../metricTone';
import {
  DEVELOP_EASE,
  DEVELOP_MS,
  LOCALE_REVEAL_MS,
  YIELD_MS,
} from '../motion/timing';

const fs = (globalThis as unknown as {
  process: { getBuiltinModule: (name: string) => { readFileSync: (path: URL, encoding: string) => string } };
}).process.getBuiltinModule('node:fs');
const tokensCss = fs.readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
const materialCss = fs.readFileSync(new URL('../../styles/material.css', import.meta.url), 'utf8');

function extractBalancedBlock(source: string, openBrace: number): string {
  let depth = 0;
  for (let i = openBrace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openBrace + 1, i);
    }
  }
  return '';
}

function parseBlock(css: string, selector: RegExp): Record<string, string> {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const match = selector.exec(clean);
  if (!match) return {};
  const body = extractBalancedBlock(clean, match.index + match[0].length - 1);
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[m[1]!] = m[2]!.trim();
  }
  return vars;
}

function resolveVar(vars: Record<string, string>, name: string, depth = 0): string | undefined {
  if (depth > 8) return undefined;
  const val = vars[name];
  if (!val) return undefined;
  const alias = /^var\(--([a-z0-9-]+)\)$/i.exec(val);
  return alias ? resolveVar(vars, alias[1]!, depth + 1) : val;
}

describe('design token and runtime palette lockstep', () => {
  const darkVars = parseBlock(tokensCss, /(?:^|\n)\s*:root\s*\{/);
  const lightVars = parseBlock(tokensCss, /(?:^|\n)\s*html\[data-theme=["']light["']\]\s*\{/);

  it('keeps dark and light semantic chart colors aligned with src/styles/tokens.css', () => {
    const pairs: Array<[string, string, string]> = [
      ['brand', zeppSemanticColors.brand, zeppSemanticColorsLight.brand],
      ['heart', zeppSemanticColors.heart, zeppSemanticColorsLight.heart],
      ['pace', zeppSemanticColors.pace, zeppSemanticColorsLight.pace],
      ['distance', zeppSemanticColors.distance, zeppSemanticColorsLight.distance],
      ['calories', zeppSemanticColors.calories, zeppSemanticColorsLight.calories],
      ['altitude', zeppSemanticColors.altitude, zeppSemanticColorsLight.altitude],
      ['cadence', zeppSemanticColors.cadence, zeppSemanticColorsLight.cadence],
      ['activity', zeppSemanticColors.stride, zeppSemanticColorsLight.stride],
      ['training', zeppSemanticColors.training, zeppSemanticColorsLight.training],
      ['readiness', zeppSemanticColors.readiness, zeppSemanticColorsLight.readiness],
      ['sleep-deep', zeppSemanticColors.sleep.deep, zeppSemanticColorsLight.sleep.deep],
      ['sleep-light', zeppSemanticColors.sleep.light, zeppSemanticColorsLight.sleep.light],
      ['sleep-rem', zeppSemanticColors.sleep.rem, zeppSemanticColorsLight.sleep.rem],
      ['sleep-awake', zeppSemanticColors.sleep.awake, zeppSemanticColorsLight.sleep.awake],
    ];

    for (const [token, darkValue, lightValue] of pairs) {
      expect(darkValue.toLowerCase(), `dark --${token}`).toBe(resolveVar(darkVars, token)?.toLowerCase());
      expect(lightValue.toLowerCase(), `light --${token}`).toBe(resolveVar(lightVars, token)?.toLowerCase());
    }
  });

  it('keeps chart chrome palette and heart-rate zone mint aligned with tokens.css', () => {
    for (const [theme, vars] of [
      ['dark', darkVars],
      ['light', lightVars],
    ] as const) {
      const palette = chartPalettes[theme];
      expect(palette.axis.toLowerCase(), `${theme} axis`).toBe(resolveVar(vars, 'muted')?.toLowerCase());
      expect(palette.tooltipText.toLowerCase(), `${theme} tooltipText`).toBe(resolveVar(vars, 'ink')?.toLowerCase());
      expect(palette.tooltipSub.toLowerCase(), `${theme} tooltipSub`).toBe(resolveVar(vars, 'muted')?.toLowerCase());
      expect(palette.tooltipDim.toLowerCase(), `${theme} tooltipDim`).toBe(resolveVar(vars, 'subtle')?.toLowerCase());
      expect(palette.legend.toLowerCase(), `${theme} legend`).toBe(resolveVar(vars, 'ink')?.toLowerCase());
      expect(palette.surface.toLowerCase(), `${theme} surface`).toBe(resolveVar(vars, 'surface')?.toLowerCase());
      expect(hrZoneColor(1, theme).toLowerCase(), `${theme} Z1 mint`).toBe(resolveVar(vars, 'route-mint')?.toLowerCase());
    }
  });

  it('keeps shared motion timing constants aligned with tokens.css and material.css', () => {
    expect(darkVars['clock-yield']).toBe(`${YIELD_MS}ms`);
    expect(darkVars['clock-develop']).toBe(`${DEVELOP_MS}ms`);
    expect(darkVars['dur-slow']).toBe(`${DEVELOP_MS}ms`);
    expect(darkVars['ease-leave']).toBe(DEVELOP_EASE);

    const cleanMaterial = materialCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const ashDurations = [...cleanMaterial.matchAll(/ash-nav(?:-[a-z]+)?\b[^{]*\{[^}]*?(\d+)ms/g)].map((m) => Number(m[1]));
    expect(ashDurations.length).toBeGreaterThan(0);
    for (const duration of ashDurations) {
      expect(duration).toBe(LOCALE_REVEAL_MS);
    }
  });

  it('resolves chained CSS var() aliases and rejects circular references safely', () => {
    const vars = { a: '#123456', b: 'var(--a)', c: 'var(--b)', loop1: 'var(--loop2)', loop2: 'var(--loop1)' };
    expect(resolveVar(vars, 'c')).toBe('#123456');
    expect(resolveVar(vars, 'loop1')).toBeUndefined();
    expect(resolveVar(vars, 'missing')).toBeUndefined();
  });
});

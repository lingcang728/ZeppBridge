import { describe, expect, it } from 'vitest';
import { COPY } from '../copy';
import korean from '../ko';
import japanese from '../ja';
import { P4_COPY } from '../p4Copy';
import { JOURNEY } from '../journeyCopy';
import { reelCopy } from '../reelCopy';
import { filmCaption, filmLocale, filmPlayerLabels, filmScript } from '../film/copy';
import koreanFilm from '../film/locales/ko';
import japaneseFilm from '../film/locales/ja';
import { dialogueCopy } from '../../../demo/dialogueCopy';
import { LANDING_LOCALES, LOCALE_LABELS } from '../../../composables/useLandingLocale';

it('keeps Korean and Catalan in the website menu under their own names', () => {
  expect(LANDING_LOCALES.filter(code => ['pl', 'ko', 'ca', 'zh-TW'].includes(code)).slice(-4))
    .toEqual(['pl', 'ko', 'ca', 'zh-TW']);
  expect(LOCALE_LABELS.ca).toBe('Català');
});

const leafPaths = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => leafPaths(child, `${prefix}.${key}`))
    : [prefix];

describe.each([
  { code: 'ko', label: '한국어', pack: korean, film: koreanFilm },
  { code: 'ja', label: '日本語', pack: japanese, film: japaneseFilm },
] as const)('$code website integration', ({ code, label, pack, film }) => {
  it('uses the language’s own name in the website menu', () => {
    expect(LANDING_LOCALES).toContain(code);
    expect(LOCALE_LABELS[code]).toBe(label);
  });

  it('provides the complete landing, chapter, journey and player shapes', () => {
    expect(leafPaths(pack.copy).sort()).toEqual(leafPaths(COPY.en).sort());
    expect(leafPaths(pack.meta).sort()).toEqual(['.description', '.ogDescription', '.ogTitle', '.title']);
    expect(leafPaths(JOURNEY[code]).sort()).toEqual(leafPaths(JOURNEY.en).sort());
    expect(P4_COPY[code]?.chapters.map(chapter => [chapter.id, chapter.points.map(point => point.scene)])).toEqual(
      P4_COPY.en?.chapters.map(chapter => [chapter.id, chapter.points.map(point => point.scene)]),
    );
    expect(leafPaths(reelCopy(code)).sort()).toEqual(leafPaths(reelCopy('en')).sort());
    expect(leafPaths(filmPlayerLabels(code)).sort()).toEqual(leafPaths(filmPlayerLabels('en')).sort());
  });

  it('keeps the selected locale through films and the demo conversation', () => {
    expect(filmLocale(code)).toBe(code);
    expect(filmCaption(code, 'tagline')).toEqual(film.captions.tagline);
    expect(filmScript(code)).toEqual(film.script);
    expect(filmScript(code)).not.toEqual(filmScript('en'));
    expect(dialogueCopy(code).finalTurn.answer).toBeTruthy();
    expect(dialogueCopy(code).finalTurn.answer).not.toBe(dialogueCopy('en').finalTurn.answer);
  });
});

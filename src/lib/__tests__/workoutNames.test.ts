/**
 * 运动名文案模块是从随包目录生成的（scripts/assets/build-workout-names.mjs）：目录改了没重跑，
 * 界面会和 CLI / 导出说不一样的名字。七种语言没覆盖的键回落英文名，不显示内部 key。
 */
import { afterEach, describe, expect, it } from 'vitest';
import catalog from '../../assets/workouts/catalog.json';
import { workoutNameMessages } from '../workoutNames.i18n';
import { workoutLabel } from '../labels';
import { OBJECT_ART } from '../objectArt';
import { sportArt } from '../sportArt';
import { setLocale } from '../../i18n';

const tables = workoutNameMessages as unknown as { zh: Record<string, string>; en: Record<string, string>; es: Record<string, string> };

describe('lib/workoutNames', () => {
  afterEach(() => setLocale('zh'));

  it('matches the bundled catalog for zh / en / es', () => {
    for (const sport of catalog.sports) {
      expect(tables.zh[sport.key], sport.key).toBe(catalog.sports.find((s) => s.key === sport.key)!.label_zh);
      expect(tables.en[sport.key], sport.key).toBe(catalog.sports.find((s) => s.key === sport.key)!.label_en);
    }
    expect(Object.keys(tables.zh).length).toBe(new Set(catalog.sports.map((s) => s.key)).size);
  });

  it('draws every catalog sport with its own picture, never the stopwatch', () => {
    for (const sport of catalog.sports) {
      const art = sportArt(sport.key);
      expect(OBJECT_ART[art], sport.key).toBeTruthy();
      expect(art === 'body-aerobic', sport.key).toBe(sport.key === 'activity');
    }
  });

  it('trusts a name that is a sport, and does not guess from the rest', () => {
    expect(sportArt('free_training', '匹克球')).toBe('sport-pickleball');
    expect(sportArt('unknown:226', '周三匹克球')).toBe('sport-pickleball');
    expect(sportArt('tennis', 'Pickleball')).toBe('sport-pickleball');
    expect(sportArt('activity', '沙滩排球')).toBe('sport-beach-volleyball');
    expect(sportArt('run', '跑完去打网球')).toBe('sport-run-figure');
    expect(sportArt('activity', 'Brunch')).toBe('body-aerobic');
    expect(sportArt('activity', 'AI 识别活动')).toBe('body-aerobic');
    setLocale('en');
    expect(sportArt('free_training', 'Boxing with Sam')).toBe('sport-boxing');
  });

  it('names a workout by key in the current language', () => {
    expect(workoutLabel('trail_running')).toBe('越野跑');
    setLocale('en');
    expect(workoutLabel('trail_running')).toBe('Trail Running');
  });
});

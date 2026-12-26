import { afterEach, describe, expect, it } from 'vitest';
import { dive, laps, pickFeats, ROUTES, rung, tour, TOUR, TRENCH } from '../feats';
import { buildRecapView } from '../view';
import { recapMessages } from '../../../components/recap/recap.i18n';
import { setDistanceUnit } from '../../units';
import type { YearRecap } from '../../../types/recap';

const item = (sport: 'run' | 'hike' | 'ride' | 'swim' | 'strength', count: number, meters = 500_000, seconds = 90_000) => ({ sport, count, meters, seconds });

describe('练得最多的几项', () => {
  afterEach(() => setDistanceUnit('metric'));

  it('只发练得够多的，最多三张，量太小的不发', () => {
    expect(pickFeats([item('run', 90), item('swim', 40, 600), item('strength', 30, 0), item('ride', 20), item('hike', 9)])).toEqual(['run', 'strength', 'ride']);
    expect(pickFeats([item('run', 7)])).toEqual([]);
  });

  it('到了哪、还差多少，加起来就是下一级；刚好到也算到', () => {
    expect(rung(ROUTES.china, 1_640_000)).toMatchObject({ reached: { key: 'shanghai' }, next: { key: 'guangzhou' }, gap: 250_000 });
    expect(rung(ROUTES.china, 1_070_000).reached?.key).toBe('shanghai');
    expect(rung(ROUTES.china, 9_450_000).next).toBeNull();
    expect(laps(20_000, 10_000)).toEqual({ done: 2, gap: 10_000 });
  });

  it('环法按 21 个赛段算，骑满以后只看届数', () => {
    expect(tour(680_000).done).toBe(4);
    expect(Math.round(tour(680_000).gap)).toBe(129_524);
    expect(tour(TOUR.meters - 1).done).toBe(20);
    expect(tour(TOUR.meters)).toEqual({ done: 21, gap: 0, times: 1 });
    expect(tour(TOUR.meters * 1.5)).toMatchObject({ gap: 0, times: 1.5 });
  });

  it('潜到海沟底再回来算一趟', () => {
    expect(dive(3_000)).toEqual({ stage: 'start', trips: 0, gap: 7_935 });
    expect(dive(TRENCH)).toEqual({ stage: 'floor', trips: 0, gap: TRENCH });
    expect(dive(TRENCH * 5)).toEqual({ stage: 'trips', trips: 2, gap: TRENCH });
  });

  it('爬升的差数和牌上的大数加得起来，英制也一样', () => {
    const recap = { year: 2026, from: '2026-01-01', to: '2026-12-31', ascent_m: 4180, kinds: [], days: [], places: { tracks: 0, places: 0, cells: [], shapes: [] }, start_hours: Array(24).fill(0) } as unknown as YearRecap;
    const gap = () => { const feat = buildRecapView(recap, recapMessages.zh).feats.climb!; const read = (text: string) => Number(text.replace(/\D/g, '')); return read(feat.value) + read(feat.rest); };
    expect(gap()).toBe(4806);
    setDistanceUnit('imperial');
    expect(gap()).toBe(Math.round(4806 / 0.3048));
  });
});

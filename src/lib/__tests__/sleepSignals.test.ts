import { describe, expect, it } from 'vitest';
import { analyzeNocturnalHrNadir } from '../sleepSignals';
import { buildDemoData, nightTracks } from '../../demo/dataset';
import type { NightTrack } from '../../types';

const START = Date.parse('2026-12-20T23:00:00+08:00');
const HOURS = 7.5;
const END = START + HOURS * 3_600_000;

const makeHrTrack = (fn: (progress: number) => number): NightTrack[] => {
  const points: Array<[number, number]> = [];
  for (let ms = START; ms <= END; ms += 60_000) {
    points.push([ms, Math.round(fn((ms - START) / (END - START)))]);
  }
  return [{ metric: 'heart_rate', unit: 'bpm', points }];
};

describe('sleepSignals', () => {
  it('identifies normal early-to-mid hammock HR nadir as not late', () => {
    const tracks = makeHrTrack((p) => 58 - 7 * Math.sin(p * Math.PI));
    const nadir = analyzeNocturnalHrNadir(tracks, START, END);
    expect(nadir).not.toBeNull();
    expect(nadir!.late).toBe(false);
    expect(nadir!.progressPct).toBeGreaterThan(0.35);
    expect(nadir!.progressPct).toBeLessThan(0.65);
  });

  it('flags a late-night downward slope (delayed recovery nadir) after 68% of sleep', () => {
    // Heart rate starts high (~62 bpm) and keeps dropping until ~82% of sleep (~51 bpm)
    const tracks = makeHrTrack((p) => (p < 0.82 ? 62 - (p / 0.82) * 11 : 51 + ((p - 0.82) / 0.18) * 5));
    const nadir = analyzeNocturnalHrNadir(tracks, START, END);
    expect(nadir).not.toBeNull();
    expect(nadir!.late).toBe(true);
    expect(nadir!.progressPct).toBeGreaterThanOrEqual(0.75);
    expect(nadir!.nadirBpm).toBeLessThanOrEqual(53);
  });

  it('returns null when sleep span is too short or heart_rate track is missing', () => {
    expect(analyzeNocturnalHrNadir([], START, END)).toBeNull();
    const shortTracks = makeHrTrack(() => 55);
    expect(analyzeNocturnalHrNadir(shortTracks, START, START + 2 * 3_600_000)).toBeNull();
  });

  it('triggers late nadir on demo Monday/Thursday nights and stays normal on regular nights', () => {
    const data = buildDemoData(new Date(2026, 11, 21, 14, 0, 0)); // Monday
    const mondaySleep = data.sleeps[0]!;
    const mondayNadir = analyzeNocturnalHrNadir(
      nightTracks(mondaySleep),
      Date.parse(mondaySleep.start_time),
      Date.parse(mondaySleep.end_time),
    );
    expect(mondayNadir?.late).toBe(true);
    const tuesdayOrSunday = data.sleeps.find((s) => ![1, 4].includes(new Date(s.end_time).getDay()))!;
    const normalNadir = analyzeNocturnalHrNadir(
      nightTracks(tuesdayOrSunday),
      Date.parse(tuesdayOrSunday.start_time),
      Date.parse(tuesdayOrSunday.end_time),
    );
    expect(normalNadir?.late).toBe(false);
  });
});

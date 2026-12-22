import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgeFactor, AgeFactorReport, BodyAgeReport, LabValues } from '../../../types/bodyAge';
import { buildDemoData } from '../../../demo/dataset';
import { createDemoAgeCube } from '../../../demo/ageCube';
import { shownYears, signedYears, wholeAge } from '../ageNumbers';
import { LAB_FIELDS, parseLab, shownLab, storedLab } from '../bloodUnits';
import { brightness, FACTORS } from '../cubeColors';
import { CubeStage, PLAY_MS, type StageNodes } from '../cubeStage';
import { digitCells, FACES, HOMES, POSES, qRot, seatDigits, stickersOf } from '../cubeMath';

const factor = (key: AgeFactor, years: number | null): AgeFactorReport => ({
  factor: key, status: years === null ? 'no_data' : 'counted', years, parts: [], daysUsed: 90, daysFull: 90, daysNeeded: 0, coverage: 1, lastDate: null, curve: [],
});
const reportOf = (years: Array<number | null>) => ({ factors: FACTORS.map((key, index) => factor(key, years[index] ?? null)) } as BodyAgeReport);

describe('pixel digits', () => {
  it('builds every two-digit age from the 26 cubies that carry a sticker', () => {
    expect(HOMES.filter((home) => stickersOf(home).length)).toHaveLength(26);
    for (let age = 10; age < 100; age += 1) {
      const seats = seatDigits(age, HOMES, () => true);
      expect(seats).toHaveLength(digitCells(age).length);
      expect(new Set(seats.map((seat) => seat.cubie)).size).toBe(seats.length);
      for (const seat of seats) expect(stickersOf(HOMES[seat.cubie]!).map((face) => face.factor)).toContain(seat.factor);
    }
  });
  it('spreads the colours and keeps a missing face out while the others suffice', () => {
    const counts = new Map<string, number>();
    for (const seat of seatDigits(32, HOMES, (key) => key !== 'strength')) counts.set(seat.factor, (counts.get(seat.factor) ?? 0) + 1);
    expect(counts.has('strength')).toBe(false);
    expect(Math.max(...counts.values()) - Math.min(...counts.values())).toBeLessThanOrEqual(3);
  });
  it('knows all 24 upright poses, four for each front face', () => {
    expect(POSES).toHaveLength(24);
    for (const { normal } of FACES) expect(POSES.filter((pose) => qRot(pose, normal)[2] > 0.99)).toHaveLength(4);
  });
});

describe('years on the six faces', () => {
  it('add up to the shown total after rounding', () => {
    const report = reportOf([-1.24, -0.44, 0.35, null, -2.34, -0.14]);
    const shown = shownYears(report);
    expect(shown.has('strength')).toBe(false);
    expect([...shown.values()].reduce((sum, one) => sum + one, 0)).toBeCloseTo(-3.8, 6);
    for (const one of report.factors) if (one.years !== null) expect(Math.abs(shown.get(one.factor)! - one.years)).toBeLessThan(0.1);
  });
  it('writes a real minus and no sign on zero', () => {
    expect(signedYears(-1.2)).toMatch(/^−1[.,]2$/);
    expect(signedYears(0.3)).toMatch(/^\+0[.,]3$/);
    expect(signedYears(-0.04)).toMatch(/^0[.,]0$/);
    expect(wholeAge(35.9)).toBe(35);
  });
  it('makes a younger face brighter than an older one', () => {
    expect(brightness(-1)).toBeGreaterThan(brightness(0));
    expect(brightness(0)).toBeGreaterThan(brightness(1));
  });
});

describe('lab values', () => {
  it('round-trips between US and SI units', () => {
    const typical: Record<string, [string, number]> = { albuminGL: ['4.5', 45], creatinineUmolL: ['0.85', 75.157], glucoseMmolL: ['90', 4.99556] };
    for (const [key, [us, si]] of Object.entries(typical)) {
      const field = LAB_FIELDS.find((one) => one.key === key)!;
      const stored = storedLab(parseLab(us)!, field, 'us');
      expect(stored).toBeCloseTo(si, 3);
      expect(shownLab(stored, field, 'us')).toBe(String(Number(us)));
    }
  });
  it('reads decimal commas and detection limits, and refuses anything else', () => {
    expect(parseLab(' 4,5 ')).toBe(4.5);
    expect(parseLab('<0.5')).toBe(0.5);
    for (const text of ['', '-3', '4.5 g', '1.2.3']) expect(parseLab(text)).toBeNull();
  });
});

describe('cube animation', () => {
  const node = () => ({ style: { setProperty: vi.fn() } as unknown as CSSStyleDeclaration }) as HTMLElement;
  const nodes = (): StageNodes => ({ world: node(), shadow: node(), glow: node(), cubies: HOMES.map(() => ({ el: node(), shades: FACES.map(node) })) });
  const transforms = (all: StageNodes) => all.cubies.map((cubie) => cubie.el.style.transform.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, (n) => (Number(n).toFixed(2)).replace('-0.00', '0.00')));
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  beforeEach(() => { now = 0; queue = []; vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => queue.push(run)); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const until = async (done: Promise<unknown>, tick = 16) => {
    let over = false;
    void done.then(() => { over = true; });
    for (let guard = 0; !over && guard < 2000; guard += 1) {
      now += tick;
      const batch = queue;
      queue = [];
      for (const run of batch) run(now);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(over).toBe(true);
  };
  const options = (lit: (AgeFactor | null)[] = []) => ({ counted: () => true, shade: () => 0.5, onFactor: (one: AgeFactor | null) => { lit.push(one); } });

  it('lands on the same number however long the frames are, and leaves nothing running', async () => {
    const results = [];
    for (const tick of [16, 90]) {
      const all = nodes();
      const lit: (AgeFactor | null)[] = [];
      const stage = new CubeStage(all, options(lit));
      const started = now;
      await until(stage.play(32), tick);
      expect(stage.pose).toBe('number');
      expect(now - started).toBeLessThan(PLAY_MS + 4 * tick);
      expect(new Set(lit.filter(Boolean)).size).toBe(6);
      expect(lit.at(-1)).toBeNull();
      expect(all.cubies.filter((cubie) => cubie.el.style.visibility !== 'hidden')).toHaveLength(digitCells(32).length);
      expect(queue).toHaveLength(0);
      results.push(all.cubies.map((cubie) => cubie.el.style.visibility));
    }
    expect(results[0]).toEqual(results[1]);
  });
  it('skips straight to the number, then flies back into the solved cube', async () => {
    const solved = nodes();
    new CubeStage(solved, options()).showCube();
    const all = nodes();
    const stage = new CubeStage(all, options());
    const playing = stage.play(41);
    stage.skip();
    await until(playing);
    expect(now).toBeLessThan(100);
    expect(stage.pose).toBe('number');
    await until(stage.toCube());
    expect(stage.pose).toBe('cube');
    expect(transforms(all)).toEqual(transforms(solved));
  });
  it('keeps twisting while syncing until the next move takes over', async () => {
    const stage = new CubeStage(nodes(), options());
    const spinning = stage.spin();
    for (let i = 0; i < 400; i += 1) { now += 16; const batch = queue; queue = []; for (const run of batch) run(now); await Promise.resolve(); await Promise.resolve(); }
    expect(stage.pose).toBe('moving');
    await until(stage.play(28));
    await spinning;
    expect(stage.pose).toBe('number');
  });
});

describe('demo backend', () => {
  const demo = createDemoAgeCube(buildDemoData(new Date('2026-12-22T12:00:00')));
  const overview = () => demo.body_age_overview!({}) as import('../../../types/bodyAge').BodyAgeOverview;
  it('adds up, leaves strength out until asked, and follows the settings', () => {
    const first = overview();
    expect(first.report.status).toBe('ready');
    expect(first.report.factors.reduce((sum, one) => sum + (one.years ?? 0), 0)).toBeCloseTo(first.report.differenceYears!, 6);
    expect(first.report.factors.find((one) => one.factor === 'strength')!.status).toBe('unconfirmed');
    void demo.body_age_save_settings!({ settings: { ...first.settings, strengthConfirmed: true, excluded: ['sleep'] } });
    const next = overview();
    expect(next.report.factors.find((one) => one.factor === 'strength')!.status).toBe('counted');
    expect(next.report.factors.find((one) => one.factor === 'sleep')!.years).toBeNull();
  });
  it('keeps one blood test per day', () => {
    const { values } = overview().bloodTests[0]!;
    void demo.blood_test_save!({ drawnOn: '2026-12-01', values: values satisfies LabValues });
    void demo.blood_test_save!({ drawnOn: '2026-12-01', values });
    expect(overview().bloodTests.map((test) => test.drawnOn)[0]).toBe('2026-12-01');
    expect(overview().bloodTests).toHaveLength(2);
    expect(overview().bloodTests[0]!.bloodAge).toBeGreaterThan(20);
  });
});

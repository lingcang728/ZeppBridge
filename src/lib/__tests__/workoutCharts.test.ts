import { describe, expect, it } from 'vitest';
import { chartStats, sampleSeries, chartTier, dropThinBandNames, fitTicks, lineOption, paceSeconds, withDetail } from '../workoutCharts';
import type { ChartPalette } from '../echartsTheme';

const pts = (...values: number[]) => values.map((v, i) => ({ t: i * 1000, v }));

describe('pace chart', () => {
  const palette = { axis: '#888', gridSoft: '#222', tooltipBg: '#000', tooltipBorder: '#111', tooltipText: '#fff', mark: '#666' } as unknown as ChartPalette;

  it('puts the faster pace on top, fills toward the slow end and writes m\'ss"', () => {
    const option = lineOption(pts(300, 330, 285), { color: '#0af', unit: '/km', palette, inverse: true, format: paceSeconds, axis: { min: 240, max: 360, interval: 30 } })!;
    expect(option.yAxis.inverse).toBe(true);
    expect(option.yAxis).toMatchObject({ min: 240, max: 360, interval: 30 });
    // 面积填到轴最大值（慢）那一端，不是顶上。
    expect(option.series[0].areaStyle.origin).toBe('end');
    expect((option.yAxis.axisLabel as { formatter?: (v: number) => string }).formatter?.(330)).toBe('5\'30"');
    expect(option.tooltip.formatter([{ value: [0, 285] }])).toMatch(/>4'45"<\/b>.*\/km/);
  });

  it('draws the given average, not the mean of the plotted points', () => {
    const option = lineOption(pts(200, 210, 3000), { color: '#0af', unit: '/km', palette, inverse: true, format: paceSeconds, average: 215 })!;
    expect(option.series[0].markLine.data[0].yAxis).toBe(215);
  });

  it('leaves other charts upright with plain numbers', () => {
    const option = lineOption(pts(120, 150), { color: '#f00', unit: 'bpm', palette })!;
    expect(option.yAxis.inverse).toBe(false);
    expect(option.series[0].areaStyle.origin).toBe('start');
    expect(option.tooltip.formatter([{ value: [0, 150] }])).toMatch(/>150<\/b>.*bpm/);
  });

  it.each([799, 800, 801, 160_000])('keeps the actual peak with %i input samples', (length) => {
    const start = Date.UTC(2026, 0, 1);
    const points = sampleSeries(Array.from({ length }, (_, i) => ({
      timestamp: new Date(start + i * 1000).toISOString(),
      heart_rate: i === 201 ? 180 : 100,
    })) as Parameters<typeof sampleSeries>[0], 'heart_rate');
    const stats = chartStats(points)!;
    expect(stats.high).toEqual({ t: start + 201_000, v: 180 });
    expect(stats.low.v).toBe(100);
    expect(stats.average).toBeCloseTo(100 + 80 / length, 8);
    const option = lineOption(points, { color: '#f00', unit: 'bpm', palette })!;
    expect(option.series[0].data).toContainEqual([stats.high.t, 180]);
    expect(option.series[0].data.length).toBeLessThanOrEqual(802);
  });

  it('rounds to whole seconds', () => {
    expect(paceSeconds(299.6)).toBe('5\'00"');
    expect(paceSeconds(61)).toBe('1\'01"');
  });
});

describe('withDetail', () => {
  const palette = { axis: '#888888', gridSoft: '#222', tooltipBg: '#000', tooltipBorder: '#111', tooltipText: '#fff', mark: '#666', surface: '#111' } as unknown as ChartPalette;
  const long = Array.from({ length: 80 }, (_, i) => ({ t: i * 60_000, v: 120 + (i % 10) }));
  const base = lineOption(long, { color: '#ff0000', unit: 'bpm', palette })!;
  const bands = [{ index: 1, low: null, high: 120 }, { index: 2, low: 120, high: 140 }, { index: 3, low: 140, high: 160 }];
  const zoneColor = (i: number) => ['#000000', '#111111', '#222222', '#333333'][i]!;
  type Rich = typeof base & { series: Array<Record<string, unknown>>; visualMap?: { pieces: Array<Record<string, unknown>> } };

  it('picks the tier from width and height', () => {
    expect(chartTier(400)).toBe('sm');
    expect(chartTier(600)).toBe('md');
    expect(chartTier(900)).toBe('lg');
    // 宽但矮：只到中档；窄而高：还是小档。
    expect(chartTier(900, 300)).toBe('md');
    expect(chartTier(380, 900)).toBe('sm');
  });

  it('adds detail as the card grows and never trims the workout', () => {
    expect(withDetail(base, 'sm', { color: '#ff0000', palette, bands })).toBe(base);
    const md = withDetail(base, 'md', { color: '#ff0000', palette, bands }) as Rich;
    expect(md.series[0].data).toBe(base.series[0].data);
    expect(md.xAxis.maxInterval).toBeLessThan(base.xAxis.maxInterval);
    expect((md.series[0].markLine as { label: { show: boolean } }).label.show).toBe(true);
    expect('markPoint' in md.series[0]).toBe(false);
    // 整场只在一个区间里：不画色带。
    expect(md.series[0].markArea).toBeUndefined();
    const noBands = withDetail(base, 'lg', { color: '#ff0000', palette }) as Rich;
    expect(noBands.series[0].markArea).toBeUndefined();
    expect(noBands.visualMap).toBeUndefined();
  });

  it('colours each visible heart-rate zone and keeps its name out of the plot', () => {
    // 数据 115–134：跨 Z1（≤120）和 Z2（120–140），Z3（140+）不在范围里；色带夹到数据范围。
    const crossing = lineOption(Array.from({ length: 80 }, (_, i) => ({ t: i * 60_000, v: 115 + (i % 20) })), { color: '#ff0000', unit: 'bpm', palette })!;
    const lg = withDetail(crossing, 'lg', { color: '#ff0000', palette, bands, zoneColor }) as Rich;
    const areas = (lg.series[0].markArea as { data: Array<[{ yAxis: number; name: string; itemStyle: { color: string } }, { yAxis: number }]>; label: { position: string } });
    expect(areas.data.map(([a]) => a.name)).toEqual(['Z1', 'Z2']);
    expect(areas.data[0][0].yAxis).toBe(115);
    expect(areas.data[1][1].yAxis).toBe(134);
    expect(areas.data[1][0].itemStyle.color).toBe('#2222221c');
    expect(areas.label.position).toBe('right');
    expect(lg.grid.right).toBeGreaterThan(crossing.grid.right);
    expect(lg.visualMap?.pieces).toEqual([{ lte: 120, color: '#111111' }, { gt: 120, lte: 140, color: '#222222' }]);
    // 中档：同样的色带和分段着色；小档只给线着色，不加色带。
    const md = withDetail(crossing, 'md', { color: '#ff0000', palette, bands, zoneColor }) as Rich;
    expect((md.series[0].markArea as { data: unknown[] }).data).toHaveLength(2);
    expect(md.visualMap?.pieces).toEqual(lg.visualMap?.pieces);
    const sm = withDetail(crossing, 'sm', { color: '#ff0000', palette, bands, zoneColor }) as Rich;
    expect(sm.series[0].markArea).toBeUndefined();
    expect(sm.visualMap?.pieces).toEqual(lg.visualMap?.pieces);
    expect((sm.series[0].lineStyle as { color?: string }).color).toBeUndefined();
    expect(sm.xAxis).toBe(crossing.xAxis);
  });

  it('draws a plain line when the whole workout stays in one zone (2026-11-17 walk, all Z0)', () => {
    // 数据 120–129 只落在 Z2：单段 visualMap 会让 ECharts 在 getVisualGradient 里抛错（线画不出、实例卡死），色带也铺满整张图。
    const lg = withDetail(base, 'lg', { color: '#ff0000', palette, bands, zoneColor }) as Rich;
    expect(lg.visualMap).toBeUndefined();
    expect((lg.series[0].lineStyle as { color?: string }).color).toBe('#ff0000');
    expect(lg.series[0].markArea).toBeUndefined();
  });

  it('greys out pauses and marks the given extremes', () => {
    const lg = withDetail(base, 'lg', { color: '#ff0000', palette, pauses: [{ start: 60_000, end: 120_000 }], extremes: [{ t: 0, v: 121 }, { t: 60_000, v: 128 }] }) as Rich;
    const areas = lg.series[0].markArea as { data: Array<[{ xAxis: number }, { xAxis: number }]> };
    expect(areas.data).toEqual([[expect.objectContaining({ xAxis: 60_000 }), { xAxis: 120_000 }]]);
    expect((lg.series[0].markPoint as { data: unknown[] }).data).toEqual([expect.objectContaining({ coord: [0, 121], value: 121 }), expect.objectContaining({ coord: [60_000, 128], value: 128 })]);
  });

  it('overlays subtle bands on work intervals only', () => {
    const intervalPalette = { ...palette, series: { heart: '#f0616a', pace: '#4aa8e8' } } as unknown as ChartPalette;
    const intervalBands = [
      { lapIndex: 1, start: 0, end: 60_000, kind: 'work' as const, label: '训练 #1', repIndex: 0 },
      { lapIndex: 2, start: 60_000, end: 120_000, kind: 'recovery' as const, label: '恢复', recoveryOf: 0 },
      { lapIndex: 3, start: 120_000, end: 180_000, kind: 'work' as const, label: '训练 #2', repIndex: 1 },
    ];
    const idle = withDetail(base, 'lg', { color: '#f0616a', palette: intervalPalette, intervalBands }) as Rich;
    const idleAreas = (idle.series[0].markArea as { data: Array<[{ xAxis?: number; name?: string }, { xAxis?: number }]> }).data;
    // 默认态只画快段垂直微光带，不画恢复带免得画面发脏。
    expect(idleAreas.map(([a]) => a.name)).toEqual(['1', '2']);
  });
});

describe('fitTicks', () => {
  const palette = { axis: '#888', gridSoft: '#222', tooltipBg: '#000', tooltipBorder: '#111', tooltipText: '#fff', mark: '#666' } as unknown as ChartPalette;
  const pace = lineOption(pts(200, 230), { color: '#0af', unit: '/km', palette, axis: { min: 190, max: 250, interval: 10 } })!;

  it('thins a crowded axis on whole multiples and keeps the range (stacked charts, 2026-11-14)', () => {
    const y = fitTicks(pace, 100).yAxis as { min: number; max: number; interval: number };
    expect(y).toMatchObject({ min: 190, max: 250 });
    expect(y.interval).toBe(30);
    expect(fitTicks(pace, 400)).toBe(pace);
  });

  it('only caps the split count when ECharts picks the range', () => {
    const free = lineOption(pts(120, 150), { color: '#f00', unit: 'bpm', palette })!;
    expect((fitTicks(free, 90).yAxis as unknown as { splitNumber: number }).splitNumber).toBe(2);
  });
});

describe('dropThinBandNames', () => {
  const band = (name: string, from: number, to: number) => [{ yAxis: from, name }, { yAxis: to }];
  const option = {
    yAxis: { min: 100, max: 200 },
    series: [{ data: [[0, 120], [1, 180]], markArea: { label: { fontSize: 12 }, data: [band('Z2', 120, 125), band('Z3', 125, 180)] } }],
  } as unknown as Parameters<typeof dropThinBandNames>[0];
  const shown = (height: number) => (dropThinBandNames(option, height).series[0] as unknown as { markArea: { data: [{ name: string; label?: { show: boolean } }][] } })
    .markArea.data.filter(([from]) => from.label?.show !== false).map(([from]) => from.name);

  it('hides the name of a zone thinner than a line of text and keeps its band', () => {
    expect(shown(200)).toEqual(['Z3']);
    expect(shown(600)).toEqual(['Z2', 'Z3']);
    expect((dropThinBandNames(option, 200).series[0] as unknown as { markArea: { data: unknown[] } }).markArea.data).toHaveLength(2);
  });
});

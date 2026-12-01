import { describe, expect, it } from 'vitest';
import { cellAt, shapeTrack, TRACK_CELLS } from '../nightTracks';
import type { NightTrack } from '../../types';

const FROM = 1_700_000_000_000;
const MIN = 60_000;
const night = (count: number, value: (i: number) => number, step = MIN): NightTrack => ({
  metric: 'heart_rate', unit: 'bpm', points: Array.from({ length: count }, (_, i) => [FROM + i * step, value(i)]),
});
const moves = (path: string) => path.split('M').length - 1;

describe('夜间舞台的轨', () => {
  it('一夜的点折成固定格数，平均、最低、最高按原始点算', () => {
    const shape = shapeTrack(night(480, (i) => (i === 100 ? 100 : 50)), FROM, 480 * MIN)!;
    expect(shape.cells.length).toBe(TRACK_CELLS);
    expect(shape.min).toBe(50);
    expect(shape.max).toBe(100);
    expect(shape.average).toBeCloseTo(50 + 50 / 480, 6);
    expect(shape.cells.every((cell) => cell.y >= 0 && cell.y <= 100)).toBe(true);
    expect(moves(shape.line)).toBe(1);
  });

  it('没测到的一段断开，不连直线', () => {
    const track = night(480, () => 60);
    track.points = track.points.filter(([at]) => at < FROM + 100 * MIN || at > FROM + 200 * MIN);
    const shape = shapeTrack(track, FROM, 480 * MIN)!;
    expect(moves(shape.line)).toBe(2);
    expect(shape.area.split('Z').length - 1).toBe(2);
  });

  it('本来就隔得开的序列（五分钟一个点、半小时一个点）照样连成一条', () => {
    expect(moves(shapeTrack(night(90, () => 96, 5 * MIN), FROM, 450 * MIN)!.line)).toBe(1);
    expect(moves(shapeTrack(night(15, () => 40, 30 * MIN), FROM, 420 * MIN)!.line)).toBe(1);
  });

  it('值域太窄时不把抖动放大', () => {
    const shape = shapeTrack({ ...night(60, (i) => 97 + (i % 2)), metric: 'spo2' }, FROM, 60 * MIN)!;
    const ys = shape.cells.map((cell) => cell.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(30);
  });

  it('起止之外的点不算；剩不到两个点、跨度不成立就不画', () => {
    expect(shapeTrack(night(3, () => 60), FROM + 2 * MIN, 60 * MIN)).toBeNull();
    expect(shapeTrack(night(1, () => 60), FROM, 60 * MIN)).toBeNull();
    expect(shapeTrack(night(60, () => 60), FROM, 0)).toBeNull();
  });

  it('读数取最近的一格；离得太远就是没测到', () => {
    const shape = shapeTrack(night(60, (i) => i), FROM, 60 * MIN)!;
    expect(cellAt(shape, FROM + 10 * MIN + 10_000)!.value).toBeCloseTo(10, 6);
    expect(cellAt(shape, FROM - 5 * MIN)!.value).toBe(0);
    expect(cellAt(shape, FROM + 59 * MIN + 20 * MIN)).toBeNull();
  });
});

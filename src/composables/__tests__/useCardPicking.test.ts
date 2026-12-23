import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCardCollection } from '../useCardCollection';
import { useCardPicking } from '../useCardPicking';
import type { DeckDay, DeckLevel } from '../../lib/cards/deck';
import type { DeckSource } from '../../lib/cards/sources';

const days: DeckDay[] = ['01', '02', '03', '04', '05'].map((d) => ({ date: `2026-09-${d}`, value: 1, has: d !== '03' }));
const level: DeckLevel = { kind: 'days', days };
const source = { key: 'hrv', category: 'recovery', label: 'HRV', tint: '#fff', format: null, loadDays: vi.fn() } as unknown as DeckSource;
const box = useCardCollection();
const dates = () => box.picks.value.map((pick) => pick.date.slice(8)).sort();
const pointer = (x: number, extra = {}) => ({ button: 0, pointerId: 1, clientX: x, clientY: 0, currentTarget: { setPointerCapture: () => undefined }, ...extra }) as unknown as PointerEvent;

describe('useCardPicking', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  beforeEach(() => {
    // 横坐标的十位就是第几张牌。
    vi.stubGlobal('window', { setTimeout: () => 0 });
    vi.stubGlobal('document', { elementFromPoint: (x: number) => ({ closest: () => ({ dataset: { cardId: days[Math.floor(x / 10)]?.date } }) }) });
    box.clear();
  });

  it('点一下选中、再点取消；没有记录的日子点不动', () => {
    const picking = useCardPicking({ source: () => source, level: () => level, blocked: () => false });
    picking.tap('2026-09-01'); picking.tap('2026-09-03');
    expect(dates()).toEqual(['01']);
    picking.tap('2026-09-01');
    expect(dates()).toEqual([]);
  });

  it('横扫往回划退回原样，Esc 整趟撤掉', () => {
    const picking = useCardPicking({ source: () => source, level: () => level, blocked: () => false });
    picking.tap('2026-09-04');
    picking.down(pointer(5), '2026-09-01'); picking.move(pointer(25)); picking.move(pointer(45));
    expect(dates()).toEqual(['01', '02', '04', '05']);
    picking.move(pointer(15));
    expect(dates()).toEqual(['01', '02', '04']);
    picking.cancel();
    expect(dates()).toEqual(['04']);
  });

  it('清空能原样撤回，别的项也在内', () => {
    const picking = useCardPicking({ source: () => source, level: () => level, blocked: () => false });
    box.add('steps', 'training', ['2026-09-02']); picking.tap('2026-09-05');
    const before = [...box.picks.value];
    picking.clear();
    expect(box.count.value).toBe(0);
    picking.undoClear();
    expect(box.picks.value).toEqual(before);
  });
});

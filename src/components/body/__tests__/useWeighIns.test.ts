import { describe, expect, it, vi } from 'vitest';
import type { WeighIn } from '../../../types/bodyEntries';
import { useWeighIns } from '../useWeighIns';

const entry = (over: Partial<WeighIn>): WeighIn => ({
  timestamp: '2026-12-20T07:00:00.000Z', manual_batch_id: 4, hidden: false,
  readings: [{ metric: 'weight', value: 68.4, unit: 'kg' }, { metric: 'bmi', value: 22.6, unit: '' }], ...over,
});

const setup = (rows: WeighIn[]) => {
  let stored = rows;
  const api = {
    bodyWeighIns: vi.fn(async () => stored),
    bodyEntryAdd: vi.fn(async (timestamp: string, readings: { metric: string; value: number }[]) => {
      stored = [...stored, entry({ timestamp, manual_batch_id: 9, readings: readings.map((r) => ({ ...r, unit: '' })) })];
      return 9;
    }),
    bodyEntryDelete: vi.fn(async (id: number) => { stored = stored.filter((row) => row.manual_batch_id !== id); }),
    bodyWeighInHide: vi.fn(async (at: string) => { stored = stored.map((row) => (row.timestamp === at ? { ...row, hidden: true } : row)); }),
    bodyWeighInRestore: vi.fn(async (at: string) => { stored = stored.map((row) => (row.timestamp === at ? { ...row, hidden: false } : row)); }),
  };
  return { api, weighIns: useWeighIns(8, vi.fn(), api as never) };
};

describe('撤回一次称重', () => {
  it('手动记的：删掉后还排在原位，撤回时按原来的时刻和读数再记一次', async () => {
    const { api, weighIns } = setup([entry({})]);
    await weighIns.load();
    await weighIns.remove(weighIns.list.value[0]!);
    expect(api.bodyEntryDelete).toHaveBeenCalledWith(4);
    expect(weighIns.list.value).toMatchObject([{ manual_batch_id: 4, hidden: true }]);

    await weighIns.restore(weighIns.list.value[0]!);
    // BMI 是算出来的，不能当手动读数写回去。
    expect(api.bodyEntryAdd).toHaveBeenCalledWith('2026-12-20T07:00:00.000Z', [{ metric: 'weight', value: 68.4 }]);
    expect(weighIns.list.value).toMatchObject([{ manual_batch_id: 9, hidden: false }]);
  });

  it('同步来的：只藏起来，不走删除', async () => {
    const { api, weighIns } = setup([entry({ manual_batch_id: null })]);
    await weighIns.load();
    await weighIns.remove(weighIns.list.value[0]!);
    expect(api.bodyEntryDelete).not.toHaveBeenCalled();
    expect(weighIns.list.value[0]!.hidden).toBe(true);
    await weighIns.restore(weighIns.list.value[0]!);
    expect(weighIns.list.value[0]!.hidden).toBe(false);
  });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import type { StrengthCatalogResult } from '../../types';

const getStrengthCatalog = vi.fn<(locale: string, refresh?: boolean) => Promise<StrengthCatalogResult>>();
vi.mock('../../lib/bridge', () => ({ backend: { getStrengthCatalog } }));

const answer = (status: StrengthCatalogResult['status'], ...codes: number[]): StrengthCatalogResult => ({
  lang: 'en_US', fetched_at: null, status,
  actions: codes.map((action_code) => ({
    action_code, name: `A${action_code}`, primary_groups: [], secondary_groups: [], main_positions: [], sub_positions: [],
  })),
});

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** #192：Zepp 新加的动作，应用一直开着也要看得到。 */
it('picks up actions Zepp added while the app stayed open', async () => {
  const { useStrengthCatalog } = await import('../useStrengthCatalog');
  const open = async () => {
    const scope = effectScope();
    const catalog = scope.run(() => useStrengthCatalog(ref(true)))!;
    await vi.advanceTimersByTimeAsync(0);
    const codes = [...catalog.value.keys()];
    scope.stop();
    return codes;
  };
  getStrengthCatalog.mockResolvedValue(answer('fresh', 1107));
  expect(await open()).toEqual([1107]);
  expect(await open()).toEqual([1107]);
  expect(getStrengthCatalog).toHaveBeenCalledTimes(1);

  // 一天后后端报旧缓存，界面带 refresh 再要一次，拿到新动作。
  getStrengthCatalog.mockImplementation(async (_locale, refresh) =>
    (refresh ? answer('fresh', 1107, 2014) : answer('stale', 1107)));
  await vi.advanceTimersByTimeAsync(24 * 3_600_000);
  expect(await open()).toEqual([1107, 2014]);
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/* 关掉年度回顾请柬不是「这一年再也进不去」：收成胶囊，点一下能回来。 */
vi.mock('../../lib/currentDay', () => ({ today: () => new Date(2026, 11, 20, 12) }));
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('收起后仍在季节里、能放回来', async () => {
  const { useRecapInvite } = await import('../useRecapInvite');
  const invite = useRecapInvite();
  expect([invite.inSeason.value, invite.folded.value]).toEqual([true, false]);
  await invite.dismiss();
  expect([invite.inSeason.value, invite.folded.value]).toEqual([true, true]);
  await invite.restore();
  expect([invite.folded.value, invite.flying.value]).toEqual([false, false]);
});

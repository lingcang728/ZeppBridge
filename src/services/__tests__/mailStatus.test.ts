import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

const answer = { first_letter_id: null as number | null };
vi.mock('../../lib/bridge', () => ({ backend: { dataLettersMailStatus: vi.fn(async () => ({ ...answer })) }, isDesktop: () => true }));
vi.mock('../../composables/useSyncController', () => ({ useSyncController: () => ({ dataRevision: ref(0) }) }));
vi.mock('../letterBox', () => ({ hasNewAuthorReply: () => false, loadLetterBox: async () => undefined }));

const store = new Map<string, string>();
vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } });
vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' });

const load = async () => {
  vi.resetModules();
  const mail = await import('../mailStatus');
  const { mailState } = await import('../mailState');
  mail.startMailWatch();
  await mail.refreshMail();
  await nextTick();
  return { ...mail, mailState };
};

describe('来信提醒：第一封来信', () => {
  beforeEach(() => { store.clear(); Object.assign(answer, { first_letter_id: null }); });

  it('老库没有这一封：不提醒', async () => {
    const { mailState } = await load();
    expect(mailState).toMatchObject({ tab: null, first: false });
  });

  it('寄到了就一直提醒，拆开以后不再提醒，重开应用也记得', async () => {
    answer.first_letter_id = 1;
    const { mailState, markFirstSeen } = await load();
    expect(mailState).toMatchObject({ tab: 'letters', first: true });
    markFirstSeen(1);
    await nextTick();
    expect(mailState).toMatchObject({ tab: null, first: false });
    expect((await load()).mailState.first).toBe(false);
  });
});

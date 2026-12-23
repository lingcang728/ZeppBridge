import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { invoke, listen } from '../../lib/bridge/ipc';
import { DesktopUnavailableError } from '../../lib/bridge/errors';
import { installWebRuntime } from '../runtime';

const reply = (status: number, body: unknown) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

describe('web runtime', () => {
  beforeAll(() => {
    // 测试环境是 node：给一个最小的 window。
    Object.assign(globalThis, { window: { location: { pathname: '/', search: '' } } });
    installWebRuntime();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends a command as a same-origin POST and returns the plain JSON', async () => {
    const fetchMock = reply(200, [{ bpm: 60 }]);
    await expect(invoke('get_heart_rate_series', { hours: 24 })).resolves.toEqual([{ bpm: 60 }]);
    expect(fetchMock).toHaveBeenCalledWith('/ipc/get_heart_rate_series', expect.objectContaining({
      method: 'POST', body: '{"hours":24}', credentials: 'same-origin',
    }));
  });

  it('turns an unsupported command into DesktopUnavailableError', async () => {
    reply(501, { code: 'err.web.unsupported', message: '' });
    await expect(invoke('sync_now')).rejects.toBeInstanceOf(DesktopUnavailableError);
  });

  it('passes a command error on with its code', async () => {
    reply(422, { code: 'err.core.database', message: 'x' });
    await expect(invoke('get_app_status')).rejects.toMatchObject({ code: 'err.core.database' });
  });

  it('answers questions about this computer and event subscriptions without a request', async () => {
    const fetchMock = reply(500, {});
    await expect(invoke('app_is_ready')).resolves.toBe(true);
    const unlisten = await listen('sync://progress', () => undefined);
    unlisten();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses plugin calls (files, dialogs, clipboard) without a request', async () => {
    const fetchMock = reply(200, {});
    await expect(invoke('plugin:dialog|open')).rejects.toBeInstanceOf(DesktopUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

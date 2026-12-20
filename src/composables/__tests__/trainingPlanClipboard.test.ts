import { expect, it, vi } from 'vitest';
import { backend } from '../../lib/bridge';
import { useTrainingPlan } from '../useTrainingPlan';

vi.mock('../../lib/bridge', () => ({
  backend: { readClipboardText: vi.fn() },
  toUserMessage: (error: string) => error,
}));

it('handles an empty native clipboard like empty text without masking other failures', async () => {
  const plan = useTrainingPlan();
  const read = vi.mocked(backend.readClipboardText);
  read.mockRejectedValueOnce('The clipboard contents were not available in the requested format or the clipboard is empty.');
  expect(await plan.readClipboardPlan()).toBeNull();
  expect(plan.notice.value).toEqual({ kind: 'clipboard_not_a_plan' });
  read.mockRejectedValueOnce('Permission denied');
  expect(await plan.readClipboardPlan()).toBeNull();
  expect(plan.notice.value).toEqual({ kind: 'error', text: 'Permission denied' });
});

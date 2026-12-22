import { effectScope, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { expect, it, vi } from 'vitest';
import { useRecordParam } from '../useRecordParam';

it('打开一次就把 record 从地址里拿掉，返回时不再弹', async () => {
  const page = { template: '<i />' };
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: page }, { path: '/workouts', component: page }] });
  const open = vi.fn();
  const scope = effectScope();
  scope.run(() => useRecordParam(router, open));
  await router.push('/?record=home&theme=dark');
  await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/?theme=dark'));
  await router.push('/workouts');
  router.back();
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'));
  await nextTick();
  expect(open).toHaveBeenCalledExactlyOnceWith('home');
  scope.stop();
});

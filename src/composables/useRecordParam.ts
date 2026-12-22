/**
 * 地址里的 `?record=<面板>`：打开今日日记对应的那一页，然后马上把这个参数拿掉。
 * 留在地址里的话，去别的页再返回，概览会把日记又弹一次。其他参数和锚点不动。
 */
import { watch } from 'vue';
import type { Router } from 'vue-router';
import { isRecordPanel, type RecordPanel } from './useDayJournal';

export const useRecordParam = (router: Router, open: (panel: RecordPanel) => void) => watch(
  () => router.currentRoute.value.query.record,
  (value) => {
    if (!isRecordPanel(value)) return;
    open(value);
    void router.isReady().then(() => {
      const { path, hash, query: { record, ...query } } = router.currentRoute.value;
      if (record !== undefined) return router.replace({ path, query, hash });
    });
  },
  { immediate: true },
);

import { onScopeDispose, watch, type Ref } from 'vue';

const STAY_MS = 6000;

/** 「已保存」「已导出 N 行」这种说完就过时的话：6 秒后自己收起。`brief` 返回 false 的（还要人去处理的）一直留着。 */
export const useBriefNote = <T>(note: Ref<T>, empty: T, brief: (value: T) => boolean = () => true): void => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(note, (value) => {
    clearTimeout(timer);
    if (value && brief(value)) timer = setTimeout(() => { note.value = empty; }, STAY_MS);
  });
  onScopeDispose(() => clearTimeout(timer));
};

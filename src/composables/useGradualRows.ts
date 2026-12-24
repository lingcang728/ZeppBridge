import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue';
import { afterMotion, nextSlot } from '../lib/motion/budget';

/**
 * 长列表（睡眠、运动）一页有 200 行：先挂满一屏，其余的等展开动画放完再一小批一小批补。
 * 一次全挂的话，首帧要排几百毫秒，卡片就停在半路。
 */
const BATCH = 8;

// 用户正在滚、而且已挂的行离底还有一屏多时，这一批先缓一缓：挂一批行在降速下就是一个长任务，落在滚动帧里就是一下顿。
const scrollingFar = () => {
  if (!document.documentElement.hasAttribute('data-scrolling')) return false;
  const main = document.getElementById('main-content');
  return !!main && main.scrollHeight - main.scrollTop - main.clientHeight > main.clientHeight * 1.5;
};

export function useGradualRows<T>(items: Ref<readonly T[]>, rowHeight: number) {
  /** null = 全挂上了。 */
  const limit = ref<number | null>(Math.ceil(window.innerHeight / rowHeight) + 4);
  const rendered = computed(() => (limit.value === null ? items.value : items.value.slice(0, limit.value)));
  const rendering = computed(() => rendered.value.length < items.value.length);
  let generation = 0;
  let filling = false;
  let active = false;

  const fill = () => {
    if (!active || !items.value.length || limit.value === null || filling) return;
    filling = true;
    const mine = ++generation;
    const addRows = () => {
      if (generation !== mine) return;
      if (scrollingFar()) {
        window.setTimeout(() => nextSlot(addRows), 180);
        return;
      }
      const next = (limit.value ?? 0) + BATCH;
      if (next >= items.value.length) {
        limit.value = null;
        filling = false;
      } else {
        limit.value = next;
        nextSlot(addRows);
      }
    };
    afterMotion(() => nextSlot(addRows));
  };
  const start = () => { active = true; fill(); };
  const stop = () => { active = false; generation += 1; filling = false; };
  watch(() => items.value.length, fill);
  onMounted(start);
  onActivated(start);
  onDeactivated(stop);
  onBeforeUnmount(stop);

  /** 要跳到远处的某一行、或换成月档 / 年档：全部挂上。 */
  const showAll = () => { limit.value = null; };
  return { rendered, rendering, showAll };
}

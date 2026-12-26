/* 看关联的数据：打开面板之前就读好，面板一出来就是全高，不会先塌成一条再撑开。 */
import { shallowRef } from 'vue';
import { backend, toUserMessage } from '../../lib/bridge';
import type { DayLinks } from '../../types/dailyLog';

export const linksData = shallowRef<DayLinks | null>(null);
export const linksError = shallowRef('');
/** 最多让人等这么久：读得再慢，点下去也要有反应。 */
const WAIT_MS = 400;

const read = () => backend.dayLinks().then(
  (next) => { linksError.value = ''; if (JSON.stringify(next) !== JSON.stringify(linksData.value)) linksData.value = next; },
  (cause: unknown) => { if (!linksData.value) linksError.value = toUserMessage(cause, ''); },
);
/** 读过的先用着，新的在后面换上；第一次才等。 */
export const readLinks = async () => {
  const reading = read();
  if (!linksData.value) await Promise.race([reading, new Promise((resolve) => { window.setTimeout(resolve, WAIT_MS); })]);
};

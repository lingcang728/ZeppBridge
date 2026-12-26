import { onBeforeUnmount, watch } from 'vue';
import { useRoute } from 'vue-router';
import { onMotionEscape } from '../../lib/motion/interrupt';
import type { SettingsCardId } from '../../views/settings/cards';

/** 收起整张卡的动画放完要这么久，之后再复位，免得卡还在往回缩时里面先变了样。 */
const AFTER_CLOSE_MS = 900;

/**
 * 设置卡里又往里走了一步（换机那一页、「藏起来」的确认）：Esc 先退这一步，不把整张卡关掉；
 * 离开这张卡以后也退回去——卡的内容是缓存着的，不退的话下次打开还停在里面。
 */
export const useCardStep = (card: SettingsCardId, open: () => boolean, back: () => void): void => {
  const route = useRoute();
  const here = () => route.path === `/settings/${card}`;
  const release = onMotionEscape(() => {
    if (!here() || !open() || document.querySelector('[data-modal-dialog]')) return false;
    back();
    return true;
  });
  let timer = 0;
  watch(here, (now) => {
    window.clearTimeout(timer);
    if (!now && open()) timer = window.setTimeout(back, AFTER_CLOSE_MS);
  });
  onBeforeUnmount(() => { release(); window.clearTimeout(timer); });
};

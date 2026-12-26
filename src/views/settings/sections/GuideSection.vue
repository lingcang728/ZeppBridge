<script setup lang="ts">
/* 设置里的「新手引导」卡：一张地图，走过的章节亮着，点一处就去看（都在示例沙盒里跑，见 lib/tour/sandbox.ts），
   以及让各板块第一次打开时的就地讲解全部再来一遍。 */
import { ref } from 'vue';
import FoldTransition from '../../../components/FoldTransition.vue';
import Icon from '../../../components/Icon.vue';
import TourMap from '../../../components/tour/TourMap.vue';
import { launchSandbox } from '../../../composables/useTour';
import { ALL_CHAPTERS, type TourChapterId } from '../../../lib/tour/chapters';
import { forgetSeen } from '../../../lib/tour/sandbox';
import { refreshCardFacts, seenTours as seen } from '../../../composables/settings/cardFacts';
import { useTourText } from '../../../components/tour/tour.i18n';

const t = useTourText();
const resetDone = ref(false);

/* 看完回到这张卡。 */
const look = (chapter: TourChapterId) => launchSandbox([chapter], { ret: '/settings/guide' });
const resetAll = () => {
  forgetSeen([...ALL_CHAPTERS]);
  refreshCardFacts();
  resetDone.value = true;
};
</script>

<template>
  <section class="s-section">
    <TourMap :seen="seen" @pick="look" />
    <div class="s-list">
      <div class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ t.resetAll }}</span>
          <FoldTransition><span v-if="resetDone" class="s-row-sub" role="status">{{ t.resetAllDone }}</span></FoldTransition>
        </div>
        <div class="s-row-control">
          <button type="button" class="button secondary" :disabled="resetDone" :aria-label="t.resetAll" :title="t.resetAll" @click="resetAll"><Icon name="refresh" :size="14" /></button>
        </div>
      </div>
    </div>
  </section>
</template>

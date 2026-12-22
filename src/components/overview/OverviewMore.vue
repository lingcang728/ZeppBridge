<script setup lang="ts">
/* 概览主卡下面的其余区块：这一周、训练状态、年轮、数据来源。
 * 直接摊开，不再收成卡包——概览本来就是来「多看一眼」的地方，让人先点开才看得到
 * 是多此一举。每一块自己都有卡头和标题，这里只管排布。
 *
 * 「我关注」选了区块时，训练那张入口卡排进上面的主卡格子（选中的模块靠前），
 * 这里就不重复摆一份；没选时维持原位。 */
import WeeklyReportCard from '../WeeklyReportCard.vue';
import SourcesStrip from './SourcesStrip.vue';
import RingsSeasonCard from './RingsSeasonCard.vue';
import StatusEntryCard, { type EntryFact } from './StatusEntryCard.vue';
import { vReveal } from '../../lib/motion/scrollReveal';

type Entry = {
  /** 每一项带自己的最新值和近 7 天形状。 */
  facts: EntryFact[];
  /** 小线画的是哪段时间，或没有数据时的一句说明。 */
  caption: string | null;
  /** 点了去哪；整张都是灰态时是去连接。 */
  to: string;
  aria: string;
};
withDefaults(defineProps<{
  training: Entry;
  trainingTitle: string;
  /** 没选「我关注」时入口卡在这里；选了时它们排进主卡格子，这里不再摆。 */
  showEntries?: boolean;
}>(), { showEntries: true });
</script>

<template>
  <div class="overview-more">
    <WeeklyReportCard v-reveal />
    <StatusEntryCard v-if="showEntries" v-reveal :to="training.to" tone="training" icon="training-load" :aria-label="training.aria" :title="trainingTitle"
      :facts="training.facts" :caption="training.caption" />
    <RingsSeasonCard v-reveal />
    <!-- 履历从运动页的「年」档进（/workouts?zoom=year），概览不再挂入口。 -->
    <SourcesStrip v-reveal />
  </div>
</template>

<style scoped>
.overview-more { display: grid; gap: 16px; min-width: 0; container-type: inline-size; }
</style>

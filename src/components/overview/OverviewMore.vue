<script setup lang="ts">
/* 概览主卡下面的其余区块：这一周、年轮、数据来源。直接摊开，不收成卡包。
 * 每一块自己都有卡头和标题，这里只管排布。 */
import WeeklyReportCard from '../WeeklyReportCard.vue';
import SourcesStrip from './SourcesStrip.vue';
import RingsSeasonCard from './RingsSeasonCard.vue';
import { vReveal } from '../../lib/motion/scrollReveal';
</script>

<template>
  <div class="overview-more">
    <WeeklyReportCard v-reveal />
    <RingsSeasonCard v-reveal />
    <!-- 履历从运动页的「年」档进（/workouts?zoom=year），概览不再挂入口。 -->
    <SourcesStrip v-reveal />
  </div>
</template>

<style scoped>
.overview-more { display: grid; gap: 16px; min-width: 0; container-type: inline-size; }
</style>

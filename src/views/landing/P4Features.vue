<script setup lang="ts">
import { computed } from 'vue';
import FeatureChapter from './FeatureChapter.vue';
import type { P4Copy } from './p4Copy';
import type { LandingLocale } from '../../composables/useLandingLocale';

const props = defineProps<{ copy: P4Copy; locale: LandingLocale }>();
/* 睡眠并进「看懂」这一章当一项（紧跟「你的常态」，后面就是运动），不再在章节底下另摆一对小预览。 */
const chapters = computed(() => props.copy.chapters.map((chapter) => {
  if (chapter.id !== 'records' || chapter.points.some(point => point.id === 'sleep')) return chapter;
  const points = [...chapter.points];
  const at = points.findIndex(point => point.id === 'workouts');
  points.splice(at < 0 ? points.length : at, 0, { id: 'sleep', title: props.copy.records.sleep.title, text: props.copy.records.sleep.text, scene: 'sleep' });
  return { ...chapter, points };
}));
const anchors = (id: string) => (id === 'records' ? { 'record-sleep': 'sleep', 'record-workouts': 'workouts' } : undefined);
</script>

<template>
  <FeatureChapter v-for="(chapter, index) in chapters" :key="chapter.id" :chapter="chapter" :index="index" :locale="locale" :anchors="anchors(chapter.id)" />
</template>

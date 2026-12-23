<script setup lang="ts">
/**
 * 「今日一问」缩小后的小胶囊：挂在概览「今天」标题行右边，当天有效。
 *
 * 形变由卡那头放（SuggestCards，lib/motion/chipFlight.ts），飞的时候胶囊藏着，板落定、撤掉的同一帧它亮出来。
 * 点胶囊：标上「从胶囊长回来」，把卡放回去，卡那头接着放形变。设置里把「今日一问」整个关掉时胶囊也不出。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import MiniChip from './MiniChip.vue';
import { suggestAvailable, suggestChip, suggestMorph, useSuggestCards } from '../../composables/useSuggestCards';
import { reducedMotion } from '../../lib/motion/cards';
import { useSuggestText } from './suggest.i18n';

const t = useSuggestText();
const prefs = useSuggestCards();
const chip = ref<InstanceType<typeof MiniChip> | null>(null);
const present = computed(() => prefs.enabled() && suggestAvailable.value);
const shown = computed(() => present.value && suggestMorph.value === 'idle' && prefs.minimized());
watch(chip, (value) => { suggestChip.value = value?.el ?? null; }, { flush: 'post' });
onBeforeUnmount(() => { suggestChip.value = null; });

const restore = () => {
  if (!shown.value || suggestMorph.value !== 'idle') return;
  if (!reducedMotion()) suggestMorph.value = 'from-chip';
  prefs.restore();
};
</script>

<template>
  <MiniChip v-if="present" ref="chip" icon="spark" :label="t.aria" :title="t.restore" :shown="shown" @restore="restore" />
</template>

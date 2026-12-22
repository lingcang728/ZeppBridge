<script setup lang="ts">
/**
 * 「今日一问」「上一周」缩小后的小胶囊：挂在概览「今天」标题行右边（今日一问当天有效，上一周整周有效）。
 *
 * 形变由卡那头放（SuggestCards，lib/motion/chipFlight.ts），飞的时候胶囊藏着，板落定、撤掉的同一帧它亮出来。
 * 点胶囊：标上「从胶囊长回来」，把卡放回去，卡那头接着放形变。设置里把「今日一问」整个关掉时胶囊也不出。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import MiniChip from './MiniChip.vue';
import { suggestAvailable, suggestChip, suggestMorph, suggestMorphKind, useSuggestCards, weekChip, weekKey, weekUp } from '../../composables/useSuggestCards';
import { reducedMotion } from '../../lib/motion/cards';
import { useSuggestText } from './suggest.i18n';

const props = withDefaults(defineProps<{ kind?: 'today' | 'week' }>(), { kind: 'today' });
const t = useSuggestText();
const isWeek = computed(() => props.kind === 'week');
const holder = props.kind === 'week' ? weekChip : suggestChip;
const prefs = useSuggestCards();
const chip = ref<InstanceType<typeof MiniChip> | null>(null);
const present = computed(() => prefs.enabled() && (isWeek.value ? weekKey.value !== null : suggestAvailable.value));
const flying = computed(() => suggestMorph.value !== 'idle' && suggestMorphKind.value === props.kind);
const shown = computed(() => present.value && !flying.value && (isWeek.value ? !weekUp.value : prefs.minimized()));
watch(chip, (value) => { holder.value = value?.el ?? null; }, { flush: 'post' });
onBeforeUnmount(() => { holder.value = null; });

const label = computed(() => (isWeek.value ? t.value.week.restore : t.value.restore));
const restore = () => {
  if (!shown.value || suggestMorph.value !== 'idle') return;
  if (!reducedMotion()) { suggestMorphKind.value = props.kind; suggestMorph.value = 'from-chip'; }
  if (isWeek.value) { weekUp.value = true; return; }
  prefs.restore();
};
</script>

<template>
  <MiniChip v-if="present" ref="chip" :icon="isWeek ? 'week-bars' : 'spark'" :label="isWeek ? t.week.aria : t.aria" :title="label" :shown="shown" @restore="restore" />
</template>

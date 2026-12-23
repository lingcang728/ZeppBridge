<script setup lang="ts">
/**
 * 一句结论逐词落下：`play` 变 true（或挂上时就是 true）放一遍，别的时候就是普通文字。
 * 位置一开始就占好，不会边放边挤；只动 transform / opacity。读屏读到的始终是整句。
 * 句子再长也在差不多的时间里放完：词多了就排得更密。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { intlLocale } from '../i18n';
import { lessMotion } from '../lib/motion/lessMotion';
import { phrasesOf } from '../lib/motion/phrases';
import { paced } from '../lib/motion/timing';

const props = withDefaults(defineProps<{ text: string; play?: boolean; /** 等多久再开始（毫秒）。 */ delay?: number }>(), { play: false, delay: 0 });
const WORD_MS = paced(420);
const GAP_MS = paced(55);
const SPREAD_MS = paced(520);
const root = ref<HTMLElement | null>(null);
const words = computed(() => phrasesOf(props.text, intlLocale()).map((word) => ({ word: word.trimEnd(), space: /\s$/.test(word) })));

const build = async () => {
  if (!props.play || lessMotion()) return;
  await nextTick();
  const pieces = [...(root.value?.querySelectorAll<HTMLElement>('.piece') ?? [])];
  const gap = Math.min(GAP_MS, SPREAD_MS / Math.max(1, pieces.length));
  pieces.forEach((piece, index) => piece.animate(
    [{ opacity: 0, transform: 'translateY(.55em)' }, { opacity: 1, transform: 'none' }],
    { duration: WORD_MS, delay: props.delay + index * gap, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' },
  ));
};
watch(() => props.play, build);
onMounted(build);
</script>

<template>
  <span ref="root"><span class="sr-only">{{ text }}</span><span aria-hidden="true"><template v-for="(one, index) in words" :key="index"><span class="piece">{{ one.word }}</span>{{ one.space ? ' ' : '' }}</template></span></span>
</template>

<style scoped>
.piece { display: inline-block; }
</style>

<script setup lang="ts">
/* 老虎机式的数字：`play` 变 true 时每一位一起转，从左到右一位位慢慢停住。转多久由 `ms` 定，几行数字给不同的 `ms` 就会逐行揭晓。
   字符串怎么拆成格和 RollingNumber 一样（lib/motion/rolling.ts）。占位的数字一直在排版里，转的带子叠在上面，停下前后宽度不变。
   只动 transform；停下后带子就拆掉。读屏读到的始终是完整的值。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { lessMotion } from '../../lib/motion/lessMotion';
import { rollingSlots } from '../../lib/motion/rolling';
import { paced } from '../../lib/motion/timing';

const props = withDefaults(defineProps<{ value: string; play: boolean; delay?: number; ms?: number }>(), { delay: 0, ms: 1400 });
const ROWS = 31;
const EACH_MS = 150;
const EASE = 'cubic-bezier(.16, .56, .16, 1)';
const slots = computed(() => rollingSlots(props.value));
const root = ref<HTMLElement | null>(null);
const rolling = ref(false);
let animations: Animation[] = [];
let done = false;

const roll = async () => {
  if (done || !props.play) return;
  done = true;
  if (lessMotion()) return;
  rolling.value = true;
  await nextTick();
  const strips = [...(root.value?.querySelectorAll<HTMLElement>('.strip') ?? [])];
  animations = strips.map((strip, index) => strip.animate(
    [{ transform: `translateY(${-100 * (ROWS - 1 - (index * 3) % 7) / ROWS}%)` }, { transform: 'none' }],
    { duration: paced(props.ms + index * EACH_MS), delay: paced(props.delay), easing: EASE, fill: 'backwards' },
  ));
  await Promise.all(animations.map((one) => one.finished.catch(() => undefined)));
  rolling.value = false;
};
watch(() => props.play, roll);
onMounted(roll);
onBeforeUnmount(() => { for (const one of animations) one.cancel(); });
</script>

<template>
  <span ref="root" class="slot-value"><span class="sr-only">{{ value }}</span><span aria-hidden="true"><template v-for="slot in slots" :key="slot.key"><span
    v-if="slot.digit !== null" class="digit"><span :class="{ gone: rolling }">{{ slot.text }}</span><span v-if="rolling" class="strip"><span v-for="row in ROWS" :key="row">{{ (slot.digit + row - 1) % 10 }}</span></span></span><template
      v-else>{{ slot.text }}</template></template></span></span>
</template>

<style scoped>
.slot-value { white-space: pre; }
/* clip-path 只露一格；不用 overflow，免得基线掉到底边。 */
.digit { position: relative; display: inline-block; clip-path: inset(0); }
.gone { visibility: hidden; }
.strip { position: absolute; inset: 0 0 auto; display: flex; flex-direction: column; align-items: center; }
</style>

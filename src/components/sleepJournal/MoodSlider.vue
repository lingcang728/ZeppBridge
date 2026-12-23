<script setup lang="ts">
/**
 * 心情滑杆：一张脸、一条会流动的轨道（FlowSlider）。拖着走时脸的表情、名字的颜色和轨道的颜色一起连续地变，松手吸到最近一档才算选上。
 * 今天的心情（DayMood）和醒来的心情（MoodRow）都是它。
 *
 * 没选过时圆钮停在正中、脸是灰的；选上以后右边一枚小叉清掉。
 * `compact`：睡眠列表的浮层、今日一问那一条这类窄地方用，脸自己就是圆钮。
 */
import { computed, ref } from 'vue';
import FlowSlider from '../FlowSlider.vue';
import Icon from '../Icon.vue';
import MoodFace from './MoodFace.vue';
import { moodTone } from './journalCodes';
import { useSleepJournalText } from './sleepJournal.i18n';

const props = defineProps<{
  /** 第几档（0–4）；没选是 null。 */
  modelValue: number | null;
  names: readonly string[];
  label: string;
  size: number;
  /** 名字上面写一行问的是什么；卡片标题已经问过就不写。 */
  asked?: boolean;
  compact?: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [number | null] }>();
const t = useSleepJournalText();

const last = computed(() => props.names.length - 1);
const at = ref(props.modelValue ?? last.value / 2);
const held = ref(false);
const picked = computed(() => held.value || props.modelValue !== null);
const near = computed(() => Math.min(last.value, Math.max(0, Math.round(at.value))));
const level = computed(() => Math.min(last.value, Math.max(0, at.value)));
const color = computed(() => `rgb(${moodTone(level.value).join(' ')})`);
const slide = (to: number, down: boolean) => { at.value = to; held.value = down; };
</script>

<template>
  <div :class="['mood-slider', { compact, picked }]" :style="{ '--mood': color }">
    <MoodFace v-if="!compact" class="big" :level="level" :size="size" />
    <p class="says" aria-hidden="true">
      <small v-if="asked">{{ label }}</small>
      <!-- 五个名字叠在同一格里：谁露出来都不改宽度，旁边的滑杆不会跟着挪。先走后来，两个词不叠在一起。 -->
      <span class="names">
        <b v-for="(name, index) in names" :key="index" :class="{ on: picked && near === index }">{{ name }}</b>
        <i v-if="!compact" :class="{ on: !picked }">{{ names[0] }} – {{ names[last] }}</i>
      </span>
    </p>
    <FlowSlider class="track" :model-value="modelValue" :steps="names.length" :tone="moodTone" :label="label" :value-text="picked ? names[near]! : '—'"
      :height="compact ? size : 40" :disabled="disabled" @slide="slide" @update:model-value="emit('update:modelValue', $event)" @clear="emit('update:modelValue', null)">
      <MoodFace v-if="compact" class="face" :level="level" :size="size" />
    </FlowSlider>
    <button type="button" class="clear" :disabled="disabled || modelValue === null" :aria-label="t.clearMood" :title="t.clearMood" @click="emit('update:modelValue', null)"><Icon name="x" :size="14" /></button>
  </div>
</template>

<style scoped>
.mood-slider { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; min-width: 0; }
.big, .face { transition: filter 260ms ease, opacity 260ms ease; }
.mood-slider:not(.picked) .big, .mood-slider:not(.picked) .face { filter: grayscale(1); opacity: .6; }
.says { display: grid; flex: 0 1 auto; gap: 2px; min-width: 0; margin: 0; }
small { color: var(--muted); font-size: var(--fs-sm); line-height: 1.3; }
.names { display: grid; align-items: center; justify-items: start; }
.names > * { grid-area: 1 / 1; min-width: 0; font-style: normal; line-height: 1.25; opacity: 0; transition: opacity 90ms ease; }
.names .on { opacity: 1; transition: opacity 170ms ease 80ms; }
b { color: color-mix(in srgb, var(--mood) 58%, var(--ink)); font-size: 25px; font-weight: 700; }
i { color: var(--subtle); font-size: var(--fs-md); }
.track { flex: 1 1 220px; }
.clear { display: grid; width: 32px; height: 32px; flex: none; margin-left: -8px; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; transition: opacity 200ms ease, background var(--dur-fast) ease; }
.clear:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); }
.clear:disabled { opacity: 0; pointer-events: none; }
.clear:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.compact { flex-wrap: nowrap; gap: 8px 12px; }
.compact .says { order: 2; }
.compact b { font-size: var(--fs-md); }
.compact .track { flex: 1 1 150px; }
.compact .clear { order: 3; width: 28px; height: 28px; }

@media (max-width: 620px) {
  .mood-slider:not(.compact) .says { flex: 1; }
  .mood-slider:not(.compact) .track { order: 4; flex-basis: 100%; }
}
@media (prefers-reduced-motion: reduce) { .big, .face, .names > *, .clear { transition: none; } }
</style>

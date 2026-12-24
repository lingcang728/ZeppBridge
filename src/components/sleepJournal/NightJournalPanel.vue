<script setup lang="ts">
/**
 * 睡眠详情页「这一晚」旁边那张卡：睡前日志（醒来的脸和心情、带名字的睡前标签）。没记就是一枚「+」。
 * 整张卡点一下就地弹出浮层改（点一下就存，和首页打卡、睡眠列表上的标记是同一份）。
 */
import { computed, ref, watch } from 'vue';
import GlassPopover from '../GlassPopover.vue';
import Icon from '../Icon.vue';
import BedtimeIcon from './BedtimeIcon.vue';
import MoodFace from './MoodFace.vue';
import MoodRow from './MoodRow.vue';
import BedtimeTray from './BedtimeTray.vue';
import { MOODS, sortCodes, TAG_BY_CODE } from './journalCodes';
import { useSleepJournalText } from './sleepJournal.i18n';
import { isBlank, useSleepJournal } from '../../composables/useSleepJournal';
import type { BedtimeCode, WakeMood } from '../../types/sleepJournal';

const props = defineProps<{
  /** 醒来那天（睡前日志按它记）。 */
  date: string;
  /** 浮层标题。 */
  label: string;
}>();
const t = useSleepJournalText();
const store = useSleepJournal();
const button = ref<HTMLElement | null>(null);
const open = ref(false);
const titleId = `night-panel-${props.date}`;

watch(() => props.date, (day) => { void store.loadRange(day, day); }, { immediate: true });

const entry = computed(() => store.entries.value.get(props.date) ?? null);
const blank = computed(() => isBlank(entry.value));
const mood = computed(() => entry.value?.mood ?? null);
const tags = computed(() => entry.value?.behaviors ?? []);
const moodName = computed(() => {
  const key = MOODS.find((m) => m.code === mood.value)?.key;
  return key ? t.value.mood[key] : '';
});
const tagList = computed(() => tags.value.map((code) => TAG_BY_CODE.get(code)!).filter(Boolean));

/** 没记的时候，「+」旁边淡淡地摆几样睡前会做的事。 */
const HINTS: BedtimeCode[] = ['2', '3', '4', '5'];

const setMood = (next: WakeMood | null) => { store.saveSoon(props.date, tags.value, next); };
const toggle = (code: BedtimeCode) => {
  const next = tags.value.includes(code) ? tags.value.filter((c) => c !== code) : sortCodes([...tags.value, code]);
  store.saveSoon(props.date, next, mood.value);
};
</script>

<template>
  <section class="night-panel" :aria-label="t.beforeBed">
    <button ref="button" type="button" :class="['np-journal', { blank }]" :aria-label="blank ? t.markAdd : t.markEdit" :aria-expanded="open" @click="open = true">
      <span class="np-title">{{ t.beforeBed }}<Icon v-if="!blank" name="chevron-right" :size="16" /></span>
      <span v-if="blank" class="np-blank" aria-hidden="true"><Icon name="plus" :size="18" /><BedtimeIcon v-for="code in HINTS" :key="code" :code="code" :size="24" /></span>
      <template v-else>
        <span v-if="mood" class="np-mood"><MoodFace :code="mood" :size="40" /><b>{{ moodName }}</b></span>
        <span v-if="tagList.length" class="np-tags">
          <span v-for="tag in tagList" :key="tag.code" class="np-tag" :style="{ '--chip-tone': tag.color }"><BedtimeIcon :code="tag.code" :size="20" />{{ t.tag[tag.key] }}</span>
        </span>
      </template>
    </button>
    <GlassPopover v-if="open" :anchor="button" :labelledby="titleId" :width="380" @close="open = false">
      <div class="np-pop" data-pop-item>
        <h4 :id="titleId">{{ label }}</h4>
        <MoodRow :model-value="mood" :size="34" @update:model-value="setMood" />
        <BedtimeTray :selected="tags" @toggle="toggle" />
      </div>
    </GlassPopover>
  </section>
</template>

<style scoped>
.night-panel { display: grid; overflow: hidden; border-radius: var(--radius-lg); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.np-journal { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 18px 20px; border: 0; background: transparent; color: var(--ink); font: inherit; text-align: start; cursor: pointer;
  transition: background var(--dur-fast, 140ms) ease; }
.np-journal:hover { background: color-mix(in srgb, var(--ink) 3%, transparent); }
.np-journal:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; border-radius: var(--radius-lg); }
.np-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--muted); font-size: var(--fs-sm); }
.np-title :deep(svg) { flex: none; color: var(--subtle); }
.np-blank { display: flex; flex: 1; align-items: center; justify-content: center; gap: 16px; min-height: 64px; border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--subtle); }
.np-blank :deep(svg:not(:first-child)) { opacity: .42; }
.np-mood { display: inline-flex; align-items: center; gap: 10px; font-size: var(--fs-xl); }
.np-mood b { font-weight: 700; }
.np-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.np-tag { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px 4px 6px; border-radius: 999px;
  background: color-mix(in srgb, var(--chip-tone) 12%, transparent); font-size: var(--fs-sm); font-weight: 600; white-space: nowrap; }
.np-pop { display: grid; gap: 12px; }
.np-pop h4 { margin: 0; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; }
</style>

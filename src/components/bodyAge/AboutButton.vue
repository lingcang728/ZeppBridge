<script setup lang="ts">
/* 「怎么算的」：几句话加出处。每个系数的完整核对表在 docs/reference/body-age.md。 */
import { ref } from 'vue';
import GlassPopover from '../GlassPopover.vue';
import Icon from '../Icon.vue';
import { sentencesOf } from '../../lib/readableText';
import { useBodyAgeText } from './bodyAge.i18n';

const t = useBodyAgeText();
const open = ref(false);
const button = ref<HTMLElement | null>(null);
/** 文献名不翻译。 */
const STUDIES = ['Windred 2024 (Sleep)', 'Paluch 2022 (Lancet Public Health)', 'Arem 2015, Gebel 2015 (JAMA Intern Med)', 'Momma 2022 (Br J Sports Med)', 'Kodama 2009 (JAMA)', 'Zhang 2016 (CMAJ)', 'Levine 2018 (Aging)'];
</script>

<template>
  <button ref="button" type="button" class="about" :title="t.aboutLabel" :aria-label="t.aboutLabel" aria-haspopup="dialog" :aria-expanded="open" @click="open = true"><Icon name="help" :size="16" /></button>
  <GlassPopover v-if="open" :anchor="button" labelledby="body-age-about" :width="400" @close="open = false">
    <h2 id="body-age-about" data-pop-item>{{ t.aboutLabel }}</h2>
    <section data-pop-item><p v-for="(line, index) in sentencesOf(t.aboutHow)" :key="index">{{ line }}</p></section>
    <section data-pop-item><h3>{{ t.aboutLimitsLabel }}</h3><p v-for="(line, index) in [...sentencesOf(t.aboutLimits), t.blood.separate]" :key="index">{{ line }}</p></section>
    <section data-pop-item><h3>{{ t.sources }}</h3><p v-for="study in STUDIES" :key="study" class="study">{{ study }}</p></section>
  </GlassPopover>
</template>

<style scoped>
.about { display: inline-grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 999px; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); cursor: pointer; }
.about:hover { color: var(--ink); }
.about:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 拖着浮层走的时候不顺带把字刷蓝。 */
h2, section { user-select: none; }
h2 { margin: 0 0 10px; font-size: var(--fs-lg); font-weight: 600; }
h3 { margin: 16px 0 6px; color: var(--muted); font-size: var(--fs-sm); font-weight: 600; }
p { margin: 0 0 8px; font-size: var(--fs-sm); line-height: 1.6; }
.study { margin: 0 0 3px; color: var(--muted); font-size: var(--fs-xs); }
</style>

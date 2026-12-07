<script setup lang="ts">
import { ref } from 'vue';
import StageWindow from './StageWindow.vue';
import Icon from '../../components/Icon.vue';
import type { LandingLocale } from '../../composables/useLandingLocale';
import type { LandingCopy } from './types';
import type { JourneyCopy } from './journeyCopy';

defineProps<{ copy: LandingCopy; journey: JourneyCopy; locale: LandingLocale }>();
const emit = defineEmits<{ back: [] }>();
const route = ref('/');
const expanded = ref(false);
const stage = ref<InstanceType<typeof StageWindow>>();
</script>

<template>
  <section id="try-app" class="lp-section interactive-demo" aria-labelledby="demo-title">
    <header class="demo-heading" data-reveal><h2 id="demo-title">{{ journey.demoTitle }}</h2><p class="demo-lead">{{ journey.demoLead }}</p></header>
    <div class="demo-toolbar">
      <button class="demo-back" type="button" @click="emit('back')"><Icon name="arrow-left" :size="16" />{{ journey.back }}</button>
      <button class="reset-demo" type="button" @click="stage?.reset()"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /><path d="M4.5 3.5v4.2h4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>{{ journey.demoReset }}</button>
    </div>
    <StageWindow ref="stage" :route="route" :locale="locale" :copy="copy.hero.stage" :retry-label="copy.rebuild.retry" :active-label="journey.demoStart" :expanded="expanded" @expand="expanded = true" />
  </section>
</template>

<style scoped>
.interactive-demo { padding-top: 136px; }
/* 和设置一段同一套标题：大标题在左、说明在右，底部对齐。窄屏放不下时只在标点处断（keep-all）。 */
.demo-heading { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; gap: 20px 72px; margin-bottom: 40px; }
.demo-heading h2 { margin: 0; font-size: clamp(36px, 3.4vw, 54px); line-height: 1.16; letter-spacing: -.04em; font-weight: 650; text-wrap: balance; word-break: keep-all; }
.demo-lead { max-width: 32em; margin: 0; color: var(--muted); font-size: 18px; line-height: 1.7; text-wrap: pretty; }
/* 两枚各自浮着的胶囊，不再是一整条带边框的横条。 */
.demo-toolbar { position: sticky; top: 12px; z-index: 4; display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px; min-width: 0; pointer-events: none; }
.demo-back, .reset-demo { display: inline-flex; align-items: center; gap: 8px; min-height: 42px; padding: 8px 18px 8px 14px; border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--bg) 80%, transparent); -webkit-backdrop-filter: blur(18px) saturate(1.3); backdrop-filter: blur(18px) saturate(1.3); color: var(--ink); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; pointer-events: auto; transition: background 180ms ease; }
.demo-back:hover, .reset-demo:hover { background: var(--surface); }
.reset-demo { flex: 0 0 auto; color: var(--muted); }
.reset-demo:hover { color: var(--ink); }
@media (max-width: 1000px) { .demo-heading { grid-template-columns: 1fr; } }
@media (max-width: 800px) { .interactive-demo { padding-top: 88px; } .demo-toolbar { flex-wrap: wrap; } .reset-demo { margin-left: auto; } }
</style>

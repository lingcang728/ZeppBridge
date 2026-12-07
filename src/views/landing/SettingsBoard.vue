<script setup lang="ts">
import GlyphTile from '../../components/GlyphTile.vue';
import LiveFrame from './LiveFrame.vue';
import type { DesignIconName } from '../../components/DesignIcon.vue';
import type { LandingLocale } from '../../composables/useLandingLocale';
import type { JourneyCopy } from './journeyCopy';
import type { P4Copy } from './p4Copy';
import { computed } from 'vue';

const props = defineProps<{ journey: JourneyCopy; locale: LandingLocale; p4?: P4Copy }>();
const icons: Record<string, DesignIconName> = {
  mcp: 'structured-data',
  api: 'database',
  timezone: 'browser-login',
  units: 'settings',
  time: 'auto-sync',
  year: 'document',
  range: 'overview',
  events: 'manual-entry',
};
/* 有 P4 文案时：眉题是「设置页」，大标题是「细节，都在设置里。」，说明放在标题右边；
   预览和底下十五张卡之间不再夹一行小标题。 */
const eyebrow = computed(() => (props.p4 ? props.p4.settings.title : ''));
const title = computed(() => props.p4?.settings.summaryTitle ?? props.journey.settingsTitle);
const lead = computed(() => props.p4?.settings.lead ?? props.journey.settingsLead);
const items = computed(() => props.p4?.settings.items ?? props.journey.settings.map(item => ({ ...item, icon: icons[item.id] ?? 'settings' as DesignIconName })));
</script>

<template>
  <section id="connect" class="lp-section settings-board" aria-labelledby="settings-title">
    <header class="settings-head" data-reveal>
      <div><p v-if="eyebrow" class="settings-eyebrow">{{ eyebrow }}</p><h2 id="settings-title">{{ title }}</h2></div>
      <p class="settings-lead">{{ lead }}</p>
    </header>
    <LiveFrame class="settings-media" route="/settings" :locale="locale" :title="eyebrow || title" />
    <ul class="settings-grid">
      <li v-for="item in items" :id="'set-' + item.id" :key="item.id" data-reveal>
        <GlyphTile :name="item.icon" :size="40" />
        <h3>{{ item.title }}</h3>
        <p>{{ item.text }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.settings-board { padding-top: 136px; }
.settings-head { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; gap: 20px 72px; }
.settings-eyebrow { margin: 0 0 18px; color: var(--accent); font-size: 15px; font-weight: 600; letter-spacing: .01em; }
h2 { margin: 0; font-size: clamp(36px, 3.4vw, 54px); line-height: 1.16; letter-spacing: -.04em; font-weight: 650; text-wrap: balance; }
.settings-lead { max-width: 32em; margin: 0; color: var(--muted); font-size: 18px; line-height: 1.7; text-wrap: pretty; }
.settings-media { margin-top: 48px; }
.settings-grid { list-style: none; margin: 64px 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.settings-grid li { display: flex; flex-direction: column; gap: 0; min-width: 0; padding: 26px 26px 28px; border: 1px solid var(--line); border-radius: 22px; background: var(--surface); scroll-margin-top: calc(var(--lp-nav-h) + 16px); }
.settings-grid h3 { margin: 18px 0 8px; font-size: 18px; line-height: 1.4; font-weight: 600; }
.settings-grid p { margin: 0; color: var(--muted); font-size: 16px; line-height: 1.6; text-wrap: pretty; }
@media (max-width: 1000px) { .settings-head { grid-template-columns: 1fr; } .settings-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) { .settings-grid { grid-template-columns: 1fr; } .settings-board { padding-top: 88px; } .settings-grid li { padding: 22px; } }
</style>

<script setup lang="ts">
/* 官网 /year-in-review：左边一句话和下载，右边是真应用的回顾牌，可以直接翻；数据是虚构的。 */
import { computed, onMounted, ref, watch } from 'vue';
import Icon from '../components/Icon.vue';
import { useLandingLocale } from '../composables/useLandingLocale';
import { useMessages } from '../i18n';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { recapYear } from '../lib/recap/season';
import { COPY } from './landing/copy';
import FinalCta from './landing/FinalCta.vue';
import { JOURNEY } from './landing/journeyCopy';
import { scrollToSection, useScrollMotion } from './landing/motion';
import { P4_COPY } from './landing/p4Copy';
import { recapPageMessages } from './landing/recapPage.i18n';
import RecapStage from './landing/RecapStage.vue';
import SiteNav from './landing/SiteNav.vue';
import { useDownloads } from './landing/useDownloads';

const { locale, initializeLocale, setLocale, landingCopyFor } = useLandingLocale();
const copy = computed(() => (locale.value === 'zh' || locale.value === 'en' ? COPY[locale.value] : landingCopyFor(locale.value) ?? COPY.en));
const journey = computed(() => JOURNEY[locale.value]);
const p4 = computed(() => P4_COPY[locale.value] ?? (locale.value === 'zh-TW' ? P4_COPY.zh : undefined));
const t = useMessages(recapPageMessages);
const year = recapYear(dayKey(new Date()));
const downloads = useDownloads(copy);
const page = ref<HTMLElement | null>(null);
useScrollMotion(page);

/** 顶栏里除了下载，别的段落都在首页。 */
const go = (id: string) => {
  if (id === 'download') scrollToSection(id, 'none');
  else window.location.assign(id === 'top' ? '/' : `/#${id}`);
};
/* 语言层换语言、语言包到货时都会写一遍首页的标题，这里排在它后面写自己的。 */
const describe = () => {
  document.title = t.value.documentTitle(year);
  document.querySelector('meta[name="description"]')?.setAttribute('content', `${t.value.lead} ${t.value.local}`);
};
watch([locale, () => landingCopyFor(locale.value), t], describe, { flush: 'post' });
onMounted(() => { initializeLocale(); describe(); void downloads.load(); });
</script>

<template>
  <div id="top" ref="page" class="lp">
    <a class="lp-skip" href="#download">{{ journey.nav.download }}</a>
    <SiteNav :copy="copy" :journey="journey" :locale="locale" active="" :away="false" :p4="p4" @locale="setLocale" @go="go" />
    <main>
      <section class="lp-section review" aria-labelledby="review-title">
        <div class="words">
          <h1 id="review-title">{{ t.title(year) }}</h1>
          <p class="lead">{{ t.lead }}</p>
          <p class="local">{{ t.local }}</p>
          <a class="lp-btn lp-btn-primary get" href="#download" @click.prevent="go('download')"><Icon name="download" :size="20" />{{ t.get }}</a>
        </div>
        <figure>
          <RecapStage :locale="locale" :title="t.documentTitle(year)" :failed-label="copy.hero.stage.unavailable" :retry-label="copy.rebuild.retry" />
          <figcaption>{{ t.sample }}</figcaption>
        </figure>
      </section>
      <FinalCta :copy="copy" :journey="journey" :windows="downloads.windows.value" :macos="downloads.macos.value" :linux="downloads.linux.value" :available="downloads.state.value === 'ready'" :unreachable="downloads.state.value === 'fallback' && !downloads.notYet.value" :version="downloads.latest.value?.version" :locale="locale" />
    </main>
  </div>
</template>

<style src="./landing/landing.css"></style>
<style scoped>
.review { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); align-items: center; gap: 40px 56px; min-height: calc(100dvh - var(--lp-nav-h)); padding: 32px 0 40px; }
h1 { margin: 0; font-size: clamp(38px, 4.4vw, 66px); font-weight: 650; line-height: 1.12; letter-spacing: -.04em; text-wrap: balance; word-break: keep-all; }
.lead { margin: 26px 0 0; max-width: 30em; color: var(--muted); font-size: 19px; line-height: 1.7; text-wrap: pretty; }
.local { margin: 12px 0 0; max-width: 30em; color: var(--ink); font-size: 17px; font-weight: 600; line-height: 1.6; }
.get { min-height: 56px; margin-top: 34px; padding-inline: 28px; font-size: 17px; font-weight: 600; }
figure { min-width: 0; margin: 0; }
figcaption { margin-top: 10px; color: var(--subtle); font-size: 14px; text-align: center; }
@media (max-width: 1000px) {
  .review { grid-template-columns: minmax(0, 1fr); gap: 28px; padding-top: 56px; }
}
@media (max-width: 480px) {
  .review { padding-top: 36px; }
  .lead { font-size: 17px; }
  .local { font-size: 16px; }
  .get { width: 100%; }
}
</style>

<script setup lang="ts">
/* 真应用的年度回顾，只露那一叠牌（演示参数 embed=1，demo/bootstrap.ts 收掉外壳）。
   牌按实际大小摆，直接能翻；框架透明，和落地页是同一块底。滚到附近才加载。 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import BrandMark from '../../components/BrandMark.vue';
import { landingTheme } from './theme';
import type { LandingLocale } from '../../composables/useLandingLocale';

const props = defineProps<{ locale: LandingLocale; title: string; failedLabel: string; retryLabel: string }>();
const box = ref<HTMLElement | null>(null);
const frame = ref<HTMLIFrameElement | null>(null);
const src = ref('');
const ready = ref(false);
const failed = ref(false);
const attempt = ref(0);
let observer: IntersectionObserver | null = null;
let timer = 0;

const post = (type: string, value: string) => frame.value?.contentWindow?.postMessage({ source: 'zeppbridge-site', type, value }, location.origin);
const load = () => {
  ready.value = false;
  failed.value = false;
  attempt.value += 1;
  src.value = `/?${new URLSearchParams({ demo: '1', embed: '1', route: '/recap', theme: landingTheme.value, lang: props.locale })}`;
  clearTimeout(timer);
  timer = window.setTimeout(() => { failed.value = !ready.value; }, 20_000);
};
const onMessage = (event: MessageEvent) => {
  if (event.origin !== location.origin || event.source !== frame.value?.contentWindow || event.data?.source !== 'zeppbridge-demo' || event.data.type !== 'ready') return;
  clearTimeout(timer);
  ready.value = true;
  failed.value = false;
  post('theme', landingTheme.value);
  post('locale', props.locale);
};
watch(() => props.locale, (value) => post('locale', value));
watch(landingTheme, (value) => post('theme', value));
onMounted(() => {
  window.addEventListener('message', onMessage);
  observer = new IntersectionObserver((entries) => { if (!src.value && entries.some((entry) => entry.isIntersecting)) load(); }, { rootMargin: '400px' });
  if (box.value) observer.observe(box.value);
});
onBeforeUnmount(() => { observer?.disconnect(); clearTimeout(timer); window.removeEventListener('message', onMessage); });
</script>

<template>
  <div ref="box" class="recap-stage">
    <iframe v-if="src" :key="attempt" ref="frame" :src="src" :title="title" :class="{ shown: ready }" />
    <div v-if="!ready" class="waiting" role="status" :aria-label="failed ? undefined : title">
      <BrandMark :size="44" /><p v-if="failed">{{ failedLabel }}</p>
      <button v-if="failed" class="lp-btn" type="button" @click="load">{{ retryLabel }}</button>
    </div>
  </div>
</template>

<style scoped>
.recap-stage { position: relative; height: 640px; min-width: 0; }
iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; opacity: 0; transition: opacity 400ms ease; }
iframe.shown { opacity: 1; }
.waiting { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; gap: 18px; color: var(--muted); text-align: center; }
.waiting p { margin: 0; max-width: 26em; }
@media (max-width: 1000px) { .recap-stage { height: 580px; } }
@media (max-width: 480px) { .recap-stage { height: 410px; } }
</style>

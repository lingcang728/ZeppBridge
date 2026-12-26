<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fontsReady } from '../../lib/fontsReady';
import BrandMark from '../../components/BrandMark.vue';
import Icon from '../../components/Icon.vue';
import SegmentTrack from '../../components/SegmentTrack.vue';
import CapsuleWheel from '../../components/CapsuleWheel.vue';
import LandingIcon from './LandingIcon.vue';
import GlassRim from '../../components/shell/GlassRim.vue';
import { GITHUB_URL } from './useDownloads';
import { landingThemeMode, pickLandingTheme } from './theme';
import { LANDING_LOCALES, LOCALE_LABELS, ensureLandingCopy, type LandingLocale } from '../../composables/useLandingLocale';
import { locale as appLocale, setLocale } from '../../i18n';
import type { ThemeMode } from '../../composables/useTheme';
import type { LandingCopy } from './types';
import type { JourneyCopy } from './journeyCopy';
import type { P4Copy } from './p4Copy';

export type NavTarget = 'motion' | 'connection' | 'records' | 'journal' | 'ai' | 'ai-plan' | 'connect' | 'try-app' | 'download';

const props = defineProps<{ copy: LandingCopy; journey: JourneyCopy; locale: LandingLocale; active: NavTarget | ''; away: boolean; p4?: P4Copy }>();
const emit = defineEmits<{ locale: [value: LandingLocale]; go: [target: string] }>();
const product = ref(false);
const menu = ref(false);
const languages = ref(false);
const root = ref<HTMLElement | null>(null);
const themeTrack = ref<{ $el: HTMLElement }>();
const localeWheel = ref<{ $el: HTMLElement }>();
/* 窄屏（≤720px）顶栏放不下「Português (Brasil)」：换成短码，胶囊仍按选中项自适应宽度，不再被裁成半截。 */
const narrowQuery = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 720px)') : undefined;
const narrow = ref(narrowQuery?.matches ?? false);
const onNarrow = (event: MediaQueryListEvent) => { narrow.value = event.matches; };
const shortLabel = (value: LandingLocale) => value === 'zh' ? LOCALE_LABELS.zh : value.toUpperCase();
const localeOptions = computed(() => LANDING_LOCALES.map(value => ({ value, label: narrow.value ? shortLabel(value) : LOCALE_LABELS[value] })));
const highlight = ref({ x: 0, width: 0 });
const light = (event: Event) => {
  const item = event.currentTarget as HTMLElement;
  const nav = item.closest('nav')!.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  highlight.value = { x: box.left - nav.left, width: box.width };
};

const columns = computed(() => props.p4?.nav ?? [
  {
    label: props.journey.groups.records,
    links: [
      { id: 'record-overview', label: props.journey.links.overview },
      { id: 'record-sleep', label: props.journey.links.sleep },
      { id: 'record-workouts', label: props.journey.links.workouts },
    ],
  },
  {
    label: props.journey.groups.ai,
    links: [
      { id: 'ai', label: props.journey.links.ask },
      { id: 'ai-plan', label: props.journey.links.plan },
      { id: 'ai-arrange', label: props.journey.links.arrange },
    ],
  },
  {
    label: props.journey.groups.connect,
    links: [
      { id: 'set-mcp', label: props.journey.links.mcp },
      { id: 'set-api', label: props.journey.links.api },
      { id: 'connect', label: props.journey.links.settings },
    ],
  },
]);
const themes = computed(() => [
  { value: 'dark' as ThemeMode, label: props.journey.themes[0], icon: 'theme-dark' as const },
  { value: 'light' as ThemeMode, label: props.journey.themes[1], icon: 'theme-light' as const },
  { value: 'system' as ThemeMode, label: props.journey.themes[2], icon: 'theme-system' as const },
]);
const productOn = computed(() => ['connection', 'records', 'journal', 'ai', 'ai-plan', 'connect'].includes(props.active));
const docsHref = computed(() => (
  props.locale === 'zh' || props.locale === 'zh-TW'
    ? `${GITHUB_URL}/blob/main/docs/README.md#%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87`
    : `${GITHUB_URL}/blob/main/docs/README.md#english`
));

const go = (id: string) => { product.value = false; menu.value = false; languages.value = false; emit('go', id); };
const theme = (value: string | number) => {
  const box = themeTrack.value?.$el.getBoundingClientRect();
  pickLandingTheme(value as ThemeMode, box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined);
};
const language = async (value: string | number) => {
  const next = value as LandingLocale;
  await ensureLandingCopy(next);
  const box = localeWheel.value?.$el.getBoundingClientRect();
  const { switchLocaleWithAsh } = await import('../../lib/motion/ashSwitch');
  const origin = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined;
  await switchLocaleWithAsh(next, origin, undefined, { allowDraft: true });
  languages.value = false;
};
const outside = (event: MouseEvent) => {
  if (!root.value?.contains(event.target as Node)) { product.value = false; languages.value = false; }
};

/*
 * 整排链接放得下就摆出来，放不下才收进「···」。各语言要的宽度差很多（中文 900px 就够，葡语要将近 1500px），
 * 写死一个断点要么中文 1280 的笔记本上整排消失，要么葡语在 1440 上挤出界，所以按实际宽度量。
 */
const bar = ref<HTMLElement | null>(null);
const compact = ref(false);
let needed = 0, sizer: ResizeObserver | undefined;
const overflowing = () => {
  const el = bar.value, links = el?.querySelector<HTMLElement>('.lp-links');
  return !!el && (el.scrollWidth > el.clientWidth + 1 || (!!links && links.scrollWidth > links.clientWidth + 1));
};
const fit = async (fresh = false) => {
  const el = bar.value;
  if (!el) return;
  if (fresh || !compact.value) {
    compact.value = false; await nextTick();
    if (overflowing()) { needed = el.scrollWidth; compact.value = true; } else needed = 0;
  } else if (el.clientWidth >= needed) void fit(true);
};
const refit = () => { void fit(true); };

onMounted(() => {
  setLocale(props.locale, { allowDraft: true }); document.addEventListener('pointerdown', outside); narrowQuery?.addEventListener('change', onNarrow);
  void fit(true);
  // 顶栏本身有最大宽度，窗口再宽它也不变；字体后到、文案换语言时变的是每个链接自己的宽度，一起盯着。
  if (bar.value) {
    sizer = new ResizeObserver(() => { void fit(); });
    sizer.observe(bar.value);
    bar.value.querySelectorAll('.lp-links > *, .lp-nav-actions').forEach(el => sizer!.observe(el));
  }
  void fontsReady().then(refit);
  document.fonts?.addEventListener('loadingdone', refit);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside); narrowQuery?.removeEventListener('change', onNarrow);
  sizer?.disconnect(); document.fonts?.removeEventListener('loadingdone', refit);
});
watch(() => props.locale, (value) => { if (appLocale.value !== value) setLocale(value, { allowDraft: true }); });
/* 文案是异步载入的：语言先切、字后到，等字换完再量一次。 */
watch(() => [props.locale, props.copy, props.journey, props.p4], () => { void nextTick(refit); });
watch(compact, (value) => { if (!value) menu.value = false; else product.value = false; });
watch(appLocale, (value) => {
  const landingLocale = LANDING_LOCALES.find((candidate) => candidate === value);
  if (landingLocale && landingLocale !== props.locale) emit('locale', landingLocale);
}, { flush: 'sync' });
watch(() => props.away, (away) => { if (away) { product.value = false; menu.value = false; languages.value = false; } });
</script>

<template>
  <header ref="root" :class="['lp-nav', { 'is-away': away, compact }]" :inert="away || undefined" :aria-hidden="away ? 'true' : undefined" @keydown.esc="product = false; menu = false; languages = false">
    <div ref="bar" class="lp-nav-bar">
      <a class="lp-brand" href="#top" :aria-label="copy.nav.home" @click.prevent="go('top')"><BrandMark :size="32" /><strong>ZeppBridge</strong></a>
      <nav class="lp-links" :aria-label="copy.nav.site" @pointerleave="highlight.width = 0" @focusout="highlight.width = 0">
        <i class="nav-light" aria-hidden="true" :style="{ opacity: highlight.width ? 1 : 0, transform: `translateX(${highlight.x}px) scaleX(${highlight.width / 100})` }"></i>
        <div class="lp-menu">
          <button class="product-toggle" type="button" :aria-expanded="product" aria-controls="product-menu" :aria-current="productOn ? 'true' : undefined" @pointerenter="light" @focus="light" @click="product = !product">{{ journey.nav.product }}<Icon name="chevron-down" :size="12" :class="{ turned: product }" /></button>
          <Transition name="nav-panel">
          <div v-if="product" id="product-menu" class="lp-mega">
            <div v-for="column in columns" :key="column.label">
              <p>{{ column.label }}</p>
              <a v-for="link in column.links" :key="link.id" :href="'#' + link.id" @click.prevent="go(link.id)">{{ link.label }}</a>
            </div>
          </div>
          </Transition>
        </div>
        <a class="lp-link" href="#motion" :aria-current="active === 'motion' ? 'true' : undefined" @pointerenter="light" @focus="light" @click.prevent="go('motion')">{{ journey.nav.motion }}</a>
        <a class="lp-link" href="#try-app" :aria-current="active === 'try-app' ? 'true' : undefined" @pointerenter="light" @focus="light" @click.prevent="go('try-app')">{{ journey.nav.try }}</a>
        <a class="lp-link nav-ext-link" href="/letters/" @pointerenter="light" @focus="light">{{ journey.letters }}</a>
        <a class="lp-link nav-ext-link" :href="docsHref" target="_blank" rel="noopener noreferrer" @pointerenter="light" @focus="light">{{ journey.docs }}</a>
      </nav>
      <div class="lp-nav-actions">
        <!-- 和应用顶栏同一套：每个控件各是一块液态玻璃（GlassRim 垫底，宿主自己不带毛玻璃，透镜才看得见背后的页面）。 -->
        <a class="nav-github glass-control is-lens-host has-rim" :href="GITHUB_URL" target="_blank" rel="noopener noreferrer" :aria-label="copy.nav.github" :title="copy.nav.github"><GlassRim /><LandingIcon name="github" :size="18" /></a>
        <div class="site-preferences glass-control is-lens-host has-rim">
          <GlassRim />
          <SegmentTrack ref="themeTrack" class="site-theme" variant="bare" icon-only :items="themes" :model-value="landingThemeMode" :aria-label="journey.system" @update:model-value="theme" />
          <span class="preference-divider" aria-hidden="true"></span>
          <CapsuleWheel ref="localeWheel" class="site-locale" variant="bare" loop tap-to-scroll :span="narrow ? 112 : 150" :fit-peek="narrow ? 8 : 22" :items="localeOptions" :model-value="locale" :aria-label="copy.nav.language" @update:model-value="language" />
        </div>
        <a class="lp-btn lp-btn-primary nav-download" href="#download" @click.prevent="go('download')"><span class="nav-download-icon" aria-hidden="true"><LandingIcon name="download" :size="17" /></span><span class="nav-download-label">{{ journey.nav.download }}</span></a>
        <button class="lp-icon-btn mobile-toggle" type="button" :aria-label="journey.nav.menu" :aria-expanded="menu" aria-controls="mobile-nav" @click="menu = !menu"><Icon :name="menu ? 'x' : 'dots'" :size="18" /></button>
      </div>
    </div>
    <Transition name="nav-panel"><nav v-if="menu" id="mobile-nav" class="lp-mobile-links" :aria-label="copy.nav.site">
      <a href="#motion" @click.prevent="go('motion')">{{ journey.nav.motion }}</a>
      <a href="#try-app" @click.prevent="go('try-app')">{{ journey.nav.try }}</a>
      <template v-for="column in columns" :key="column.label">
        <p class="mobile-group">{{ column.label }}</p>
        <a v-for="link in column.links" :key="link.id" :href="'#' + link.id" @click.prevent="go(link.id)">{{ link.label }}</a>
      </template>
      <a href="#download" @click.prevent="go('download')">{{ journey.nav.download }}</a>
      <a href="/letters/">{{ journey.letters }}</a>
      <a :href="docsHref" target="_blank" rel="noopener noreferrer">{{ journey.docs }}</a>
      <a :href="GITHUB_URL" target="_blank" rel="noopener noreferrer">{{ copy.nav.github }}</a>
    </nav></Transition>
  </header>
</template>

<style scoped>
/* 顶栏的毛玻璃画在垫底的一层（::before）而不是顶栏自己：祖先带 backdrop-filter 时，里面的液态玻璃透镜
   和下拉面板的毛玻璃都只看得见顶栏里面的东西（lib/glassLens.ts），下拉面板就成了透明的一块。 */
.lp-nav { background: none; border-bottom-color: color-mix(in srgb, var(--line) 65%, transparent); }
.lp-nav::before { content: ''; position: absolute; z-index: -1; inset: 0; background: color-mix(in srgb, var(--bg) 80%, transparent); -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3); box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--ink) 3%, transparent); pointer-events: none; }
.lp-links { position: relative; }
.lp-link, .product-toggle { position: relative; transition: color 180ms ease, transform 240ms var(--lp-ease); }
.lp-link:active, .product-toggle:active { transform: scale(.96); }
.lp-link:hover, .product-toggle:hover { background: transparent; }
.product-toggle { display: flex; align-items: center; gap: 6px; }
.product-toggle svg { transition: transform 300ms var(--lp-ease); }
.product-toggle svg.turned { transform: rotate(180deg); }
.nav-light { position: absolute; top: 0; left: 0; width: 100px; height: 100%; border-radius: 24px; background: color-mix(in srgb, var(--ink) 7%, transparent); box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 8%, transparent); transform-origin: 0 50%; transition: transform 360ms var(--lp-ease), opacity 220ms ease; pointer-events: none; }
/* 下拉面板几乎不透：后面的标题和卡片不能透上来跟菜单字叠在一起。 */
.lp-mega, .lp-mobile-links { background: color-mix(in srgb, var(--bg) 97%, transparent); -webkit-backdrop-filter: blur(32px) saturate(1.25); backdrop-filter: blur(32px) saturate(1.25); }
.lp-mega { padding: 26px 28px; gap: 28px 40px; grid-template-columns: repeat(3, minmax(170px, 220px)); }
.lp-mega p { margin-bottom: 10px; font-size: 13px; }
.lp-mega a { padding: 10px 10px; margin-inline: -10px; border-radius: 10px; font-size: 16px; transition: background 180ms ease, transform 250ms var(--lp-ease); }
.lp-mega a:hover { background: var(--surface); transform: translateX(3px); }
.nav-panel-enter-active { transition: opacity 220ms ease, transform 420ms var(--lp-ease); }
.nav-panel-leave-active { transition: opacity 160ms ease, transform 220ms ease; }
.nav-panel-enter-from, .nav-panel-leave-to { opacity: 0; transform: translateY(-10px) scale(.98); }
.site-preferences { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 999px; }
.preference-divider { width: 1px; height: 18px; margin: 0 3px; background: color-mix(in srgb, var(--ink) 14%, transparent); }
.site-theme { --seg-pad: 1px; }
.site-theme :deep(.segment-item) { min-height: 36px; width: 36px; padding: 0; }
.site-locale { font-size: 13px; }
@media (max-width: 480px) { .site-theme :deep(.segment-item) { min-height: 32px; width: 32px; } .preference-divider { margin: 0 1px; } }
/* 下载：和左边偏好胶囊同高的一枚纯文字绿胶囊（10-14：原来带个「上传」箭头、比胶囊高一截、悬停还往上跳，显得笨重）。
   图标只在窄屏只剩图标时出现（landing.css 的 480px 断点）；悬停只提亮，不位移。 */
.nav-download { height: 40px; min-height: 40px; padding: 0 20px; gap: 6px; font-size: 15px; font-weight: 600; letter-spacing: -.01em; box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 22%, transparent); transition: filter 180ms ease, transform 240ms var(--lp-ease); }
.nav-download:hover:not(:disabled) { transform: none; filter: brightness(1.08); }
.nav-download:active:not(:disabled) { transform: scale(.96); }
.nav-github { display: inline-flex; flex: 0 0 40px; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 50%; color: var(--muted); transition: color 180ms ease; }
.nav-github:hover { color: var(--ink); }
@media(max-width:980px) { .nav-ext-link { display: none; } }
@media(max-width:720px) { .nav-download { padding: 0 12px; } }
@media(max-width:540px) { .nav-github { display: none; } }
@media(max-width:480px) { .nav-download { width: 40px; min-width: 40px; padding: 0; } }
@media(max-width:720px) { .lp-brand strong { display: none; } }
@media(max-width:380px) { .site-theme :deep(.segment-item) { width: 27px; } .lp-nav-actions { gap: 3px; } }
</style>

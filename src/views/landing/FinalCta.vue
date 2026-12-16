<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from '../../components/Icon.vue';
import SegmentTrack from '../../components/SegmentTrack.vue';
import AuthorByline from '../../components/signature/AuthorByline.vue';
import { signatureScript } from '../../components/signature/signature';
import { GITHUB_URL, RELEASES_URL, isMobileVisitor } from './useDownloads';
import type { LandingCopy } from './types';
import type { JourneyCopy } from './journeyCopy';
import type { LandingLocale } from '../../composables/useLandingLocale';
const props = defineProps<{ copy: LandingCopy; journey: JourneyCopy; windows: { label: string; hint: string; href: string }; macos: { label: string; hint: string; href: string }; linux: Array<{label: string; url: string}>; available: boolean; unreachable?: boolean; version?: string | null; locale?: LandingLocale }>();
/* 更新日志是 finish-dist.mjs 生成的静态页：英文在 /changelog/，其余语言 /changelog/<locale>.html。 */
/* 作者落款：中文页写「凌苍」，其余语言写 LingCang。工作室主页上线前签名不加链接。 */
const signature = computed(() => signatureScript(props.locale ?? 'en'));
const changelogHref = computed(() => (!props.locale || props.locale === 'en' ? '/changelog/' : `/changelog/${props.locale}.html`));
const docsHref = computed(() => (
  props.locale === 'zh' || props.locale === 'zh-TW'
    ? `${GITHUB_URL}/blob/main/docs/README.md#%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87`
    : `${GITHUB_URL}/blob/main/docs/README.md#english`
));
const platform = ref('windows');
onMounted(() => { if (!isMobileVisitor()) { if (/Mac/i.test(navigator.platform)) platform.value = 'macos'; else if (/Linux/i.test(navigator.platform)) platform.value = 'linux'; } });
const selected = computed(() => platform.value === 'macos' ? props.macos : props.windows);
const items = [{ value: 'windows', label: 'Windows' }, { value: 'macos', label: 'macOS' }, { value: 'linux', label: 'Linux' }];
/* 未签名、未公证的 .app 不去掉隔离标记就会被报「已损坏」：每个 Mac 用户都得跑一次（同 README）。 */
const MAC_COMMAND = 'xattr -dr com.apple.quarantine /Applications/ZeppBridge.app';
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
/* 安装提示收进平台切换旁边的「?」：一句一行，不在按钮底下再摆一段小字。Linux 没有要提醒的。 */
const help = ref(false);
const helpBox = ref<HTMLElement | null>(null);
const note = computed(() => (platform.value === 'windows' ? props.journey.windowsBlocked : platform.value === 'macos' ? props.journey.macInstall : ''));
const noteLines = computed(() => note.value.split(/(?<=[：:；;，])\s*/).map(line => line.trim()).filter(Boolean));
watch(platform, () => { help.value = false; });
const outside = (event: PointerEvent) => { if (help.value && !helpBox.value?.contains(event.target as Node)) help.value = false; };
const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') help.value = false; };
onMounted(() => { document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); });
onBeforeUnmount(() => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); clearTimeout(copiedTimer); });
async function copyCommand() {
  try { await navigator.clipboard.writeText(MAC_COMMAND); } catch { return; }
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { copied.value = false; }, 1800);
}
</script>
<template>
  <section id="download" class="lp-section final" aria-labelledby="download-title">
    <h2 id="download-title" data-reveal>{{ journey.downloadTitle }}</h2>
    <p class="final-lead" data-reveal>{{ journey.downloadLead }}</p>
    <div class="platform-row">
      <SegmentTrack v-model="platform" variant="glass" :items="items" :aria-label="journey.nav.download" />
      <div v-if="note" ref="helpBox" class="install-help">
        <button type="button" class="help-button" :aria-expanded="help" aria-controls="install-note" :aria-label="note" @click="help = !help">?</button>
        <Transition name="note">
          <div v-if="help" id="install-note" class="install-note" role="note">
            <p v-for="line in noteLines" :key="line">{{ line }}</p>
            <div v-if="platform === 'macos'" class="mac-command">
              <code>{{ MAC_COMMAND }}</code>
              <button type="button" class="copy-button" :aria-label="journey.copyCommand" @click="copyCommand">
                <Icon :name="copied ? 'check' : 'copy'" :size="15" /><span aria-live="polite">{{ copied ? journey.copied : journey.copyCommand }}</span>
              </button>
            </div>
          </div>
        </Transition>
      </div>
    </div>
    <div class="download-actions">
      <template v-if="available && platform === 'linux' && linux.length"><a v-for="item in linux" :key="item.label" class="download-button" :href="item.url"><Icon name="download" :size="20" />{{ item.label }}</a></template>
      <a v-else-if="available && platform !== 'linux'" class="download-button" :href="selected.href"><Icon name="download" :size="20" />{{ selected.label }}</a>
      <a v-else-if="unreachable" class="download-button" :href="RELEASES_URL" target="_blank" rel="noopener noreferrer"><Icon name="download" :size="20" />GitHub Releases</a>
      <button v-else class="download-button unavailable-download" type="button" disabled><Icon name="download" :size="20" />{{ journey.downloadPending }}</button>
      <a class="star-button" :href="GITHUB_URL" target="_blank" rel="noopener noreferrer"><Icon name="star" :size="18" /><span>{{ journey.starOnGithub }}</span></a>
    </div>
    <nav class="final-links" :aria-label="journey.docs">
      <span v-if="version" class="version">v{{ version }}</span>
      <a :href="changelogHref">{{ journey.changelog }}</a>
      <a href="/letters/">{{ journey.letters }}</a>
      <a :href="docsHref" target="_blank" rel="noopener noreferrer">{{ journey.docs }}</a>
      <a href="/privacy/">{{ copy.rebuild.privacyDoc }}</a>
    </nav>
    <AuthorByline class="final-byline" :motto="journey.motto" :script="signature" />
  </section>
</template>
<style scoped>
.final { padding-top: 160px; padding-bottom: 140px; text-align: center; }
h2 { margin: 0 auto; max-width: 16em; font-size: clamp(40px, 4.4vw, 64px); line-height: 1.12; letter-spacing: -.04em; font-weight: 650; text-wrap: balance; }
.final-lead { margin: 20px auto 0; max-width: 34em; color: var(--muted); font-size: 19px; line-height: 1.6; }
.platform-row { position: relative; display: flex; justify-content: center; width: max-content; max-width: 100%; margin: 40px auto 28px; }
/* 「?」挂在切换条右边、不占位（切到 Linux 没有「?」时切换条不挪）；浮层在切换条正下方居中。 */
.help-button { position: absolute; top: 50%; left: calc(100% + 12px); transform: translateY(-50%); display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); border-radius: 50%; background: transparent; color: var(--muted); font: inherit; font-size: 15px; font-weight: 650; cursor: pointer; transition: color 180ms ease, background 180ms ease; }
.help-button:hover, .help-button[aria-expanded='true'] { color: var(--ink); background: var(--surface); }
.install-note { position: absolute; z-index: 5; top: calc(100% + 12px); left: 50%; width: min(480px, calc(100vw - 40px)); padding: 18px 20px; transform: translateX(-50%); border: 1px solid var(--line); border-radius: 18px; background: color-mix(in srgb, var(--bg) 94%, transparent); -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3); box-shadow: var(--lp-shadow); text-align: left; }
.install-note p { margin: 0; color: var(--ink); font-size: 15px; line-height: 1.65; }
.install-note p + p { margin-top: 4px; }
.mac-command { display: flex; align-items: center; gap: 4px; margin-top: 14px; padding: 4px 4px 4px 14px; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.mac-command code { flex: 1; min-width: 0; overflow-x: auto; white-space: nowrap; font: 12.5px/1.6 ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: var(--ink); scrollbar-width: none; }
.copy-button { display: inline-flex; flex: none; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); font: inherit; font-size: 13px; cursor: pointer; transition: background .2s ease; }
.copy-button:hover { background: color-mix(in srgb, var(--ink) 15%, transparent); }
.note-enter-active, .note-leave-active { transition: opacity 200ms ease, transform 300ms cubic-bezier(.22,1,.36,1); }
.note-enter-from, .note-leave-to { opacity: 0; transform: translate(-50%, -6px); }
/* 两颗按钮一样高、一样圆；悬停只换底色，按下轻轻一缩，不跳不转。 */
.download-actions { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 14px; }
.download-button, .star-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 56px; padding: 0 28px; border-radius: 999px; font: inherit; font-size: 17px; font-weight: 600; line-height: 1.3; text-decoration: none; cursor: pointer; transition: background 200ms ease, border-color 200ms ease, transform 200ms cubic-bezier(.22,1,.36,1); }
.download-button { border: 1px solid transparent; background: var(--accent); color: var(--accent-ink); }
.download-button:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 86%, var(--ink)); }
.star-button { border: 1px solid var(--line-strong); background: transparent; color: var(--ink); }
.star-button:hover { background: var(--surface); }
.download-button:active:not(:disabled), .star-button:active { transform: scale(.97); }
.unavailable-download { color: var(--muted); background: var(--surface); cursor: default; }
.final-links { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 28px; margin: 40px auto 0; max-width: 46em; font-size: 15px; }
.final-links a, .version { color: var(--muted); text-decoration: none; }
.final-links a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 4px; }
.version { font-variant-numeric: tabular-nums; }
/* 落款收在下载区最底下：和上面的链接隔开一段，细线、左一句话、右签名；不居中，像信尾。 */
.final-byline { max-width: 760px; margin: 88px auto 0; text-align: left; --byline-line: var(--line); --byline-sign-height: 62px; }
@media(max-width:720px) {
  .final { padding-top: 96px; padding-bottom: 96px; }
  .final-lead { font-size: 17px; }
  .download-actions { flex-direction: column; align-items: stretch; width: min(360px, 100%); margin: 0 auto; }
  .download-button, .star-button { font-size: 16px; }
  .help-button { left: calc(100% + 8px); }
  .final-byline { margin-top: 64px; --byline-sign-height: 46px; }
}
@media(prefers-reduced-motion:reduce) { .note-enter-active, .note-leave-active { transition: none; } }
</style>

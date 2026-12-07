<script setup lang="ts">
import { computed, ref } from 'vue';
import MotionReel from './MotionReel.vue';
import type { FeatureChapterCopy } from './p4Copy';
import type { LandingLocale } from '../../composables/useLandingLocale';

/** anchors：页内锚点 id → 要选中的那一项（顶栏「睡眠与运动」跳到「看懂」这一章并直接停在睡眠那一项）。 */
const props = defineProps<{ chapter: FeatureChapterCopy; index: number; locale: LandingLocale; anchors?: Record<string, string> }>();
const selected = ref(0);
const current = computed(() => props.chapter.points[selected.value]!);
const anchorList = computed(() => Object.entries(props.anchors ?? {}).map(([id, point]) => ({ id, index: props.chapter.points.findIndex(item => item.id === point) })).filter(item => item.index >= 0));
const advance = () => { selected.value = (selected.value + 1) % props.chapter.points.length; };
const select = (index: number) => { selected.value = index; };
const key = (event: KeyboardEvent, index: number) => {
  const count = props.chapter.points.length;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? (index + 1) % count : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? (index + count - 1) % count : null;
  if (next === null) return;
  event.preventDefault(); select(next);
  document.getElementById(`${props.chapter.id}-point-${next}`)?.focus({ preventScroll: true });
};
</script>

<template>
  <section :id="chapter.id" class="lp-section feature-chapter" :aria-labelledby="chapter.id + '-title'">
    <span v-for="anchor in anchorList" :id="anchor.id" :key="anchor.id" class="point-anchor" tabindex="-1" @focus="select(anchor.index)"></span>
    <div class="chapter-copy">
      <p class="chapter-name"><span>{{ String(index + 1).padStart(2, '0') }}</span>{{ chapter.name }}</p>
      <h2 :id="chapter.id + '-title'">{{ chapter.title }}</h2>
      <p class="chapter-lead">{{ chapter.lead }}</p>
      <!-- 一项一行：标题同一字号，只展开正在演的那一项的说明，不再一排大字一排小字挤在一起。 -->
      <div class="chapter-points" role="tablist" :aria-label="chapter.name">
        <button v-for="(point, i) in chapter.points" :id="`${chapter.id}-point-${i}`" :key="point.id" type="button" role="tab"
          :aria-selected="selected === i" :tabindex="selected === i ? 0 : -1" :aria-controls="chapter.id + '-stage'"
          @click="select(i)" @keydown="key($event, i)">
          <strong>{{ point.title }}</strong>
          <span class="point-body"><span><span class="point-text">{{ point.text }}</span></span></span>
        </button>
      </div>
    </div>
    <div :id="chapter.id + '-stage'" class="chapter-stage" role="tabpanel" :aria-labelledby="`${chapter.id}-point-${selected}`">
      <MotionReel :id="current.scene" :locale="locale" :title="current.title" auto-advance @complete="advance" />
    </div>
    <slot />
  </section>
</template>

<style scoped>
.feature-chapter { display: grid; grid-template-columns: minmax(340px, 1fr) minmax(0, 1.55fr); align-items: center; gap: 40px 72px; padding-top: 136px; padding-bottom: 24px; }
.point-anchor { position: absolute; top: 0; left: 0; width: 1px; height: 1px; scroll-margin-top: calc(var(--lp-nav-h) + 16px); outline: none; }
.chapter-copy { min-width: 0; }
.chapter-name { display: flex; gap: 10px; align-items: baseline; margin: 0 0 18px; color: var(--accent); font-size: 15px; font-weight: 600; letter-spacing: .01em; }
.chapter-name span { color: var(--muted); font-variant-numeric: tabular-nums; }
h2 { margin: 0; font-size: clamp(36px, 3.4vw, 54px); line-height: 1.16; letter-spacing: -.04em; font-weight: 650; text-wrap: balance; }
.chapter-lead { max-width: 30em; margin: 20px 0 36px; color: var(--muted); font-size: 18px; line-height: 1.7; text-wrap: pretty; }
.chapter-points { display: grid; border-bottom: 1px solid var(--line); }
.chapter-points button { position: relative; display: block; width: 100%; padding: 18px 0; border: 0; border-top: 1px solid var(--line); background: transparent; color: var(--muted); font: inherit; text-align: left; cursor: pointer; transition: color 200ms ease; }
.chapter-points button::before { content: ''; position: absolute; top: -1px; left: 0; width: 0; height: 2px; background: var(--accent); transition: width 500ms cubic-bezier(.22,1,.36,1); }
.chapter-points button[aria-selected='true'] { color: var(--ink); cursor: default; }
.chapter-points button[aria-selected='true']::before { width: 56px; }
.chapter-points button:hover { color: var(--ink); }
strong { display: block; font-size: 18px; line-height: 1.45; font-weight: 600; }
.point-body { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 450ms cubic-bezier(.22,1,.36,1), opacity 300ms ease; }
.point-body > span { min-height: 0; overflow: hidden; }
.point-text { display: block; padding-top: 8px; color: var(--muted); font-size: 16px; line-height: 1.65; text-wrap: pretty; }
[aria-selected='true'] .point-body { grid-template-rows: 1fr; opacity: 1; }
.chapter-stage { min-width: 0; position: relative; align-self: center; }
@media (min-width:1800px) { .feature-chapter { width: min(1680px, calc(100% - 160px)); gap: 40px 96px; } }
@media (max-width:1000px) { .feature-chapter { grid-template-columns: 1fr; padding-top: 88px; gap: 32px; } .chapter-stage { position: static; } .chapter-lead { max-width: 40em; margin-bottom: 28px; } }
@media (max-width:540px) { strong { font-size: 17px; } .point-text { font-size: 15px; } .chapter-lead { font-size: 17px; } }
@media (prefers-reduced-motion:reduce) { .point-body, .chapter-points button::before { transition: none; } }
</style>

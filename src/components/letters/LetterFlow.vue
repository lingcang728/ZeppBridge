<script setup lang="ts">
/**
 * 一封信排在横线信纸上，按页切开（批次 6，2026-10-21 用户：信要像信纸，不像卡片）。
 *
 * 做法：正文排进多栏布局，每栏正好一页宽、高度是行距的整数倍，溢出的栏往右排；第 page 页就是把整条往左平移 page 栏。
 * 每一页都是同一份正文的一个拷贝、平移量不同——翻页时上下两页同时在场，才能一张掀走、露出下一张。
 * 第 0 页量出总页数报给外面（ResizeObserver：窗口一变就重排重报）。
 *
 * 开头：一行信头（ZEPPBRIDGE 3.1.0）→ 称呼 → 正文第一段带两行高的朱色首字母 → 其余段落（中文段首空两格）
 * → 本机算的「附：」→ 落款（作者本人落亲手写的签名，从左往右写出来；别的署名用手写体描一遍线再上墨）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { emphasis } from '../../services/updateNotice';
import { exemptFromSettle } from '../../lib/motion/interrupt';
import { leadParagraph, parseLetter } from '../../lib/letters/parse';
import AuthorSignature from '../signature/AuthorSignature.vue';
import { authorSignature } from '../signature/signature';

const props = defineProps<{ text: string; lang: string; head: string; postscript?: string | null; page: number; active: boolean }>();
const emit = defineEmits<{ (event: 'pages', count: number): void }>();

const letter = computed(() => parseLetter(props.text));
const leadIndex = computed(() => leadParagraph(letter.value.paragraphs));
const salutation = computed(() => letter.value.paragraphs.slice(0, leadIndex.value));
const opening = computed(() => {
  const first = letter.value.paragraphs[leadIndex.value] ?? '';
  const match = /^((?:\*\*)?["“「『(（]?)(\S)/u.exec(first);
  if (!match) return { initial: '', rest: first };
  const [, prefix, initial] = match;
  return { initial: initial!, rest: prefix! + first.slice(match[0].length) };
});
const body = computed(() => letter.value.paragraphs.slice(leadIndex.value + 1));
/* 落款是作者本人（凌苍 / Lingcang）就换成作者亲手写的那枚签名；别的署名照旧用手写体排字。 */
const handSigned = computed(() => authorSignature(letter.value.signature));

/* 落款只在第一次翻到这一页时描一遍；之后再翻回来就是写好的（2026-10-21 录屏：每翻到一次重描一次，看着一顿）。 */
const signed = ref(props.active);
watch(() => props.active, (on) => { if (on) signed.value = true; });
/* 写签名只是装饰：写到一半按 Esc 是要把信收起来，不是「让签名快点写完」（以前第一下 Esc 被它吃掉，信没有反应）。 */
const letItWrite = () => {
  for (const animation of flow.value?.querySelector('.signature-hand, .signature')?.getAnimations({ subtree: true }) ?? []) exemptFromSettle(animation);
};
watch(signed, letItWrite, { flush: 'post' });

const win = ref<HTMLElement | null>(null);
const flow = ref<HTMLElement | null>(null);
const box = ref({ width: 0, height: 0, gap: 48 });

const measure = async () => {
  const el = win.value;
  const inner = flow.value;
  if (!el || !inner) return;
  const line = parseFloat(getComputedStyle(inner).lineHeight) || 34;
  const width = Math.floor(el.clientWidth);
  const height = Math.max(line, Math.floor(el.clientHeight / line) * line);
  if (width !== box.value.width || height !== box.value.height) {
    box.value = { ...box.value, width, height };
    await nextTick();
  }
  /* 尺寸没变也重报：字体后到会重排，页数跟着变（2026-10-21 长信量成 1 页，后半封信翻不到）。 */
  if (props.page !== 0) return;
  const step = width + box.value.gap;
  emit('pages', Math.max(1, Math.round((inner.scrollWidth + box.value.gap) / step)));
};
let observer: ResizeObserver | null = null;
/* 信纸用的字体（衬线、手写落款）是用到才下载的，下完一批就重量一次；只听事件，不读 document.fonts.ready（那个 getter 会逼整页样式重算）。 */
const remeasure = () => { void measure(); };
onMounted(() => {
  observer = new ResizeObserver(remeasure);
  if (win.value) observer.observe(win.value);
  document.fonts?.addEventListener('loadingdone', remeasure);
  void measure();
  letItWrite();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  document.fonts?.removeEventListener('loadingdone', remeasure);
});
/* 换语言、换信：正文变了重量一次（尺寸没变也要量）。 */
watch(() => [props.text, props.postscript], async () => {
  box.value = { ...box.value, width: 0, height: 0 };
  await nextTick();
  void measure();
});

const flowStyle = computed(() => box.value.width ? {
  width: `${box.value.width}px`,
  height: `${box.value.height}px`,
  columnWidth: `${box.value.width}px`,
  columnGap: `${box.value.gap}px`,
  transform: `translateX(${-props.page * (box.value.width + box.value.gap)}px)`,
} : { visibility: 'hidden' as const });
</script>

<template>
  <div ref="win" class="flow-window paper-lines" :lang="lang">
    <div ref="flow" class="flow" :style="flowStyle">
      <p class="letterhead no-indent">{{ head }}</p>
      <p v-for="(line, index) in salutation" :key="`s${index}`" class="no-indent">{{ line.replace(/\*\*/g, '') }}</p>
      <p v-if="letter.paragraphs.length" class="first no-indent">
        <span v-if="opening.initial" class="initial" aria-hidden="true">{{ opening.initial }}</span><span class="sr-only">{{ opening.initial }}</span><template v-for="(segment, part) in emphasis(opening.rest)" :key="part"><strong v-if="segment.strong">{{ segment.text }}</strong><template v-else>{{ segment.text }}</template></template>
      </p>
      <p v-for="(paragraph, index) in body" :key="index">
        <template v-for="(segment, part) in emphasis(paragraph)" :key="part"><strong v-if="segment.strong">{{ segment.text }}</strong><template v-else>{{ segment.text }}</template></template>
      </p>
      <p v-if="postscript" class="postscript no-indent">{{ postscript }}</p>
      <div v-if="handSigned" :class="['signature-hand', { drawn: signed }]"><AuthorSignature :script="handSigned" /></div>
      <svg v-else-if="letter.signature" :class="['signature', { drawn: signed }]" viewBox="0 0 320 68" role="img" :aria-label="letter.signature">
        <text x="316" y="50" text-anchor="end">{{ letter.signature }}</text>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.flow-window { position: relative; height: 100%; overflow: hidden; }
.flow { column-fill: auto; }
.flow strong { font-weight: 700; }
.letterhead { color: var(--paper-muted); font: 400 var(--fs-2xs) / var(--paper-line) var(--font-sans); letter-spacing: .16em; text-transform: uppercase; }
/* 首字母正好占两行，不打乱横线。 */
.initial {
  float: left; height: calc(var(--paper-line) * 2); margin: 0 .14em 0 0; padding: 0 .04em;
  font: 700 calc(var(--paper-line) * 1.62) / calc(var(--paper-line) * 2) var(--paper-font);
  color: var(--paper-rubric); text-shadow: 1px 1px 0 color-mix(in srgb, var(--paper-rubric) 22%, transparent);
}
/* 抬头日期后、「附：」前总空一行（中文段落之间不空行时也一样）。 */
.flow .letterhead { margin-bottom: var(--paper-line); }
.flow .postscript { margin-top: var(--paper-line); color: var(--paper-muted); font-style: italic; }
.signature { display: block; width: min(320px, 72%); height: calc(var(--paper-line) * 2); margin: 0 0 0 auto; overflow: visible; break-inside: avoid; }
.signature text {
  font: 400 36px/1 'Segoe Script', 'Snell Roundhand', 'Apple Chancery', 'KaiTi', 'STKaiti', 'Kaiti SC', Georgia, serif;
  fill: transparent; stroke: var(--paper-ink); stroke-width: .7; stroke-dasharray: 900; stroke-dashoffset: 900;
}
.signature.drawn text { animation: sign-stroke 1600ms 400ms cubic-bezier(.45, .1, .3, 1) forwards, sign-ink 500ms 1800ms ease forwards; }
@keyframes sign-stroke { to { stroke-dashoffset: 0; } }
/* 作者的签名是轮廓，不能描线：从左往右写出来（裁切露出），和描线一样只在第一次翻到时写一遍。 */
.signature-hand { display: flex; justify-content: flex-end; box-sizing: border-box; height: calc(var(--paper-line) * 2); padding-top: calc(var(--paper-line) * .2); color: var(--paper-ink); break-inside: avoid; clip-path: inset(0 100% 0 0); }
.signature-hand.drawn { animation: sign-write 1400ms 400ms cubic-bezier(.45, .1, .3, 1) forwards; }
@keyframes sign-write { to { clip-path: inset(0 0 0 0); } }
@keyframes sign-ink { to { fill: var(--paper-ink); stroke-width: 0; } }
@media (prefers-reduced-motion: reduce) {
  .signature text, .signature.drawn text { animation: none; fill: var(--paper-ink); stroke-width: 0; }
  .signature-hand, .signature-hand.drawn { animation: none; clip-path: none; }
}
:root[data-effects='lite'] .signature text { animation: none; fill: var(--paper-ink); stroke-width: 0; }
:root[data-effects='lite'] .signature-hand { animation: none; clip-path: none; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>

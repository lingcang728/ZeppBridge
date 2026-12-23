<script setup lang="ts">
/**
 * 信匣的内容（2026-11-13 从 views/LetterBox.vue 抽出来）：/letters 这一页和顶栏长按信件打开的浮层（LetterBoxLayer.vue）共用。
 * 浮层是为了长按信件时背后的页面不卸载——以前跳到 /letters，带图表的来处页不在缓存里，返回时整页重挂、图表全部重画。
 *
 * 信匣（批次 6；2026-10-21 照用户喜欢的写信应用重做）：来信是一排真信封横着摆（正面，只贴邮票；
 * 顶上原来的信箱和一行小字被用户删了，取信在进页面时自动做）；集邮册每版一枚。
 * 我的回信（2026-10-29 用户：以前像一张被截断的纸）：一只只寄出去的信封——蓝墨水写「致：ZeppBridge 开发者」，
 * 贴回的那一版的邮票，盖寄出那天的邮戳；作者处理过的，处理结果像一枚红章盖在信封右下。点开和来信同一套：
 * 翻面、拆火漆、抽出自己写的那封。还没寄出去的（离线待寄）没有邮戳。
 * 作者一对一回复过的（3.1.1）：信封左下多一枚「作者回信」章，拆开先是自己写的那页，再是作者那页（黑墨水）。
 * 看过的年度回顾也收在「来信」，一年一叠牌，排在最前（RecapTile.vue）。
 * 第一封来信（第一次同步完成后寄的那一封）排在作者来信前面，带圆邮戳（FirstLetterTile.vue）。
 */
import './paper.css';
import './letterRail.css';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { mailState } from '../../services/mailState';
import PageHeader from '../PageHeader.vue';
import SegmentTrack from '../SegmentTrack.vue';
import PostageStamp from './PostageStamp.vue';
import EnvelopeTile from './EnvelopeTile.vue';
import LetterEnvelope from './LetterEnvelope.vue';
import MarkdownText from './MarkdownText.vue';
import FirstLetterTile from './FirstLetterTile.vue';
import RecapTile from '../recap/RecapTile.vue';
import { keptRecaps } from '../../lib/recap/kept';
import { useFirstLetter } from './useFirstLetter';
import { openAuthorCompose, prefetchAuthorCompose, useAuthorCompose, type AuthorComposePreset } from '../../composables/useAuthorCompose';
import { useLetterText } from './letters.i18n';
import { echoTitles, letterVersions } from '../../services/letters';
import { isNewAuthorReply, letterBox, loadLetterBox, markAuthorReplySeen, repliedTo, syncLetterBox } from '../../services/letterBox';
import { BUNDLED_VERSION, groupRows, loadBundledNotes, releaseRows, type NoteGroup } from '../../services/updateNotice';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { locale } from '../../i18n';
import type { CustomLetter } from '../../composables/useLetterEnvelope';
import type { LetterReceipt, PendingLetterReply, SentLetterReply } from '../../types/letters';
import { wheelPan } from '../../lib/wheelPan';
import { lessMotion } from '../../lib/motion/lessMotion';
const vWheelPan = wheelPan;

type Tab = 'letters' | 'replies' | 'stamps';
const TABS: Tab[] = ['letters', 'replies', 'stamps'];

const props = withDefaults(defineProps<{
  /** 落在哪一栏（新信在哪一栏就落在哪一栏）；变了就切过去。 */
  tab?: string | null;
  /** 带着来意直接写信（旧的「反馈问题」链接、设备卡的「写给作者」）。 */
  write?: string | null;
  titleId?: string;
}>(), { tab: null, write: null, titleId: 'letter-box-title' });
const t = useLetterText();
/* 从顶栏的信件点进来带着 tab（新信在哪一栏就落在哪一栏）。 */
const wantedTab = () => (TABS.includes(props.tab as Tab) ? (props.tab as Tab) : null);
const tab = ref<Tab>(wantedTab() ?? 'letters');
watch(() => props.tab, () => { const next = wantedTab(); if (next) tab.value = next; });
/* 有新信的分栏在名字后面点一个小圆点（作者回信 → 我的回信；第一封来信 → 来信）。 */
const freshTab = (value: Tab) => mailState.tab === value;
const tabs = computed(() => [
  { value: 'letters' as const, label: t.value.tabLetters },
  { value: 'replies' as const, label: t.value.tabReplies },
  { value: 'stamps' as const, label: t.value.tabStamps },
]);

const versions = computed(() => letterVersions());
const { first: firstLetter, ready: firstReady } = useFirstLetter();
/* 信匣开着时它才寄到：插在最前面会被滚动吸附留在左边看不见的地方，回到排头。 */
const lettersRail = ref<HTMLElement | null>(null);
watch(firstLetter, () => { if (lettersRail.value) lettersRail.value.scrollLeft = 0; }, { flush: 'post' });
const titles = ref(new Map<string, string>());
watch(locale, async (language) => { titles.value = await echoTitles(language); }, { immediate: true });

const syncing = ref(false);
onMounted(async () => {
  await loadLetterBox();
  syncing.value = true;
  await syncLetterBox();
  syncing.value = false;
});
const retry = async () => { syncing.value = true; await syncLetterBox(); syncing.value = false; };

const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric' }).format(date);
};
const receiptFor = (replyId: string): LetterReceipt | undefined => letterBox.view.receipts.find((r) => r.replyId === replyId);
/** 回执只说处理结果（红章）：大字是「下版先修」，底下一行小字「归入『补拉卡住』」；没处理过就不盖（2026-10-29 用户：不要已读 / 未读）。 */
const verdict = (replyId: string): { status: string; filed: string } | null => {
  const receipt = receiptFor(replyId);
  if (!receipt) return null;
  const title = receipt.category ? titles.value.get(receipt.category) : undefined;
  const status = receipt.status === 'next' ? t.value.statusNext : receipt.status === 'later' ? t.value.statusLater
    : receipt.status === 'asking' ? t.value.statusAsking : receipt.status === 'fixed' ? t.value.statusFixed(receipt.fixedIn)
      : receipt.status === 'declined' ? t.value.statusDeclined : '';
  const filed = title ? t.value.filedUnder(title) : '';
  return status || filed ? { status: status || filed, filed: status ? filed : '' } : null;
};

/* 重读自己寄出的一封：同一只信封，正面是自己的笔迹和邮戳。 */
type Mine = { custom: CustomLetter; version: string; reply: SentLetterReply | PendingLetterReply; sentAt: string | null; origin: HTMLElement };
const mine = ref<Mine | null>(null);
const postmarkOf = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dayKey(date);
};
const authorOf = (reply: SentLetterReply | PendingLetterReply) => ('reply_id' in reply && reply.author_reply ? reply : null);
const readMine = (reply: SentLetterReply | PendingLetterReply, event: MouseEvent) => {
  const answered = authorOf(reply);
  if (answered) markAuthorReplySeen(answered);
  const sentAt = 'sent_at' in reply ? reply.sent_at : null;
  mine.value = {
    custom: {
      title: t.value.letterHead(reply.letter_version), to: t.value.toDeveloper, stamp: '', mine: true,
      postmark: sentAt ? postmarkOf(sentAt) : '',
      sheets: [{ id: 'mine', label: t.value.tabReplies }, ...(authorOf(reply) ? [{ id: 'author', label: t.value.authorSheet }] : [])],
    },
    version: reply.letter_version, reply, sentAt, origin: event.currentTarget as HTMLElement,
  };
};
const mineVerdict = computed(() => (mine.value && 'reply_id' in mine.value.reply ? verdict(mine.value.reply.reply_id) : null));

/* 重读一封：和第一次收到一样从信封正面开始（翻面、拆火漆、抽信）——2026-10-21 用户：不小心关了信，想再看一遍开信。本版的信顺带当前打包的更新说明。 */
const reading = ref<{ version: string; notes: NoteGroup[] | null; origin: HTMLElement | null } | null>(null);
const reread = async (version: string, event: MouseEvent) => {
  const origin = event.currentTarget as HTMLElement;
  const notes = version === BUNDLED_VERSION ? await loadBundledNotes(version, locale.value) : null;
  reading.value = { version, notes: notes ? groupRows(releaseRows(notes)) : null, origin };
};
/* 写给作者（2026-11-10「写信 = 反馈」）：「我的回信」第一只是没封口的空信封，点开抽出一张空信纸来写。
   信封和信纸是全局的一份（components/letters/AuthorComposeLayer.vue；2026-11-11 起顶栏的笔和设置里的卡也开它），
   这里只管从那只空信封开它；在哪里寄出的，寄完都落在「我的回信」。 */
const { sent: authorSent } = useAuthorCompose();
watch(authorSent, () => { tab.value = 'replies'; });
const writeAuthor = (origin: HTMLElement, preset?: AuthorComposePreset) => openAuthorCompose(origin, preset);
/* 带着 ?write= 进来（旧的「反馈问题」链接、设备卡的「写给作者」）：落在「我的回信」，从那只空信封里抽出信纸。 */
const composeTile = ref<HTMLElement | null>(null);
const openFromQuery = async () => {
  const preset = props.write;
  if (!preset) return;
  tab.value = 'replies';
  await nextTick();
  await new Promise((resolve) => window.setTimeout(resolve, 320));
  const tile = composeTile.value?.querySelector<HTMLElement>('.envelope-tile, button') ?? composeTile.value;
  if (tile) writeAuthor(tile, preset === 'device' || preset === 'report' ? preset : undefined);
};
onMounted(openFromQuery);
// 信匣里那只空信封随时会被点：信纸那块代码先取回来，点下去第一帧就飞（顶栏的笔是悬停时取）。
onMounted(prefetchAuthorCompose);
watch(() => props.write, openFromQuery);

/* 换分栏时整块面板的高度跟着平滑变：各栏高矮差得多，以前旧的淡掉、新的一挂上，
   面板（浮层的底板也跟着它）一下撑高或缩矮，淡入淡出被这一跳盖住，看着像硬切、像闪了一下。
   旧的淡出时按住此刻的高度，新的挂上后从旧高度平滑过渡到它的高度，只在过渡途中裁掉溢出的部分。
   新的那栏可能挂上以后才读到数据、再长高（「来信」）：高度一直跟着它走（ResizeObserver），每变一次就从此刻的高度接着滑过去，
   不在挂上那一刻把终点量死——否则读到的那几排一直被裁在外面，过渡一完才整块冒出来。 */
const panel = ref<HTMLElement | null>(null);
const GROW_MS = 380;
const GROW_EASE = 'cubic-bezier(.32, .72, .24, 1)';
/* 新栏挂上后跟多久：数据一般很快就到，超过这段就不再管（之后的变化照常撑开面板）。 */
const FOLLOW_MS = 1200;
let heldHeight = 0;
let sizing: Animation | null = null;
let watcher: ResizeObserver | null = null;
let followUntil = 0;
/* 每换一次分栏加一：上一次留下的计时器不能去放开这一次按住的高度。 */
let round = 0;
const releasePanel = () => {
  sizing = null;
  watcher?.disconnect();
  watcher = null;
  if (!panel.value) return;
  panel.value.style.height = '';
  panel.value.style.overflow = '';
};
const holdPanel = () => {
  const el = panel.value;
  if (!el || lessMotion()) return;
  round += 1;
  sizing?.cancel();
  watcher?.disconnect();
  watcher = null;
  heldHeight = el.getBoundingClientRect().height;
  el.style.height = `${heldHeight}px`;
};
/* 面板本来该多高：进场那一栏的底边 + 面板自己的下内边距（面板的高度被动画按着，不能直接量它）。 */
const naturalHeight = (el: HTMLElement, section: Element) => {
  const pad = Number.parseFloat(getComputedStyle(el).paddingBottom) || 0;
  const margin = Number.parseFloat(getComputedStyle(section).marginBottom) || 0;
  return section.getBoundingClientRect().bottom + margin + pad - el.getBoundingClientRect().top;
};
const slideTo = (el: HTMLElement, from: number, to: number, ms: number) => {
  sizing?.cancel();
  const grow = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: ms, easing: GROW_EASE, fill: 'forwards' });
  sizing = grow;
  void grow.finished.then(() => {
    if (sizing !== grow) return;
    if (performance.now() < followUntil) { el.style.height = `${to}px`; grow.cancel(); sizing = null; return; }
    releasePanel();
  }, () => undefined);
};
const growPanel = (section: Element) => {
  const el = panel.value;
  const from = heldHeight;
  heldHeight = 0;
  if (!el || !from) return;
  const mine = round;
  el.style.overflow = 'clip';
  let target = naturalHeight(el, section);
  if (Math.abs(target - from) < 1) { el.style.height = `${target}px`; } else slideTo(el, from, target, GROW_MS);
  followUntil = performance.now() + FOLLOW_MS;
  watcher?.disconnect();
  watcher = new ResizeObserver(() => {
    const next = naturalHeight(el, section);
    if (Math.abs(next - target) < 1) return;
    target = next;
    slideTo(el, el.getBoundingClientRect().height, next, Math.round(GROW_MS * 0.8));
  });
  watcher.observe(section);
  window.setTimeout(() => {
    if (mine !== round) return;
    followUntil = 0;
    if (!sizing) releasePanel();
  }, FOLLOW_MS);
};
onBeforeUnmount(() => { round += 1; watcher?.disconnect(); watcher = null; });
</script>

<template>
  <div ref="panel" class="letter-box-panel">
    <PageHeader :title-id="titleId" :title="t.boxTitle" :intro="t.boxSub">
      <SegmentTrack v-model="tab" :items="tabs" :aria-label="t.boxTitle" data-tour="letter-tabs">
        <template #default="{ item }">
          <span class="seg-label" :data-label="item.label">{{ item.label }}</span>
          <i v-if="freshTab(item.value)" class="tab-dot" aria-hidden="true"></i>
        </template>
      </SegmentTrack>
    </PageHeader>

    <!-- 换分栏：旧的淡出、淡完新的淡入，不位移（2026-10-29 用户：以前是硬切）。 -->
    <Transition name="box-swap" mode="out-in" @before-leave="holdPanel" @enter="growPanel">
    <section v-if="tab === 'letters'" key="letters" class="box-section">
      <p v-if="firstReady && !versions.length && !firstLetter && !keptRecaps.length" class="box-empty">{{ t.emptyLetters }}</p>
      <ul v-else-if="firstReady" ref="lettersRail" v-wheel-pan class="letter-rail">
        <RecapTile v-for="year in keptRecaps" :key="`recap-${year}`" :year="year" />
        <FirstLetterTile v-if="firstLetter" :id="firstLetter.id" :letter="firstLetter.letter" />
        <li v-for="(v, i) in versions" :key="v" class="letter-rail-item">
          <EnvelopeTile :label="t.rereadAria(v)" :version="v" :to="t.to" :tilt="(i % 3 - 1) * 0.8" @open="reread(v, $event)">
            <span v-if="repliedTo(v)" class="replied">{{ t.replied }}</span>
          </EnvelopeTile>
          <p class="letter-rail-caption">{{ t.letterHead(v) }}</p>
        </li>
      </ul>
    </section>

    <section v-else-if="tab === 'replies'" key="replies" class="box-section" :aria-busy="syncing">
      <ul class="letter-rail">
        <li ref="composeTile" class="letter-rail-item">
          <EnvelopeTile :label="t.writeAuthor" face="back" :tilt="-0.8" @open="writeAuthor($event.currentTarget as HTMLElement)" />
          <p class="letter-rail-caption">{{ t.writeAuthor }}</p>
        </li>
        <li v-for="(pending, i) in letterBox.view.outbox" :key="pending.local_id" class="letter-rail-item">
          <EnvelopeTile :label="`${t.letterHead(pending.letter_version)} · ${t.outbox}`" :version="pending.letter_version" :to="t.toDeveloper" mine
            :tilt="(i % 3 - 1) * 0.8" @open="readMine(pending, $event)" />
          <p class="letter-rail-caption is-muted">{{ t.outbox }}</p>
        </li>
        <li v-for="(sent, i) in letterBox.view.sent" :key="sent.reply_id" class="letter-rail-item">
          <EnvelopeTile :label="`${t.letterHead(sent.letter_version)} · ${t.sentOn(day(sent.sent_at))}`" :version="sent.letter_version" :to="t.toDeveloper" mine
            :postmark="postmarkOf(sent.sent_at)" :tilt="((i + letterBox.view.outbox.length) % 3 - 1) * 0.8" @open="readMine(sent, $event)">
            <span v-if="verdict(sent.reply_id)" :class="['verdict', { paired: sent.author_reply }]">
              <b>{{ verdict(sent.reply_id)!.status }}</b><small v-if="verdict(sent.reply_id)!.filed">{{ verdict(sent.reply_id)!.filed }}</small>
            </span>
            <span v-if="sent.author_reply" class="answered" :class="{ fresh: isNewAuthorReply(sent) }">{{ t.authorStamp }}</span>
          </EnvelopeTile>
          <p class="letter-rail-caption">{{ t.sentOn(day(sent.sent_at)) }}</p>
        </li>
      </ul>
      <button v-if="letterBox.view.outbox.length" type="button" class="button secondary" :disabled="syncing" @click="retry">{{ t.outboxRetry }}</button>
    </section>

    <section v-else key="stamps" class="box-section">
      <p class="stamp-count">{{ t.stampCount(versions.length) }}</p>
      <div v-if="versions.length" class="stamp-album">
        <figure v-for="(v, i) in versions" :key="v" class="album-slot">
          <PostageStamp :version="v" :width="128" :tilt="(i % 3 - 1) * 2.5" />
          <figcaption>{{ v }}</figcaption>
        </figure>
      </div>
      <p v-else class="box-empty">{{ t.emptyLetters }}</p>
    </section>
    </Transition>

    <LetterEnvelope v-if="reading" :versions="[reading.version]" :current="reading.version" :notes="reading.notes" :origin="reading.origin" @done="reading = null" />
    <LetterEnvelope v-if="mine" :versions="[]" :current="mine.version" :custom="mine.custom" :origin="mine.origin" @done="mine = null">
      <template #sheet="{ sheet }">
        <div v-if="sheet.id === 'author' && authorOf(mine.reply)" class="author-sheet">
          <MarkdownText class="author-text" :source="authorOf(mine.reply)!.author_reply!" />
          <p class="author-sign no-indent">{{ t.authorSign }}</p>
          <p v-if="authorOf(mine.reply)!.author_reply_at" class="mine-date no-indent">{{ t.authorRepliedOn(day(authorOf(mine.reply)!.author_reply_at!)) }}</p>
        </div>
        <div v-else class="mine-sheet">
          <MarkdownText v-if="mine.reply.text" class="mine-text" :source="mine.reply.text" />
          <p v-else class="mine-text no-indent">{{ t.alsoAttached(mine.reply.also_hit.length) }}</p>
          <p v-if="mine.reply.text && mine.reply.also_hit.length" class="mine-also no-indent">{{ t.alsoAttached(mine.reply.also_hit.length) }}</p>
          <p class="mine-date no-indent">{{ mine.sentAt ? t.sentOn(day(mine.sentAt)) : t.outbox }}</p>
          <span v-if="mineVerdict" class="verdict on-paper"><b>{{ mineVerdict.status }}</b><small v-if="mineVerdict.filed">{{ mineVerdict.filed }}</small></span>
        </div>
      </template>
    </LetterEnvelope>
  </div>
</template>

<style scoped>
.letter-box-panel { overflow-clip-margin: 28px; }
.box-section { display: grid; gap: 14px; margin-top: 14px; }
.box-empty { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
.tab-dot { width: 6px; height: 6px; flex: 0 0 6px; margin-inline-start: 6px; border-radius: 50%; background: #a82c24; }
.box-section > .button { justify-self: start; }

/* 换分栏只淡入淡出：旧的快快淡掉，新的慢一点浮现。 */
.box-swap-leave-active { transition: opacity 150ms ease-in; }
.box-swap-enter-active { transition: opacity 280ms ease-out; }
.box-swap-enter-from, .box-swap-leave-to { opacity: 0; }

.replied {
  position: absolute; right: 14px; bottom: 14px; z-index: 8; padding: 2px 9px; border: 1.5px solid rgb(150 46 40 / .7); border-radius: 3px;
  color: rgb(150 46 40 / .85); font: 700 var(--fs-2xs)/1.4 var(--font-sans); letter-spacing: .1em; rotate: -8deg; mix-blend-mode: multiply;
}

/* 处理结果：一枚红色的橡皮章，双线框，大字是结果、小字是归到哪一类；盖在信封右下，歪一点。 */
.verdict {
  position: absolute; right: 16px; bottom: 16px; z-index: 8; display: grid; justify-items: center; gap: 1px; max-width: 150px; padding: 4px 10px 5px;
  border: 2px solid rgb(168 44 36 / .78); border-radius: 4px; outline: 1px solid rgb(168 44 36 / .5); outline-offset: 2px;
  color: rgb(168 44 36 / .9); rotate: -7deg; pointer-events: none; text-align: center;
}
.verdict b { font: 800 var(--fs-sm)/1.25 var(--font-sans); letter-spacing: .12em; }
.verdict small { overflow: hidden; max-width: 100%; font: 600 10px/1.3 var(--font-sans); letter-spacing: .04em; white-space: nowrap; text-overflow: ellipsis; }
/* 信纸上：自己写的蓝墨水，末尾落日期；红章盖在最后。 */
.mine-sheet { color: #24467e; }
.mine-text, .mine-also { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.mine-also { color: var(--paper-muted); }
.mine-date { margin: var(--paper-line) 0 0; color: var(--paper-muted); text-align: right; }
.verdict.on-paper { position: relative; right: auto; bottom: auto; width: max-content; max-width: 100%; margin: 6px 0 0 auto; break-inside: avoid; }
.verdict.on-paper small { white-space: normal; }
/* 作者回过信：信封左下一枚蓝章（和右下的红章分开），没拆开看过的新回复章色深一些。作者那页用黑墨水。 */
.answered {
  position: absolute; left: 16px; bottom: 16px; z-index: 8; padding: 3px 10px; border: 2px solid rgb(36 70 126 / .55); border-radius: 4px;
  color: rgb(36 70 126 / .7); font: 800 var(--fs-2xs)/1.3 var(--font-sans); letter-spacing: .03em; rotate: 6deg; pointer-events: none;
  box-sizing: border-box; max-width: 116px; padding-inline: 7px; text-align: center; text-wrap: balance; word-break: keep-all;
}
/* 两枚章都有：各占一边，字多就折行，不压在一起。 */
.verdict.paired { box-sizing: border-box; max-width: 132px; padding-inline: 7px; word-break: keep-all; }
.verdict.paired b { font-size: var(--fs-xs); letter-spacing: .02em; text-wrap: balance; }
.answered.fresh { border-color: rgb(36 70 126 / .9); color: rgb(36 70 126); box-shadow: 0 0 0 3px rgb(36 70 126 / .12); }
.author-sheet { color: #1f2328; }
.author-text { margin: 0; overflow-wrap: anywhere; }
.author-sign { margin: var(--paper-line) 0 0; text-align: right; }

.stamp-count { margin: 0; color: var(--muted); font-size: var(--fs-xs); }
.stamp-album { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 26px 14px; padding: 26px; border-radius: var(--radius-lg); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); }
.album-slot { display: grid; justify-items: center; gap: 8px; margin: 0; }
.album-slot figcaption { color: var(--muted); font: 400 var(--fs-2xs)/1 var(--font-mono); }

</style>

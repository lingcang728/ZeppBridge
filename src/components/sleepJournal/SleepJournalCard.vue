<script setup lang="ts">
/**
 * 首页早安打卡：「昨晚睡了 7 小时 9 分，醒来感觉怎么样？」
 *
 * 先点一张脸，下面展开「睡前做了什么」；「记好了」才存。
 * 存好后并进下面的今日一问：脸和勾上的标签飞进它右边那把扇牌，今日一问当天换成「昨晚睡得怎么样」、
 * 卡面上带着心情和标签；这张卡收起，下面的卡滑上来。今日一问不在（关掉了 / 缩成胶囊 / 今天问不了睡眠）时，
 * 才收成一行：脸和心情 + 勾的标签 + 改。今日一问上的「改」会让这张卡原路展开回来。
 *
 * 变高 / 变矮都是布局一次到位、只走合成层（lib/motion/reflow.ts）：以前逐帧过渡高度，整页每帧重排，点一下卡一下。
 * 码和 Zepp App 里那两项一样：在 Zepp 里记的同步时拉回来；这里记的只存本机，不写回 Zepp。
 *
 * 不纠缠：只问今天醒来的那一晚、醒来 18 小时内；记过、关掉、「这周别问」都不再出现。没有就整张不画。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import MoodRow from './MoodRow.vue';
import MoodFace from './MoodFace.vue';
import BedtimeIcon from './BedtimeIcon.vue';
import BedtimeTray from './BedtimeTray.vue';
import { useSleepJournalText } from './sleepJournal.i18n';
import { useSleepJournal } from '../../composables/useSleepJournal';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { suggestCard, suggestSleepReady, useSuggestCards } from '../../composables/useSuggestCards';
import { formatDuration } from '../../lib/format';
import { MOODS, sortCodes, TAG_BY_CODE } from './journalCodes';
import { growInPlace } from '../../lib/motion/reflow';
import { riseIn } from '../../lib/motion/rise';
import { flyGhosts, liftGhosts } from '../../lib/motion/merge';
import type { BedtimeCode, WakeMood } from '../../types/sleepJournal';

const t = useSleepJournalText();
const journal = useSleepJournal();
const suggest = useSuggestCards();
const { prompt } = journal;
const mood = ref<WakeMood | null>(null);
const tags = ref<BedtimeCode[]>([]);
const busy = ref(false);
/** 刚记好的那一晚：收成一行，直到点 × 或下次重读。 */
const done = ref<{ date: string } | null>(null);
/** 记好后并进了今日一问：这张卡整个收起。 */
const merged = ref(false);
const editing = ref(false);
const root = ref<HTMLElement | null>(null);

const reset = () => { mood.value = null; tags.value = []; };
const load = () => { if (!done.value && !mood.value) void journal.loadPrompt(); };
onMounted(load);
useRevisionReload(load);

const duration = computed(() => (prompt.value ? formatDuration(prompt.value.duration_minutes) : ''));
/** 标题里把时长染成睡眠色：按时长把句子劈成两半（各语言里时长都只出现一次）。 */
const title = computed(() => {
  const text = t.value.askTitle(duration.value);
  const at = text.indexOf(duration.value);
  return at < 0 ? { pre: text, em: '', post: '' } : { pre: text.slice(0, at), em: duration.value, post: text.slice(at + duration.value.length) };
});
const showAsk = computed(() => prompt.value && ((!done.value && !merged.value) || editing.value));
const showDone = computed(() => !!done.value && !merged.value && !editing.value);
/** 下半截「睡前做了什么」开着：选了脸或标签、或者在改。 */
const isOpen = computed(() => mood.value !== null || tags.value.length > 0 || editing.value);

const toggle = (code: BedtimeCode) => {
  const next = tags.value.includes(code) ? tags.value.filter((c) => c !== code) : sortCodes([...tags.value, code]);
  // 没选脸、取消了最后一枚：下半截收回去，平滑地收。
  if (isOpen.value && !next.length && mood.value === null && !editing.value) { void growInPlace(root.value, () => { tags.value = next; }); return; }
  tags.value = next;
};

/** 下半截的内容依次 Q 弹地浮上来：那句问话、一枚枚小物件、「记好了」。 */
const riseMore = () => {
  const box = root.value?.querySelector('.jc-more');
  if (!box) return;
  riseIn([box.querySelector('.jc-sub'), box.querySelector('.tray'), ...box.querySelectorAll('.belt-item'), box.querySelector('.jc-save')].filter((el): el is Element => !!el),
    { stagger: 16, delay: 40, distance: '14px', scale: 0.96 });
};
/** 点脸：头一次选上时下半截长出来（卡从旧高度裁开，下面的卡从原处滑下去）；取消到全空时收回去。 */
const pickMood = async (next: WakeMood | null) => {
  const opening = !isOpen.value && next !== null;
  const closing = isOpen.value && next === null && !tags.value.length && !editing.value;
  if (!opening && !closing) { mood.value = next; return; }
  await growInPlace(root.value, () => { mood.value = next; });
  if (opening) riseMore();
};

/** 记好后能不能并进今日一问：那张卡挂着、今天能问睡眠。 */
const mergeTarget = (): HTMLElement | null => {
  const card = suggestCard.value;
  if (!card?.isConnected || !suggestSleepReady.value || suggest.minimized()) return null;
  return card;
};

/** 并进今日一问：脸和勾上的标签拷成替身，这张卡淡掉收起（下面的卡滑上来），替身飞进今日一问的扇牌。 */
const mergeAway = async (date: string, card: HTMLElement) => {
  const el = root.value;
  const ghosts = liftGhosts([el?.querySelector('.mood-slider .mood-face'), ...(el?.querySelectorAll('.tray-chip') ?? [])]);
  // 今日一问当天换到「昨晚睡得怎么样」：卡面换问题的同时，这边在收。
  suggest.pick('sleep_review');
  if (el) await el.animate([{ opacity: 1 }, { opacity: 0, scale: '.985' }], { duration: 180, easing: 'ease', fill: 'forwards' }).finished.catch(() => undefined);
  let target: DOMRect | null = null;
  await growInPlace(el, () => { merged.value = true; done.value = { date }; editing.value = false; }, {
    afterLayout: () => { target = (card.querySelector('.ask-fan') ?? card).getBoundingClientRect(); },
  });
  await flyGhosts(ghosts, target ?? card.getBoundingClientRect());
};

const save = async () => {
  const night = prompt.value;
  if (!night || busy.value) return;
  busy.value = true;
  try {
    await journal.save(night.date, tags.value, mood.value);
    const card = mergeTarget();
    if (card) {
      await mergeAway(night.date, card);
    } else {
      await growInPlace(root.value, () => { done.value = { date: night.date }; editing.value = false; });
      riseIn(root.value?.querySelectorAll('.jc-done > *') ?? [], { stagger: 30, distance: '10px' });
    }
  } catch {
    // 没存上：卡留着，用户可以再点一次。
  } finally {
    busy.value = false;
  }
};

const edit = async () => {
  await growInPlace(root.value, () => { editing.value = true; });
  riseMore();
};
/** 今日一问上点了「改」：这张卡从收起的地方原路展开回来，带着今天记的内容。 */
watch(journal.editRequests, async () => {
  const night = prompt.value;
  if (!night || !merged.value) return;
  const entry = journal.entry(night.date);
  if (entry) { mood.value = entry.mood; tags.value = [...entry.behaviors]; }
  // 卡挂上之前先记下今日一问和它后面各块的位置（拿它前面那一块当起点）：卡从今日一问上面那条缝里长出来，下面的往下让。
  const before = suggestCard.value?.previousElementSibling;
  await growInPlace(before instanceof HTMLElement ? before : null, async () => { merged.value = false; editing.value = true; await nextTick(); });
  riseIn(root.value ? [root.value] : [], { distance: '10px' });
  riseMore();
});
/** 收起整张（× / 这周别问）：先淡掉，再让下面的卡滑上来。 */
const fadeOut = async () => {
  const el = root.value;
  if (el) await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease', fill: 'forwards' }).finished.catch(() => undefined);
};
const leave = async (action: () => unknown) => {
  await fadeOut();
  await growInPlace(root.value, action);
};
const close = () => leave(() => { done.value = null; editing.value = false; prompt.value = null; reset(); });
const moodName = computed(() => {
  const key = MOODS.find((m) => m.code === mood.value)?.key;
  return key ? t.value.mood[key] : '';
});
const doneTags = computed(() => tags.value.map((code) => TAG_BY_CODE.get(code)!).filter(Boolean));
</script>

<template>
  <section v-if="prompt && (showAsk || showDone)" ref="root" :class="['journal-card', { compact: !showAsk }]" data-reflow-host role="group" :aria-label="t.aria">
    <template v-if="showAsk">
      <header class="jc-head">
        <strong class="jc-ask">{{ title.pre }}<em v-if="title.em">{{ title.em }}</em>{{ title.post }}</strong>
        <span v-if="!editing" class="jc-tools">
          <button type="button" class="pill-button quiet" @click="leave(() => journal.snooze())">{{ t.snooze }}</button>
          <button type="button" class="jc-close" :aria-label="t.dismiss" :title="t.dismiss" @click="leave(() => journal.dismiss())"><Icon name="x" :size="15" /></button>
        </span>
      </header>
      <MoodRow :model-value="mood" :size="44" labeled :disabled="busy" @update:model-value="pickMood" />
      <div v-if="isOpen" class="jc-more">
        <p class="jc-sub"><Icon name="moon" :size="16" />{{ t.beforeBed }}</p>
        <BedtimeTray :selected="tags" :disabled="busy" @toggle="toggle" />
        <div class="jc-foot">
          <button type="button" class="pill-button jc-save" :disabled="busy" @click="save">{{ t.save }}</button>
        </div>
      </div>
    </template>
    <div v-else class="jc-done">
      <span v-if="mood" class="jc-mood"><MoodFace :code="mood" :size="44" /><span><small>{{ t.moodLabel }}</small><b>{{ moodName }}</b></span></span>
      <span v-if="doneTags.length" class="jc-tags">
        <span v-for="tag in doneTags" :key="tag.code" class="jc-tag" :style="{ '--chip-tone': tag.color }"><BedtimeIcon :code="tag.code" :size="22" />{{ t.tag[tag.key] }}</span>
      </span>
      <button type="button" class="pill-button quiet jc-edit" @click="edit">{{ t.edit }}</button>
      <button type="button" class="jc-close" :aria-label="t.dismiss" @click="close"><Icon name="x" :size="15" /></button>
    </div>
  </section>
</template>

<style scoped>
/* 和跑后打分那张轻卡同一种中性小板：不抬卡板，概览的主角仍是下面的卡。 */
.journal-card { display: grid; align-content: space-evenly; gap: 12px; padding: 14px 16px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--ink) 4%, transparent); box-shadow: inset 0 0 0 1px var(--mat-line); }
.jc-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.jc-ask { flex: 1; min-width: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; overflow-wrap: anywhere; }
.jc-ask em { color: var(--sleep); font-style: normal; font-variant-numeric: tabular-nums; }
.jc-tools { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.jc-close { display: grid; place-items: center; flex: none; width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: var(--subtle); cursor: pointer; }
.jc-close:hover { background: var(--glass-press); color: var(--ink); }
.jc-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 选了脸才长出下半截：布局一次到位，卡从旧高度裁开（lib/motion/reflow.ts），不逐帧过渡高度。 */
.jc-more { display: grid; gap: 10px; min-width: 0; }
/* 和标题同字号同字重：两问是同一张卡上的两句。 */
.jc-sub { display: flex; align-items: center; gap: 8px; margin: 6px 2px 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; }
.jc-sub :deep(svg) { color: var(--sleep); }
.jc-foot { display: flex; justify-content: flex-end; }
.jc-save { background: var(--accent); color: var(--accent-ink, #fff); border-color: transparent; }
/* 记好的一行：大脸 + 心情名、带名字的标签，和打分卡收起后的那一行一样高，不缩成细条。 */
.journal-card.compact { padding: 12px 16px; }
.jc-done { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; min-width: 0; min-height: 52px; }
.jc-mood { display: inline-flex; align-items: center; gap: 10px; flex: none; }
.jc-mood > span { display: grid; gap: 1px; }
.jc-mood small { color: var(--subtle); font-size: var(--fs-xs); font-weight: 600; }
.jc-mood b { color: var(--ink); font-size: var(--fs-md); font-weight: 700; }
.jc-tags { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; padding-left: 16px; border-left: 1px solid var(--mat-line); }
.jc-tag { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px 4px 6px; border-radius: 999px;
  background: color-mix(in srgb, var(--chip-tone) 12%, transparent); color: var(--ink); font-size: var(--fs-sm); font-weight: 600; white-space: nowrap; }
.jc-edit { margin-left: auto; }
</style>

<script setup lang="ts">
/**
 * 首页早安打卡：「昨晚睡了 7 小时 9 分，醒来感觉怎么样？」
 *
 * 先点一张脸，下面展开「睡前做了什么」；「记好了」才存。
 * 存好后卡往旁边滑走，和那一叠里别的卡一样留几秒能撤销（useAnswers）；脸和勾上的标签同时飞进上面今日一问的那把扇牌，
 * 今日一问当天换成「昨晚睡得怎么样」、卡面上带着心情和标签（今日一问不在时就只滑走）。
 *
 * 变高 / 变矮都是布局一次到位、只走合成层（lib/motion/reflow.ts）：以前逐帧过渡高度，整页每帧重排，点一下卡一下。
 * 码和 Zepp App 里那两项一样：在 Zepp 里记的同步时拉回来；这里记的只存本机，不写回 Zepp。
 *
 * 不纠缠：只问今天醒来的那一晚、醒来 18 小时内；记过、关掉、「这周别问」都不再出现。没有就整张不画。
 */
import ObjectArt from '../art/ObjectArt.vue';
import { computed, onMounted, ref } from 'vue';
import Icon from '../Icon.vue';
import MoodRow from './MoodRow.vue';
import BedtimePicker from './BedtimePicker.vue';
import { useSleepJournalText } from './sleepJournal.i18n';
import { useSleepJournal } from '../../composables/useSleepJournal';
import { loadAuto } from '../../composables/useNight';
import { answer } from '../../composables/useAnswers';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { suggestCard, suggestSleepReady, useSuggestCards } from '../../composables/useSuggestCards';
import { formatDuration } from '../../lib/format';
import { sortCodes } from './journalCodes';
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
/** 刚记好的那一晚：这张卡已经滑走，撤销了才回来。 */
const saved = ref<string | null>(null);
const root = ref<HTMLElement | null>(null);

const load = () => { if (!saved.value && !mood.value) void journal.loadPrompt(); };
onMounted(load);
useRevisionReload(load);

const duration = computed(() => (prompt.value ? formatDuration(prompt.value.duration_minutes) : ''));
/** 标题里把时长染成睡眠色：按时长把句子劈成两半（各语言里时长都只出现一次）。 */
const title = computed(() => {
  const text = t.value.askTitle(duration.value);
  const at = text.indexOf(duration.value);
  return at < 0 ? { pre: text, em: '', post: '' } : { pre: text.slice(0, at), em: duration.value, post: text.slice(at + duration.value.length) };
});
const showAsk = computed(() => prompt.value && saved.value !== prompt.value.date);
/** 下半截「睡前做了什么」开着：选了脸或标签、或者在改。 */
const isOpen = computed(() => mood.value !== null || tags.value.length > 0);

const toggle = (code: BedtimeCode) => {
  const next = tags.value.includes(code) ? tags.value.filter((c) => c !== code) : sortCodes([...tags.value, code]);
  // 没选脸、取消了最后一枚：下半截收回去，平滑地收。
  if (isOpen.value && !next.length && mood.value === null) { void growInPlace(root.value, () => { tags.value = next; }); return; }
  tags.value = next;
};

/** 下半截的内容依次 Q 弹地浮上来：那句问话、一枚枚小物件、「记好了」。 */
const riseMore = () => {
  const box = root.value?.querySelector('.jc-more');
  if (!box) return;
  riseIn([box.querySelector('.jc-sub'), ...box.querySelectorAll('.pick'), box.querySelector('.jc-save')].filter((el): el is Element => !!el),
    { stagger: 12, delay: 40, distance: '14px', scale: 0.96 });
};
/** 点脸：头一次选上时下半截长出来（卡从旧高度裁开，下面的卡从原处滑下去）；取消到全空时收回去。 */
const pickMood = async (next: WakeMood | null) => {
  const opening = !isOpen.value && next !== null;
  const closing = isOpen.value && next === null && !tags.value.length;
  if (!opening && !closing) { mood.value = next; return; }
  // 别处已经记过的那几样跟着展开就亮着，还能点掉。
  const known = opening && prompt.value ? await loadAuto(prompt.value.date) : [];
  await growInPlace(root.value, () => { mood.value = next; if (known.length) tags.value = known; });
  if (opening) riseMore();
};

/** 记好后能不能并进今日一问：那张卡挂着、今天能问睡眠。 */
const mergeTarget = (): HTMLElement | null => {
  const card = suggestCard.value;
  if (!card?.isConnected || !suggestSleepReady.value || suggest.minimized()) return null;
  return card;
};

const save = async () => {
  const night = prompt.value;
  if (!night || busy.value) return;
  busy.value = true;
  const before = journal.entry(night.date);
  try {
    await journal.save(night.date, tags.value, mood.value);
    const card = mergeTarget();
    const then = card ? 'ask' : undefined;
    if (card) {
      const el = root.value;
      const ghosts = liftGhosts([el?.querySelector('.mood-slider .mood-face'), ...(el?.querySelectorAll('.pick.on .bedtime-icon') ?? [])]);
      // 今日一问当天换到「昨晚睡得怎么样」：那边换问题的同时，这边在收。
      suggest.pick('sleep_review');
      void flyGhosts(ghosts, (card.querySelector('.ask-fan') ?? card).getBoundingClientRect());
    }
    await answer({
      card: 'journal', then,
      hide: () => { saved.value = night.date; },
      restore: () => { saved.value = null; },
      revert: () => journal.save(night.date, before?.behaviors ?? [], before?.mood ?? null),
    });
  } catch {
    // 没存上：卡留着，用户可以再点一次。
  } finally {
    busy.value = false;
  }
};

</script>

<template>
  <section v-if="showAsk" ref="root" :class="['journal-card', { asking: !isOpen }]" :data-expanded="isOpen ? '' : undefined" data-reflow-host role="group" :aria-label="t.aria">
    <header class="jc-head">
      <strong class="jc-ask">{{ title.pre }}<em v-if="title.em">{{ title.em }}</em>{{ title.post }}</strong>
      <span class="jc-tools">
        <button type="button" class="pill-button quiet" @click="journal.snooze()">{{ t.snooze }}</button>
        <button type="button" class="jc-close" :aria-label="t.dismiss" :title="t.dismiss" @click="journal.dismiss()"><Icon name="x" :size="15" /></button>
      </span>
    </header>
    <MoodRow :model-value="mood" :size="44" labeled :disabled="busy" @update:model-value="pickMood" />
    <div v-if="isOpen" class="jc-more">
      <p class="jc-sub"><ObjectArt name="night-moon" :size="24" flat />{{ t.beforeBed }}</p>
      <BedtimePicker :selected="tags" :disabled="busy" @toggle="toggle" />
      <div class="jc-foot">
        <button type="button" class="pill-button jc-save" :disabled="busy" @click="save">{{ t.save }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* 和跑后打分那张轻卡同一种中性小板：不抬卡板，概览的主角仍是下面的卡。 */
.journal-card { display: grid; align-content: space-evenly; gap: 12px; padding: 14px 16px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--ink) 4%, transparent); box-shadow: inset 0 0 0 1px var(--mat-line); }
/* 还没选心情时，心情条摆在标题下面剩下那块地方的正中，不贴着卡底。 */
.journal-card.asking { grid-template-rows: auto 1fr; align-items: center; }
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
</style>

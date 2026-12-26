<script setup lang="ts">
/**
 * 首页「今日一问」：概览「今天」栏里一张主角牌，问今天最该问 AI 的那一个问题——问题本身当标题，右边一把扇开的小牌。
 *
 * - 问什么：`rankSuggestions`（lib/cards/hands/rank.ts）按当天情况排好全部能问的模板，第一个是推荐；
 *   后端的触发码（刚练完、昨晚睡得差、很久没动）也参与排序，句子在这里按语言写。
 * - 右上角的刷新键：换下一问，一直点就一圈圈换，转完回到推荐那个；换到的那一问记到当天（useSuggestCards）。
 *   旧的往上淡出，新的几行依次从下面弹上来。展开着时不换。
 * - 点卡：卡面不动，整张卡往下长开（高度平滑过渡，下面的行跟着往下滑），牌桌（HandTable）：牌从卡面右边那把扇牌里抽出来排开 → 问题（文本框，直接改，改了就是交出去的那句；
 *   旁边「恢复默认」）→ 「换几张牌」「去交给 AI 细调」「按住交给 <所选 AI>」（和交给 AI 页门锁同一套蓄力发射）。
 *   再点卡面 / Esc：牌原路缩回那把扇牌，同时卡往回收（牌一开始往回飞，卡高就跟着收）。不在本地调用任何模型。
 *   卡面开着、收着是同一个样子（标题、扇牌都不挪）：牌从哪把扇牌飞出去就飞回哪里，不会落空。
 * - ×：卡沿弧线缩成「今天」标题右边一枚小胶囊（SuggestChip，当天有效；lib/motion/chipFlight.ts 的窗口形变，
 *   圆角不拉伸），同时卡原来占的地方收拢、下面的行滑上去；开着时不先收牌，摊着牌的整张卡一步缩进胶囊。
 *   点胶囊完全倒放。设置 → AI 里能整个关掉。
 *   没有能问的就整张不画。
 * - 去交给 AI 细调：从卡面这一块长成那一页，返回时落回这里（卡展开时整张几乎一屏高，从它长出来看不出在动）。
 * - 睡前打卡：今天醒来那晚记了，又没手动换过别的，卡面就是「昨晚睡得怎么样」；小字那一行换成心情和勾的标签
 *   （首页打卡记好后飞进这里，SleepJournalCard），右上角多一个「改」，点了打卡卡原路展开回来。
 *   离开概览时牌桌就地收掉，回来时卡是合上的：返回形变落回的就是整张卡，不会只落回上半截、牌还摊在下面。
 */
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { useSuggestText } from './suggest.i18n';
import { useHandsText } from '../cards/hands.i18n';
import { handQuestion, handSport, handSubtitle, handWorkout, useHandDeal } from '../../composables/useHandDeal';
import { bucketOf, currentIndex, rankSuggestions, sportOf, type Hand, type RankedSuggestion, type Sport, type SuggestTemplate } from '../../lib/cards/hands';
import { afterMotion } from '../../lib/motion/budget';
import { createFold, glideScroll, type Fold } from '../../lib/motion/fold';
import { suggestAvailable, suggestCard, suggestChip, suggestCompany, suggestMorph, suggestSleepReady, useSuggestCards } from '../../composables/useSuggestCards';
import { stage as pile } from '../../composables/useAnswers';
import { riseIn } from '../../lib/motion/rise';
import { SPRINGS } from '../../lib/motion/cards/spring';
import { MOOD_BY_CODE, TAG_BY_CODE } from '../sleepJournal/journalCodes';
import { flyCardChip } from '../../lib/motion/chipFlight';
import { ringFocus } from '../../lib/motion/focusTarget';
import HoldSendButton from './HoldSendButton.vue';
import { CLOSE_EASE, OPEN_EASE, paced } from '../../lib/motion/timing';
import { useRevisionReload } from '../../composables/useRevisionReload';
import LastNightStrip from '../sleepJournal/LastNightStrip.vue';
import BedtimeIcon from '../sleepJournal/BedtimeIcon.vue';
import MoodFace from '../sleepJournal/MoodFace.vue';
import { journalSentence } from '../sleepJournal/journalSentence';
import { useSleepJournalText } from '../sleepJournal/sleepJournal.i18n';
import { isBlank, useSleepJournal } from '../../composables/useSleepJournal';
import { dayKey as localDayKey } from '../../lib/aiTask/bridgeScale';
import { armPageMorph } from '../../composables/usePageMorph';
import { main as mainScroller } from '../../composables/pageMorph/links';
import { useStageSend } from '../../composables/ai/useStageSend';
import { useAiTaskDraft } from '../../composables/useAiTaskDraft';
import { backend, isDesktop } from '../../lib/bridge';
import { formatDistance, formatDuration } from '../../lib/format';
import { workoutLabel } from '../../lib/labels';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { metricColor } from '../../lib/metricTone';
import { CARD_RETURN_MS, reducedMotion } from '../../lib/motion/cards';
import type { Suggestion } from '../../types/hands';

const loadTable = () => import('../cards/HandTable.vue');
const HandTable = defineAsyncComponent(loadTable);
const t = useSuggestText();
const ht = useHandsText();
const router = useRouter();
const deal = useHandDeal();
const prefs = useSuggestCards();
const stage = useStageSend();
const draft = useAiTaskDraft();
const desktop = isDesktop();
const signals = shallowRef<Suggestion[]>([]);

const load = async () => {
  try { signals.value = await backend.suggestionCards(); } catch { signals.value = []; }
};
/* 事实一天取一次、全局共用；等首屏动画放完再取。 */
onMounted(() => { void load(); afterMotion(() => { void deal.loadFacts(); }); });
useRevisionReload(() => { void load(); void deal.loadFacts(true); });

/* ---------- 今天能问的几问、现在是哪一问 ---------- */
const ranked = computed<RankedSuggestion[]>(() => {
  const facts = deal.facts.value;
  if (!facts || !prefs.showToday()) return [];
  return rankSuggestions(facts, signals.value.filter((s) => prefs.visible(s.code, s.key)));
});
/* 有没有能问的：胶囊据此决定出不出（缩小着时这张卡不画，但排序照算）。 */
watch(() => ranked.value.length > 0, (has) => { suggestAvailable.value = has; }, { immediate: true });
const mini = computed(() => prefs.minimized());
const index = computed(() => currentIndex(ranked.value, prefs.picked(), !isBlank(lastNight.value)));

/* 今天能不能问睡眠：能的话首页打卡记好后并进这张卡。 */
watch(() => ranked.value.some((s) => s.template === 'sleep_review'), (ready) => { suggestSleepReady.value = ready; }, { immediate: true });
const current = computed<RankedSuggestion | null>(() => ranked.value[index.value] ?? null);
const present = computed(() => !mini.value && ranked.value.length > 0);

/**
 * 每个模板的一把小牌（卡面右边那叠，各画一样实物）和色调。`sport` 是占位：画这一手牌那项运动
 * （跑鞋、自行车、泳镜……），不默认是跑步。
 */
const LOOK: Record<SuggestTemplate, { art: string[]; tone: string }> = {
  plan_tomorrow: { art: ['log-week', 'sport', 'body-heart'], tone: 'var(--accent)' },
  sleep_review: { art: ['night-moon', 'body-heart'], tone: 'var(--sleep)' },
  review_workout: { art: ['sport', 'body-heart'], tone: metricColor('training_load') },
  race_review: { art: ['log-race', 'sport', 'night-moon'], tone: metricColor('training_load') },
  distance_best: { art: ['log-race', 'body-aerobic'], tone: metricColor('training_load') },
  same_route: { art: ['log-travel', 'sport'], tone: metricColor('steps') },
  recovery_nights: { art: ['body-heart', 'night-moon', 'log-unwell'], tone: metricColor('hrv') },
  comeback: { art: ['sport', 'body-heart'], tone: metricColor('steps') },
  session_review: { art: ['sport', 'body-heart', 'body-aerobic'], tone: metricColor('training_load') },
  strength_exercise: { art: ['gear-dumbbell', 'log-race'], tone: metricColor('strength_top_weight') },
};
const SPORT_ART: Record<Sport, string> = {
  run: 'sport-run-figure', ride: 'sport-ride', swim: 'sport-swim', hike: 'sport-hike', strength: 'gear-dumbbell', mobility: 'sport-yoga', other: 'sport-free-training',
};
const artOf = (s: RankedSuggestion): string[] => {
  const sport = handSport(s.hand);
  return [...new Set(LOOK[s.template].art.map((art) => (art === 'sport' ? SPORT_ART[sport ?? 'other'] : art)))];
};

const md = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));
const titleOf = (s: RankedSuggestion): string => {
  const tt = t.value;
  switch (s.template) {
    case 'review_workout': {
      const w = handWorkout(s.hand);
      if (!w) return ht.value.kind.review_workout;
      const amount = w.distance_m ? formatDistance(w.distance_m) : formatDuration(w.duration_s / 60);
      const what = workoutLabel(w.workout_type);
      return w.date === deal.facts.value?.today ? tt.reviewToday(amount, what) : tt.reviewOn(md(w.date), amount, what);
    }
    case 'race_review': {
      // 日期和项目取自同一次运动（比赛那张牌），不会写成「那天的骑行」而那天其实是跑步。
      const w = handWorkout(s.hand);
      if (!w) return ht.value.kind.race_review;
      const bucket = sportOf(w.workout_type) === 'run' ? bucketOf(w) : null;
      const what = bucket ? ht.value.bucket[bucket.key] : workoutLabel(w.workout_type);
      return tt.raceTitle(md(w.date), what);
    }
    case 'distance_best': return tt.bestTitle(handSubtitle(s.hand, ht.value) ?? '');
    case 'same_route': {
      const sport = handSport(s.hand);
      return sport === 'ride' ? tt.sameRouteRide : sport === 'hike' ? tt.sameRouteHike : tt.title.same_route;
    }
    case 'session_review': return tt.sessionTitle(workoutLabel(String(s.hand.params.type)));
    case 'strength_exercise': return tt.liftTitle(handSubtitle(s.hand, ht.value) ?? '');
    case 'comeback': return tt.comebackTitle(s.suggestion?.code === 'long_idle' ? s.suggestion.days : 0);
    default: return tt.title[s.template];
  }
};
/* 「昨晚睡得怎么样」：昨晚记了睡前日志（醒来那天 = 今天）就接在问题后面一起交出去。 */
const jt = useSleepJournalText();
const sleepJournal = useSleepJournal();
const wakeToday = computed(() => deal.facts.value?.today ?? localDayKey());
const lastNight = computed(() => sleepJournal.entries.value.get(wakeToday.value) ?? null);
const sleepReviewQuestion = () => {
  const extra = journalSentence(lastNight.value, jt.value);
  return extra ? `${t.value.sleepReviewQuestion}${jt.value.sentenceGap}${extra}` : t.value.sleepReviewQuestion;
};
/* 昨晚记没记决定卡面是哪一问、扇形里有没有那张睡前牌：今天这条一开始就读一下（一行，很快）。 */
const isSleepReview = computed(() => current.value?.template === 'sleep_review');
watch(wakeToday, (day) => { void sleepJournal.loadRange(day, day); }, { immediate: true });
/** 卡面小字那一行换成昨晚记的心情和标签（记了的话）。 */
const journalRow = computed(() => {
  const entry = lastNight.value;
  if (!isSleepReview.value || isBlank(entry)) return null;
  const mood = entry!.mood ? MOOD_BY_CODE.get(entry!.mood) : undefined;
  return {
    mood: entry!.mood,
    moodName: mood ? jt.value.wake[mood.key] : '',
    tags: entry!.behaviors.map((code) => TAG_BY_CODE.get(code)).filter((tag): tag is NonNullable<typeof tag> => !!tag),
  };
});
/** 卡面记了昨晚的心情和标签就有「改」。 */
const canEditJournal = computed(() => !!journalRow.value);
/** 扇形最后那张睡前牌：画第一个睡前标签，只记了心情就画那张脸。 */
const journalMini = computed(() => {
  const entry = lastNight.value;
  if (!isSleepReview.value || isBlank(entry)) return null;
  return { tag: entry!.behaviors[0] ?? null, mood: entry!.mood };
});
const questionOf = (s: RankedSuggestion, hand: Hand) =>
  (s.template === 'sleep_review' ? sleepReviewQuestion() : handQuestion(hand, ht.value, s.suggestion));
const instant = reducedMotion();
const face = computed(() => {
  const s = current.value;
  if (!s) return null;
  return { key: s.template, title: titleOf(s), art: artOf(s), tone: LOOK[s.template].tone };
});

/* ---------- 换一问 ---------- */
const spins = ref(0);
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const next = () => {
  const all = ranked.value;
  if (open.value || opening || all.length < 2 || suggestMorph.value !== 'idle') return;
  spins.value += 1;
  prefs.pick(all[(index.value + 1) % all.length]!.template);
};
/** 新的一问各行依次从下方弹上来（旧的先往上淡出，见样式里的 ask-swap）。 */
const onSwapEnter = (el: Element, done: () => void) => {
  if (instant) { done(); return; }
  const parts = el.querySelectorAll('.ask-eyebrow, .ask-text strong, .ask-journal, .ask-mini');
  const animations = riseIn(parts, { spring: SPRINGS.rise, stagger: 45, delay: 30, distance: '18px' });
  void Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(done);
};

/* ---------- 展开：牌从卡面那叠小牌里抽出来 ---------- */
/* 首页打卡记好后要飞进这张卡：挂着时告诉它在哪。 */
watch(root, (el) => { suggestCard.value = el; });
onBeforeUnmount(() => { if (suggestCard.value === root.value) suggestCard.value = null; });

/* 卡面没换问题、只是那一行心情和标签变了（打卡记好 / 改过）：那一行重新浮上来。 */
watch(() => journalRow.value && JSON.stringify(journalRow.value), (now, before) => {
  if (!now || now === before || instant) return;
  void nextTick(() => { riseIn(root.value?.querySelectorAll('.ask-journal > *') ?? [], { stagger: 40, delay: 120, distance: '12px', scale: 0.92 }); });
});
const faceEl = ref<HTMLElement | null>(null);
const stack = ref<HTMLElement | null>(null);
const setStack = (el: Element | ComponentPublicInstance | null) => { stack.value = el instanceof HTMLElement ? el : null; };
const table = ref<{ close: (options?: { quiet?: boolean }) => Promise<void>; isClosing: () => boolean } | null>(null);
/** 展开时摊开的那一手（换牌后跟着变）。 */
const hand = shallowRef<Hand | null>(null);
const showBench = ref(false);
const sendState = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle');

/* ---------- 卡高：版面一次换好，长开 / 收矮只裁卡的下沿、平移后面的块（lib/motion/fold.ts） ---------- */
const OPEN_MS = paced(460);
let fold: Fold | null = null;
let growing: Promise<unknown> | null = null;
/** 小的那一头：卡只有卡面那么高。 */
const faceOnly = (el: HTMLElement) => () => {
  el.style.height = `${faceEl.value?.offsetHeight ?? 0}px`;
  return () => { el.style.height = ''; };
};
/** 「今天」那一叠里压在后面的几张：纸边贴着这张卡的下沿。 */
const beneath = (el: HTMLElement) => el.closest('.stack-pile')?.querySelectorAll<HTMLElement>(':scope > .stack-layer.under') ?? [];
const releaseSize = () => { fold?.cancel(); fold = null; if (root.value) root.value.style.height = ''; };
/** 牌桌挂上了（异步组件，第一次要等它的代码块）。 */
const tableMounted = async () => {
  for (let i = 0; i < 12 && !table.value; i += 1) await nextTick();
};
/** 牌桌挂上后还要排一两帧（量台面宽度、排牌位）：等内容高度连着两帧不变再量终点，量早了长到一半会一下跳满。 */
const settledHeight = async (el: HTMLElement) => {
  let last = -1;
  for (let i = 0; i < 10; i += 1) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
    const height = el.scrollHeight;
    if (height === last) return height;
    last = height;
  }
  return last;
};
let opening = false;
/** 牌桌的牌开始动了。 */
let onDealt = () => {};
/** 收牌途中又点了一下：收完接着展开。 */
let reopen = false;
const toggle = async () => {
  if (open.value) {
    // 正在收：收完再展开，不丢这一下。
    if (table.value?.isClosing()) reopen = !reopen; else await table.value?.close();
    return;
  }
  const s = current.value;
  if (!s || opening || suggestMorph.value !== 'idle') return;
  opening = true;
  try {
    // 牌和牌桌先备好（不动画面），再一步到位。
    const [refined] = await Promise.all([deal.refineRoute({ ok: true, hand: s.hand }), loadTable()]);
    hand.value = refined.ok ? refined.hand : s.hand;
    void deal.loadLines(hand.value);
    showBench.value = false;
    sendState.value = 'idle';
    // 先按住此刻的高度再挂牌桌：挂上的那几帧卡不会一下撑开，量好长开后的高度再长过去。
    const el = root.value;
    if (el && !instant) el.style.height = `${el.offsetHeight}px`;
    open.value = true;
    const dealt = new Promise<void>((resolve) => { onDealt = resolve; });
    await tableMounted();
    if (!el || instant) return;
    await settledHeight(el);
    // 牌动起来的那一刻卡才开始长：卡先长到底、牌还叠在右上角，中间会空一大块。
    await Promise.race([dealt, wait(420)]);
    el.style.height = '';
    if (!open.value) return;
    // 长开后有一截在屏幕下面：页面跟着往上走，整张卡落在看得见的地方。
    const scroll = scrollNeed(el.getBoundingClientRect());
    const mine = createFold(el, faceOnly(el), { from: 0, along: () => beneath(el) });
    fold = mine;
    growing = mine.to(1, { duration: OPEN_MS, easing: OPEN_EASE, scroll }).then((done) => {
      // 长到了就放开：之后换牌、改问题时卡跟着内容自己变高。
      if (done && fold === mine) releaseSize();
    });
  } finally {
    opening = false;
  }
};
/**
 * 扇牌接住飞回来的那一叠：小牌先合成一叠（摆正、挪到扇面正中）等着，那一叠落定后再慢慢摊回扇形。
 * 以前扇牌直接以摊开的样子淡出来，一叠牌「啪」地变成一把扇，看着是跳的。只动 translate / rotate。
 */
const SPREAD_MS = paced(560);
const gatherThenSpread = () => {
  const fan = stack.value;
  if (!fan || instant) return;
  const center = fan.offsetWidth / 2;
  const hold = CARD_RETURN_MS * 0.95;
  const total = hold + SPREAD_MS;
  for (const mini of fan.querySelectorAll<HTMLElement>('.ask-mini')) {
    const rotate = getComputedStyle(mini).rotate;
    const dx = center - (mini.offsetLeft + mini.offsetWidth / 2);
    mini.animate([
      { translate: `${dx.toFixed(1)}px 0px`, rotate: '0deg' },
      { translate: `${dx.toFixed(1)}px 0px`, rotate: '0deg', offset: hold / total, easing: OPEN_EASE },
      { translate: '0px 0px', rotate: rotate === 'none' ? '0deg' : rotate },
    ], { duration: total });
  }
};
/** 牌开始往回飞：卡同时收回卡面那么高；扇牌先合成一叠接住。 */
const onReturning = () => {
  const el = root.value;
  if (el && !instant) {
    fold ??= createFold(el, faceOnly(el), { from: 1, along: () => beneath(el) });
    void fold.to(0, { duration: CARD_RETURN_MS, easing: CLOSE_EASE });
  }
  gatherThenSpread();
};
const onChange = (next: Hand) => { hand.value = next; };
/**
 * 卡面的「改」：不再把首页上面那张打卡卡展开回来（同一件事在两处出现，上面那块一出来卡的位置也跟着跳）。
 * 这张卡展开后问题上面就有「昨晚」那一行（LastNightStrip），点一下就改：没展开就先展开，再在那一行上圈一下绿框，
 * 和「我的指标」点进详情停在那张卡上同一个绿框。
 */
const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });
const editJournal = async () => {
  if (!open.value) {
    await toggle();
    // 卡还在长开：等它长到了再滚，不然那一行的位置还没定，滚过去时它又往下挪了。
    if (!instant) await (growing ?? wait(OPEN_MS));
  }
  const strip = root.value?.querySelector<HTMLElement>('.last-night');
  if (!strip) return;
  const view = strip.getBoundingClientRect();
  const offscreen = view.top < 80 || view.bottom > window.innerHeight - 24;
  if (offscreen) {
    strip.scrollIntoView({ block: 'center', behavior: instant ? 'auto' : 'smooth' });
    if (!instant) await wait(420);
  }
  ringFocus(strip);
};
const onClose = async () => {
  open.value = false;
  showBench.value = false;
  await nextTick();
  releaseSize();
  if (reopen) { reopen = false; void toggle(); }
};
/* 换到别的一问（或数据刷新后这一问没了）：先收起。 */
watch(() => current.value?.template, () => { if (open.value) onClose(); });

const question = computed(() => (current.value && hand.value ? questionOf(current.value, hand.value) : ''));
/* 问题可以直接改：没改过就跟着这一手牌重算（换牌后问题跟着变），改过就留着；换到别的一问时清掉（那是另一个问题了）。 */
const edited = ref<string | null>(null);
const prompt = computed({
  get: () => edited.value ?? question.value,
  set: (value: string) => { edited.value = value === question.value ? null : value; },
});
watch(() => ranked.value[index.value]?.template, () => { edited.value = null; });
const resetPrompt = () => { edited.value = null; };
/** 问题里接上的睡前日志那句：用户改问题时只要那句还原样在，就照样标出来。 */
const promptMark = computed(() => {
  const extra = isSleepReview.value ? journalSentence(lastNight.value, jt.value) : '';
  const text = prompt.value;
  const at = extra ? text.lastIndexOf(extra) : -1;
  return at < 0 ? null : { before: text.slice(0, at), mark: extra, after: text.slice(at + extra.length) };
});
/** 把这一手和问题写进交给 AI 的任务；后端触发的那一问记成「这一次用过了」。 */
const commit = () => {
  const s = current.value;
  if (!s || !hand.value) return false;
  deal.startTask(hand.value, prompt.value.trim() || question.value);
  if (s.suggestion) prefs.close(s.suggestion.code, s.suggestion.key);
  return true;
};
const refine = async () => {
  if (!commit()) return;
  // 从卡面这一块长出去：展开的整张卡差不多一屏高，从它长成整页几乎看不出动（以前看着像硬切）。返回时落回这里。
  if (faceEl.value?.isConnected) armPageMorph(faceEl.value, '/ai');
  await router.push('/ai');
};
const providerName = computed(() => stage.provider.value.label);
const send = async () => {
  if (!desktop || sendState.value === 'sending' || !commit()) return;
  sendState.value = 'sending';
  await nextTick();
  sendState.value = (await stage.sendNow()) ? 'sent' : 'failed';
};
const sendNote = computed(() => {
  if (!desktop) return t.value.desktopOnly;
  if (sendState.value === 'sending') return t.value.sending;
  if (sendState.value === 'sent') return t.value.sent(providerName.value);
  if (sendState.value === 'failed') return draft.lastError.value ?? t.value.sendFailed;
  if (holdNudged.value) return t.value.holdHint;
  return '';
});
/** 只点了一下「按住交给」：提示一句要按住，过一会儿自己消失。 */
const holdNudged = ref(false);
let nudgeTimer = 0;
const onNudge = () => {
  holdNudged.value = true;
  window.clearTimeout(nudgeTimer);
  nudgeTimer = window.setTimeout(() => { holdNudged.value = false; }, 2400);
};

/* ---------- ×：在原处收成一条；点开时从它长回来（lib/motion/chipFlight.ts） ---------- */
const FLY_MS = paced(520);
/** 卡和收起后那一条的四个角一样：整段形变用同一份。 */
const radiusOf = (el: HTMLElement) => getComputedStyle(el).borderRadius || '26px';
/**
 * 形变的另一头在屏幕外（缩回去时胶囊在上面看不见、长回来时卡在下面看不见）：页面跟着滚，让那一头落在看得见的地方。
 * 返回这次要滚的距离（正 = 往下），调用方把终点框按滚完的位置交给形变；滚动和形变同一时长、同一种先快后慢，一起走完。
 */
const COMFORT_TOP = 96;
const COMFORT_BOTTOM = 24;
const scrollNeed = (rect: DOMRect | { top: number; bottom: number }) => {
  const box = mainScroller();
  if (!box) return 0;
  const view = box.getBoundingClientRect();
  const top = view.top + COMFORT_TOP;
  const bottom = view.bottom - COMFORT_BOTTOM;
  let delta = 0;
  if (rect.top < top) delta = rect.top - top;
  else if (rect.bottom > bottom) delta = Math.min(rect.bottom - bottom, rect.top - top);
  const max = box.scrollHeight - box.clientHeight;
  return Math.round(Math.max(-box.scrollTop, Math.min(max - box.scrollTop, delta)));
};
const shifted = (rect: DOMRect, delta: number) => ({ left: rect.left, top: rect.top - delta, width: rect.width, height: rect.height });
/** 下面那条记录图标：今日一问收起时它往上长、补满让出来的高度，右边和下面的卡都不用动（样式在 Overview.vue 的 --fill）。 */
const host = (el: HTMLElement | null) => el?.closest<HTMLElement>('[data-row]') ?? null;
const below = () => suggestChip.value?.closest('.board-column')?.querySelector<HTMLElement>(':scope > .today-journal') ?? null;
const growOf = (el: HTMLElement | null) => Number.parseFloat(el?.style.getPropertyValue('--grow') ?? '') || 0;
const setGrow = (el: HTMLElement | null, value: number) => el?.style.setProperty('--grow', `${value.toFixed(1)}px`);
/** 两列对齐时垫给卡的那几像素：收起时交给图标条，长回来时还给它。 */
let lent = 0;
/** 图标条从此刻走到另一头：上沿和格子的高一起动，下沿外面不受影响。`small` 是收起后的版面，在里面量一次。 */
const stretchBelow = (bar: HTMLElement | null, small: () => () => void, to: 'small' | 'big') => {
  if (!bar) return () => undefined;
  const tiles = [...bar.querySelectorAll<HTMLElement>('.tj-tile')];
  const read = () => ({ top: bar.getBoundingClientRect().top, tall: tiles[0]?.offsetHeight ?? 0 });
  const big = read();
  const restore = small();
  const tiny = read();
  restore();
  const up = big.top - tiny.top, more = tiny.tall - big.tall;
  const play = (el: HTMLElement, frames: Keyframe[]) => el.animate(to === 'small' ? frames : frames.reverse(), { duration: FLY_MS, easing: OPEN_EASE, fill: 'both' });
  const moves = [
    play(bar, [{ marginTop: '0px', marginBottom: '0px' }, { marginTop: `${-up}px`, marginBottom: `${up - more}px` }]),
    ...tiles.map((tile) => play(tile, [{ height: `${big.tall}px` }, { height: `${tiny.tall}px` }])),
  ];
  return () => { for (const move of moves) move.cancel(); };
};
/** 小的那一头：卡不在版面里，原处是收起后的那一条。 */
const gone = (el: HTMLElement) => () => {
  const dock = suggestChip.value?.parentElement;
  const bar = below(), was = growOf(bar), all = host(el);
  if (all) all.style.display = 'none';
  dock?.classList.add('is-docked');
  setGrow(bar, was + growOf(all));
  return () => { if (all) all.style.display = ''; dock?.classList.remove('is-docked'); setGrow(bar, was); };
};
const lend = (el: HTMLElement | null) => {
  lent = growOf(host(el));
  setGrow(below(), growOf(below()) + lent);
};
const minimize = async () => {
  if (suggestMorph.value !== 'idle' || opening || table.value?.isClosing()) return;
  // 提醒还叠在一起：它只是从这一叠里滑走，提醒都回完了那一条才出来。
  if (suggestCompany.value && pile.value) {
    if (open.value) await table.value?.close({ quiet: true });
    lend(root.value);
    await pile.value.away('ask', prefs.minimize);
    return;
  }
  const el = root.value;
  const chip = suggestChip.value;
  if (instant || !el || !chip) {
    if (open.value) await table.value?.close({ quiet: true });
    lend(el);
    prefs.minimize();
    return;
  }
  // 开着也不先收牌：摊着牌的整张卡就是起点，一步缩进胶囊（先收牌、再回扇牌、再缩，三段太拖）。
  suggestMorph.value = 'to-chip';
  releaseSize();
  // 胶囊在上面、已经滚出屏幕：页面跟着往上回，胶囊落在看得见的地方。
  const chipRect = chip.getBoundingClientRect();
  const delta = scrollNeed(chipRect);
  const flight = flyCardChip({ from: el, to: chip, toRect: shifted(chipRect, delta), radius: radiusOf(el), duration: FLY_MS, easing: OPEN_EASE });
  glideScroll(delta, FLY_MS);
  el.style.visibility = 'hidden';
  const bar = below();
  const slot = createFold(el, gone(el), { from: 1, clip: false, scroll: delta === 0, skip: bar });
  void slot.to(0, { duration: FLY_MS, easing: OPEN_EASE });
  // 放在后面：它一起动，格子的高就由动画说了算，上面再量小的那一头就不准了。
  const settleBar = stretchBelow(bar, gone(el), 'small');
  await flight.finished;
  // 卡撤掉（顺手拆掉藏着的牌桌）、借走的行距还回去、胶囊亮出来、板撤掉：都落在同一帧。
  // 撤卡时形变还没回到 idle：过渡不走 CSS，当场就撤，不会多留两帧。
  open.value = false;
  showBench.value = false;
  lend(el);
  prefs.minimize();
  await nextTick();
  settleBar();
  slot.cancel();
  suggestMorph.value = 'idle';
  await nextTick();
  flight.remove();
};
/* 点了胶囊：卡挂上的这一刻（还没画出来）拍下长开后的样子，藏起来让出位置，板从胶囊飞过来。 */
watch(root, async (el) => {
  if (!el || suggestMorph.value !== 'from-chip') return;
  const chip = suggestChip.value;
  if (!chip) { suggestMorph.value = 'idle'; return; }
  // 那一叠要先认出它回来了、把它摆到最上面，才量得准；都在这一帧画出来之前。
  for (let i = 0; i < 6 && el.closest('.stack-layer.under'); i += 1) await nextTick();
  const bar = below();
  setGrow(host(el), lent);
  setGrow(bar, Math.max(0, growOf(bar) - lent));
  // 卡长回的位置在下面、看不全：页面跟着往下拉，卡整张落在屏幕里。
  const cardRect = el.getBoundingClientRect();
  const delta = scrollNeed(cardRect);
  const flight = flyCardChip({ from: chip, to: el, toRect: shifted(cardRect, delta), radius: radiusOf(el), duration: FLY_MS, easing: OPEN_EASE });
  glideScroll(delta, FLY_MS);
  el.style.visibility = 'hidden';
  const slot = createFold(el, gone(el), { from: 0, clip: false, skip: bar });
  void slot.to(1, { duration: FLY_MS, easing: OPEN_EASE });
  const settleBar = stretchBelow(bar, gone(el), 'big');
  void flight.finished.then(() => {
    settleBar();
    slot.cancel();
    el.style.visibility = '';
    suggestMorph.value = 'idle';
    flight.remove();
    // 长回来了：圈一下，和点「我的指标」进详情页停在那张卡上同一个绿框。
    ringFocus(el);
  });
}, { flush: 'post' });
/* 离开概览（去交给 AI 细调、切到别的页）：概览是缓存页，牌桌就地收掉，回来时卡是合上的。 */
/* 失活的那一刻概览还在离场：卡 ↔ 页形变从卡面长出去时，底下这张展开的卡还露着。当场收掉，
   牌桌在形变开头的一帧里「啪」地没了，看着就是硬切。所以等概览真的从文档里摘下去（keep-alive 收进缓存）再收。 */
let away = false;
onActivated(() => { away = false; });
onDeactivated(() => {
  away = true;
  const el = root.value;
  const started = performance.now();
  const collapse = () => {
    if (!away) return;
    if (el?.isConnected && performance.now() - started < 3000) { requestAnimationFrame(collapse); return; }
    if (open.value) {
      open.value = false;
      showBench.value = false;
      releaseSize();
    }
  };
  collapse();
});
</script>

<template>
  <Transition name="ask-card" :css="suggestMorph === 'idle'">
    <section v-if="face && present" ref="root" :class="['ask', { open }]" :data-expanded="open ? '' : undefined" :style="{ '--ask-tone': face.tone }" role="group" :aria-label="t.aria">
      <div ref="faceEl" class="ask-face">
        <button type="button" class="ask-main" data-drag :aria-expanded="open" :aria-label="open ? t.collapse : t.expand" @click="toggle">
          <Transition :name="instant ? 'ask-fade' : 'ask-swap'" mode="out-in" @enter="onSwapEnter">
            <span :key="face.key" class="ask-body">
              <span class="ask-text">
                <span class="ask-eyebrow"><Icon name="spark" :size="15" />{{ t.aria }}</span>
                <strong>{{ face.title }}</strong>
                <!-- 记了睡前打卡：小字换成心情和标签（首页打卡记好后飞进来的就是这些）。 -->
                <span v-if="journalRow" class="ask-journal">
                  <span v-if="journalRow.mood" class="ask-jmood"><MoodFace :code="journalRow.mood" :size="22" />{{ journalRow.moodName }}</span>
                  <span v-for="tag in journalRow.tags" :key="tag.code" class="ask-jtag" :style="{ '--chip-tone': tag.color }"><BedtimeIcon :code="tag.code" :size="16" />{{ jt.tag[tag.key] }}</span>
                </span>
              </span>
              <span :ref="setStack" class="ask-fan" aria-hidden="true" :style="{ '--n': face.art.length + (journalMini ? 1 : 0) }">
                <span v-for="(art, i) in face.art" :key="art" class="ask-mini" :style="{ '--i': i }"><ObjectArt :name="art" :size="54" flat /></span>
                <!-- 昨晚记了睡前日志：多一张睡前牌（蓝边、右上角一个小点），它那句话会接在问题后面。 -->
                <span v-if="journalMini" class="ask-mini journal" :style="{ '--i': face.art.length }">
                  <BedtimeIcon v-if="journalMini.tag" :code="journalMini.tag" :size="42" /><MoodFace v-else-if="journalMini.mood" :code="journalMini.mood" :size="46" />
                </span>
              </span>
            </span>
          </Transition>
        </button>
        <div class="ask-tools">
          <button v-if="canEditJournal" type="button" class="ask-tool" :aria-label="jt.edit" :title="jt.edit" @click="editJournal"><Icon name="edit" :size="14" /></button>
          <button type="button" class="ask-tool" :disabled="open || ranked.length < 2" :aria-label="t.refresh" :title="t.refresh" @click="next">
            <span class="ask-refresh-icon" :style="{ rotate: `${-360 * spins}deg` }"><Icon name="refresh" :size="15" /></span>
          </button>
          <button type="button" class="ask-tool" :aria-label="t.minimize" :title="t.minimize" @click="minimize"><Icon name="x" :size="14" /></button>
        </div>
      </div>
      <div v-if="open && hand && current" class="ask-open">
        <HandTable ref="table" :hand="hand" :title="face.title" :lines="deal.lines.value" :anchor="stack" :show-bench="showBench"
          @change="onChange" @dealt="onDealt()" @returning="onReturning" @close="onClose">
          <template #foot>
            <LastNightStrip v-if="current.template === 'sleep_review'" :date="wakeToday" />
            <div class="ask-prompt">
              <div class="ask-field">
                <div v-if="promptMark" class="ask-shadow" aria-hidden="true">{{ promptMark.before }}<mark :key="promptMark.mark">{{ promptMark.mark }}</mark>{{ promptMark.after }}&#8203;</div>
                <textarea v-model="prompt" class="ask-question" rows="3" :aria-label="t.promptLabel" spellcheck="false" />
              </div>
              <button v-if="edited !== null" type="button" class="ask-reset" @click="resetPrompt"><Icon name="undo" :size="13" />{{ t.reset }}</button>
            </div>
            <div class="ask-actions">
              <button type="button" :class="['ask-action', { on: showBench }]" :aria-pressed="showBench" @click="showBench = !showBench">
                <Icon name="cards" :size="15" /><span>{{ showBench ? t.swapDone : t.swap }}</span>
              </button>
              <button type="button" class="ask-action" @click="refine"><Icon name="sliders" :size="15" /><span>{{ t.refine }}</span></button>
              <HoldSendButton :label="t.holdTo(providerName)" :icon="stage.provider.value.localIcon" :title="t.holdHint"
                :disabled="!desktop || !hand.cards.length || sendState === 'sending'" @go="send" @nudge="onNudge" />
            </div>
            <p v-if="sendNote" :class="['ask-note', sendState]" role="status">{{ sendNote }}</p>
          </template>
        </HandTable>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
/* 主角牌：概览「今天」栏里整宽一张卡，问题当标题；右上角一抹这一问的色调。 */
.ask { position: relative; container-type: inline-size; border-radius: var(--radius-lg); overflow: hidden;
  background: radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, var(--ask-tone) 18%, transparent), transparent 62%), var(--mat-card);
  box-shadow: var(--mat-rim, inset 0 0 0 1px var(--mat-line)), var(--mat-shadow, 0 24px 40px -28px rgb(var(--drop) / calc(.6 * var(--drop-k)))); }
.ask-face { position: relative; }
.ask-main { display: flex; width: 100%; min-height: max(166px, var(--card-min, 0px)); padding: 22px 26px 22px 24px; border: 0; background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.ask-main:focus-visible { outline: 2px solid var(--focus); outline-offset: -4px; border-radius: var(--radius-lg); }
.ask-body { display: flex; flex: 1; align-items: center; gap: 20px; min-width: 0; }
.ask-text { display: grid; flex: 1; gap: 6px; align-content: center; min-width: 0; padding-right: 64px; }
.ask-eyebrow { display: inline-flex; align-items: center; gap: 7px; color: var(--ask-tone); font-size: var(--fs-xs); font-weight: 700; letter-spacing: .06em; }
.ask-text strong { color: var(--ink); font-size: var(--fs-3xl); font-weight: 700; line-height: 1.22; text-wrap: balance; overflow-wrap: anywhere; }
/* 小字位置上的心情和标签：一行小胶囊，和小字差不多高（卡面高度不跳）。 */
.ask-journal { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.ask-jmood, .ask-jtag { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 1px 10px 1px 4px; border-radius: 999px;
  color: var(--ink); font-size: var(--fs-xs); font-weight: 650; white-space: nowrap; }
.ask-jmood { background: color-mix(in srgb, var(--sleep) 14%, transparent); }
.ask-jtag { background: color-mix(in srgb, var(--chip-tone) 13%, transparent); }
/* 右边一把扇开的小牌：这一手的缩影，每张画一个图标。展开时牌从这里抽出来、收起时缩回这里。 */
/* 牌多一张（昨晚的睡前牌）时不加宽：总跨度、总角度固定，按张数均分，整把留在卡里不出界。 */
.ask-fan { --step: min(60px, calc(150px / (var(--n) - 1))); position: relative; flex: none; width: calc(76px + (var(--n) - 1) * var(--step)); height: 96px; margin: 26px 10px 0 0; }
.ask-mini { position: absolute; bottom: 0; left: calc(var(--i) * var(--step)); display: grid; place-items: center; width: 76px; height: 92px; border-radius: 18px;
  background: color-mix(in srgb, var(--ask-tone) 24%, var(--mat-card-solid)); color: var(--ask-tone);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ask-tone) 28%, transparent), 0 14px 24px -16px rgb(var(--drop) / calc(.7 * var(--drop-k)));
  transform-origin: 50% 120%; rotate: calc((var(--i) - (var(--n) - 1) / 2) * 16deg / var(--n)); }
/* 睡前牌：睡眠的蓝，右上角一个小点。 */
.ask-mini.journal { background: color-mix(in srgb, var(--sleep) 28%, var(--mat-card-solid));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sleep) 34%, transparent), 0 14px 24px -16px rgb(var(--drop) / calc(.7 * var(--drop-k))); }
.ask-mini.journal::after { content: ''; position: absolute; top: 7px; right: 7px; width: 7px; height: 7px; border-radius: 50%; background: var(--sleep); }
.ask-tools { position: absolute; top: 12px; right: 12px; display: flex; gap: 4px; }
.ask-tool { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%;
  background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--subtle); cursor: pointer; transition: background 140ms ease, color 140ms ease, opacity 160ms ease; }
.ask-tool:hover:not(:disabled) { background: color-mix(in srgb, var(--ask-tone) 16%, transparent); color: var(--ink); }
.ask-tool:disabled { cursor: default; opacity: .4; }
.ask-tool:focus-visible, .ask-action:focus-visible, .ask-reset:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 每点一下逆时针转一圈（只动 rotate）。 */
.ask-refresh-icon { display: grid; transition: rotate 560ms cubic-bezier(.32, .72, .24, 1); }
.ask-open { margin-top: -22px; padding: 0 20px 18px; }
.ask-prompt { position: relative; display: grid; }
/* 底色铺在外层：影子在 textarea 下面，textarea 本身透明。影子和 textarea 同字体、同内边距、同折行，字透明，只露出那句的下划线。 */
.ask-field { position: relative; display: grid; border-radius: 14px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.ask-question, .ask-shadow { padding: 12px 14px; font: var(--fs-sm) / 1.6 var(--font-sans); letter-spacing: normal; white-space: pre-wrap; overflow-wrap: break-word; }
.ask-question { position: relative; width: 100%; min-height: 5.2em; field-sizing: content; border: 0; border-radius: 14px; resize: none;
  background: transparent; box-shadow: inset 0 0 0 1px var(--mat-line); color: var(--ink); transition: box-shadow 160ms ease; }
.ask-shadow { position: absolute; inset: 0; overflow: hidden; color: transparent; pointer-events: none; user-select: none; }
.ask-shadow mark { border-radius: 3px; background: transparent; color: transparent;
  text-decoration: underline 2px var(--sleep); text-underline-offset: 4px; text-decoration-skip-ink: none; animation: ask-ink 700ms ease; }
/* 那句刚接上（或换了内容）：先泛一层淡蓝再褪掉。 */
@keyframes ask-ink { from { background: color-mix(in srgb, var(--sleep) 24%, transparent); } to { background: transparent; } }
.ask-question:hover { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ask-question:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.ask-reset { justify-self: start; display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; padding: 2px 6px; border: 0; border-radius: 8px;
  background: none; color: var(--subtle); font: 650 var(--fs-xs) var(--font-sans); cursor: pointer; }
.ask-reset:hover { color: var(--ink); }
.ask-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; }
.ask-action { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: transparent; color: var(--ink); font: 600 var(--fs-sm) var(--font-sans); cursor: pointer; transition: transform 160ms ease, background 140ms ease, opacity 160ms ease; }
.ask-action:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.ask-action:active:not(:disabled) { transform: scale(.97); }
.ask-action.on { border-color: var(--ask-tone); color: var(--ask-tone); }
.ask-action:disabled { cursor: default; opacity: .45; }
.ask-note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); text-align: right; overflow-wrap: anywhere; }
.ask-note.sent { color: var(--good, var(--accent)); }
.ask-note.failed { color: var(--danger); }

/* 换一问：旧的往上走、淡出；新的各行由 onSwapEnter 依次弹上来，两段错开不叠影。 */
.ask-swap-leave-active { transition: opacity 200ms ease, transform 220ms cubic-bezier(.4, 0, .8, .6); }
.ask-swap-leave-to { opacity: 0; transform: translateY(-12px); }
.ask-fade-enter-active, .ask-fade-leave-active { transition: opacity 160ms ease; }
.ask-fade-enter-from, .ask-fade-leave-to { opacity: 0; }
/* 整张卡头一次出现：原地淡入。缩成胶囊、从胶囊长回来走窗口形变（chipFlight），那时不加这层过渡。 */
.ask-card-enter-active { transition: opacity 360ms ease; }
.ask-card-enter-from { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .ask-refresh-icon { transition-duration: 1ms; } .ask-shadow mark { animation: none; } }
/* 窄一点：标题小一号，扇牌收紧。 */
@container (max-width: 700px) {
  .ask-main { padding: 20px 20px 20px 22px; }
  .ask-text { padding-right: 8px; }
  .ask-text strong { font-size: var(--fs-2xl); }
  .ask-body { gap: 12px; }
  .ask-fan { --step: min(44px, calc(110px / (var(--n) - 1))); margin: 30px 4px 0 0; }
}
@container (max-width: 440px) {
  .ask-main { min-height: var(--card-min, 0px); padding: 18px 18px 16px; }
  .ask-fan { display: none; }
  .ask-text { padding-right: 70px; }
  .ask-actions { justify-content: stretch; }
  .ask-action { flex: 1 1 auto; justify-content: center; }
}
</style>

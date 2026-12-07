<script setup lang="ts">
/**
 * 首页「今日一问」：概览「我的指标」下面一张主角牌，问今天最该问 AI 的那一个问题——问题本身当标题，右边一把扇开的小牌。
 *
 * - 问什么：`rankSuggestions`（lib/cards/hands/rank.ts）按当天情况排好全部能问的模板，第一个是推荐；
 *   后端的触发码（刚练完、昨晚睡得差、很久没动）也参与排序，句子在这里按语言写。
 * - 右上角的刷新键：换下一问，一直点就一圈圈换，转完回到推荐那个；换到的那一问记到当天（useSuggestCards）。
 *   旧的一问往上走、由清变糊、淡出，新的从下面由糊变清、淡入（只动 transform / opacity / 小范围 filter）。展开着时不换。
 * - 点卡：卡面不动，整张卡往下长开（高度平滑过渡，下面的行跟着往下滑），牌桌（HandTable）：牌从卡面右边那把扇牌里抽出来排开 → 问题（文本框，直接改，改了就是交出去的那句；
 *   旁边「恢复默认」）→ 「换几张牌」「去交给 AI 细调」「按住交给 <所选 AI>」（和交给 AI 页门锁同一套蓄力发射）。
 *   再点卡面 / Esc：牌原路缩回那把扇牌，同时卡往回收（牌一开始往回飞，卡高就跟着收）。不在本地调用任何模型。
 *   卡面开着、收着是同一个样子（标题、扇牌都不挪）：牌从哪把扇牌飞出去就飞回哪里，不会落空。
 * - ×：卡沿弧线缩成「我的指标」标题右边一枚小胶囊（SuggestChip，当天有效；lib/motion/chipFlight.ts 的窗口形变，
 *   圆角不拉伸），同时卡原来占的地方收拢、下面的行滑上去；开着时不先收牌，摊着牌的整张卡一步缩进胶囊。
 *   点胶囊完全倒放。设置 → AI 里能整个关掉。
 *   没有能问的就整张不画。
 * - 每周卡（上一周）占的是同一个位置：新的一周头一次打开首页先出它。标题是上周变化最大的一件事（后端给事实，只和自己此前
 *   28 天比），右边周一到周日七张小牌，点开同样发牌交给 AI。展开过或按了 × 就算看过：× 缩成自己的小胶囊，位置还给今日一问；
 *   展开过没按 × 的，离开首页再回来时也让出位置。点小胶囊再展开。不列一遍「这一周」卡里那些格子。
 * - 去交给 AI 细调：从卡面这一块长成那一页，返回时落回这里（卡展开时整张几乎一屏高，从它长出来看不出在动）。
 * - 睡前打卡：今天醒来那晚记了，又没手动换过别的，卡面就是「昨晚睡得怎么样」；小字那一行换成心情和勾的标签
 *   （首页打卡记好后飞进这里，SleepJournalCard），右上角多一个「改」，点了打卡卡原路展开回来。
 *   离开概览时牌桌就地收掉，回来时卡是合上的：返回形变落回的就是整张卡，不会只落回上半截、牌还摊在下面。
 */
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue';
import { useRouter } from 'vue-router';
import Icon, { type IconName } from '../Icon.vue';
import { useSuggestText } from './suggest.i18n';
import { useHandsText } from '../cards/hands.i18n';
import { handQuestion, handSport, handSubtitle, handWorkout, useHandDeal } from '../../composables/useHandDeal';
import { bucketOf, currentIndex, rankSuggestions, sportOf, weekDays, weekReview, type Hand, type RankedSuggestion, type Sport, type SuggestTemplate } from '../../lib/cards/hands';
import { afterMotion } from '../../lib/motion/budget';
import { growInPlace } from '../../lib/motion/reflow';
import { suggestAvailable, suggestCard, suggestChip, suggestMorph, suggestMorphKind, suggestSleepReady, useSuggestCards, weekChip, weekKey, weekUp } from '../../composables/useSuggestCards';
import { riseIn } from '../../lib/motion/rise';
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
import { CARD_RETURN_MS, reducedMotion, SPRINGS } from '../../lib/motion/cards';
import { useWeeklyFactText } from '../weeklyFactText';
import type { InsightFact } from '../../types';
import type { Suggestion } from '../../types/hands';

/**
 * `kind`：概览把每周卡和今日一问并排放（`.ask-pair` 里各一张，各占半行），这一张只管其中一种；
 * 不给就是旧的一个位置轮流放。并排时：
 * - 两张同时在；一张缩成胶囊，另一张从半行平滑铺满一行；胶囊点回来，铺满的那张让出半行；
 * - 点开（发牌）的那张占满一行排到前面，另一张让到下面，都从原位置平移过去（只动 translate / clip-path）。
 */
const props = defineProps<{ kind?: 'week' | 'today' }>();
const loadTable = () => import('../cards/HandTable.vue');
const HandTable = defineAsyncComponent(loadTable);
const t = useSuggestText();
const weekly = useWeeklyFactText();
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
watch(() => ranked.value.length > 0, (has) => { if (props.kind !== 'week') suggestAvailable.value = has; }, { immediate: true });
const mini = computed(() => prefs.minimized());
const index = computed(() => currentIndex(ranked.value, prefs.picked(), !isBlank(lastNight.value)));

/* ---------- 每周卡：上一周 ---------- */
interface WeekCard { template: 'week_review'; hand: Hand; suggestion: Extract<Suggestion, { code: 'week_review' }> }
type ShownCard = RankedSuggestion | WeekCard;
const week = computed<WeekCard | null>(() => {
  const facts = deal.facts.value;
  const signal = signals.value.find((s): s is WeekCard['suggestion'] => s.code === 'week_review');
  if (!facts || !signal || !prefs.showToday()) return null;
  const dealt = weekReview(facts, signal.week_start);
  return dealt.ok ? { template: 'week_review', hand: dealt.hand, suggestion: signal } : null;
});
/* 换了一周（或头一次读到）：没看过就占上位置。没有每周卡就让开。 */
watch(() => week.value?.suggestion.key ?? null, (key) => {
  if (props.kind === 'today') return;
  weekKey.value = key;
  weekUp.value = key !== null && !prefs.weekSeen(key);
}, { immediate: true });
const onWeek = computed(() => props.kind !== 'today' && weekUp.value && week.value !== null);
/* 今天能不能问睡眠（且每周卡不在占位）：能的话首页打卡记好后并进这张卡。并排时每周卡不占今日一问的位置。 */
watch(() => !onWeek.value && ranked.value.some((s) => s.template === 'sleep_review'), (ready) => { if (props.kind !== 'week') suggestSleepReady.value = ready; }, { immediate: true });
const current = computed<ShownCard | null>(() => (onWeek.value ? week.value : props.kind === 'week' ? null : ranked.value[index.value] ?? null));
/** 位置上有没有牌可画：每周卡占着就画它，否则看今日一问缩没缩。 */
const present = computed(() => {
  if (props.kind === 'week') return onWeek.value;
  if (props.kind === 'today') return !mini.value && ranked.value.length > 0;
  return onWeek.value || (!mini.value && ranked.value.length > 0);
});
const COUNTED = new Set(['sleep_duration', 'workout_count']);
const weekTitle = (card: WeekCard): string => {
  const h = card.suggestion.headline;
  const what = weekly.metricLabel(`weekly.${h.metric}`, h.metric);
  // 打分和负荷只报数：标题里「33 score」「349 load」读不通。
  const value = weekly.formatNumber({ metric: h.metric, unit: h.unit === 'score' || h.unit === 'load' ? '' : h.unit } as InsightFact, h.value);
  const tt = t.value.week;
  if (h.delta_percent === null) return tt.plain(what, value);
  const percent = `${Math.abs(h.delta_percent).toFixed(Math.abs(h.delta_percent) < 10 ? 1 : 0)}%`;
  if (h.direction === 'same') return tt.same(what, value);
  if (COUNTED.has(h.metric)) return h.direction === 'higher' ? tt.more(what, value, percent) : tt.fewer(what, value, percent);
  return h.direction === 'higher' ? tt.higher(what, value, percent) : tt.lower(what, value, percent);
};
const weekdayOf = (date: string, style: 'narrow' | 'long') => displayDateTimeFormatter({ weekday: style }).format(parseDisplayDate(date));
/** 右边七张小牌：周一到周日，那天有什么就画什么；没有记录的压暗、不画图标。 */
const weekMinis = computed(() => {
  const card = onWeek.value ? week.value : null;
  if (!card || !deal.facts.value) return [];
  return weekDays(deal.facts.value, card.suggestion.week_start).map(({ date, card: one }) => ({
    date,
    day: weekdayOf(date, 'narrow').replace(/\.$/, ''),
    icon: (!one ? null : one.kind === 'night' ? 'moon' : SPORT_ICON[sportOf(one.workout.workout_type)]) as IconName | null,
    night: one?.kind === 'night',
  }));
});

/**
 * 每个模板的一簇小图标（卡面右边那叠小牌上各画一个）和色调。`sport` 是占位：画这一手牌那项运动的图标
 * （跑步小人、自行车、泳姿……），不默认是跑步。
 */
const LOOK: Record<SuggestTemplate, { icons: Array<IconName | 'sport'>; tone: string }> = {
  plan_tomorrow: { icons: ['sun', 'sport', 'heart'], tone: 'var(--accent)' },
  sleep_review: { icons: ['moon', 'heart'], tone: 'var(--sleep)' },
  review_workout: { icons: ['sport', 'clock'], tone: metricColor('training_load') },
  race_review: { icons: ['star', 'sport', 'moon'], tone: metricColor('training_load') },
  distance_best: { icons: ['star', 'pace'], tone: metricColor('training_load') },
  same_route: { icons: ['map', 'sport'], tone: metricColor('steps') },
  recovery_nights: { icons: ['hrv', 'moon', 'warning'], tone: metricColor('hrv') },
  comeback: { icons: ['timeline-flag', 'sport'], tone: metricColor('steps') },
  session_review: { icons: ['sport', 'heart', 'clock'], tone: metricColor('training_load') },
  strength_exercise: { icons: ['sport', 'star'], tone: metricColor('strength_top_weight') },
};
const SPORT_ICON: Record<Sport, IconName> = {
  run: 'run', ride: 'bike', swim: 'swim', hike: 'mountain', strength: 'training-load', mobility: 'activity', other: 'activity',
};
const iconsOf = (s: RankedSuggestion): IconName[] => {
  const sport = handSport(s.hand);
  const icons = LOOK[s.template].icons.map((icon) => (icon === 'sport' ? (sport ? SPORT_ICON[sport] : 'activity') : icon));
  return [...new Set(icons)];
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
/** 小字：和项目有关的两问按这一手牌的运动说（骑行、游泳、徒步各一句），其余照模板。 */
const subOf = (s: RankedSuggestion): string => {
  const tt = t.value;
  const sport = handSport(s.hand);
  if (s.template === 'distance_best' && sport === 'ride') return tt.sportSub.bestRide;
  if (s.template === 'distance_best' && sport === 'swim') return tt.sportSub.bestSwim;
  if (s.template === 'same_route' && sport === 'ride') return tt.sportSub.routeRide;
  if (s.template === 'same_route' && sport === 'hike') return tt.sportSub.routeHike;
  return tt.sub[s.template];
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
    moodName: mood ? jt.value.mood[mood.key] : '',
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
const questionOf = (s: ShownCard, hand: Hand) =>
  (s.template === 'sleep_review' ? sleepReviewQuestion() : handQuestion(hand, ht.value, s.suggestion));
const instant = reducedMotion();
const face = computed(() => {
  const s = current.value;
  if (!s) return null;
  if (s.template === 'week_review') {
    return {
      key: s.suggestion.key, title: weekTitle(s), icons: ['week-bars'] as IconName[], tone: metricColor(s.suggestion.headline.metric),
      sub: t.value.week.cardCount(handSubtitle(s.hand, ht.value) ?? '', s.hand.cards.length),
    };
  }
  return { key: s.template, title: titleOf(s), sub: `${subOf(s)} · ${ht.value.cardCount(s.hand.cards.length)}`, icons: iconsOf(s), tone: LOOK[s.template].tone };
});

/* ---------- 换一问 ---------- */
const spins = ref(0);
const open = ref(false);
const next = () => {
  if (open.value || onWeek.value || ranked.value.length < 2) return;
  spins.value += 1;
  const to = ranked.value[(index.value + 1) % ranked.value.length]!;
  prefs.pick(to.template);
};

/* ---------- 展开：牌从卡面那叠小牌里抽出来 ---------- */
const root = ref<HTMLElement | null>(null);
/* 首页打卡记好后要飞进这张卡：挂着时告诉它在哪。 */
watch(root, (el) => { if (props.kind !== 'week') suggestCard.value = el; });
onBeforeUnmount(() => { if (suggestCard.value === root.value) suggestCard.value = null; });

/* ---------- 并排的两张（概览的 .ask-pair） ---------- */
/** 展开（发牌）时占满一行。 */
const wide = ref(false);
const pairHost = (): HTMLElement | null => {
  const host = root.value?.parentElement;
  return host?.classList.contains('ask-pair') ? host : null;
};
const pairCards = (host = pairHost()) => (host ? [...host.querySelectorAll<HTMLElement>(':scope > .ask')] : []);
const snapPair = (host = pairHost()) => new Map(pairCards(host).map((card) => [card, card.getBoundingClientRect()] as const));
/** 版面换过之后（一张走了 / 回来了 / 占满一行），各张从原来的位置和宽高过渡过去：只动 translate 和 clip-path，内容不缩放。 */
const reflowPair = (before: Map<HTMLElement, DOMRect>): Animation[] => {
  if (instant) return [];
  const out: Animation[] = [];
  for (const [card, a] of before) {
    if (!card.isConnected || card.style.visibility === 'hidden' || card.style.display === 'none') continue;
    const b = card.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    const cutX = Math.max(0, b.width - a.width);
    const cutY = Math.max(0, b.height - a.height);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && cutX < 1 && cutY < 1) continue;
    const r = radiusOf(card);
    out.push(card.animate([
      { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, clipPath: `inset(0 ${cutX.toFixed(1)}px ${cutY.toFixed(1)}px 0 round ${r}px)` },
      { translate: '0px 0px', clipPath: `inset(0 0 0 0 round ${r}px)` },
    ], { duration: FLY_MS, easing: OPEN_EASE }));
  }
  return out;
};
/** 并排时换排法：整块（连同下面的行）平滑让位，两张各自滑到新位置。只有一张时什么都不做。 */
const rearrange = async (change: () => unknown) => {
  const host = pairHost();
  if (!host || pairCards(host).length < 2 || instant) { await change(); await nextTick(); return; }
  const before = snapPair(host);
  let moves: Animation[] = [];
  const grown = await growInPlace(host, change, { afterLayout: () => { moves = reflowPair(before); } });
  await Promise.all([...moves, ...grown.animations].map((a) => a.finished.catch(() => undefined)));
};
/* 卡面没换问题、只是那一行心情和标签变了（打卡记好 / 改过）：那一行重新浮上来。 */
watch(() => journalRow.value && JSON.stringify(journalRow.value), (now, before) => {
  if (!now || now === before || instant) return;
  void nextTick(() => { riseIn(root.value?.querySelectorAll('.ask-journal > *') ?? [], { stagger: 40, delay: 120, distance: '12px', scale: 0.92 }); });
});
/** 换一问：新的一问各行依次从下方 Q 弹地浮上来（旧的先淡出，见样式里的 ask-swap-leave）。 */
const onSwapEnter = (el: Element, done: () => void) => {
  if (instant) { done(); return; }
  const parts = el.querySelectorAll('.ask-eyebrow, .ask-text strong, .ask-text small, .ask-journal, .ask-mini');
  const animations = riseIn(parts, { spring: SPRINGS.rise, stagger: 45, delay: 30, distance: '18px' });
  void Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(done);
};
const faceEl = ref<HTMLElement | null>(null);
const stack = ref<HTMLElement | null>(null);
const setStack = (el: Element | ComponentPublicInstance | null) => { stack.value = el instanceof HTMLElement ? el : null; };
const table = ref<{ close: (options?: { quiet?: boolean }) => Promise<void>; isClosing: () => boolean } | null>(null);
/** 展开时摊开的那一手（换牌后跟着变）。 */
const hand = shallowRef<Hand | null>(null);
const showBench = ref(false);
const sendState = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle');

/* ---------- 卡高：开合时整张卡的高度平滑过渡，下面的行跟着滑（一张卡一个高度动画，开合各一次） ---------- */
const OPEN_MS = paced(460);
let sizing: Animation | null = null;
/** 卡高从 `from`（默认此刻看到的高度）平滑过渡到 `to`。 */
const resize = (to: number, duration: number, easing: string, start?: number) => {
  const el = root.value;
  if (!el) return null;
  const from = start ?? el.getBoundingClientRect().height;
  sizing?.cancel();
  el.style.height = '';
  if (instant || Math.abs(from - to) < 1) { sizing = null; return null; }
  sizing = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration, easing, fill: 'forwards' });
  return sizing;
};
const releaseSize = () => { sizing?.cancel(); sizing = null; if (root.value) root.value.style.height = ''; };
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
const toggle = async () => {
  if (open.value) { if (!table.value?.isClosing()) await table.value?.close(); return; }
  const s = current.value;
  if (!s || opening || suggestMorph.value !== 'idle') return;
  opening = true;
  // 展开就算看过：单独一个位置时，离开首页再回来就让给今日一问。并排时两张一直都在，直到点 ×。
  if (s.template === 'week_review' && !props.kind) prefs.markWeekSeen(s.suggestion.key);
  try {
    // 牌和牌桌先备好（不动画面），再一步到位：并排的话占满一行、另一张同时铺满下一行，卡跟着长开，不先挪再停再发。
    const [refined] = await Promise.all([deal.refineRoute({ ok: true, hand: s.hand }), loadTable()]);
    hand.value = refined.ok ? refined.hand : s.hand;
    void deal.loadLines(hand.value);
    showBench.value = false;
    sendState.value = 'idle';
    // 先按住此刻的高度再挂牌桌：挂上的那几帧卡不会一下撑开，量好长开后的高度再平滑长过去。
    const el = root.value;
    const from = el?.getBoundingClientRect().height ?? 0;
    if (el && !instant) el.style.height = `${from}px`;
    const host = pairHost();
    if (host && !wide.value && pairCards(host).length > 1 && !instant) {
      const before = snapPair(host);
      await growInPlace(host, () => { wide.value = true; open.value = true; }, { afterLayout: () => { reflowPair(before); } });
    } else {
      open.value = true;
    }
    await tableMounted();
    if (!el || instant) return;
    const to = await settledHeight(el);
    if (!open.value) { el.style.height = ''; return; }
    const grow = resize(to, OPEN_MS, OPEN_EASE, from);
    // 长到了就放开：之后换牌、改问题时卡跟着内容自己变高。
    void grow?.finished.then(() => { if (sizing === grow) releaseSize(); }, () => undefined);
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
  if (faceEl.value) resize(faceEl.value.offsetHeight, CARD_RETURN_MS, CLOSE_EASE);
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
    if (!instant) await (sizing?.finished.catch(() => undefined) ?? wait(OPEN_MS));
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
  // 收好了：回到半行，另一张从下面回到旁边。
  if (wide.value) await rearrange(() => { wide.value = false; });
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
watch(() => current.value?.template, () => { edited.value = null; });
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
  if (s.suggestion && s.template !== 'week_review') prefs.close(s.suggestion.code, s.suggestion.key);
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

/* ---------- ×：缩成「我的指标」旁边的小胶囊；胶囊点开时从它长回来（lib/motion/chipFlight.ts） ---------- */
const FLY_MS = paced(520);
/** 卡的圆角（整段形变用它；胶囊那一端浏览器自动夹成半圆）。 */
const radiusOf = (el: HTMLElement) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 26;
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
const glideScroll = (delta: number, duration: number) => {
  const box = mainScroller();
  if (!box || !delta) return;
  const start = box.scrollTop;
  const t0 = performance.now();
  const ease = (x: number) => 1 - (1 - x) ** 3;
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / duration);
    box.scrollTop = start + delta * ease(p);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};
const shifted = (rect: DOMRect, delta: number) => ({ left: rect.left, top: rect.top - delta, width: rect.width, height: rect.height });
/**
 * 卡在概览网格里占的那一格收拢 / 让开：卡高在原高和 0 之间过渡。网格的行距收不掉（0 高的一行照样夹着上下两道行距），
 * 所以下一行同时借走一道行距（负的上外边距）；收完卡撤掉、借的还回去，前后版面一样，下面的行一路平滑、最后不跳。
 */
const slotMotion = (card: HTMLElement, closing: boolean): Animation[] => {
  // 并排的位置上只剩这一张：收拢 / 让开的是整排。
  const host = pairHost();
  const el = host && pairCards(host).length <= 1 ? host : card;
  const gap = Number.parseFloat(getComputedStyle(el.parentElement ?? el).rowGap) || 0;
  const timing = { duration: FLY_MS, easing: OPEN_EASE, fill: 'forwards' as const };
  const order = <T,>(frames: [T, T]) => (closing ? frames : [frames[1], frames[0]]);
  const motions = [el.animate(order([{ height: `${el.getBoundingClientRect().height}px` }, { height: '0px' }]), timing)];
  const below = el.nextElementSibling;
  if (below instanceof HTMLElement && gap) motions.push(below.animate(order([{ marginTop: '0px' }, { marginTop: `${-gap}px` }]), timing));
  return motions;
};
const minimize = async () => {
  if (suggestMorph.value !== 'idle' || opening || table.value?.isClosing()) return;
  const el = root.value;
  const isWeek = onWeek.value;
  const chip = isWeek ? weekChip.value : suggestChip.value;
  if (isWeek && week.value) prefs.markWeekSeen(week.value.suggestion.key);
  const leave = () => { if (isWeek) weekUp.value = false; else prefs.minimize(); };
  if (instant || !el || !chip) {
    if (open.value) await table.value?.close({ quiet: true });
    leave();
    return;
  }
  suggestMorphKind.value = isWeek ? 'week' : 'today';
  // 开着也不先收牌：摊着牌的整张卡就是起点，一步缩进胶囊（先收牌、再回扇牌、再缩，三段太拖）。
  suggestMorph.value = 'to-chip';
  releaseSize();
  // 胶囊在上面、已经滚出屏幕：页面跟着往上回，胶囊落在看得见的地方。
  const chipRect = chip.getBoundingClientRect();
  const delta = scrollNeed(chipRect);
  const flight = flyCardChip({ from: el, to: chip, toRect: shifted(chipRect, delta), radius: radiusOf(el), duration: FLY_MS, easing: OPEN_EASE });
  glideScroll(delta, FLY_MS);
  // 并排着、旁边还有一张：这张一起飞就让出位置，旁边那张从半行平滑铺满一行。
  const host = pairHost();
  if (host && pairCards(host).length > 1) {
    el.style.visibility = 'hidden';
    void rearrange(() => { el.style.display = 'none'; });
    await flight.finished;
    open.value = false;
    showBench.value = false;
    wide.value = false;
    leave();
    await nextTick();
    suggestMorph.value = 'idle';
    await nextTick();
    flight.remove();
    return;
  }
  if (!props.kind && isWeek && !mini.value && ranked.value.length) {
    // 位置还给今日一问：它当场接上、淡进来，占的高度从每周卡此刻那么高平滑过渡过去，下面的行不跳。
    const tall = el.getBoundingClientRect().height;
    open.value = false;
    showBench.value = false;
    weekUp.value = false;
    await nextTick();
    const next = root.value;
    if (next) {
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FLY_MS, easing: 'ease-out' });
      const grow = resize(next.offsetHeight, FLY_MS, OPEN_EASE, tall);
      void grow?.finished.then(() => { if (sizing === grow) releaseSize(); }, () => undefined);
    }
    await flight.finished;
    suggestMorph.value = 'idle';
    await nextTick();
    flight.remove();
    return;
  }
  el.style.visibility = 'hidden';
  const slot = slotMotion(el, true);
  await flight.finished;
  // 卡撤掉（顺手拆掉藏着的牌桌）、借走的行距还回去、胶囊亮出来、板撤掉：都落在同一帧。
  // 撤卡时形变还没回到 idle：过渡不走 CSS，当场就撤，不会多留两帧。
  open.value = false;
  showBench.value = false;
  leave();
  await nextTick();
  for (const motion of slot) motion.cancel();
  suggestMorph.value = 'idle';
  await nextTick();
  flight.remove();
};
/* 点胶囊换牌之前，位置上那张此刻有多高（没有就是 0）。开着的牌桌跟着那张一起撤。 */
let replaced = 0;
/* 并排：这张从胶囊长回来之前，旁边那张此刻在哪（铺满一行的）；挂上后它让出半行，从这里滑过去。 */
let pairBefore: Map<HTMLElement, DOMRect> | null = null;
watch(present, (now) => {
  if (!now || suggestMorph.value !== 'from-chip') return;
  const host = document.querySelector<HTMLElement>(`.ask-pair`);
  pairBefore = host ? snapPair(host) : null;
}, { flush: 'pre' });
watch(onWeek, () => {
  replaced = suggestMorph.value === 'from-chip' && root.value ? root.value.getBoundingClientRect().height : 0;
  if (suggestMorph.value === 'to-chip') return;
  sizing?.cancel();
  sizing = null;
  open.value = false;
  showBench.value = false;
}, { flush: 'pre' });
/* 点了胶囊：卡挂上的这一刻（还没画出来）拍下长开后的样子，藏起来让出位置，板从胶囊飞过来。 */
watch(root, (el) => {
  if (!el || suggestMorph.value !== 'from-chip') return;
  const chip = suggestMorphKind.value === 'week' ? weekChip.value : suggestChip.value;
  if (!chip) { suggestMorph.value = 'idle'; return; }
  // 位置上本来就有另一张（每周卡换今日一问，或反过来）：只换牌，占的高度从刚才那张平滑过渡，不收拢再撑开。
  const swapped = replaced > 0 ? replaced : null;
  replaced = 0;
  // 卡长回的位置在下面、看不全：页面跟着往下拉，卡整张落在屏幕里。
  const cardRect = el.getBoundingClientRect();
  const delta = scrollNeed(cardRect);
  const flight = flyCardChip({ from: chip, to: el, toRect: shifted(cardRect, delta), radius: radiusOf(el), duration: FLY_MS, easing: OPEN_EASE });
  glideScroll(delta, FLY_MS);
  el.style.visibility = 'hidden';
  const neighbours = pairBefore;
  pairBefore = null;
  const paired = !!neighbours && neighbours.size > 0;
  if (paired) reflowPair(neighbours!);
  const slot = swapped || paired ? [] : slotMotion(el, false);
  const grow = swapped ? resize(el.offsetHeight, FLY_MS, OPEN_EASE, swapped) : null;
  void flight.finished.then(() => {
    for (const motion of slot) motion.cancel();
    if (grow && sizing === grow) releaseSize();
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
/* 展开过的每周卡：离开首页再回来就让出位置（已经在胶囊里了）。 */
const yieldWeek = () => { if (props.kind !== 'week' && week.value && prefs.weekSeen(week.value.suggestion.key) && suggestMorph.value === 'idle') weekUp.value = false; };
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
    yieldWeek();
  };
  collapse();
});
</script>

<template>
  <Transition name="ask-card" :css="suggestMorph === 'idle'">
    <section v-if="face && present" :key="onWeek ? 'week' : 'today'" ref="root" :class="['ask', { open, week: onWeek, wide }]" :style="{ '--ask-tone': face.tone }" role="group" :aria-label="onWeek ? t.week.aria : t.aria">
      <div ref="faceEl" class="ask-face">
        <button type="button" class="ask-main" :aria-expanded="open" :aria-label="open ? t.collapse : t.expand" @click="toggle">
          <Transition :name="instant ? 'ask-fade' : 'ask-swap'" mode="out-in" @enter="onSwapEnter">
            <span :key="face.key" class="ask-body">
              <span class="ask-text">
                <span class="ask-eyebrow"><Icon :name="face.icons[0]!" :size="14" />{{ onWeek ? t.week.aria : t.aria }}</span>
                <strong>{{ face.title }}</strong>
                <!-- 记了睡前打卡：小字换成心情和标签（首页打卡记好后飞进来的就是这些）。 -->
                <span v-if="journalRow" class="ask-journal">
                  <span v-if="journalRow.mood" class="ask-jmood"><MoodFace :code="journalRow.mood" :size="22" />{{ journalRow.moodName }}</span>
                  <span v-for="tag in journalRow.tags" :key="tag.code" class="ask-jtag" :style="{ '--chip-tone': tag.color }"><BedtimeIcon :code="tag.code" :size="16" />{{ jt.tag[tag.key] }}</span>
                </span>
                <small v-else>{{ face.sub }}</small>
              </span>
              <span v-if="onWeek" :ref="setStack" class="ask-fan week" aria-hidden="true" :style="{ '--n': weekMinis.length }">
                <span v-for="(mini, i) in weekMinis" :key="mini.date" :class="['ask-mini', { empty: !mini.icon, night: mini.night }]" :style="{ '--i': i }">
                  <b>{{ mini.day }}</b><Icon v-if="mini.icon" :name="mini.icon" :size="16" />
                </span>
              </span>
              <span v-else :ref="setStack" class="ask-fan" aria-hidden="true" :style="{ '--n': face.icons.length + (journalMini ? 1 : 0) }">
                <span v-for="(icon, i) in face.icons" :key="icon" class="ask-mini" :style="{ '--i': i }"><Icon :name="icon" :size="18" /></span>
                <!-- 昨晚记了睡前日志：多一张睡前牌（蓝边、右上角一个小点），它那句话会接在问题后面。 -->
                <span v-if="journalMini" class="ask-mini journal" :style="{ '--i': face.icons.length }">
                  <BedtimeIcon v-if="journalMini.tag" :code="journalMini.tag" :size="20" /><MoodFace v-else-if="journalMini.mood" :code="journalMini.mood" :size="22" />
                </span>
              </span>
            </span>
          </Transition>
        </button>
        <div class="ask-tools">
          <button v-if="canEditJournal" type="button" class="ask-tool" :aria-label="jt.edit" :title="jt.edit" @click="editJournal"><Icon name="edit" :size="14" /></button>
          <button v-if="!onWeek" type="button" class="ask-tool" :disabled="open || ranked.length < 2" :aria-label="t.refresh" :title="t.refresh" @click="next">
            <span class="ask-refresh-icon" :style="{ rotate: `${-360 * spins}deg` }"><Icon name="refresh" :size="15" /></span>
          </button>
          <button type="button" class="ask-tool" :aria-label="onWeek ? t.week.minimize : t.minimize" :title="onWeek ? t.week.minimize : t.minimize" @click="minimize"><Icon name="x" :size="14" /></button>
        </div>
      </div>
      <div v-if="open && hand && current" class="ask-open">
        <HandTable ref="table" :hand="hand" :title="face.title" :lines="deal.lines.value" :anchor="stack" :show-bench="showBench"
          @change="onChange" @returning="onReturning" @close="onClose">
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
/* 主角牌：首页「我的指标」下面整行一张卡，问题当标题；右上角一抹这一问的色调。 */
.ask { position: relative; container-type: inline-size; border-radius: var(--radius-lg); overflow: hidden;
  background: radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, var(--ask-tone) 18%, transparent), transparent 62%), var(--mat-card);
  box-shadow: var(--mat-rim, inset 0 0 0 1px var(--mat-line)), var(--mat-shadow, 0 24px 40px -28px rgb(0 0 0 / .6)); }
/* 并排时展开的那张：占满一行，但不换顺序——上一周永远在上、今日一问在下，哪张展开就在自己那一行原地长开
   （以前展开的那张排到最前面，点哪张哪张就飞到顶上，两张的上下关系一直在变）。 */
.ask.wide { z-index: 1; grid-column: 1 / -1; }
/* 展开的那张占满一行时另一张也铺满下一行（概览的 .ask-pair 按 :has 换成一列），不挤在半行里。 */
.ask-face { position: relative; }
.ask-main { display: flex; width: 100%; min-height: 148px; padding: 22px 26px 22px 24px; border: 0; background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.ask-main:focus-visible { outline: 2px solid var(--focus); outline-offset: -4px; border-radius: var(--radius-lg); }
.ask-body { display: flex; flex: 1; align-items: center; gap: 20px; min-width: 0; }
.ask-text { display: grid; flex: 1; gap: 6px; align-content: center; min-width: 0; padding-right: 64px; }
.ask-eyebrow { display: inline-flex; align-items: center; gap: 7px; color: var(--ask-tone); font-size: var(--fs-xs); font-weight: 700; letter-spacing: .06em; }
.ask-text strong { color: var(--ink); font-size: var(--fs-3xl); font-weight: 700; line-height: 1.22; text-wrap: balance; overflow-wrap: anywhere; }
.ask-text small { color: var(--subtle); font-size: var(--fs-sm); font-weight: 600; overflow-wrap: anywhere; }
/* 小字位置上的心情和标签：一行小胶囊，和小字差不多高（卡面高度不跳）。 */
.ask-journal { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.ask-jmood, .ask-jtag { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 1px 10px 1px 4px; border-radius: 999px;
  color: var(--ink); font-size: var(--fs-xs); font-weight: 650; white-space: nowrap; }
.ask-jmood { background: color-mix(in srgb, var(--sleep) 14%, transparent); }
.ask-jtag { background: color-mix(in srgb, var(--chip-tone) 13%, transparent); }
/* 右边一把扇开的小牌：这一手的缩影，每张画一个图标。展开时牌从这里抽出来、收起时缩回这里。 */
/* 牌多一张（昨晚的睡前牌）时不加宽：总跨度、总角度固定，按张数均分，整把留在卡里不出界。 */
.ask-fan { --step: calc(78px / var(--n)); position: relative; flex: none; width: calc(70px + (var(--n) - 1) * var(--step)); height: 94px; margin: 24px 10px 0 0; }
.ask-mini { position: absolute; bottom: 0; left: calc(var(--i) * var(--step)); display: grid; place-items: start; padding: 9px; width: 70px; height: 90px; border-radius: 12px;
  background: var(--mat-raised); color: var(--ask-tone);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ask-tone) 28%, transparent), 0 14px 24px -16px rgb(0 0 0 / .7);
  transform-origin: 50% 120%; rotate: calc((var(--i) - (var(--n) - 1) / 2) * 24deg / var(--n)); }
/* 每周卡：周一到周日七张，窄一点、露出星期；没有记录的那天压暗。 */
.ask-fan.week { --step: 27px; width: calc(48px + 6 * var(--step)); }
.ask-fan.week .ask-mini { align-content: space-between; justify-items: center; width: 48px; height: 78px; padding: 9px 0 10px; border-radius: 11px; rotate: calc((var(--i) - 3) * 3deg); translate: 0 calc((var(--i) - 3) * (var(--i) - 3) * .9px - 10px); }
.ask-fan.week b { color: var(--subtle); font: 700 var(--fs-xs) / 1 var(--font-sans); }
.ask-fan.week .night { color: var(--sleep); }
.ask-fan.week .empty { opacity: .5; }
/* 睡前牌：睡眠的蓝，右上角一个小点。 */
.ask-mini.journal { background: linear-gradient(160deg, transparent 30%, color-mix(in srgb, var(--sleep) 16%, transparent)), var(--mat-raised);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sleep) 34%, transparent), 0 14px 24px -16px rgb(0 0 0 / .7); }
.ask-mini.journal::after { content: ''; position: absolute; top: 7px; right: 7px; width: 7px; height: 7px; border-radius: 50%; background: var(--sleep); }
.ask-tools { position: absolute; top: 12px; right: 12px; display: flex; gap: 4px; }
.ask-tool { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%;
  background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--subtle); cursor: pointer; transition: background 140ms ease, color 140ms ease, opacity 160ms ease; }
.ask-tool:hover:not(:disabled) { background: color-mix(in srgb, var(--ask-tone) 16%, transparent); color: var(--ink); }
.ask-tool:disabled { cursor: default; opacity: .4; }
.ask-tool:focus-visible, .ask-action:focus-visible, .ask-reset:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 每点一下逆时针转一圈（只动 rotate）。 */
.ask-refresh-icon { display: grid; transition: rotate 560ms cubic-bezier(.32, .72, .24, 1); }
.ask-open { padding: 0 20px 18px; }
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
.ask-question:focus-visible { outline: none; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 70%, transparent); }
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

/* 换一问：旧的往上走、淡出；新的各行由 onSwapEnter 依次从下方 Q 弹地浮上来，两段错开不叠影。
   不逐帧模糊（整块 blur 每帧重画）。 */
.ask-swap-leave-active { transition: opacity 200ms ease, transform 220ms cubic-bezier(.4, 0, .8, .6); }
.ask-swap-leave-to { opacity: 0; transform: translateY(-12px); }
.ask-fade-enter-active, .ask-fade-leave-active { transition: opacity 160ms ease; }
.ask-fade-enter-from, .ask-fade-leave-to { opacity: 0; }
/* 整张卡头一次出现：原地淡入。缩成胶囊、从胶囊长回来走窗口形变（chipFlight），那时不加这层过渡。 */
.ask-card-enter-active { transition: opacity 360ms ease; }
.ask-card-enter-from { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .ask-refresh-icon { transition-duration: 1ms; } .ask-shadow mark { animation: none; } }
/* 半行宽（并排）：标题小一号，扇牌收紧一点。 */
@container (max-width: 700px) {
  .ask-main { padding: 20px 20px 20px 22px; }
  .ask-text { padding-right: 8px; }
  .ask-text strong { font-size: var(--fs-2xl); }
  .ask-body { gap: 12px; }
  .ask-fan { margin: 34px 4px 0 0; scale: .9; transform-origin: 100% 100%; }
}
@container (max-width: 440px) {
  .ask-main { min-height: 0; padding: 18px 18px 16px; }
  .ask-fan { display: none; }
  .ask-text { padding-right: 70px; }
  .ask-actions { justify-content: stretch; }
  .ask-action { flex: 1 1 auto; justify-content: center; }
}
</style>

<script setup lang="ts">
/**
 * 作者来信的信封（批次 6，想法 3；2026-10-21 按用户给的参考重做：要像信纸，不像卡片）。更新后弹出、或在信匣里重读：
 *
 *   正面（邮票、邮戳、致：用户）→ 点一下翻到背面，或者拖着信封像 3D 模型那样转（2026-10-21 用户：别斜放、要能拖着转）
 *   → 点一下 / 划一下火漆 → 火漆不规则地裂开（崩掉几粒碎屑），上半块跟着封盖翻上去
 *   → 一气呵成（原来抽出、闪到顶上、再折角闪一下，一顿一顿）：对折的信往上抽、信封往下沉，
 *     抽出信封口的那一刻外面那沓信纸原地接手、不停顿，顺着弧线放大落到位，下半页从后面翻下来；信封往后退远淡掉。
 *     路径和时间线见 lib/letters/unfold.ts。
 *     抽信时信纸和信封就分开纵深（一个往前抬、一个往后退），信纸上一直印着第一页的字——不再先出来一张白纸、展开完才浮出字
 *     （太扁、像连在一起、空白页太繁琐）。
 *   → 一页一页地读：① 来信（长信自动分页；跳版更新时几封按旧到新）② 更新说明 ③ 上期回音（有才放）④ 回信
 *
 * 信封有厚度：正反两面各往外让半个厚度，四条侧边是纸边（2026-10-21 用户：转到侧面薄得像一张二维的纸）。
 *
 * 点「知道了」：信纸从这颗按钮往左上角化成灰飞走（lib/motion/ashDissolve.ts）。
 * 半路关掉（Esc、点背后，还没读到最后一页也一样）：从哪里来回哪里去——信纸先原路收回信封（拆信那一段倒着放），
 * 收到一半整只信封就沿飞出来的那条路飞回按钮（ModalDialog → lib/motion/dialogFlight.ts）。
 * 更新后第一次弹出的那封（mustFinish）不能半路关：Esc、点背后都不理，只有翻到最后一页点「知道了」才收起——
 * 像签合同要先拉到底才能点「我已阅读」。信匣里重读、第一封来信照旧可以随时关。
 * 减少动态效果 / 低特效：不放封盖和展开，火漆一点就开，翻页交叉淡入，「知道了」直接收起。重读（opened）时直接是信纸。
 */
import './paper.css';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import ModalDialog from '../ModalDialog.vue';
import { settleCssAnimations } from '../../lib/motion/settle';
import ReleaseNotesList from '../shell/ReleaseNotesList.vue';
import WaxSeal from './WaxSeal.vue';
import EnvelopeArt from './EnvelopeArt.vue';
import LetterPad from './LetterPad.vue';
import LetterFlow from './LetterFlow.vue';
import PagedLeaf from './PagedLeaf.vue';
import EchoSheet from './EchoSheet.vue';
import ReplySheet from './ReplySheet.vue';
import { useLetterText } from './letters.i18n';
import { useLetterEnvelope, type CustomLetter, type Sheet } from '../../composables/useLetterEnvelope';
import { lessMotion } from '../../lib/motion/lessMotion';
import { whenDialogLanded } from '../../lib/motion/dialogFlight';
import { whenFramesSteady } from '../../lib/motion/steady';
import { paced } from '../../lib/motion/timing';
import { playPaperSlide } from '../../lib/letters/sound';
import { PAPER_IN, planUnfold } from '../../lib/letters/unfold';
import { receivedDate, receivedOn } from '../../services/letters';
import type { NoteGroup } from '../../services/updateNotice';

const props = withDefaults(defineProps<{
  versions: string[];
  current: string;
  notes?: NoteGroup[] | null;
  opened?: boolean;
  origin?: HTMLElement | null;
  /** 不是作者来信的信（第一封来信、我的回信）：同一只信封、同一套拆信，纸上画什么由 #sheet 插槽给。 */
  custom?: CustomLetter | null;
  /** 更新后第一次弹出：不许半路关，只能读到最后一页点「知道了」。 */
  mustFinish?: boolean;
}>(), { notes: null, opened: false, origin: null, custom: null, mustFinish: false });
/* closing：一开始收就发（还没放动画），要落盘的事在这时做；done：动画放完。 */
const emit = defineEmits<{ (event: 'closing'): void; (event: 'done'): void }>();
const t = useLetterText();

const authored = computed(() => (props.custom ? [] : props.versions));
const letter = useLetterEnvelope(authored, toRef(props, 'current'), toRef(props, 'notes'));
const { span, draft, replyState, replyError, send } = letter;
const { images: replyImages, preparing: imagesPreparing, failed: imagesFailed, add: addImages, remove: removeImage } = letter.images;
const sheets = computed<Sheet[]>(() => (props.custom
  ? props.custom.sheets.map((sheet) => ({ kind: 'custom' as const, ...sheet })) : letter.sheets.value));
const loaded = computed(() => Boolean(props.custom) || letter.loaded.value);
const composing = computed(() => Boolean(props.custom?.compose));

type Phase = 'front' | 'sealed' | 'opening' | 'reading';
/* 写胶囊：一上来就是信封背面（没封口），自己打开、抽出空信纸。 */
const phase = ref<Phase>(props.opened ? 'reading' : props.custom?.compose ? 'sealed' : 'front');
const index = ref(0);
/*
 * 外面那沓信纸什么时候挂上去排版（透明度 0 藏着、不可操作）：信封出现后不久、人还在看信封的时候。
 * 第一次排要加载字体、找系统回退字体，降速 4× 量到主线程卡 0.35 秒——放在这时没东西在动；
 * 人拆得比这还快，拆信那一下也会挂上（那时只剩合成线程上的动画）。
 */
const staged = ref(props.opened);
/* 展开完成后字和按钮浮上来（只在第一次展开时，重读不放）。 */
const inked = ref(false);
const newest = computed(() => props.versions[props.versions.length - 1] ?? props.current);
/* 信头日期：第一次收到这封信的那天。重读时不再记新的。不是作者来信的不记。 */
const postmark = ref<string | null>(null);
onMounted(() => {
  if (props.custom) return;
  postmark.value = props.opened ? receivedDate(newest.value) : receivedOn(newest.value);
});

/* 长信分页：每封信的第 0 页量出总页数报上来。 */
const counts = ref<Record<number, number>>({});
const setCount = (sheetIndex: number, count: number) => {
  if (counts.value[sheetIndex] !== count) counts.value = { ...counts.value, [sheetIndex]: count };
};
type Page = { sheet: Sheet; sheetIndex: number; sub: number };
const pages = computed<Page[]>(() => sheets.value.flatMap((sheet, sheetIndex) => {
  const n = sheet.kind === 'reply' || (sheet.kind === 'custom' && sheet.fixed) ? 1 : counts.value[sheetIndex] ?? 1;
  return Array.from({ length: n }, (_, sub) => ({ sheet, sheetIndex, sub }));
}));
/* 页数变少（补拉那一行收走了）：停在已经没有的那一页就退回最后一页。 */
watch(() => pages.value.length, (count) => { if (index.value >= count) index.value = Math.max(0, count - 1); });

const timers: number[] = [];
const later = (ms: number, run: () => void) => { timers.push(window.setTimeout(run, ms)); };
let unmounted = false;
onBeforeUnmount(() => {
  unmounted = true;
  timers.forEach((id) => window.clearTimeout(id));
});

const stage = ref<HTMLElement | null>(null);
const reader = ref<HTMLElement | null>(null);
onMounted(() => {
  if (!props.opened) later(lessMotion() ? 0 : 900, () => { staged.value = true; });
});
/* 写信 / 写胶囊：先等弹窗从起点缩放到位落定，再按真实几何自动拆封、抽出空信纸。 */
onMounted(async () => {
  if (!composing.value) return;
  await nextTick();
  const panel = stage.value?.closest<HTMLElement>('[data-modal-dialog]');
  await whenDialogLanded(panel);
  if (unmounted) return;
  later(lessMotion() ? 0 : 60, () => { if (!unmounted) void open(); });
});

/* ── 信封：摆正放着，可以拖着转（像 3D 模型），松手落回最近的一面；点正面翻到背面 ── */
const flipper = ref<HTMLElement | null>(null);
const turn = ref({ x: 0, y: props.custom?.compose ? 180 : 0 });
const orbit = (x: number, y: number, z = 0) => `perspective(1400px) translateZ(${z}px) rotateX(${x}deg) rotateY(${y}deg)`;
const flipperStyle = computed(() => ({ transform: orbit(turn.value.x, turn.value.y) }));
const faceOf = (y: number): Phase => (((Math.round(y / 180) % 2) + 2) % 2 === 0 ? 'front' : 'sealed');
let motion: Animation | null = null;
/* 从现在的角度转到 (x, y)：先把终点写进样式，再用 WAAPI 从起点放过去（整段在合成线程上）。 */
const settle = (x: number, y: number, keyframes?: Keyframe[], duration = 480) => {
  const el = flipper.value;
  const from = orbit(turn.value.x, turn.value.y);
  motion?.cancel();
  turn.value = { x, y };
  phase.value = faceOf(y);
  if (!el || lessMotion()) return;
  motion = el.animate(keyframes ?? [{ transform: from }, { transform: orbit(x, y) }], { duration, easing: 'cubic-bezier(.2, .8, .2, 1)' });
};
type Drag = { x: number; y: number; id: number; base: { x: number; y: number }; moved: boolean; t: number; vx: number; lastX: number };
let drag: Drag | null = null;
let suppressClick = false;
const canTurn = () => !composing.value && (phase.value === 'front' || phase.value === 'sealed');
const dragDown = (event: PointerEvent) => {
  if (!canTurn() || event.button !== 0) return;
  drag = { x: event.clientX, y: event.clientY, id: event.pointerId, base: { ...turn.value }, moved: false, t: performance.now(), vx: 0, lastX: event.clientX };
};
const dragMove = (event: PointerEvent) => {
  if (!drag || event.pointerId !== drag.id) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    motion?.cancel();
    flipper.value?.setPointerCapture(event.pointerId);
  }
  const now = performance.now();
  drag.vx = (event.clientX - drag.lastX) / Math.max(1, now - drag.t);
  drag.t = now;
  drag.lastX = event.clientX;
  turn.value = { x: Math.max(-28, Math.min(28, drag.base.x - dy * 0.3)), y: drag.base.y + dx * 0.45 };
};
const dragUp = (event: PointerEvent) => {
  if (!drag || event.pointerId !== drag.id) return;
  const { moved, vx } = drag;
  drag = null;
  if (!moved) return;
  /* 拖过以后松手不算「点了一下」。 */
  suppressClick = true;
  window.setTimeout(() => { suppressClick = false; }, 0);
  const was = phase.value;
  /* 甩得快就多转一点再落：按松手前的速度往前推 140ms。 */
  settle(0, Math.round((turn.value.y + vx * 140 * 0.45) / 180) * 180);
  if (was === 'front' && phase.value === 'sealed') afterFlip();
};
const afterFlip = () => {
  if (!lessMotion()) later(40, playPaperSlide);
  later(lessMotion() ? 0 : 640, () => stage.value?.querySelector<HTMLElement>('.env-seal button')?.focus());
};
/* 点正面：翻半圈，中途往人这边抬一点。曲线一开始就走得快，点下去立刻有反应（2026-10-21 用户：翻面反应慢）。 */
const flip = () => {
  if (suppressClick || phase.value !== 'front') return;
  const from = turn.value;
  const y = from.y + 180;
  settle(0, y, [
    { transform: orbit(from.x, from.y, 0) },
    { transform: orbit(0, from.y + 90, 70), offset: 0.45 },
    { transform: orbit(0, y, 0) },
  ], 620);
  afterFlip();
};

/*
 * 拆信：火漆裂开后，先把整段动画按起点摆好、暂停着（画面上还是封着的信封，看不出在等），
 * 等帧节奏稳了（lib/motion/steady.ts）再让封盖、信纸、信封、下半页同一帧一起放——它们共用一个时钟，接手那一刻分毫不差。
 * 只动 transform / opacity。
 */
const foldH = ref(0);
const padH = ref(0);
let unfolding = false;
/** 拆信那几段动画（拆到一半就关：原地倒回去）。 */
let unfoldMoves: Animation[] = [];
let unfoldMs = 0;
const open = async () => {
  if (phase.value !== 'sealed' || unfolding) return;
  if (lessMotion()) {
    phase.value = 'reading';
    inked.value = true;
    await nextTick();
    const shell = reader.value?.querySelector<HTMLElement>('.pad-shell');
    shell?.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out', fill: 'backwards' });
    return;
  }
  unfolding = true;
  staged.value = true;
  await nextTick();
  const envelope = stage.value?.querySelector<HTMLElement>('.side-back .envelope');
  const wrap = stage.value?.querySelector<HTMLElement>('.envelope-wrap');
  const sheet = stage.value?.querySelector<HTMLElement>('.env-paper');
  const shell = reader.value?.querySelector<HTMLElement>('.pad-shell');
  if (!envelope || !wrap || !sheet || !shell || !shell.offsetWidth) { phase.value = 'reading'; inked.value = true; return; }
  const box = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const plan = planUnfold({ envelope: box(envelope), wrap: box(wrap), paper: box(sheet), shell: box(shell) });
  foldH.value = plan.foldH < shell.offsetHeight ? plan.foldH : 0;
  padH.value = shell.offsetHeight;
  await nextTick();
  const flap = reader.value?.querySelector<HTMLElement>('.fold-flap');
  printFirstPage(shell, sheet, flap);
  const timing = { duration: plan.duration, fill: 'forwards' as const };
  const moves = [
    wrap.animate(plan.envelope, timing),
    sheet.animate(plan.paper, timing),
    shell.animate(plan.shell, { duration: plan.duration }),
  ];
  const shadow = reader.value?.querySelector<HTMLElement>('.lift-shadow');
  if (shadow) moves.push(shadow.animate(plan.shadow, timing));
  if (flap) moves.push(flap.animate(plan.flap.keyframes, { duration: plan.flap.duration, delay: plan.flap.delay, easing: 'cubic-bezier(.35, .1, .25, 1)', fill: 'backwards' }));
  unfoldMoves = moves;
  unfoldMs = plan.duration;
  // 火漆裂开那一下就是点下去的反馈；这里最多等 100ms 让第一帧画好（拆信不是走一段路的转场，等得起这一点）。
  moves.forEach((move) => move.pause());
  await whenFramesSteady(100);
  phase.value = 'opening';
  moves.forEach((move) => move.play());
  later(220, playPaperSlide);
  await Promise.all(moves.map((move) => move.finished.catch(() => undefined)));
  if (homing) return;
  unfoldMoves = [];
  phase.value = 'reading';
  foldH.value = 0;
  inked.value = true;
};

/*
 * 信封里那张、翻下来的下半页都印上第一页（拷一份排好的页面进去，按各自的大小缩放、错位）：抽出来时就看得见字，
 * 接手、翻下来时和真的那页一模一样，不会先空白再浮出字。拷贝只是一幅画：不可交互、读屏不念。
 */
const printFirstPage = (shell: HTMLElement, sheet: HTMLElement, flap: HTMLElement | null | undefined) => {
  const page = shell.querySelector<HTMLElement>('.leaf.current > *');
  if (!page) return;
  const W = shell.offsetWidth;
  const H = shell.offsetHeight;
  const print = (host: HTMLElement, scale: number, top: number) => {
    const holder = document.createElement('span');
    holder.className = 'page-print';
    holder.setAttribute('aria-hidden', 'true');
    holder.inert = true;
    const copy = page.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    Object.assign(copy.style, { position: 'absolute', left: '0', top: `${top}px`, width: `${W}px`, height: `${H}px`, margin: '0', transformOrigin: '0 0', transform: `scale(${scale})` });
    holder.append(copy);
    host.append(holder);
    // 拷贝出来的信纸停在终态：签名描线、落款淡入别从头再放（settle.ts）。
    settleCssAnimations(holder);
  };
  print(sheet, sheet.offsetWidth / W, 0);
  if (flap) print(flap, 1, -foldH.value);
};

const label = (sheet: Sheet) => (sheet.kind === 'custom' ? sheet.label : sheet.kind === 'letter' ? t.value.letterHead(sheet.version)
  : sheet.kind === 'notes' ? t.value.sheetNotes : sheet.kind === 'echo' ? t.value.sheetEcho : t.value.sheetReply);
/* 「附：」只放在最新那封信的末尾。 */
const postscriptFor = (sheet: Sheet) => (sheet.kind === 'letter' && sheet.version === newest.value && span.value ? t.value.postscript(span.value) : null);

const pad = ref<InstanceType<typeof LetterPad> | null>(null);
const go = (next: number) => { pad.value?.go(Math.max(0, Math.min(pages.value.length - 1, next))); };
const onKey = (event: KeyboardEvent) => {
  if (phase.value !== 'reading' || (event.target as HTMLElement).closest('textarea, input')) return;
  if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); go(index.value + 1); }
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); go(index.value - 1); }
};
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));

/*
 * 半路关掉（Esc、点背后）：从哪里来回哪里去（2026-10-21 用户：读到第二、三页直接退出时没有回去的动效）。
 * 以前整格绕中心缩小、带着旋转飞回去，路线、时长、旋转都和飞出来时不一样，遮罩先褪完、
 * 信封后到，页面清楚了还挂着一个小信封。现在：
 *   信纸已经抽出来（或正抽到一半）→ 拆信那一段原路倒着放，信纸收回信封；收到一半就交给弹窗——
 *   整只信封沿飞出来的那条路飞回按钮（dialogFlight：开的那一段倒着放），遮罩和它同一刻散掉。
 *   信封还没拆 → 直接交给弹窗飞回去。
 */
/* 倒放比拆信快一点就够：两倍速时信纸一下就缩没了，看着急。 */
const FOLD_RATE = 1.45;
/*
 * 把拆信的一段改成从正向时刻 `at`（默认终点）倒着放。用 direction: 'reverse' + 正速率，不用负速率：
 * 收到一半弹窗就卸载、节点被摘下再挂回 body（ModalDialog → dialogFlight），负速率的动画这时 Chromium 合成器会跳回时间 0——
 * 信忽然整张塞进信封、几帧后又弹回半空接着收（2026-11-12 录屏）。原先的 delay 挪到 endDelay，倒放时机和负速率一样。
 */
const rewind = (move: Animation, at?: number): Animation => {
  const effect = move.effect as KeyframeEffect | null;
  const target = effect?.target;
  if (!effect || !target) return move;
  const timing = effect.getTiming();
  const delay = Number(timing.delay) || 0;
  const span = Number(timing.duration) || 0;
  move.cancel();
  const back = target.animate(effect.getKeyframes(), { duration: span, easing: timing.easing, endDelay: delay, direction: 'reverse', fill: 'both' });
  back.playbackRate = FOLD_RATE;
  back.currentTime = Math.max(0, delay + span - (at ?? delay + span));
  return back;
};
let homing = false;
/* 读着信关掉：重新摆出来的信封一出现就是拆开的样子（封盖翻着、火漆裂着），不把「翻开」再放一遍。 */
const refolding = ref(false);
const foldBack = async () => {
  if (lessMotion() || (phase.value !== 'reading' && phase.value !== 'opening')) return;
  homing = true;
  let moves = unfoldMoves.filter((move) => move.playState === 'running' || move.playState === 'paused');
  let total = unfoldMs;
  if (!moves.length) {
    // 已经读着信：把信封重新摆回来（拆完时的样子），拆信那几段从终点倒着放。
    refolding.value = true;
    phase.value = 'opening';
    staged.value = true;
    await nextTick();
    const envelope = stage.value?.querySelector<HTMLElement>('.side-back .envelope');
    const wrap = stage.value?.querySelector<HTMLElement>('.envelope-wrap');
    const sheet = stage.value?.querySelector<HTMLElement>('.env-paper');
    const shell = reader.value?.querySelector<HTMLElement>('.pad-shell');
    if (!envelope || !wrap || !sheet || !shell || !shell.offsetWidth) return;
    const box = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
    const plan = planUnfold({ envelope: box(envelope), wrap: box(wrap), paper: box(sheet), shell: box(shell) });
    foldH.value = plan.foldH < shell.offsetHeight ? plan.foldH : 0;
    padH.value = shell.offsetHeight;
    await nextTick();
    const flap = reader.value?.querySelector<HTMLElement>('.fold-flap');
    printFirstPage(shell, sheet, flap);
    const both = { duration: plan.duration, fill: 'both' as const };
    moves = [wrap.animate(plan.envelope, both), sheet.animate(plan.paper, both), shell.animate(plan.shell, both)];
    const shadow = reader.value?.querySelector<HTMLElement>('.lift-shadow');
    if (shadow) moves.push(shadow.animate(plan.shadow, both));
    if (flap) moves.push(flap.animate(plan.flap.keyframes, { duration: plan.flap.duration, delay: plan.flap.delay, easing: 'cubic-bezier(.35, .1, .25, 1)', fill: 'both' }));
    total = plan.duration;
  }
  // 拆完了就从终点倒着放；拆到一半就从此刻倒着放。以前「拨到终点 + updatePlaybackRate(负)」第一帧按起点画：
  // 先闪一帧「信已经塞回信封」，主线程一卡就停在那帧上（2026-11-12 录屏）。
  const longest = refolding.value ? total : Math.max(0, ...moves.map((move) => Number(move.currentTime) || 0));
  moves = moves.map((move) => rewind(move, refolding.value ? undefined : Number(move.currentTime) || 0));
  // 信纸全进了信封就起飞，和收信封的尾巴重叠一小段，不一段一段地顿。早了不行：信封在路上要翻回正面，
  // 露在外面的信纸不跟着转，看着就是信封转了身、信纸还正对着人，然后忽然没了。
  // 按动画自己的时钟等（不按墙钟）：主线程一卡、或动画被放慢时，信纸还没收进去就被带着飞走了。
  const clock = moves[0];
  const from = Number(clock?.currentTime) || 0;
  const need = Math.max(0, Math.min(longest, total) - PAPER_IN);
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const look = () => {
      const gone = (Number(clock?.currentTime) || 0) - from;
      if (!clock || clock.playState !== 'running' || gone >= need || performance.now() - started > need * 4) resolve();
      else requestAnimationFrame(look);
    };
    look();
  });
};

/*
 * 飞回信匣：信匣里那只信封是正面朝上的话，信封在飞回去的路上翻回正面（中途往人这边抬一点，和点正面翻过去是同一个动作倒过来），
 * 落地时和那只是同一张脸——不然背面（掀开的封盖、裂开的火漆）会半透明地叠在正面朝上的那只上，像两只信封。
 * 只在弹窗飞行那一段里放完（形状落定前），不改 phase，界面不重画。
 */
const TURN_HOME_MS = paced(420);
const turnFaceUp = () => {
  const el = flipper.value;
  if (!el || lessMotion() || faceOf(turn.value.y) === 'front' || !props.origin?.querySelector('.envelope.face-front')) return;
  const { x, y } = turn.value;
  motion?.cancel();
  el.animate([
    { transform: orbit(x, y, 0) },
    { transform: orbit(0, y + 90, 60), offset: 0.5 },
    { transform: orbit(0, y + 180, 0) },
  ], { duration: TURN_HOME_MS, easing: 'cubic-bezier(.3, .1, .3, 1)', fill: 'forwards' });
};

const closing = ref(false);
const acknowledge = async (event?: MouseEvent) => {
  if (closing.value) return;
  closing.value = true;
  emit('closing');
  const button = event?.currentTarget as HTMLElement | undefined;
  const panel = button?.closest<HTMLElement>('[data-modal-dialog]');
  try {
    if (button && panel) {
      const rect = button.getBoundingClientRect();
      const { ashDissolve } = await import('../../lib/motion/ashDissolve');
      // 最上面那张纸整张碎成纸灰（底下几张只露一点边，跟着遮罩退掉就行）。
      const sheet = panel.querySelector('.leaf.current .paper');
      await ashDissolve(panel, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, panel.closest<HTMLElement>('.dialog-backdrop'), sheet ? [sheet] : []);
    } else {
      await foldBack();
      turnFaceUp();
    }
  } catch { /* 动画出错不能卡住关信 */ }
  emit('done');
};
</script>

<template>
  <ModalDialog bare labelledby="letter-envelope-title" :origin="origin" :max-width="680" @close="mustFinish || acknowledge()">
    <h2 id="letter-envelope-title" class="sr-only">{{ custom ? custom.title : t.letterHead(newest) }}</h2>
    <div ref="stage" :class="['letter-stage', `is-${phase}`, { reread: opened, inked, folded: foldH > 0, homing: closing }]">
      <div v-if="phase !== 'reading'" class="envelope-wrap">
        <div ref="flipper" class="flipper" data-flight-subject :style="flipperStyle"
          @pointerdown="dragDown" @pointermove="dragMove" @pointerup="dragUp" @pointercancel="dragUp">
          <!-- 信封的四条纸边（有厚度，转到侧面不再是一条线）。 -->
          <i class="edge edge-l" aria-hidden="true"></i><i class="edge edge-r" aria-hidden="true"></i>
          <i class="edge edge-t" aria-hidden="true"></i><i class="edge edge-b" aria-hidden="true"></i>
          <button type="button" class="side side-front" :aria-label="t.flipAria" :disabled="phase !== 'front'" @click="flip">
            <EnvelopeArt :version="newest" face="front" :bundled="custom ? 0 : versions.length" :to="custom ? custom.to : t.to" :stamp-label="custom?.stamp"
              :mine="custom?.mine" :postmark="custom?.postmark" />
          </button>
          <div class="side side-back" :inert="phase === 'front' || undefined">
            <EnvelopeArt :version="newest" :state="phase === 'opening' ? (refolding ? 'open' : 'opening') : 'sealed'"
              :bundled="custom ? 0 : versions.length">
              <template v-if="!composing" #seal><WaxSeal :label="custom ? custom.title : t.sealAria(newest)" :size="96" :cracked="refolding" :still="refolding" @break="open" /></template>
            </EnvelopeArt>
          </div>
        </div>
        <p v-if="!composing" class="seal-hint">{{ !custom && versions.length > 1 ? `${t.bundle(versions.length)} · ` : '' }}{{ phase === 'front' ? t.flipHint : t.sealHint }}</p>
      </div>

      <!-- 信封出现后不久就挂上、排好版（藏着、不可操作），展开那一下不用现排。 -->
      <div v-if="loaded && (staged || phase === 'reading')" ref="reader" class="reader" :inert="phase !== 'reading' || undefined"
        @wheel="phase === 'reading' && pad?.wheel($event)"
        :style="foldH ? { '--fold-h': `${foldH}px`, '--pad-h': `${padH}px` } : undefined">
        <div class="pad-shell">
        <!-- 飞起来时底下那团影子（只在展开这一段）。 -->
        <span v-if="foldH" class="lift-shadow" aria-hidden="true"></span>
        <LetterPad ref="pad" v-model:index="index" :count="pages.length">
          <template #page="{ i, active }">
            <article v-if="pages[i]" class="leaf-paper paper" :lang="pages[i]!.sheet.kind === 'letter' ? (pages[i]!.sheet as { lang: string }).lang : undefined">
              <div class="leaf-body">
                <LetterFlow v-if="pages[i]!.sheet.kind === 'letter'" :text="(pages[i]!.sheet as { text: string }).text"
                  :lang="(pages[i]!.sheet as { lang: string }).lang" :head="postmark ?? ''" :postscript="postscriptFor(pages[i]!.sheet)"
                  :page="pages[i]!.sub" :active="active" @pages="setCount(pages[i]!.sheetIndex, $event)" />
                <PagedLeaf v-else-if="pages[i]!.sheet.kind === 'notes'" class="notes-leaf" :page="pages[i]!.sub" @pages="setCount(pages[i]!.sheetIndex, $event)">
                  <p class="notes-heading no-indent">{{ t.notesHeading(pages[i]!.sheet.version) }}</p>
                  <ReleaseNotesList :groups="notes ?? []" paper />
                </PagedLeaf>
                <PagedLeaf v-else-if="pages[i]!.sheet.kind === 'echo'" :page="pages[i]!.sub" @pages="setCount(pages[i]!.sheetIndex, $event)">
                  <EchoSheet :text="(pages[i]!.sheet as { text: string }).text" :lang="(pages[i]!.sheet as { lang: string }).lang" />
                </PagedLeaf>
                <template v-else-if="pages[i]!.sheet.kind === 'custom'">
                  <div v-if="pages[i]!.sheet.fixed" class="leaf-fixed paper-lines">
                    <slot name="sheet" :sheet="pages[i]!.sheet" :page="pages[i]!.sub" :close="acknowledge" />
                  </div>
                  <PagedLeaf v-else :page="pages[i]!.sub" @pages="setCount(pages[i]!.sheetIndex, $event)">
                    <slot name="sheet" :sheet="pages[i]!.sheet" :page="pages[i]!.sub" :close="acknowledge" />
                  </PagedLeaf>
                </template>
                <div v-else class="leaf-fixed paper-lines">
                  <ReplySheet v-model:draft="draft" :state="replyState" :error="replyError" :images="replyImages" :preparing="imagesPreparing" :attach-failed="imagesFailed"
                    @send="send()" @attach="addImages" @detach="removeImage" />
                </div>
              </div>
              <footer class="leaf-foot">
                <span class="leaf-label">{{ label(pages[i]!.sheet) }}</span>
                <span class="leaf-number" :aria-label="t.page(i + 1, pages.length)"><b>{{ i + 1 }}</b> / {{ pages.length }}</span>
              </footer>
            </article>
          </template>
        </LetterPad>
        <!-- 展开时的下半页：先折在后面（背面朝人、看不见），再绕折痕翻下来。和信纸同一种纸，翻完就撤掉，换成信纸本身的下半页。 -->
        <span v-if="foldH" class="fold-flap" aria-hidden="true"></span>
        </div>
        <!-- 底下只有「知道了」，而且只在最后一页出现（2026-10-21 用户：静音、左右箭头都不要，翻页靠拖、滚轮、方向键）。 -->
        <footer class="letter-foot">
          <button v-if="!composing" type="button" :class="['button', 'primary', 'acknowledge', { shown: index === pages.length - 1 }]"
            :disabled="closing || index !== pages.length - 1" :tabindex="index === pages.length - 1 ? undefined : -1" @click="acknowledge">{{ custom?.acknowledge ?? t.acknowledge }}</button>
        </footer>
      </div>
    </div>
  </ModalDialog>
</template>

<style scoped src="./LetterEnvelope.css"></style>

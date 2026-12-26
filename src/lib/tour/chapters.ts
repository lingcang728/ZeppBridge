/*
 * 新手引导的章节与步骤（纯数据；3.1.1 重写）。
 *
 * 每一步圈住页面上的一样东西：`target` 是 CSS 选择器（多数页面元素已有稳定的类名，个别补了
 * data-tour / data-deck-open），`route` 是这一步在示例沙盒里要去哪一页。没有 target 的步骤是居中的一张说明卡。
 * 文案在 components/tour/tour.i18n.ts，按 `lines.<章>.s<序号>` 取（序号是这里的下标 + 1，筛掉的步骤不改序号）。
 *
 * 句子里的词是活的：文案写 `[浅色](light)`，`light` 是这一步 `parts` 里的一样东西。
 *   - 只写选择器：指着词，页面上那一处亮起来；指着页面上那一处，词也亮起来，旁边出一句注释（`notes.<章>.<键>`，可以没有）。
 *   - `{ press }`：词本身就是开关，点一下等于点页面上的那一颗。
 *
 * 两种跑法：
 *   - sandbox：「总览」以及设置里点「看看」的单章。整页重新载入成示例沙盒（?demo=1&tour=…），
 *     后端换成演示运行时，真实库碰不到（lib/tour/sandbox.ts）。按 `route` 换页。
 *   - inline：某个板块第一次打开时就地讲（页面根组件里 useSectionTour）。不换页、不重载，
 *     只讲眼前已经出现的那几步（`route` 不管）；一步都没有就不讲、也不记看过（空页不讲）。
 */

/** 句子里的一个词指着的东西：选择器；或者一颗能从句子里直接点的按钮。 */
export type TourPart = string | { press: string };

export interface TourStep {
  /** 页面上圈住的元素；null = 居中说明卡。 */
  target: string | null;
  /** 沙盒里这一步在哪一页；省略 = 留在当前页。就地讲解不看它。 */
  route?: string;
  /** 圈住选择器匹配到的**所有**可见元素的外接框（一组牌），而不是第一个。 */
  all?: boolean;
  /** 圈住的那一块可以直接上手（拨语言轮、换主题、拖牌）；圈外仍然挡住，免得点跑。
      `sandbox` = 只在示例数据里让动手：就地讲解时点下去会写进真实的库。 */
  interactive?: boolean | 'sandbox';
  parts?: Record<string, TourPart>;
  /** 在 `route` 上找不到 `target`（窄窗口里顶栏收起了语言轮）时，去这一页圈这个。只在沙盒里用。 */
  fallback?: { route: string; target: string };
  /** 进这一步先摊开的东西，离开这一步时收回去：`pickDays` = 牌桌；`links` = 账号卡里两条连接的对照；
      其余是今日日记的那一块面板（只在沙盒里开，就地讲解时要它本来就开着）。 */
  open?: 'pickDays' | 'links' | 'home' | 'caffeine' | 'food' | 'strength' | 'water';
  /** 目标压在概览「今天」那一叠卡里：先把这一张换到最上面再圈。 */
  card?: 'feedback' | 'coach';
}

/** 总览：示例沙盒里走一遍。首次启动、老用户升级到新引导时自动出现。 */
export const INTRO = 'intro' as const;
/** 各个板块：真实界面上第一次打开时就地讲；设置里也能在沙盒里「看看」。顺序就是设置卡里的顺序。 */
export const SECTIONS = ['home', 'diary', 'bodyAge', 'metric', 'workouts', 'sleep', 'ai', 'plan', 'journal', 'recap', 'letters', 'devices', 'settings'] as const;

export type SectionId = (typeof SECTIONS)[number];
export type TourChapterId = typeof INTRO | SectionId;
/** 设置卡里列出来、计「看过 X / N」的全部章节。 */
export const ALL_CHAPTERS: readonly TourChapterId[] = [INTRO, ...SECTIONS];

const openCard = (id: string) => `.deck-stage .open-card[data-deck-open="${id}"]`;
/** 分段胶囊里的一项。 */
const pick = (track: string, value: string): TourPart => ({ press: `${track} [data-value="${value}"]` });
/** 宽屏是顶栏导航胶囊，窄屏是底部导航；哪个看得见用哪个。 */
const tab = (value: string) => `.pill-nav [data-value="${value}"], .bottom-track [data-value="${value}"]`;
const LETTER_PILL: TourStep = { target: '[data-tour="letter-pill"]', parts: { pill: '[data-tour="letter-pill"]' } };

export const TOUR_STEPS: Record<TourChapterId, TourStep[]> = {
  intro: [
    { route: '/', target: '.theme-toggle', interactive: true, parts: { dark: pick('.theme-toggle', 'dark'), light: pick('.theme-toggle', 'light'), system: pick('.theme-toggle', 'system') } },
    // 顶栏放不下时（手机）语言轮会被收起，那时才去「显示」卡圈语言那一行。
    { route: '/', target: '.locale-wheel', interactive: true, fallback: { route: '/settings/display', target: `${openCard('display')} [data-tour="locale"]` } },
    { route: '/settings/account', target: '[data-tour="links"]', open: 'links', interactive: true, parts: { official: pick('[data-tour="links"]', 'official'), both: pick('[data-tour="links"]', 'both') } },
    { route: '/', target: '.pins', parts: { usual: '.pins .pin-usual', spark: '.pins .pin-spark', edit: '.pins .pins-edit' } },
    { route: '/', target: '.pill-nav, .bottom-track', parts: { home: tab('/'), ai: tab('/ai'), settings: tab('/settings') } },
    { route: '/', target: '.sync-pill', parts: { sync: '.sync-pill', brand: '.brand-button' } },
    { route: '/', ...LETTER_PILL },
    { route: '/settings/guide', target: openCard('guide') },
  ],
  home: [
    { route: '/', target: '.board .card-stack:not(.data-stack)', interactive: 'sandbox', parts: { card: '.board .card-stack:not(.data-stack) .stack-layer:not(.under)', rail: '.board .card-stack:not(.data-stack) .stack-rail' } },
    { route: '/', target: '.overview-page .feedback-card', card: 'feedback', interactive: 'sandbox', parts: { knob: '.feedback-card .fb-knob' } },
    { route: '/', target: '.overview-page .coach-inbox', card: 'coach', parts: { keep: '.coach-inbox .ci-keep', drop: '.coach-inbox .ci-actions .quiet', book: '.coach-inbox .ci-book' } },
    { route: '/', target: '.overview-page .today-journal', parts: { book: '.today-journal .tj-book', tile: '.today-journal .tj-tile:not(.tj-book)', done: '.today-journal .tj-check' } },
    { route: '/', target: '.board .entry-panel', all: true, parts: { body: '.board .entry-panel.tone-body', training: '.board .entry-panel.tone-training' } },
    { route: '/', target: '.overview-page .data-stack', interactive: true, parts: { rail: '.data-stack .stack-rail' } },
  ],
  diary: [
    { route: '/', open: 'home', target: '.journal-home', interactive: 'sandbox', parts: { dates: '.journal-home .dates', kinds: '.journal-home .cards', mood: '.journal-home .mood-slider' } },
    { route: '/', open: 'caffeine', target: '.caffeine-panel', interactive: 'sandbox', parts: { drink: '.caffeine-panel .drinks', night: '.caffeine-panel .sums > :first-child', line: '.caffeine-panel .scrub' } },
    { route: '/', open: 'food', target: '.panel-stage .meal', interactive: 'sandbox', parts: { foods: '.meal .foods', plate: '.meal .plate', kcal: '.meal .kcal', scan: '.meal .barcode' } },
    { route: '/', open: 'strength', target: '.strength-panel', interactive: 'sandbox', parts: { figure: '.strength-panel .figures, .strength-panel .groups', list: '.strength-panel .finder-list' } },
    { route: '/', open: 'water', target: '.water-panel', interactive: 'sandbox', parts: { cup: '.water-panel .cups', dial: '.water-panel .cup .dial', bottle: '.water-panel .bottle .sized', goal: '.water-panel .goal' } },
  ],
  bodyAge: [
    { route: '/body-age', target: '.body-age-page .side', parts: { age: '.body-age-page .age-reels', clock: '.body-age-page .side .age-clock, .body-age-page .side .ask, .body-age-page .side .said' } },
    { route: '/body-age', target: '.body-age-page .age-flow', parts: { seg: '.body-age-page .column, .body-age-page .row .meter', row: '.body-age-page .rows' } },
    { route: '/body-age', target: '.body-age-page .blood' },
  ],
  metric: [
    { route: '/heart', target: '.range-bar', interactive: true, parts: { week: { press: '.range-bar .segment-item:first-of-type' }, half: { press: '.range-bar .segment-item:last-of-type' } } },
    { route: '/heart', target: '.trend-card', parts: { usual: '.trend-card .usual-range', info: '.trend-card [data-tour="metric-info"]', pick: '.trend-card .pick-days', ask: '.trend-card .ask-ai' } },
    // 牌桌真的摊开，圈住牌，可以直接翻、拖。
    { route: '/heart', target: '.card-table .table-layer:not(.pending) .pcard', all: true, open: 'pickDays', interactive: true },
  ],
  workouts: [
    { route: '/workouts', target: '.selectable-record', parts: { bar: '.selectable-record .bar', way: '.selectable-record .route-glyph' } },
    { route: '/workouts', target: '.selection-actions', parts: { select: '.selection-actions > :nth-child(1)', import: '.selection-actions > :nth-child(2)', hidden: '.selection-actions > :nth-child(3)' } },
    { route: '/workouts', target: '.workout-bar .segment-track', interactive: true, parts: { week: { press: '.workout-bar .segment-item:nth-of-type(2)' }, month: { press: '.workout-bar .segment-item:nth-of-type(3)' }, year: { press: '.workout-bar .segment-item:nth-of-type(4)' } } },
  ],
  sleep: [
    { route: '/sleep', target: '.list-page .record-row.tone-sleep', parts: { ring: '.record-row.tone-sleep .night-ring', line: '.record-row.tone-sleep .night-line', pin: '.record-row.tone-sleep .night-pin' } },
    { route: '/sleep', target: '.list-page .bedtime-factors', parts: { pill: '.bedtime-factors .bf-pill' } },
  ],
  ai: [
    { route: '/ai', target: '.ai-stage-page .cloud .slot', all: true, interactive: true, parts: { slot: '.ai-stage-page .cloud .slot', add: '.ai-stage-page .add-kind' } },
    { route: '/ai', target: '.ai-stage-page .future' },
    // 交出去以后怎么放进 AI：文件进剪贴板、Ctrl+V；全自动的开关在设置卡。
    { route: '/ai', target: '.ai-stage-page .bridge-lock', parts: { lock: '.ai-stage-page .lock', out: '.ai-stage-page .export-only' } },
    { route: '/ai', target: '.ai-stage-page .stage-head', parts: { task: '.ai-stage-page .title-button', past: '.ai-stage-page .exchanges-pill:not(.mcp-pill)', mcp: '.ai-stage-page .mcp-pill' } },
    { route: '/ai/memory', target: '.ai-sub-page .cn-panel' },
  ],
  plan: [
    { route: '/ai/plan', target: '.ai-plan-week .recent-review', parts: { alert: '.ai-plan-week .rev-alert' } },
    { route: '/ai/plan', target: '.ai-plan-week .future-days', parts: { receive: '.ai-plan-week .receive-button', day: '.ai-plan-week .future-day' } },
    { route: '/ai/plan', target: '.ai-plan-week .hold-button', parts: { hold: '.ai-plan-week .hold-button', history: '.ai-plan-week [data-tour="plan-history"]' } },
  ],
  journal: [
    { route: '/workouts?zoom=year', target: '.journal-body .year-dashboard' },
    { route: '/workouts?zoom=year', target: '.journal-body .record-wall' },
    { route: '/workouts?zoom=year', target: '.journal-body .tone-race' },
    { route: '/workouts?zoom=year', target: '.journal-body .tone-shoe' },
    { route: '/rings', target: '.rings-page .tree-rings' },
  ],
  recap: [
    { route: '/recap', target: '.recap-page .cover-stage', interactive: true, parts: { card: '.recap-page .cover-card.centered .recap-card' } },
  ],
  letters: [
    { route: '/letters', ...LETTER_PILL },
    { route: '/letters', target: '.letter-box .letter-rail', parts: { mail: '.letter-rail .envelope-tile' } },
    { route: '/letters', target: '.letter-box [data-tour="letter-tabs"]', interactive: true, parts: { mine: { press: '[data-tour="letter-tabs"] .segment-item:nth-of-type(2)' }, stamps: { press: '[data-tour="letter-tabs"] .segment-item:nth-of-type(3)' } } },
  ],
  devices: [
    { route: '/settings/account', target: `${openCard('account')} [data-tour="devices"]` },
    { route: '/health-check', target: '.health-page .agent-card' },
    { route: '/health-check', target: '.health-page .summary-card', parts: { dot: '.health-page .summary-dot' } },
  ],
  settings: [
    { route: '/settings', target: '.card-deck .deck-list' },
    { route: '/settings/archive', target: openCard('archive') },
    { route: '/settings/ai', target: openCard('ai') },
  ],
};

export const isSection = (id: string): id is SectionId => (SECTIONS as readonly string[]).includes(id);
export const isTourChapter = (id: string): id is TourChapterId => id in TOUR_STEPS;

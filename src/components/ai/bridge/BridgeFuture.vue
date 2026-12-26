<script setup lang="ts">
/**
 * 一周一页的计划：每天一格，长按「发到手表」。
 *
 * 2026-10-12 第 3 批重做格子：以前每一行字都用写死的 top 绝对定位，名字一折行就压到下面的时长和日期上
 * （「底栏压字」「· / 09」）。现在一格是一列 flex，从上到下：大号日期数字 + 星期、训练形状（休息日是躺着的小人）、
 * 名字、时长。今天那一格描绿边，右上角写「今天」。日期按界面语言格式化，不再写等宽的 `10 / 09`。
 *
 * 每一格是去单天页（/ai/plan/:date）的链接，点开从这一格长出来（usePageMorph）；往返记录里的旧计划只读，
 * 格子不是链接（`linkDays = false`）。走路这类发不到手表的训练照原样占住那一天。
 * 拖一格跟手走（useDayDrag）：放在另一格上交换，放在缝隙里插入并顺移；键盘 ← → 交换、Delete 删掉这天。
 * 翻周用玻璃分段（也可以在格子上横向滑动）。每一格带 `data-paper-row`：接回定稿时纸片逐格让开、逐格落定。
 *
 * 2026-11-02：形状、名字、时长在格子里居中；形状宽度按时长占四成到满宽（同一份计划一把尺，最长那条满宽，
 * 长短还能横着比；以前满宽 = 至少 1 小时，6 分钟的泳池课只剩左边一根细条）。一天排了几条就画几条（最多三条），
 * 名字后面写 +N，时长是合计。
 */
import ObjectArt from '../../art/ObjectArt.vue';
import { computed, nextTick, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import PlanShape from '../../plan/PlanShape.vue';
import RestFigure from '../../plan/RestFigure.vue';
import SegmentTrack from '../../SegmentTrack.vue';
import { useDayDrag } from '../../../composables/useDayDrag';
import Icon from '../../Icon.vue';
import { workoutProfile } from '../../../lib/trainingPlan/profile';
import { sharedHrDomain } from '../../../lib/trainingPlan/summary';
import { displayDateTimeFormatter, parseDisplayDate } from '../../../lib/dateTime';
import { useBridgeText } from './bridge.i18n';
import { useHubText } from '../hub/hub.i18n';
import { usePlanText } from '../../plan/usePlanText';
import { usePressHold } from '../../../composables/usePressHold';
import { useTrainingPlan } from '../../../composables/useTrainingPlan';
import type { PlanDraftPreview } from '../../../types/trainingPlan';
import { addDays, dayKey } from '../../../lib/aiTask/bridgeScale';
import { heldOf } from '../../../lib/trainingPlan/week';

const props = withDefaults(defineProps<{
  preview: PlanDraftPreview | null; readonly?: boolean; stamped?: boolean; linkDays?: boolean;
  /** 拖到另一格上 / 缝隙里：交给页面改草稿，返回的 Promise 落定以后才撤掉拖拽的位移。 */
  swap?: (from: string, to: string) => Promise<unknown> | void;
  insert?: (from: string, to: string) => Promise<unknown> | void;
  /** 从已发出的计划改过来的、有几处改动：长按按钮写「有 N 处改动 · 重新同步到手表」。 */
  changes?: number;
  today?: string;
}>(), { linkDays: true, changes: 0, today: () => dayKey() });
const emit = defineEmits<{ move: [string, string]; delete: [string]; publish: [] }>();
const t = useBridgeText(), h = useHubText(), plan = useTrainingPlan(), { t: pt, activity } = usePlanText();
/* 滑雪、走路这类发不到手表的训练（只存本机）：照原样占住那一天，绝不画成休息日。草稿管不到的日子上已经生效的也算。 */
const heldItems = computed(() => heldOf(props.preview));
const heldOn = (date: string) => heldItems.value.filter(item => item.date === date && item.activity);
/* 能发的大类、只是缺目的 / 缺描述 / 步骤写错的：照样画出它的形状，标「要改」，点进单天页补。 */
const fixOn = (date: string) => heldItems.value.filter(item => item.date === date && !item.activity);
const fixProfile = (date: string) => {
  const item = fixOn(date)[0];
  return item?.steps.length ? workoutProfile({ date, sport: 'running', name: item.name, steps: item.steps }) : null;
};
const dayName = (day: { date: string; after: { name: string }[] }) => day.after[0]?.name ?? heldOn(day.date)[0]?.name ?? fixOn(day.date)[0]?.name ?? t.value.rest;
const page = ref(0);
const board = ref<HTMLElement | null>(null);
const profiles = computed(() => (props.preview?.days ?? []).flatMap(d => d.after.map(workoutProfile)));
const domain = computed(() => sharedHrDomain(profiles.value));
/** 形状占格子多宽：最少四成（再短也看得清），这一份计划里最长的那条是满宽。 */
const scale = computed(() => Math.max(1, ...profiles.value.map(p => p.seconds)));
const pages = computed(() => Math.max(1, Math.ceil((props.preview?.days.length ?? 7) / 7)));
const days = computed(() => (props.preview?.days.slice(Math.min(page.value, pages.value - 1) * 7, (Math.min(page.value, pages.value - 1) + 1) * 7) ?? []).map((day) => {
  const date = parseDisplayDate(day.date);
  const held = heldOn(day.date);
  const fix = fixOn(day.date);
  return {
    day,
    number: date.getDate(),
    weekday: displayDateTimeFormatter({ weekday: 'short' }).format(date),
    isToday: day.date === props.today,
    profiles: day.after.length ? day.after.slice(0, 3).map(workoutProfile) : (fixProfile(day.date) ? [fixProfile(day.date)!] : []),
    more: Math.max(0, day.after.length - 1),
    minutes: Math.round(day.after.reduce((sum, workout) => sum + workoutProfile(workout).seconds, 0) / 60),
    held: !day.after.length && held.length ? held[0]! : null,
    fix: !day.after.length && fix.length > 0,
    rest: !day.after.length && !held.length && !fix.length,
  };
}));
const hold = usePressHold(() => { if (sendable.value) emit('publish'); });
// 只有提醒（名字太长）不挡发送；每一周都会一起送到 Zepp，所以翻到哪一页都能发。
const sendable = computed(() => !props.readonly && !!props.preview && !props.preview.check.issues.some(issue => issue.severity !== 'warning') && !plan.busy.value && plan.accepted.value);
const bedtime = (minutes: number | null | undefined) => minutes == null ? '' : `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(minutes % 60).padStart(2,'0')}`;
const key = (event: KeyboardEvent, date: string) => {
  if (props.readonly || plan.busy.value) return;
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); emit('delete',date); }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    const to = addDays(date, event.key === 'ArrowLeft' ? -1 : 1);
    const at = props.preview?.days.findIndex((day) => day.date === to) ?? -1;
    if (at < 0) return;
    emit('move', date, to);
    // 焦点跟着这条训练走（跨周就翻过去）：留在原地的话，再按一次就把它换回来了。
    page.value = Math.floor(at / 7);
    void nextTick(() => board.value?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus());
  }
};
const canDrag = computed(() => !props.readonly && !plan.busy.value && plan.accepted.value);
const drag = useDayDrag({
  root: board,
  enabled: () => canDrag.value,
  swap: (from, to) => props.swap?.(from, to),
  insert: (from, to) => props.insert?.(from, to),
});
const short = (date: string) => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }).format(parseDisplayDate(date));
const weekItems = computed(() => Array.from({ length: pages.value }, (_, i) => {
  const list = props.preview?.days.slice(i * 7, i * 7 + 7) ?? [];
  return { value: i, label: list.length > 1 ? `${short(list[0]!.date)}–${short(list[list.length - 1]!.date)}` : list.length ? short(list[0]!.date) : String(i + 1) };
}));
watch(pages, (n) => { if (page.value > n - 1) page.value = Math.max(0, n - 1); });
/** 翻过周以后新的一周才淡入；第一次挂载不动——它正被卡↔页形变整页带进来，再自己挪 6px 就是「跳一下」。 */
const flipped = ref(false);
/** 翻周时格子保持原来那么高，不然少一个「今天」标签就矮十几像素，底下的按钮跟着跳。窄窗里一周折成两行，不管。 */
const boardHeight = ref(0);
watch(page, () => {
  flipped.value = true;
  boardHeight.value = window.innerWidth > 900 ? board.value?.offsetHeight ?? 0 : 0;
});
/* 触控板横向滑动翻周：攒够一段再翻，翻完歇一会儿，免得一甩翻过好几页。 */
let swipe = 0;
let swipeAt = 0;
const onWheel = (event: WheelEvent) => {
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || pages.value < 2) return;
  event.preventDefault();
  const now = performance.now();
  if (now - swipeAt < 450) return;
  swipe += event.deltaX;
  if (Math.abs(swipe) < 60) return;
  page.value = Math.min(pages.value - 1, Math.max(0, page.value + Math.sign(swipe)));
  swipe = 0;
  swipeAt = now;
};
</script>
<template>
  <div class="bridge-future" :class="{ 'is-empty': !preview, stamped }">
    <template v-if="preview">
      <SegmentTrack v-if="pages > 1" class="week-track" variant="glass" compact :items="weekItems" :model-value="page" :aria-label="t.future" @update:model-value="page = $event" />
      <div ref="board" :key="page" class="future-days" :class="{ 'is-dragging': drag.dragging.value, flipped }" :style="boardHeight ? { minHeight: `${boardHeight}px` } : undefined" @pointerdown="drag.onPointerDown" @click.capture="drag.onClickCapture" @wheel="onWheel">
        <component :is="linkDays ? RouterLink : 'div'" v-for="(cell, i) in days" :key="cell.day.date"
          v-bind="linkDays ? { to: `/ai/plan/${cell.day.date}`, 'data-morph-card': '' } : { tabindex: 0 }"
          :data-day="cell.day.date" data-paper-row draggable="false"
          :class="['future-day', { lifted: drag.dragging.value === cell.day.date, today: cell.isToday, rest: cell.rest }]" :style="{ '--i': i }"
          :aria-label="`${cell.day.date} · ${dayName(cell.day)}`"
          @keydown="key($event, cell.day.date)" @dragstart.prevent>
          <span class="day-head"><b>{{ cell.number }}</b><small>{{ cell.weekday }}</small><em v-if="cell.isToday" class="today-tag">{{ t.today }}</em></span>
          <span class="day-art">
            <template v-if="cell.profiles.length">
              <PlanShape v-for="(shape, n) in cell.profiles" :key="n" :profile="shape" :scale-seconds="scale" :domain="domain" />
            </template>
            <span v-else-if="cell.held" class="held-mark"><Icon name="steps" :size="22" /><small>{{ activity(cell.held.activity!) }}</small></span>
            <RestFigure v-else-if="cell.rest" :size="108" />
          </span>
          <span class="day-name">{{ dayName(cell.day) }}<em v-if="cell.more" class="more">+{{ cell.more }}</em></span>
          <span v-if="cell.day.after.length" class="day-foot"><b>{{ cell.minutes }}</b> {{ t.unitMin }}</span>
          <span v-else-if="cell.held" class="day-foot badge warn">{{ pt.heldBadge }}</span>
          <span v-else-if="cell.fix" class="day-foot badge bad"><Icon name="warning" :size="12" />{{ pt.issueError }}</span>
          <span v-else-if="cell.day.rest?.bedtime_minutes != null" class="day-foot sleep"><ObjectArt name="night-moon" :size="18" flat />{{ bedtime(cell.day.rest.bedtime_minutes) }}</span>
          <span v-else class="day-foot" aria-hidden="true"></span>
          <span v-if="stamped && cell.day.after.length" class="stamp"><Icon name="watch" :size="13" /></span>
        </component>
      </div>
      <footer v-if="!readonly" class="future-footer">
        <button type="button" class="hold-button" :disabled="!sendable" :title="t.holdHint" :style="{ '--progress': hold.progress.value }" @pointerdown="hold.pointerdown" @pointerup="hold.cancel" @pointerleave="hold.cancel" @pointercancel="hold.cancel" @lostpointercapture="hold.cancel" @keydown="hold.keydown" @keyup="hold.keyup" @blur="hold.cancel"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13"/><circle cx="16" cy="16" r="13" class="progress"/></svg><Icon name="watch" :size="14"/><span>{{ changes ? h.resync(changes) : t.hold }}</span></button>
      </footer>
    </template>
    <div v-else class="future-empty"><div class="future-grid" aria-hidden="true"><i v-for="n in 7" :key="n"></i></div></div>
  </div>
</template>
<style scoped src="./BridgeFuture.css"></style>

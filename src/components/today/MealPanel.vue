<script setup lang="ts">
/* 「记一餐」：四个入口（常用、手动、条码、交给 AI）记到同一张核对卡上，份量由用户拖。
 * 状态都在 food/useMeal.ts；这里只管版式：标题行、入口、正文、当天合计、保存。 */
import { computed, ref, toRef, watch } from 'vue';
import Icon from '../Icon.vue';
import SegmentTrack from '../SegmentTrack.vue';
import DateRows from '../DateRows.vue';
import TimeRow from '../TimeRow.vue';
import AiSteps from './food/AiSteps.vue';
import AiTab from './food/AiTab.vue';
import BarcodeTab from './food/BarcodeTab.vue';
import DayList from './food/DayList.vue';
import DishEditor from './food/DishEditor.vue';
import QuickTab from './food/QuickTab.vue';
import Swap from './daily/Swap.vue';
import { useMealText } from './food/meal.i18n';
import { provideMeal, type MealTab } from './food/useMeal';
import { PANEL_TITLE_ID } from './panelTitle';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatNumber, localDateString } from '../../lib/format';
import { MEALS } from '../../lib/food/model';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: []; 'update:date': [value: string] }>();
const t = useMealText();
const date = toRef(props, 'date');
const meal = provideMeal(date, () => emit('saved'));

const TABS: readonly MealTab[] = ['quick', 'manual', 'barcode', 'ai'];
const tabs = computed(() => TABS.map((value) => ({ value, label: t.value.tabs[value] })));
const mealItems = computed(() => MEALS.map((value) => ({ value, label: t.value.meals[value] })));
const whenOpen = ref(false);
const when = computed(() => {
  const day = meal.isToday ? '' : `${displayDateTimeFormatter({ month: 'short', day: 'numeric' }).format(parseDisplayDate(props.date))} `;
  return `${day}${t.value.meals[meal.meal]} ${meal.time}`;
});
const PICKERS = { quick: QuickTab, manual: null, barcode: BarcodeTab, ai: AiTab };
const stage = computed(() => (meal.view === 'day' ? 'day' : meal.picking ? meal.tab : `edit-${meal.editing ? 'saved' : meal.tab}`));
/** 往左边的页签、往回一步走时，内容从左边进来。 */
const depth = computed(() => (meal.view === 'day' ? 20 : (meal.editing ? 0 : TABS.indexOf(meal.tab)) * 2 + (meal.picking ? 0 : 1)));
const goingBack = ref(false);
watch(depth, (now, before) => { goingBack.value = now < before; }, { flush: 'sync' });
const aiStep = computed(() => (meal.picking ? (meal.handed ? 1 : 0) : 2));
const goStep = (step: number) => {
  if (aiStep.value === 2) meal.reset('ai');
  meal.clear();
  meal.handed = step === 1;
};
const kcal = (value: number | null) => (value === null ? '—' : formatNumber(Math.round(value)));
const back = () => { if (meal.view === 'day' || meal.editing) { if (meal.editing) { meal.stopEditing(); meal.showDay(); } else meal.showEntry(); } else emit('back'); };
const canStartOver = computed(() => meal.view === 'entry' && !meal.editing && !meal.picking);

/* 剪贴板里的图当截图用，文字当 AI 的回复读；正在输入框里打字时不拦。 */
const pasted = (event: ClipboardEvent) => {
  if (meal.view !== 'entry' || (event.target as HTMLElement).closest('input, textarea')) return;
  const text = event.clipboardData?.getData('text/plain') ?? '';
  if (text.trim() && (meal.tab === 'ai' || meal.editing)) { event.preventDefault(); meal.receive(text); }
};
</script>

<template>
  <div class="meal" @paste="pasted">
    <div>
    <header class="meal-head">
      <button type="button" class="round" :aria-label="t.back" @click="back"><Icon name="arrow-left" :size="18" /></button>
      <h2 :id="PANEL_TITLE_ID">{{ meal.view === 'day' ? (meal.isToday ? t.todayTitle : t.dayTitle) : meal.editing ? t.editTitle : t.title }}</h2>
      <button v-if="meal.view === 'entry'" type="button" class="when" :aria-expanded="whenOpen" @click="whenOpen = !whenOpen">
        <span>{{ when }}</span><Icon name="chevron-right" :size="16" :class="{ turned: whenOpen }" />
      </button>
    </header>

    <div v-if="meal.view === 'entry'" :class="['fold', { open: whenOpen }]" :inert="!whenOpen || undefined" :aria-hidden="!whenOpen">
      <div class="fold-clip"><div class="when-body">
        <SegmentTrack :items="mealItems" :model-value="meal.meal" :aria-label="t.mealLabel" fill @update:model-value="meal.setMeal($event)" />
        <DateRows :start="date" :start-label="t.when" :max="localDateString(new Date())" @update:start="emit('update:date', $event)" />
        <TimeRow :model-value="meal.time" :label="t.time" @update:model-value="meal.setTime($event)" />
      </div></div>
    </div>
    </div>

    <SegmentTrack v-if="meal.view === 'entry' && !meal.editing" class="tabs" :items="tabs" :model-value="meal.tab" :aria-label="t.title" fill
      @update:model-value="meal.setTab($event)" />

    <AiSteps v-if="meal.view === 'entry' && !meal.editing && meal.tab === 'ai'" :step="aiStep" @go="goStep" />

    <p v-if="meal.error" class="status is-error" role="alert"><Icon name="info" :size="17" />{{ meal.error }}</p>
    <p v-else-if="meal.notice" class="status" role="status">
      <Icon :name="meal.notice === 'badReply' ? 'info' : 'circle-check'" :size="17" />
      <span>{{ t[meal.notice] }}</span>
      <button v-if="meal.notice === 'saved' && meal.lastBatch !== null" type="button" class="link" @click="meal.undo()">{{ t.undo }}</button>
    </p>

    <div :class="['meal-body', { 'is-entry': meal.view === 'entry' }]">
      <Swap :id="stage" :back="goingBack">
        <DayList v-if="meal.view === 'day'" />
        <component :is="PICKERS[meal.tab]" v-else-if="meal.picking" />
        <DishEditor v-else-if="meal.dish" />
      </Swap>
    </div>

    <template v-if="meal.view === 'entry'">
      <button type="button" class="intake" @click="meal.showDay()">
        <span>{{ meal.isToday ? t.todayIntake : t.dayIntake }}</span>
        <span class="intake-value tabular-nums">
          <template v-if="meal.intake.after !== null && meal.intake.before !== null">{{ kcal(meal.intake.before) }} <i aria-hidden="true">→</i> <b>{{ kcal(meal.intake.after) }}</b></template>
          <b v-else>{{ kcal(meal.intake.after ?? meal.intake.before) }}</b>
          kcal
        </span>
        <Icon name="chevron-right" :size="16" />
      </button>
      <footer class="meal-foot">
        <span class="local"><Icon name="info" :size="16" />{{ t.localOnly }}</span>
        <button v-if="canStartOver" type="button" class="pill-button quiet" @click="meal.reset(meal.tab); meal.clear()">{{ t.startOver }}</button>
        <button type="button" class="button button-primary save" :disabled="!meal.canSave" @click="meal.save()">
          {{ meal.editing ? t.saveEdit : t.save[meal.meal] }}
        </button>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.meal { display: grid; gap: 14px; padding: 4px; }
.meal-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
.meal-head h2 { flex: 1 1 auto; min-width: 0; margin: 0; font-size: var(--fs-3xl); font-weight: 700; line-height: 1.25; }
.round { display: grid; flex: none; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--ink); cursor: pointer; }
.round:hover { background: var(--surface-hover); }
.when { display: inline-flex; flex: 0 1 auto; align-items: center; gap: 6px; min-height: 36px; padding: 0 10px 0 14px; border: 0; border-radius: 999px; background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; cursor: pointer; }
.when:hover { background: var(--mat-inset); color: var(--ink); }
.when :deep(svg) { flex: none; transition: transform var(--dur-base) var(--ease-out); }
.when :deep(svg.turned) { transform: rotate(90deg); }
.fold { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 420ms cubic-bezier(.4, .6, .2, 1); }
.fold.open { grid-template-rows: 1fr; }
.fold-clip { min-width: 0; min-height: 0; overflow: hidden; }
.when-body { display: grid; gap: 8px; padding: 14px 2px 0; }
.status { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.45; }
.status :deep(svg) { flex: none; color: var(--accent); }
.status.is-error, .status.is-error :deep(svg) { color: var(--danger); }
.link { padding: 2px 4px; border: 0; background: none; color: var(--cap-ink); font: inherit; font-weight: 600; cursor: pointer; }
.link:hover { text-decoration: underline; }
/* 四个入口一样高，换来换去弹窗不跳。 */
.meal-body { display: grid; }
.meal-body.is-entry { min-height: 372px; }
.meal-body > * { min-width: 0; }
.intake { display: flex; align-items: center; gap: 10px; width: 100%; padding: 14px 2px; border: 0; border-block: 1px solid var(--line); background: none; color: var(--muted); font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; }
.intake > span:first-child { flex: 1 1 auto; }
.intake:hover { color: var(--ink); }
.intake :deep(svg) { flex: none; color: var(--subtle); }
.intake-value { color: var(--muted); font-size: var(--fs-lg); }
.intake-value b { color: var(--ink); font-weight: 600; }
.intake-value i { padding: 0 4px; color: var(--subtle); font-style: normal; }
.meal-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; }
.local { display: inline-flex; flex: 1 1 auto; align-items: center; gap: 8px; color: var(--subtle); font-size: var(--fs-xs); }
.save { min-width: 132px; min-height: 42px; border-radius: 999px; }
@media (prefers-reduced-motion: reduce) { .fold, .when :deep(svg) { transition: none; } }
</style>

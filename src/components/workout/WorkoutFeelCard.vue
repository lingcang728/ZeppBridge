<script setup lang="ts">
/**
 * 运动详情右栏「你的感受」（批次 7 主观层）：自己打的 RPE（1–10，手表记的那格染成绿色）、酸痛部位（人形图）、
 * 这次穿的鞋（自动 / 选一双 / 没穿登记的）。每改一处就存，不用找保存按钮。
 *
 * 鞋只在穿鞋的运动上问（跑步、越野、走路、徒步）；「自动」时写明现在算在哪双上、为什么。
 */
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import BodyMap from '../journal/BodyMap.vue';
import GlyphTile from '../GlyphTile.vue';
import ModalDialog from '../ModalDialog.vue';
import WorkoutZeppNote from './WorkoutZeppNote.vue';
import { useFeelText } from './feel.i18n';
import { backend, isDesktop, toUserMessage } from '../../lib/bridge';
import type { ShoeMode, WorkoutFeel } from '../../types/logbook';

/** `embedded`：嵌在心率卡底下（运动详情把心率、区间、感受合成一张），不画卡底和大标题图标。 */
/* `memo` / `writable`：Zepp 里的备注，和这一场能不能写回 Zepp（云端来的才行）。 */
const props = defineProps<{ workoutId: string; embedded?: boolean; memo?: string | null; writable?: boolean }>();
const emit = defineEmits<{ written: [] }>();
const t = useFeelText();
const feel = ref<WorkoutFeel | null>(null);
const error = ref<string | null>(null);
const savedAt = ref(0);
const mapOpen = ref(false);
const mapOrigin = ref<HTMLElement | null>(null);
let seq = 0;
/* 标酸痛部位：不在卡里就地撑开（撑开、收起整张卡的下半截都跟着跳），从按钮长出一块浮层，人形图在里面点；
   关掉时缩回按钮，卡上只留标好的那几枚部位胶囊。 */
function openMap(event: MouseEvent) {
  mapOrigin.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  mapOpen.value = true;
}

async function load() {
  if (!isDesktop() || !props.workoutId) return;
  const mine = ++seq;
  try {
    const next = await backend.workoutFeelGet(props.workoutId);
    if (mine === seq) { feel.value = next; error.value = null; }
  } catch (e) { if (mine === seq) error.value = toUserMessage(e, ''); }
}
watch(() => props.workoutId, () => { feel.value = null; mapOpen.value = false; void load(); }, { immediate: true });

let soreTimer: number | undefined;
async function save(patch: Partial<Pick<WorkoutFeel, 'rpe' | 'soreness' | 'shoe_mode' | 'shoe_id'>>) {
  if (!feel.value) return;
  Object.assign(feel.value, patch);
  const { workout_id, rpe, soreness, shoe_mode, shoe_id } = feel.value;
  try {
    await backend.workoutFeelSave({ workout_id, rpe, soreness, shoe_mode, shoe_id });
    savedAt.value = Date.now();
    error.value = null;
    if ('shoe_mode' in patch || 'shoe_id' in patch) await load();
  } catch (e) { error.value = toUserMessage(e, ''); await load(); }
}
const setRpe = (value: number) => save({ rpe: feel.value?.rpe === value ? null : value });
/* 人形图连点几处时别每点一下存一次：停手半秒再存。 */
const setSoreness = (parts: string[]) => {
  if (!feel.value) return;
  feel.value.soreness = parts;
  window.clearTimeout(soreTimer);
  soreTimer = window.setTimeout(() => { void save({ soreness: parts }); }, 500);
};
const setMode = (mode: ShoeMode) => {
  if (mode === 'chosen') { const first = feel.value?.choices.find(c => !c.retired) ?? feel.value?.choices[0]; if (first) void save({ shoe_mode: 'chosen', shoe_id: first.id }); }
  else void save({ shoe_mode: mode, shoe_id: null });
};

const assignedName = computed(() => {
  const id = feel.value?.assigned?.shoe_id;
  return id ? feel.value?.choices.find(c => c.id === id)?.name ?? null : null;
});
/* 刻度从绿走到红，和下面那条轨道同一条渐变（srgb 插值，color-mix 和 linear-gradient 一致）。 */
const rpeTone = (value: number) => `color-mix(in srgb, var(--heart) ${Math.round(((value - 1) / 9) * 100)}%, var(--training))`;
/* 手表记的那一格（手表记的那个数字，圈用绿色填满）：
   自己还没打分时，手表那格用品牌绿填满、比它小的淡淡铺一层；自己打了分且和手表不同，手表那格退成一圈绿描边。 */
const watchClass = (value: number) => {
  const watch = feel.value?.watch_rpe ?? null;
  if (watch === null) return null;
  if (feel.value?.rpe === null) return value === watch ? 'watch' : value < watch ? 'watch-below' : null;
  return value === watch && value !== feel.value?.rpe ? 'watch-ring' : null;
};
/* 轨道上的三处刻度，标签对在 1、5、10 正下方。 */
const RPE_MARKS = [1, 5, 10] as const;
</script>

<template>
  <section v-if="feel" :class="['feel-card', embedded ? 'is-embedded' : 'surface-card']" :aria-label="t.title">
    <div class="feel-head">
      <GlyphTile v-if="!embedded" name="recovery" tone="heart" :size="40" />
      <h2>{{ t.title }}</h2>
      <small v-if="savedAt" :key="savedAt" class="saved" role="status">{{ t.saved }}</small>
    </div>

    <div class="block">
      <div class="block-head"><span>{{ t.rpe }}</span><small v-if="feel.watch_rpe !== null" class="watch-tag">{{ t.watchRpe(feel.watch_rpe) }}</small>
        <button v-if="feel.rpe !== null" type="button" class="pill-button quiet head-action" @click="save({ rpe: null })">{{ t.clear }}</button></div>
      <div class="rpe-scale">
        <div class="rpe" role="radiogroup" :aria-label="t.rpe">
          <button v-for="value in 10" :key="value" type="button" role="radio" :aria-checked="feel.rpe === value"
            :class="[{ on: feel.rpe === value, below: feel.rpe !== null && value < feel.rpe }, watchClass(value)]" :style="{ '--rpe': rpeTone(value) }" @click="setRpe(value)">{{ value }}</button>
        </div>
        <div class="rpe-track" aria-hidden="true"><i v-for="mark in RPE_MARKS" :key="mark" :style="{ left: `${((mark - 1) / 9) * 100}%`, '--rpe': rpeTone(mark) }"></i></div>
        <div class="rpe-ends" aria-hidden="true"><span>{{ t.rpeEasy }}</span><span>{{ t.rpeHard }}</span><span>{{ t.rpeMax }}</span></div>
      </div>
    </div>

    <WorkoutZeppNote v-if="writable || memo" :workout-id="workoutId" :memo="memo ?? null" :writable="!!writable"
      :rpe="feel.rpe" :watch-rpe="feel.watch_rpe" @written="emit('written')" />

    <div class="block">
      <div class="block-head"><span>{{ t.soreness }}</span>
        <button type="button" class="pill-button head-action" aria-haspopup="dialog" :aria-expanded="mapOpen" @click="openMap">{{ t.markSore }}</button></div>
      <BodyMap v-if="feel.soreness.length" :model-value="feel.soreness" readonly class="chips-only" @update:model-value="setSoreness" />
    </div>
    <ModalDialog v-if="mapOpen" :max-width="560" labelledby="sore-map-title" :origin="mapOrigin" @close="mapOpen = false">
      <div class="sore-pop">
        <div class="sore-pop-head">
          <h2 id="sore-map-title">{{ t.soreness }}</h2>
          <button type="button" class="pill-button sore-done" @click="mapOpen = false">{{ t.fold }}</button>
        </div>
        <BodyMap :model-value="feel.soreness" @update:model-value="setSoreness" />
      </div>
    </ModalDialog>

    <div v-if="feel.footwear" class="block">
      <div class="block-head"><span>{{ t.shoe }}</span></div>
      <template v-if="feel.choices.length">
        <div class="modes">
          <button type="button" :class="{ on: feel.shoe_mode === 'auto' }" @click="setMode('auto')">{{ t.auto }}</button>
          <button type="button" :class="{ on: feel.shoe_mode === 'chosen' }" @click="setMode('chosen')">{{ t.pick }}</button>
          <button type="button" :class="{ on: feel.shoe_mode === 'none' }" @click="setMode('none')">{{ t.none }}</button>
        </div>
        <div v-if="feel.shoe_mode === 'chosen'" class="choices">
          <button v-for="shoe in feel.choices" :key="shoe.id" type="button" :class="{ on: feel.shoe_id === shoe.id, retired: shoe.retired }"
            @click="save({ shoe_mode: 'chosen', shoe_id: shoe.id })">{{ shoe.name }}<small v-if="shoe.retired"> · {{ t.retired }}</small></button>
        </div>
        <p v-else-if="feel.shoe_mode === 'auto' && assignedName" class="note">{{ t.autoNow(assignedName, t.how[feel.assigned?.how ?? 'unknown']) }}</p>
      </template>
      <p v-else class="note">{{ t.noShoes }} <RouterLink to="/workouts?zoom=year">{{ t.register }} →</RouterLink></p>
    </div>
    <p v-if="error" class="note bad" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.feel-card { display: grid; gap: 20px; padding: 16px 18px 18px; border-radius: var(--radius-lg); }
.feel-head { display: flex; align-items: center; gap: 10px; }
.feel-head h2 { margin: 0; font-size: var(--fs-2xl); letter-spacing: -.02em; }
.feel-card.is-embedded { gap: 22px; padding: 0; border-radius: 0; }
.is-embedded .feel-head h2 { color: var(--ink); font-size: var(--fs-md, var(--fs-base)); font-weight: 700; letter-spacing: 0; }
.saved { margin-left: auto; color: var(--accent); font-size: var(--fs-xs); animation: saved-fade 1.6s ease forwards; }
@keyframes saved-fade { 0%, 60% { opacity: 1; } 100% { opacity: 0; } }
.block { display: grid; gap: 10px; }
.block-head { display: flex; align-items: center; gap: 10px; min-height: 30px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
/* 手表记的分：一枚小标签，不是一行灰字。 */
.watch-tag { padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--brand) 14%, transparent); color: var(--brand); font-size: var(--fs-2xs); font-weight: 600; }
.head-action { margin-left: auto; min-height: 30px; padding: 0 13px; }
/* 刻度整体限宽：卡铺宽时十个圈不跟着长成大圆盘。 */
.rpe-scale { display: grid; gap: 8px; width: 100%; max-width: 680px; }
.rpe { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 4px; }
.rpe button { aspect-ratio: 1; min-width: 0; max-width: 46px; justify-self: center; width: 100%; padding: 0; border: 0; border-radius: 50%; background: var(--cap-track); box-shadow: var(--cap-track-shadow);
  color: var(--muted); font: inherit; font-family: 'Inter', var(--font-sans); font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer;
  transition: background .16s ease, color .16s ease, scale .2s var(--ease-spring); }
.rpe button:active { scale: .9; }
.rpe button.on { scale: 1.08; }
.rpe button:hover { color: var(--ink); }
.rpe button.below { background: color-mix(in srgb, var(--rpe) 28%, var(--cap-track)); color: var(--ink); }
.rpe button.on { background: var(--rpe); color: var(--bg); font-weight: 700; }
.rpe button.watch { background: var(--brand); color: var(--bg); font-weight: 700; }
.rpe button.watch-below { background: color-mix(in srgb, var(--brand) 26%, var(--cap-track)); color: var(--ink); }
.rpe button.watch-ring { box-shadow: var(--cap-track-shadow), inset 0 0 0 2px var(--brand); color: var(--ink); }
.rpe button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
/* 轨道从第 1 格圆心画到第 10 格圆心：两头各缩进半格（10 列、9 道 4px 间距）。 */
.rpe-track { position: relative; height: 3px; margin: 0 calc((100% - 36px) / 20); border-radius: 999px; background: linear-gradient(90deg, var(--training), var(--heart)); }
.rpe-track i { position: absolute; top: 50%; width: 7px; height: 7px; border-radius: 50%; background: var(--rpe); transform: translate(-50%, -50%); }
.rpe-ends { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 4px; margin-top: -2px; color: var(--muted); font-size: var(--fs-xs); white-space: nowrap; }
.rpe-ends span:nth-child(1) { grid-column: 1; justify-self: start; }
.rpe-ends span:nth-child(2) { grid-column: 5; justify-self: center; }
.rpe-ends span:nth-child(3) { grid-column: 10; justify-self: end; }
.modes, .choices { display: flex; flex-wrap: wrap; gap: 6px; }
.modes button, .choices button { min-height: 32px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); color: var(--muted); font: inherit; font-size: var(--fs-sm); font-weight: 550; cursor: pointer; transition: background .16s ease, color .16s ease; }
.modes button:hover, .choices button:hover { color: var(--ink); }
.modes button.on, .choices button.on { background: var(--cap-thumb); box-shadow: var(--cap-thumb-rim); color: var(--ink); font-weight: 650; }
.choices button.retired { opacity: .7; }
.note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
.note a { color: var(--accent); }
.note.bad { color: var(--warning); }
.chips-only :deep(.figures) { display: none; }
.sore-pop { display: grid; gap: 14px; }
.sore-pop-head { display: flex; align-items: center; gap: 12px; }
.sore-pop-head h2 { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.sore-done { margin-left: auto; min-height: 32px; padding: 0 16px; background: var(--accent); color: var(--accent-ink); }
@media (prefers-reduced-motion: reduce) { .rpe button { transition: none; } .saved { animation: none; } }
</style>

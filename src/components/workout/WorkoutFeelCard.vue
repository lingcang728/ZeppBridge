<script setup lang="ts">
/**
 * 运动详情右栏「你的感受」（批次 7 主观层）：自己打的 RPE（1–10，圆钮没打分时停在手表记的那格）、酸痛部位（人形图）、
 * 这次穿的鞋（自动 / 选一双 / 没穿登记的）。每改一处就存，不用找保存按钮。
 *
 * 鞋只在穿鞋的运动上问（跑步、越野、走路、徒步）；「自动」时写明现在算在哪双上、为什么。
 */
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import BodyMap from '../journal/BodyMap.vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import ModalDialog from '../ModalDialog.vue';
import SegmentTrack from '../SegmentTrack.vue';
import EffortSlider from './EffortSlider.vue';
import WorkoutZeppNote from './WorkoutZeppNote.vue';
import { useFeelText } from './feel.i18n';
import { backend, isDesktop, toUserMessage } from '../../lib/bridge';
import type { ShoeMode, WorkoutFeel } from '../../types/logbook';

/** `embedded`：嵌在心率卡底下（运动详情把心率、区间、感受合成一张），不画卡底和大标题图标。 */
/* `memo` / `writable`：Zepp 里的备注，和这一场能不能写回 Zepp（云端来的才行）。 */
const props = defineProps<{ workoutId: string; embedded?: boolean; memo?: string | null; writable?: boolean }>();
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

const shoeModes = computed(() => [{ value: 'auto', label: t.value.auto }, { value: 'chosen', label: t.value.pick }, { value: 'none', label: t.value.none }]);
const assignedName = computed(() => {
  const id = feel.value?.assigned?.shoe_id;
  return id ? feel.value?.choices.find(c => c.id === id)?.name ?? null : null;
});
</script>

<template>
  <section v-if="feel" :class="['feel-card', embedded ? 'is-embedded' : 'surface-card']" :aria-label="t.title">
    <div class="feel-head">
      <h2>{{ t.title }}</h2>
      <small v-if="savedAt" :key="savedAt" class="saved" role="status">{{ t.saved }}</small>
    </div>

    <EffortSlider :model-value="feel.rpe" :watch-value="feel.watch_rpe" @update:model-value="(rpe) => save({ rpe })" />

    <WorkoutZeppNote v-if="writable || memo" :workout-id="workoutId" :memo="memo ?? null" :writable="!!writable"
      :rpe="feel.rpe" :watch-rpe="feel.watch_rpe" />

    <div class="block">
      <button type="button" class="block-head row-open" aria-haspopup="dialog" :aria-expanded="mapOpen" :title="t.markSore" @click="openMap"><span>{{ t.soreness }}</span><Icon name="chevron-right" :size="16" /></button>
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
        <div>
          <SegmentTrack compact :items="shoeModes" :model-value="feel.shoe_mode" :aria-label="t.shoe" @update:model-value="(mode) => setMode(mode as ShoeMode)" />
          <FoldTransition>
            <div v-if="feel.shoe_mode === 'chosen'">
              <div class="choices">
                <button v-for="shoe in feel.choices" :key="shoe.id" type="button" :class="{ on: feel.shoe_id === shoe.id, retired: shoe.retired }"
                  @click="save({ shoe_mode: 'chosen', shoe_id: shoe.id })">{{ shoe.name }}<small v-if="shoe.retired"> · {{ t.retired }}</small></button>
              </div>
            </div>
          </FoldTransition>
        </div>
        <p v-if="feel.shoe_mode === 'auto' && assignedName" class="note">{{ t.autoNow(assignedName, t.how[feel.assigned?.how ?? 'unknown']) }}</p>
      </template>
      <p v-else class="note">{{ t.noShoes }} <RouterLink to="/workouts?zoom=year">{{ t.register }} →</RouterLink></p>
    </div>
    <p v-if="error" class="note bad" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.feel-card { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; padding: 16px 18px 18px; border-radius: var(--radius-lg); }
.feel-head { display: flex; align-items: center; gap: 10px; }
.feel-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
.feel-card.is-embedded { gap: 22px; padding: 0; border-radius: 0; }
.is-embedded .feel-head h2 { color: var(--ink); font-size: var(--fs-md, var(--fs-base)); font-weight: 700; letter-spacing: 0; }
.saved { margin-left: auto; color: var(--accent); font-size: var(--fs-xs); animation: saved-fade 1.6s ease forwards; }
@keyframes saved-fade { 0%, 60% { opacity: 1; } 100% { opacity: 0; } }
.block { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
/* 整行就是入口：点它展开身体图。 */
.row-open { justify-content: space-between; box-sizing: border-box; width: calc(100% + 16px); margin: 0 -8px; padding: 4px 8px; border: 0; border-radius: var(--radius-sm); background: transparent; font-family: inherit; text-align: start; cursor: pointer; transition: background .15s ease; }
.row-open:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.row-open:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.row-open svg { flex: none; color: var(--subtle); }
.block-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-height: 30px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.choices { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 10px; }
.choices button { min-height: 32px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); color: var(--muted); font: inherit; font-size: var(--fs-sm); font-weight: 550; cursor: pointer; transition: background .16s ease, color .16s ease; }
.choices button:hover { color: var(--ink); }
.choices button.on { background: var(--cap-thumb); box-shadow: var(--cap-thumb-rim); color: var(--ink); font-weight: 650; }
.choices button.retired { opacity: .7; }
.note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
.note a { color: var(--accent); }
.note.bad { color: var(--warning); }
.chips-only :deep(.figures) { display: none; }
.sore-pop { display: grid; gap: 14px; }
.sore-pop-head { display: flex; align-items: center; gap: 12px; }
.sore-pop-head h2 { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.sore-done { margin-left: auto; min-height: 32px; padding: 0 16px; background: var(--accent); color: var(--accent-ink); }
@media (prefers-reduced-motion: reduce) { .saved { animation: none; } }
</style>

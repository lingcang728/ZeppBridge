<script setup lang="ts">
/* 膳食平衡：三大营养素各贡献多少热量。一条分段条，点（或拖）到哪一项就看哪一项每天吃多少。
 *
 * 占比由平均每日克数按 4/9/4 千卡换算（阿特沃特系数），和 Zepp App 的百分比可能差一两个点，说明在「?」里。
 * 三项克数缺一项就整张不画：拿两项算出来的百分比看着像真的，其实没有意义。 */
import { computed, ref } from 'vue';
import InfoNote from '../InfoNote.vue';
import RollingNumber from '../RollingNumber.vue';
import SegmentTrack from '../SegmentTrack.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { useMessages } from '../../i18n';
import { formatNumber, isFiniteNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import { bodyStatusMessages } from '../../views/BodyStatus.i18n';
import type { MetricSeries } from '../../types';

const props = defineProps<{ series: Record<string, MetricSeries> }>();
const t = useMessages(bodyStatusMessages);

const NUTRIENTS = [
  { key: 'carbs', metric: 'intake_carbs_g', kcal: 4, art: 'food-rice-bowl' },
  { key: 'protein', metric: 'intake_protein_g', kcal: 4, art: 'food-protein' },
  { key: 'fat', metric: 'intake_fat_g', kcal: 9, art: 'food-snack' },
] as const;
type Key = (typeof NUTRIENTS)[number]['key'];

const labels = computed<Record<Key, string>>(() => ({ carbs: t.value.carbsLabel, protein: t.value.proteinLabel, fat: t.value.fatIntakeLabel }));
const slices = computed(() => {
  const list = NUTRIENTS.map((item) => ({ ...item, grams: props.series[item.metric]?.average }));
  if (!list.every((item) => isFiniteNumber(item.grams) && item.grams >= 0)) return null;
  const total = list.reduce((sum, item) => sum + item.grams! * item.kcal, 0);
  if (!(total > 0)) return null;
  const shares = list.map((item) => Math.round((item.grams! * item.kcal / total) * 100));
  // 各自取整后可能凑成 99 或 101，差的那一点归给最大的一项。
  shares[shares.indexOf(Math.max(...shares))]! += 100 - shares.reduce((sum, share) => sum + share, 0);
  return list.map((item, index) => ({ ...item, grams: item.grams!, percent: shares[index]!, label: labels.value[item.key], color: metricColor(item.metric) }));
});
const picked = ref<Key>('protein');
const active = computed(() => slices.value?.find((slice) => slice.key === picked.value) ?? null);
const items = computed(() => (slices.value ?? []).map((slice) => ({ value: slice.key, label: slice.label })));
</script>

<template>
  <section v-if="slices && active" class="surface-card macro" :aria-label="t.macroTitle">
    <span class="macro-art" aria-hidden="true">
      <Transition name="macro-food"><ObjectArt :key="active.key" :name="active.art" :size="128" flat /></Transition>
    </span>
    <div class="macro-main">
      <h2>{{ t.macroTitle }}<InfoNote :label="t.macroTitle" :what="t.macroWhat" :how="t.macroFrom" trust="computed" /></h2>
      <p class="macro-read">
        <strong><RollingNumber :value="formatNumber(active.grams, { maximumFractionDigits: 0 })" /></strong><span>{{ t.gramsDaily }}</span>
        <b><RollingNumber :value="`${active.percent}%`" /></b>
      </p>
      <!-- 键盘和读屏走下面的分段控件；色条是同一件事的大按钮，只给指针用。 -->
      <div class="macro-bar" aria-hidden="true">
        <span v-for="slice in slices" :key="slice.key" :class="{ on: slice.key === picked }" :style="{ flexGrow: slice.percent, '--tone': slice.color }" @click="picked = slice.key"><i /></span>
      </div>
      <SegmentTrack v-model="picked" class="macro-pick" fill :items="items" :aria-label="t.macroTitle" />
    </div>
  </section>
</template>

<style scoped>
.macro { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 24px; padding: 20px 24px 20px 20px; }
.macro-art { position: relative; display: grid; place-items: center; width: 176px; height: 176px; border-radius: var(--radius-md); background: var(--object-plate); }
.macro-art > * { grid-area: 1 / 1; }
.macro-main { display: grid; gap: 12px; min-width: 0; }
h2 { margin: 0; color: var(--ink); font-size: var(--fs-xl); font-weight: 700; }
.macro-read { display: flex; align-items: baseline; gap: 8px; margin: 0; color: var(--muted); font-size: var(--fs-md); }
.macro-read strong { color: var(--ink); font-size: 36px; font-weight: 700; line-height: 1.1; }
.macro-read b { margin-inline-start: auto; color: var(--ink); font-size: var(--fs-3xl); font-weight: 700; }
.macro-bar { display: flex; height: 40px; }
.macro-bar span { display: grid; flex: 0 1 0; align-items: center; min-width: 8px; padding-inline: 2px; cursor: pointer; transition: flex-grow 420ms cubic-bezier(.2, .8, .2, 1); }
.macro-bar span:first-child { padding-inline-start: 0; }
.macro-bar span:last-child { padding-inline-end: 0; }
.macro-bar i { height: 28px; border-radius: 8px; background: var(--tone); opacity: .34; transition: opacity 240ms ease; }
.macro-bar span:hover i { opacity: .6; }
.macro-bar span.on i { opacity: 1; }
.macro-food-enter-active { transition: opacity 260ms ease, transform 420ms cubic-bezier(.2, .8, .2, 1); }
.macro-food-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.macro-food-enter-from { opacity: 0; transform: scale(.86); }
.macro-food-leave-to { opacity: 0; transform: scale(.94); }
@media (max-width: 720px) {
  .macro { gap: 14px; padding: 16px; }
  .macro { grid-template-columns: minmax(0, 1fr); }
  .macro-art { width: 100%; height: 148px; }
}
@media (prefers-reduced-motion: reduce) {
  .macro-bar span, .macro-bar i, .macro-food-enter-active, .macro-food-leave-active { transition: none; }
}
</style>

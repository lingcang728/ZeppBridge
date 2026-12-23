<script setup lang="ts">
/* 条码的两种办法并排：输数字，或者选一张照片读出数字。读照片全在本机；按「查询」才联网，只发条码。 */
import { computed, nextTick, ref } from 'vue';
import Icon from '../../Icon.vue';
import ImageButton from './ImageButton.vue';
import { decodeBarcode, validBarcode } from '../../../lib/food/barcode';
import { newDish } from '../../../lib/food/model';
import { lumaOf } from '../../../lib/food/photo';
import { keyDone } from '../../../lib/ime';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
const code = ref('');
const field = ref<HTMLInputElement | null>(null);
const go = ref<HTMLButtonElement | null>(null);
/** 上一张照片读出来没有。 */
const scan = ref<'idle' | 'found' | 'missed'>('idle');
const digits = computed(() => code.value.replace(/[\s-]/g, ''));
const valid = computed(() => validBarcode(digits.value));
const lookup = () => { if (valid.value && !meal.busy) void meal.lookup(digits.value); };
const read = async (file: File) => {
  scan.value = 'idle';
  const image = await meal.readImage(file);
  if (!image) return;
  const found = decodeBarcode(lumaOf(image));
  image.close();
  scan.value = found ? 'found' : 'missed';
  if (found) code.value = found;
  await nextTick();
  (found ? go.value : field.value)?.focus();
};
const typeInstead = () => { meal.clear(); meal.addDish(newDish('barcode', { barcode: digits.value, category: 'snack' })); };
/** 条码图：每条的宽度照输入的数字走，没输的那几位是浅的。 */
const bars = computed(() => {
  let x = 0;
  return Array.from({ length: 13 }, (_, index) => {
    const typed = digits.value[index];
    const n = Number(typed ?? (index * 7 + 3) % 10) || 0;
    const wide = 2 + n % 3, thin = 1 + (n + index) % 2;
    const made = { on: typed !== undefined, wide: { x, w: wide }, thin: { x: x + wide + 2, w: thin } };
    x += wide + thin + 5;
    return made;
  });
});
const span = computed(() => { const { thin } = bars.value[12]!; return thin.x + thin.w; });
</script>

<template>
  <div class="barcode">
    <section class="way">
      <h3>{{ t.byDigits }}</h3>
      <svg class="bars" :viewBox="`0 0 ${span} 44`" preserveAspectRatio="none" aria-hidden="true">
        <g v-for="(bar, index) in bars" :key="index" :class="{ on: bar.on }"><rect :x="bar.wide.x" :width="bar.wide.w" height="44" /><rect :x="bar.thin.x" :width="bar.thin.w" height="44" /></g>
      </svg>
      <input ref="field" v-model="code" class="digits tabular-nums" type="text" inputmode="numeric" autocomplete="off" maxlength="24" :placeholder="t.barcodeHint" :aria-label="t.barcode" @keydown.enter="keyDone($event, lookup)">
      <button ref="go" type="button" class="button button-primary go" :disabled="!valid || meal.busy !== null" @click="lookup"><Icon name="search" :size="17" />{{ meal.busy === 'lookup' ? t.lookingUp : t.lookup }}</button>
      <button v-if="meal.error && valid" type="button" class="pill-button" @click="typeInstead"><Icon name="edit" :size="15" />{{ t.typeInstead }}</button>
      <p v-else class="note">{{ t.lookupNote }}</p>
    </section>
    <section class="way">
      <h3>{{ t.byPhoto }}</h3>
      <ImageButton :class="['drop', scan]" :disabled="meal.busy !== null" @picked="read">
        <svg viewBox="0 0 64 48" width="72" height="54" aria-hidden="true"><path d="M4 14V8a4 4 0 0 1 4-4h8M48 4h8a4 4 0 0 1 4 4v6M60 34v6a4 4 0 0 1-4 4h-8M16 44H8a4 4 0 0 1-4-4v-6M18 14v20M25 14v20M31 14v20M39 14v20M46 14v20" /></svg>
        <b>{{ scan === 'missed' ? t.noBarcode : scan === 'found' ? t.barcodeFound : t.pickPhoto }}</b>
        <span>{{ scan === 'missed' ? t.noBarcodeNext : scan === 'found' ? t.barcodeFoundNext : t.photoHint }}</span>
      </ImageButton>
    </section>
  </div>
</template>

<style scoped>
.barcode { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; min-width: 0; min-height: 372px; }
.way { display: grid; align-content: space-between; justify-items: center; gap: 14px; min-width: 0; padding: 18px; border-radius: var(--radius-md); background: var(--mat-inset); }
h3 { justify-self: start; margin: 0; font-size: var(--fs-md); font-weight: 700; }
.bars { width: min(260px, 90%); height: 84px; fill: var(--ink); }
.bars g { opacity: .16; transition: opacity 260ms ease; }
.bars g.on { opacity: .92; }
.digits { width: 100%; min-height: 46px; padding: 6px 12px; border: 0; border-radius: 14px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); font-family: var(--font-num); font-size: var(--fs-2xl); font-weight: 700; letter-spacing: .06em; text-align: center; transition: background var(--dur-fast) ease; }
.digits::placeholder { color: var(--subtle); font-family: var(--font-sans); font-size: var(--fs-sm); font-weight: 400; letter-spacing: 0; }
.digits:focus { outline: none; background: color-mix(in srgb, var(--ink) 11%, transparent); }
.go { width: 100%; min-height: 46px; border-radius: 999px; }
.note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.5; text-align: center; text-wrap: balance; }
.drop { display: grid; place-items: center; align-content: center; gap: 6px; width: 100%; height: 100%; min-height: 232px; padding: 20px; border: 0; border-radius: 14px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; text-align: center; cursor: pointer; transition: background var(--dur-fast) ease; }
.way:last-child { grid-template-rows: auto minmax(0, 1fr); align-content: stretch; justify-items: stretch; }
.drop:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.drop:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.drop svg { margin-bottom: 8px; fill: none; stroke: var(--subtle); stroke-width: 2.6; stroke-linecap: round; transition: stroke 260ms ease; }
.drop.found svg { stroke: var(--accent); }
.drop.missed svg { stroke: var(--warning); }
.drop b { font-size: var(--fs-md); font-weight: 700; }
.drop span { color: var(--muted); font-size: var(--fs-sm); line-height: 1.45; text-wrap: balance; }
@media (max-width: 640px) { .barcode { grid-template-columns: minmax(0, 1fr); } .drop { min-height: 170px; } }
</style>

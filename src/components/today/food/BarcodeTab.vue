<script setup lang="ts">
/* 条码：输数字，或者从照片里读出数字。读照片全在本机；按「查询」才联网，只发条码。 */
import { computed, ref } from 'vue';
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
const digits = computed(() => code.value.replace(/[\s-]/g, ''));
const ready = computed(() => validBarcode(digits.value) && !meal.busy);
const lookup = () => { if (ready.value) void meal.lookup(digits.value); };
const read = async (file: File) => {
  const image = await meal.readImage(file);
  if (!image) return;
  const found = decodeBarcode(lumaOf(image));
  image.close();
  if (found) code.value = found; else meal.notice = 'noBarcode';
};
const typeInstead = () => { meal.clear(); meal.addDish(newDish('barcode', { barcode: digits.value, category: 'snack' })); };
/** 装饰用的条码图：每条的宽度照输入的数字走。 */
const bars = computed(() => {
  const source = (digits.value || '690123456789').padEnd(13, '4').slice(0, 14);
  let x = 0;
  return [...source].flatMap((digit, index) => {
    const n = Number(digit) || 0;
    const wide = 2 + n % 3, thin = 1 + (n + index) % 2;
    const made = [{ x, w: wide }, { x: x + wide + 2, w: thin }];
    x += wide + thin + 5;
    return made;
  });
});
const span = computed(() => { const last = bars.value[bars.value.length - 1]!; return last.x + last.w; });
</script>

<template>
  <div class="barcode">
    <svg :class="['bars', { ready }]" :viewBox="`0 0 ${span} 44`" preserveAspectRatio="none" aria-hidden="true">
      <rect v-for="(bar, index) in bars" :key="index" :x="bar.x" y="0" :width="bar.w" height="44" />
    </svg>
    <div class="entry">
      <input v-model="code" class="mat-field digits tabular-nums" type="text" inputmode="numeric" autocomplete="off" maxlength="24" placeholder="0000000000000" :aria-label="t.barcode" @keydown.enter="keyDone($event, lookup)">
      <button type="button" class="button button-primary go" :disabled="!ready" @click="lookup"><Icon name="search" :size="17" />{{ meal.busy === 'lookup' ? t.lookingUp : t.lookup }}</button>
    </div>
    <div class="other">
      <ImageButton class="pill-button" :disabled="meal.busy !== null" @picked="read">{{ t.fromPhoto }}</ImageButton>
      <button v-if="meal.error && ready" type="button" class="pill-button quiet" @click="typeInstead">{{ t.typeInstead }}</button>
    </div>
    <p class="note">{{ t.lookupNote }}</p>
  </div>
</template>

<style scoped>
.barcode { display: grid; align-content: center; justify-items: center; gap: 18px; min-width: 0; padding: 12px 0; }
.bars { width: min(300px, 70%); height: 92px; fill: var(--ink); opacity: .28; transition: opacity var(--dur-base) ease; }
.bars.ready { opacity: .9; }
.entry { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; width: min(460px, 100%); }
.digits { flex: 1 1 220px; width: auto; min-height: 46px; font-family: var(--font-mono); font-size: var(--fs-2xl); letter-spacing: .08em; text-align: center; }
.go { min-height: 46px; padding-inline: 20px; border-radius: 999px; }
.other { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.note { max-width: 46ch; margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.5; text-align: center; text-wrap: balance; }
</style>

<script setup lang="ts">
/* 角落里的条码小钮：点开是一格数字，也能从照片里读。自己记过的条码直接认得；没记过才联网，只发条码；
 * 网上也没有就转去自己填，填过一次下回就认得。 */
import { computed, nextTick, ref, watch } from 'vue';
import GlassPopover from '../../GlassPopover.vue';
import Icon from '../../Icon.vue';
import ImageButton from './ImageButton.vue';
import { decodeBarcode, validBarcode } from '../../../lib/food/barcode';
import { newDish, type Dish } from '../../../lib/food/model';
import { PHOTO_ICON, lumaOf } from '../../../lib/food/photo';
import { keyDone } from '../../../lib/ime';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
const open = ref(false);
const button = ref<HTMLElement | null>(null);
const pop = ref<InstanceType<typeof GlassPopover> | null>(null);
const field = ref<HTMLInputElement | null>(null);
const go = ref<HTMLButtonElement | null>(null);
const code = ref('');
/** 点了「?」：说明何时联网、发出去什么。 */
const helping = ref(false);
/** 选的那张照片里没读出条码。 */
const missed = ref(false);
/** 我们自己和 Open Food Facts 都没有这个号。 */
const unknown = ref(false);
const digits = computed(() => code.value.replace(/[\s-]/g, ''));
const valid = computed(() => validBarcode(digits.value));

watch(digits, () => { unknown.value = false; });
const show = () => { meal.clear(); missed.value = false; unknown.value = false; helping.value = false; open.value = true; };
/** 浮层先缩回按钮，再换到那道菜。 */
const place = async (found: Dish) => { await pop.value?.close(); code.value = ''; meal.placeLooked(found); };
const lookup = async () => {
  if (!valid.value || meal.busy) return;
  const found = await meal.lookup(digits.value);
  if (found) await place(found);
  else unknown.value = found === null;
};
/** 国内的商品多半查不到，包装上的营养成分表却一定有：拍它交给 AI。 */
const label = async (file: File) => { const barcode = digits.value; await pop.value?.close(); code.value = ''; meal.askAi(file, barcode); };
const read = async (file: File) => {
  missed.value = false;
  const image = await meal.readImage(file);
  if (!image) return;
  const found = decodeBarcode(lumaOf(image));
  image.close();
  missed.value = !found;
  if (found) code.value = found;
  await nextTick();
  (found ? go.value : field.value)?.focus();
};
</script>

<template>
  <button ref="button" type="button" class="barcode" :title="t.tabs.barcode" :aria-label="t.tabs.barcode" aria-haspopup="dialog" :aria-expanded="open" @click="show">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 6v12M7.5 6v12M10 6v12M13.5 6v12M16.5 6v12M20 6v12" /></svg>
  </button>
  <GlassPopover v-if="open" ref="pop" :anchor="button" labelledby="meal-barcode" :width="380" @close="open = false">
    <div data-pop-item class="head"><h2 id="meal-barcode">{{ t.tabs.barcode }}</h2><button type="button" class="help" :title="t.lookupNote" :aria-label="t.lookupNote" :aria-expanded="helping" @click="helping = !helping"><Icon name="help" :size="16" /></button></div>
    <div data-pop-item class="row">
      <input ref="field" v-model="code" class="tabular-nums" type="text" inputmode="numeric" autocomplete="off" maxlength="24" :placeholder="t.barcodeHint" :aria-label="t.barcode" @keydown.enter="keyDone($event, lookup)">
      <ImageButton class="photo" :disabled="meal.busy !== null" :click-only="unknown" :title="t.readPhoto" :aria-label="t.readPhoto" @picked="read">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path :d="PHOTO_ICON" /></svg>
      </ImageButton>
    </div>
    <div v-if="unknown" class="choices">
      <p role="status">{{ t.nobody }}</p>
      <ImageButton class="button button-primary go" @picked="label"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path :d="PHOTO_ICON" /></svg>{{ t.shootLabel }}</ImageButton>
      <button type="button" class="pill-button quiet" @click="place(newDish('manual', { barcode: digits }))">{{ t.typeInstead }}</button>
    </div>
    <button v-else ref="go" data-pop-item type="button" class="button button-primary go" :disabled="!valid || meal.busy !== null" @click="lookup"><Icon name="search" :size="17" />{{ meal.busy === 'lookup' ? t.lookingUp : t.lookup }}</button>
    <div v-if="!unknown && (meal.error || missed || helping)" class="foot">
      <p v-if="meal.error" class="wrong" role="alert">{{ meal.error }}</p>
      <p v-else-if="missed" class="wrong" role="status">{{ t.noBarcode }}</p>
      <p v-else>{{ t.lookupNote }}</p>
      <button v-if="meal.error && valid" type="button" class="pill-button" @click="place(newDish('manual', { barcode: digits }))"><Icon name="edit" :size="15" />{{ t.typeInstead }}</button>
    </div>
  </GlassPopover>
</template>

<style scoped>
.barcode { display: grid; flex: none; place-items: center; width: 38px; height: 38px; padding: 0; border: 0; border-radius: 50%; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); cursor: pointer; }
.barcode:hover { color: var(--ink); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
svg { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
h2 { min-width: 0; margin: 0; font-size: var(--fs-lg); font-weight: 600; }
.help { display: grid; flex: none; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); cursor: pointer; }
.help:hover, .help[aria-expanded='true'] { background: color-mix(in srgb, var(--ink) 13%, transparent); }
.row { display: flex; gap: 8px; min-width: 0; }
input { flex: 1 1 0; width: 0; min-width: 0; min-height: 48px; padding: 6px 14px; border: 0; border-radius: 16px; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); font-family: var(--font-num); font-size: var(--fs-2xl); font-weight: 700; letter-spacing: .04em; }
input::placeholder { color: var(--subtle); font-family: var(--font-sans); font-size: var(--fs-sm); font-weight: 400; letter-spacing: 0; }
input:focus { outline: none; background: color-mix(in srgb, var(--ink) 12%, transparent); }
.photo { display: grid; flex: none; place-items: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 16px; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); cursor: pointer; }
.photo:hover { background: color-mix(in srgb, var(--ink) 12%, transparent); }
.go { width: 100%; min-width: 0; min-height: 48px; margin-top: 10px; border-radius: 24px; }
.choices { display: grid; justify-items: center; gap: 10px; margin-top: 16px; }
.choices p { margin: 0; font-size: var(--fs-md); font-weight: 600; text-align: center; text-wrap: balance; }
.foot { display: grid; justify-items: center; gap: 10px; margin-top: 14px; }
.foot p { margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.5; text-align: center; text-wrap: balance; }
.foot .wrong { color: var(--ink); font-size: var(--fs-sm); }
</style>

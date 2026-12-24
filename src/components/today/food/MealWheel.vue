<script setup lang="ts">
/* 记一餐的第一屏：菜沿一道浅弧排着，左右甩着换，转一圈回来。先是常用和最近吃过的，再是没记过的那几类。
 * 其中一格是空盘，点四样食材自己拼。热量和份数上下拖或点一下直接填，看着对就存；要改名字、克数、营养就「细改」。 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import NumberDial from '../../NumberDial.vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { formatNumber } from '../../../lib/format';
import { CATEGORIES, eaten, newDish, setEnergy, type Dish } from '../../../lib/food/model';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { createSpring } from '../../../lib/motion/spring';
import { paced } from '../../../lib/motion/timing';
import type { FoodCategory, FoodProfile } from '../../../types/food';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();

/** 一份大概多少千卡：只当起点，用户自己拨。 */
const TYPICAL: Record<FoodCategory, number> = { breakfast: 340, 'rice-bowl': 650, noodles: 600, dumplings: 520, soup: 120, salad: 380, protein: 450, burger: 700, pizza: 290, fruit: 160, snack: 200, dessert: 380 };
interface Slot { key: string; category: FoodCategory | null; make: () => Dish }
const slots = computed<Slot[]>(() => {
  const names = new Set<string>();
  const known = [...meal.quick.favorites, ...meal.quick.recent].filter(({ name }) => !names.has(name) && names.add(name)).map((profile: FoodProfile & { id?: number }): Slot => ({
    key: `mine-${profile.name}`, category: profile.category, make: () => { const { id: _id, ...rest } = profile; return newDish('favorite', rest); },
  }));
  const seen = new Set(known.map((slot) => slot.category));
  const rest = CATEGORIES.filter((category) => !seen.has(category) || known.length < 6).map((category): Slot => ({
    key: category, category, make: () => newDish('manual', { name: t.value.categories[category], category, nutrients: { intake_calories: { value: TYPICAL[category], source: 'user' } } }),
  }));
  return [{ key: 'plate', category: null, make: ownPlate }, ...known, ...rest];
});

/* ---------- 自己拼的那一盘 ---------- */
/** 一份的热量和碳水、蛋白质、脂肪克数。 */
const PARTS = [
  { id: 'staple', art: 'food-noodles', kcal: 230, grams: [48, 6, 1] }, { id: 'protein', art: 'food-protein', kcal: 180, grams: [0, 25, 9] },
  { id: 'greens', art: 'food-salad', kcal: 40, grams: [7, 2, 0] }, { id: 'nuts', art: 'food-snack', kcal: 170, grams: [6, 5, 15] },
] as const;
const FULL = 6;
/** 几样各站哪（盘子 330 × 216）。 */
const SPOTS: Record<number, [number, number][]> = {
  1: [[165, 108]], 2: [[108, 108], [222, 108]], 3: [[165, 66], [100, 140], [230, 140]], 4: [[104, 64], [226, 64], [104, 150], [226, 150]],
  5: [[74, 62], [165, 62], [256, 62], [118, 150], [212, 150]], 6: [[74, 62], [165, 62], [256, 62], [74, 152], [165, 152], [256, 152]],
};
const plate = ref(meal.wheel.plate);
let nextPiece = Math.max(0, ...plate.value.map((piece) => piece.uid)) + 1;
const grams = computed(() => [0, 1, 2].map((i) => plate.value.reduce((sum, piece) => sum + PARTS[piece.part]!.grams[i]!, 0)));
function ownPlate(): Dish {
  if (!plate.value.length) return newDish('manual', { name: t.value.ownPlate });
  const [carbs, protein, fat] = grams.value;
  const by = (value: number) => ({ value, source: 'user' as const });
  return newDish('manual', { name: t.value.ownPlate, nutrients: { intake_calories: by(plate.value.reduce((sum, piece) => sum + PARTS[piece.part]!.kcal, 0)), intake_carbs_g: by(carbs!), intake_protein_g: by(protein!), intake_fat_g: by(fat!) } });
}
const root = ref<HTMLElement | null>(null);
const put = async (part: number, event: MouseEvent) => {
  if (plate.value.length >= FULL) return;
  const from = (event.currentTarget as HTMLElement).querySelector('img')?.getBoundingClientRect();
  const uid = nextPiece++;
  plate.value = [...plate.value, { uid, part }];
  dish.value = reactive(ownPlate());
  await nextTick();
  const el = root.value?.querySelector<HTMLElement>(`[data-piece="${uid}"]`);
  if (!el || !from || lessMotion()) return;
  // 从下面那一格飞进盘子：替身画在外层，不会被转盘的边裁掉。
  const box = root.value!.getBoundingClientRect();
  const k = box.width / root.value!.offsetWidth || 1;
  const to = el.getBoundingClientRect();
  const fly = el.querySelector('img')!.cloneNode() as HTMLImageElement;
  const size = to.width / k;
  fly.style.cssText = `position:absolute;z-index:5;pointer-events:none;width:${size}px;height:${size}px;left:${(to.left - box.left) / k}px;top:${(to.top - box.top) / k}px`;
  root.value!.append(fly);
  el.style.opacity = '0';
  const [dx, dy] = [(from.left + from.width / 2 - to.left - to.width / 2) / k, (from.top + from.height / 2 - to.top - to.height / 2) / k];
  const land = () => { fly.remove(); el.style.opacity = ''; };
  fly.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.25 - 46}px) scale(1.08)`, offset: 0.6 },
    { transform: 'none' },
  ], { duration: paced(480), easing: 'cubic-bezier(.22, 1, .36, 1)' }).finished.then(land, land);
};
const take = (uid: number) => { plate.value = plate.value.filter((piece) => piece.uid !== uid); dish.value = reactive(ownPlate()); };

/* ---------- 转盘 ---------- */
const STEP = 200;
const car = ref<HTMLElement | null>(null);
const frame = ref(0);
const wrap = (value: number) => ((value % slots.value.length) + slots.value.length) % slots.value.length;
/** 上次停的那一道；刚存成常用的会换个位置，按名字再找一次。 */
const kept = meal.wheel.dish;
const seat = [meal.wheel.key, `mine-${kept?.profile.name}`].map((key) => slots.value.findIndex((each) => each.key === key)).find((at) => at >= 0);
const index = ref(seat ?? 1);
const spin = createSpring(index.value, () => { frame.value += 1; }, 150, 19);
const slot = computed(() => slots.value[wrap(index.value)]!);
const mine = computed(() => slot.value.key === 'plate');
const dish = ref<Dish>(reactive(kept && seat !== undefined ? kept : slot.value.make()));
let touched = seat !== undefined;
watch(frame, () => { index.value = wrap(Math.round(spin.x)); });
watch(() => slot.value.key, () => { dish.value = reactive(slot.value.make()); });
watch(slots, () => { if (!touched) { spin.set(1); index.value = 1; } dish.value = reactive(slot.value.make()); });
/** 沿一道浅弧：离中间越远越低、越小、越斜；甩得快时整排往后仰。 */
const placed = computed(() => {
  void frame.value;
  const count = slots.value.length;
  const lean = Math.min(14, Math.max(-14, spin.v * 1.6));
  return slots.value.flatMap((each, i) => {
    const d = wrap(i - spin.x + count / 2) - count / 2;
    const a = Math.abs(d);
    if (a > 2.6) return [];
    const own = each.key === 'plate';
    return [{ each, own, near: a < 0.5, style: {
      transform: `translate(${(Math.sign(d) * (a < 1 ? a * 196 : 196 + (a - 1) * 150)).toFixed(1)}px, ${(a * a * 15).toFixed(1)}px) rotate(${((own ? 0 : d * 13) - lean * (own ? 0.2 : 1)).toFixed(2)}deg) scale(${(1 - Math.min(1, a) * 0.44 - Math.max(0, a - 1) * 0.12).toFixed(3)})`,
      opacity: Math.min(1, Math.max(0, 1.15 - a * 0.42)), zIndex: 20 - Math.round(a * 4),
    } }];
  });
});
const go = (to: number, speed?: number) => { touched = true; spin.feel(150, 19); spin.go(to, speed); };
let gesture: { id: number; x: number; from: number; last: number; at: number; speed: number; moved: boolean; piece: number | null } | null = null;
const down = (event: PointerEvent) => {
  event.stopPropagation();
  if (event.button !== 0) return;
  const piece = (event.target as HTMLElement).closest<HTMLElement>('[data-piece]');
  gesture = { id: event.pointerId, x: event.clientX, from: spin.x, last: event.clientX, at: performance.now(), speed: 0, moved: false, piece: piece && mine.value ? Number(piece.dataset.piece) : null };
  spin.stop();
  car.value!.setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  if (Math.abs(event.clientX - g.x) > 4) g.moved = true;
  if (!g.moved) return;
  const now = performance.now();
  g.speed = g.speed * 0.6 - ((event.clientX - g.last) / STEP / (Math.max(8, now - g.at) / 1000)) * 0.4;
  g.last = event.clientX;
  g.at = now;
  touched = true;
  spin.feel(900, 56);
  spin.go(g.from - (event.clientX - g.x) / STEP);
};
const up = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  if (g.moved) { const speed = performance.now() - g.at > 90 ? 0 : Math.min(16, Math.max(-16, g.speed)); go(Math.round(spin.x + speed * 0.22), speed); return; }
  if (g.piece !== null && event.type === 'pointerup') take(g.piece);
  const box = car.value!.getBoundingClientRect();
  const side = event.type === 'pointerup' ? (event.clientX - box.left) / box.width - 0.5 : 0;
  go(Math.round(spin.x) + (side < -0.23 ? -1 : side > 0.23 ? 1 : 0));
};
const key = (event: KeyboardEvent) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!by || event.target !== event.currentTarget) return;
  event.preventDefault();
  go(Math.round(spin.to) + by);
};
let quiet = 0;
const onWheel = (event: WheelEvent) => {
  const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0;
  if (!by) return;
  event.preventDefault();
  window.clearTimeout(quiet);
  go(spin.to + by / 260);
  quiet = window.setTimeout(() => go(Math.round(spin.to)), 90);
};
onMounted(() => car.value?.addEventListener('wheel', onWheel, { passive: false }));
onBeforeUnmount(() => { window.clearTimeout(quiet); car.value?.removeEventListener('wheel', onWheel); spin.stop(); meal.offer(null); remember(); });
/** 存好了就从头来；拿去细改的那道已经归这一餐，不能两边改同一份。 */
const remember = () => {
  if (meal.notice === 'saved') return;
  const taken = meal.tab === 'quick' && !meal.draft.picking;
  Object.assign(meal.wheel, { key: slot.value.key, plate: plate.value, dish: taken ? null : dish.value });
};

/** 细改里换过图的，正中那道跟着换。 */
const pictureOf = (each: Slot) => (each.key === slot.value.key ? dish.value.profile.category : each.category);

/* ---------- 数 ---------- */
const energy = computed(() => Math.round(eaten(dish.value, 'intake_calories') ?? 0));
const setServings = (value: number) => { dish.value.servings = value; };
const step = (by: number) => { const now = dish.value.servings; setServings(Math.min(20, Math.max(0.25, by < 0 ? now - (now <= 1 ? 0.25 : 0.5) : now + (now < 1 ? 0.25 : 0.5)))); };
/** 图跟着份数大一点小一点。 */
const grow = computed(() => Math.min(1.1, Math.max(0.76, 0.74 + 0.26 * dish.value.servings)));
/* 面板底下的合计和保存键用的就是正中这一道；空盘子还没东西可存。 */
watch(() => [dish.value, mine.value && !plate.value.length] as const, ([next, bare]) => meal.offer(bare ? null : next), { immediate: true });
</script>

<template>
  <div ref="root" class="meal-wheel">
    <div ref="car" class="car" role="group" tabindex="0" :aria-label="t.pickDish" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key">
      <div v-for="{ each, own, near, style } in placed" :key="each.key" :class="['spot', { near }]" :style="style">
        <div v-if="own" class="plate">
          <span v-if="!plate.length">{{ t.plateEmpty }}</span>
          <TransitionGroup name="piece">
            <button v-for="(piece, i) in plate" :key="piece.uid" type="button" :data-piece="piece.uid" :aria-label="t.removeDish(t.parts[PARTS[piece.part]!.id])" :tabindex="near ? 0 : -1"
              :style="{ left: `${SPOTS[plate.length]![i]![0]}px`, top: `${SPOTS[plate.length]![i]![1]}px` }" @click="$event.detail === 0 && take(piece.uid)"><ObjectArt :name="PARTS[piece.part]!.art" :size="92" flat /></button>
          </TransitionGroup>
        </div>
        <ObjectArt v-else-if="pictureOf(each)" class="food" :name="`food-${pictureOf(each)}`" :size="220" :style="{ scale: near ? grow : 1 }" />
        <i v-else class="bare" />
      </div>
    </div>

    <div class="who" aria-live="polite">
      <Transition name="who" mode="out-in"><h3 :key="slot.key">{{ dish.profile.name || t.unnamed }}</h3></Transition>
      <button type="button" class="pill-button quiet" @click="meal.addDish(dish)"><Icon name="edit" :size="14" />{{ t.adjust }}</button>
    </div>
    <div class="numbers">
      <p class="kcal"><NumberDial :model-value="energy" :min="0" :max="5000" :step="10" :label="t.nutrients.intake_calories" :text="formatNumber(energy)" @update:model-value="setEnergy(dish, $event)" /><small>kcal</small></p>
      <div v-if="!mine" class="stepper" role="group" :aria-label="t.servings">
        <button type="button" :aria-label="t.fewer" :disabled="dish.servings <= 0.25" @click="step(-1)"><span aria-hidden="true">−</span></button>
        <NumberDial :model-value="dish.servings" :min="0.25" :max="20" :step="0.25" :digits="2" :label="t.servings" :text="t.servingCount(formatNumber(dish.servings, { maximumFractionDigits: 2 }))" @update:model-value="setServings" />
        <button type="button" :aria-label="t.more" :disabled="dish.servings >= 20" @click="step(1)"><span aria-hidden="true">+</span></button>
      </div>
      <dl v-else class="grams"><div v-for="(key, i) in (['intake_carbs_g', 'intake_protein_g', 'intake_fat_g'] as const)" :key="key"><dt>{{ t.nutrients[key] }}</dt><dd>{{ grams[i] }} g</dd></div></dl>
    </div>
    <div :class="['fold', { on: mine }]" :inert="!mine || undefined"><div><div class="parts">
      <button v-for="(part, i) in PARTS" :key="part.id" type="button" :disabled="plate.length >= FULL" @click="put(i, $event)"><ObjectArt :name="part.art" :size="54" flat /><b>{{ t.parts[part.id] }}</b><small>{{ t.partSize[part.id] }}</small></button>
    </div></div></div>
  </div>
</template>

<style scoped>
.meal-wheel { position: relative; display: grid; align-content: start; gap: 12px; min-width: 0; user-select: none; }
.car { position: relative; height: 262px; margin: 0 -22px; overflow: hidden; border-radius: 28px; outline: none; cursor: grab; touch-action: pan-y; -webkit-mask: linear-gradient(90deg, transparent, #000 17%, #000 83%, transparent); mask: linear-gradient(90deg, transparent, #000 17%, #000 83%, transparent); }
.car:active { cursor: grabbing; }
.spot { position: absolute; top: 6px; left: 50%; display: grid; width: 230px; height: 230px; margin-left: -115px; place-items: center; will-change: transform; pointer-events: none; }
.spot.near { pointer-events: auto; }
.food { transition: scale 500ms cubic-bezier(.3, 1.5, .5, 1); }
.bare { width: 170px; height: 170px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 6%, transparent); box-shadow: inset 0 0 0 14px color-mix(in srgb, var(--ink) 4%, transparent); }
.plate { position: relative; width: 330px; height: 216px; margin: 0 -50px; border-radius: 34px; background: color-mix(in srgb, var(--ink) 5%, var(--mat-card-solid)); box-shadow: inset 0 0 0 8px color-mix(in srgb, var(--ink) 11%, var(--mat-card-solid)), 0 8px 22px rgb(0 0 0 / .16); }
.plate > span { position: absolute; inset: 0; display: grid; place-items: center; padding: 0 40px; color: var(--muted); font-size: var(--fs-md); text-align: center; }
.plate button { position: absolute; width: 92px; height: 92px; margin: -46px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; transition: left 400ms cubic-bezier(.22, 1, .36, 1), top 400ms cubic-bezier(.22, 1, .36, 1), scale 240ms ease, opacity 200ms ease; }
.plate button:hover { scale: .94; }
.piece-leave-to { opacity: 0; scale: .6 !important; }
.who { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2px 10px; min-height: 40px; }
.car:focus-visible + .who h3 { outline: 2px solid var(--focus); outline-offset: 4px; }
h3 { margin: 0; border-radius: 8px; font-size: 22px; font-weight: 700; line-height: 1.3; text-align: center; overflow-wrap: anywhere; }
.who-enter-active { transition: opacity 180ms ease; }
.who-leave-active { transition: opacity 80ms ease; }
.who-enter-from, .who-leave-to { opacity: 0; }
.numbers { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 20px; min-height: 58px; }
.kcal { display: flex; align-items: baseline; gap: 10px; margin: 0; font-size: 44px; font-weight: 700; line-height: 1.2; }
.kcal small { color: var(--muted); font-size: 18px; font-weight: 600; }
.stepper { display: flex; align-items: center; gap: 12px; padding: 4px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 6%, transparent); font-weight: 700; }
.stepper button { display: grid; width: 38px; height: 38px; padding: 0; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--ink); font: 500 22px / 1 var(--font-sans); cursor: pointer; transition: background 200ms ease; }
.stepper button:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.stepper button:disabled { opacity: .3; cursor: default; }
.grams { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 0; font-variant-numeric: tabular-nums; }
.grams dt { color: var(--muted); font-size: var(--fs-xs); }
.grams dd { margin: 0; font-weight: 700; }
.fold { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 520ms cubic-bezier(.4, .6, .2, 1), opacity 260ms ease; }
.fold.on { grid-template-rows: 1fr; opacity: 1; }
.fold > div { min-height: 0; overflow: hidden; }
.parts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding-top: 2px; }
.parts button { display: grid; justify-items: center; align-content: start; gap: 2px; min-width: 0; padding: 8px 4px 10px; border: 0; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: center; cursor: pointer; transition: background 220ms ease, scale 220ms ease, opacity 220ms ease; }
.parts button:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.parts button:active:not(:disabled) { scale: .95; }
.parts button:disabled { opacity: .4; cursor: default; }
.parts b { font-weight: 600; overflow-wrap: anywhere; }
.parts small { color: var(--muted); font-size: var(--fs-xs); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .food, .plate button, .fold, .who-enter-active, .who-leave-active { transition: none; } }
</style>

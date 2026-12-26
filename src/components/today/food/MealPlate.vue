<script setup lang="ts">
/* 记一餐的第一屏。最上面是吃惯的，点一下就记好；中间是盘子和它的热量；下面一格一样食物，点一下放一份，再点再加一份，
 * 点盘子里的拿走一份。要改名字、克数、营养就「细改」。 */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import NumberDial from '../../NumberDial.vue';
import RollDigits from '../../RollDigits.vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { intlLocale } from '../../../i18n';
import { textFit } from '../../../lib/cards/faceValue';
import { formatNumber } from '../../../lib/format';
import { eaten, newDish, setEnergy, type Dish } from '../../../lib/food/model';
import { PLATE_FOODS, canPut, changePlate, leadPiece, plateFood, seatNear, type Piece, type PlateFoodId, type Spot } from '../../../lib/food/plate';
import { metricColor } from '../../../lib/metricTone';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { paced } from '../../../lib/motion/timing';
import { wheelPan } from '../../../lib/wheelPan';
import type { FoodProfile } from '../../../types/food';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

defineEmits<{ edit: [dish: Dish] }>();
const meal = useMeal();
const t = useMealText();
const vWheelPan = wheelPan;

/* ---------- 吃惯的 ---------- */
const usuals = computed<FoodProfile[]>(() => {
  const names = new Set<string>();
  return [...meal.quick.favorites, ...meal.quick.recent].filter(({ name }) => !names.has(name) && names.add(name)).slice(0, 12);
});
const energyOf = (profile: FoodProfile) => profile.nutrients.intake_calories?.value ?? null;

/* ---------- 盘子 ---------- */
const nameOf = (id: PlateFoodId): string => (id in t.value.foods ? t.value.foods[id as keyof typeof t.value.foods] : t.value.categories[id as keyof typeof t.value.categories]);
const titleOf = (list: readonly Piece[]) => list.map(({ id, count }) => (count > 1 ? `${nameOf(id)} ×${formatNumber(count)}` : nameOf(id))).join(/^(zh|ja)/.test(intlLocale()) ? '、' : ', ');
const pieces = ref<Piece[]>(meal.plate.pieces);
const own = (made: Dish): Dish => { meal.plate.key = made.key; return reactive(made); };
const rebuilt = (): Dish => {
  const made = newDish('manual');
  let list: Piece[] = [];
  for (const { id, count } of pieces.value) for (let i = 0; i < count; i += 1) list = changePlate(made, list, id, 1);
  if (list.length) Object.assign(made.profile, { name: titleOf(list), category: plateFood(leadPiece(list)!.id).category });
  return made;
};
const dish = ref<Dish>(own(meal.plate.dish ?? rebuilt()));
const change = (id: PlateFoodId, by: 1 | -1) => {
  const before = pieces.value;
  const { profile } = dish.value;
  // 名字和图没被改过才跟着盘子走。
  const plainName = profile.name === titleOf(before);
  const plainPicture = profile.category === (before.length ? plateFood(leadPiece(before)!.id).category : null);
  pieces.value = changePlate(dish.value, before, id, by);
  if (!pieces.value.length) { dish.value = own(newDish('manual')); return; }
  if (plainName) profile.name = titleOf(pieces.value);
  if (plainPicture) profile.category = plateFood(leadPiece(pieces.value)!.id).category;
};
/** 名字里最长的那个词有多宽（em）：一排九格放不下就改成六格，再不行缩一点字，词不从中间断开。 */
const longest = computed(() => Math.max(...PLATE_FOODS.flatMap(({ id }) => nameOf(id).split(/\s+/).map((word) => textFit(word) * 1.12))));
const countOf = (id: PlateFoodId) => pieces.value.find((piece) => piece.id === id)?.count ?? 0;

/** 几样各站哪、多大：横竖都是盘子的百分之几。 */
const SPOTS: readonly (readonly [size: number, ...spots: (readonly [number, number])[]])[] = [
  [0], [124, [50, 50]], [108, [29, 50], [71, 50]], [89, [50, 31], [25, 66], [75, 66]], [80, [30, 30], [70, 30], [30, 70], [70, 70]],
  [71, [21, 31], [50, 31], [79, 31], [35, 70], [65, 70]], [71, [21, 31], [50, 31], [79, 31], [21, 70], [50, 70], [79, 70]],
  [61, [16, 32], [39, 32], [62, 32], [85, 32], [27, 70], [50, 70], [73, 70]], [61, [16, 32], [39, 32], [62, 32], [85, 32], [16, 70], [39, 70], [62, 70], [85, 70]],
];
/** 每一样此刻坐在哪：样数一变就各去最近的空位。 */
const at = computed((before?: Map<string, Spot>) => {
  const [, ...spots] = SPOTS[pieces.value.length]!;
  const was = before ?? meal.plate.at;
  const seats = seatNear(pieces.value.map(({ id }) => was.get(id) ?? null), spots);
  return new Map<string, Spot>(pieces.value.map(({ id }, index) => [id, spots[seats[index]!]!]));
});
const spotOf = (id: PlateFoodId) => { const [x, y] = at.value.get(id)!; return { left: `${x}%`, top: `${y}%`, '--size': `${SPOTS[pieces.value.length]![0]}px` }; };

const root = ref<HTMLElement | null>(null);
/* 食物在格子和盘子之间走：动的就是盘子里那张图自己（再加一份时是叠在它上面的一张），起点按格子的位置补一段偏移。
   盘子重新排位时整块跟着挪，所以连着点再快，每一样也都落在自己此刻的位置上，不会停在旧地方叠成一堆。 */
const FLY_MS = paced(760);
const GLIDE = 'cubic-bezier(.45, .05, .2, 1)';
const FLOAT = 'cubic-bezier(.2, .7, .2, 1)';
/** 同一样最多几张在路上：再快就只滚数字。 */
const IN_AIR = 3;
const cellOf = (id: PlateFoodId) => root.value?.querySelector<HTMLElement>(`[data-food="${id}"] img`)?.getBoundingClientRect() ?? null;
const between = (el: HTMLElement, id: PlateFoodId) => {
  const cell = cellOf(id);
  const box = root.value?.getBoundingClientRect();
  if (!cell?.width || !box || lessMotion()) return null;
  const k = box.width / root.value!.offsetWidth || 1;
  const plate = el.closest<HTMLElement>('.plate')!.getBoundingClientRect();
  const x = plate.left + plate.width * parseFloat(el.style.left) / 100, y = plate.top + plate.height * parseFloat(el.style.top) / 100;
  return { dx: (cell.left + cell.width / 2 - x) / k, dy: (cell.top + cell.height / 2 - y) / k, scale: cell.width / k / parseFloat(el.style.getPropertyValue('--size')) };
};
/** 横着匀速滑、竖着先快后慢，合起来是一道弧。 */
const fly = (picture: HTMLElement, way: NonNullable<ReturnType<typeof between>>, back = false) => {
  const far = [{ translate: `${way.dx}px 0` }, { translate: '0 0' }], arc = [{ transform: `translateY(${way.dy}px) scale(${way.scale})` }, { transform: 'none' }];
  if (back) { far.reverse(); arc.reverse(); }
  const timing = { duration: FLY_MS, fill: 'backwards' as const };
  picture.animate(far, { ...timing, easing: GLIDE });
  return picture.animate(arc, { ...timing, easing: back ? GLIDE : FLOAT }).finished;
};
const spare = (el: HTMLElement) => {
  const picture = el.querySelector('img');
  if (!picture || el.querySelectorAll('.in-air').length >= IN_AIR) return null;
  const copy = picture.cloneNode() as HTMLImageElement;
  copy.className = 'in-air';
  copy.setAttribute('aria-hidden', 'true');
  el.append(copy);
  return copy;
};
const pieceOf = (id: PlateFoodId) => root.value?.querySelector<HTMLElement>(`[data-piece="${id}"]:not(.leaving)`) ?? null;
const put = async (id: PlateFoodId) => {
  if (!canPut(pieces.value, id)) return;
  const fresh = !countOf(id);
  change(id, 1);
  await nextTick();
  const el = pieceOf(id);
  const way = el && between(el, id);
  if (!el || !way) return;
  const picture = fresh ? el.querySelector('img') : spare(el);
  if (!picture) return;
  await fly(picture, way).catch(() => undefined);
  if (fresh) return;
  picture.remove();
  el.querySelector('img')?.animate([{ scale: 1 }, { scale: 1.06, offset: 0.4 }, { scale: 1 }], { duration: paced(420), easing: 'ease-in-out' });
};
/** 拿走一份：它自己落回下面那一格。 */
const take = (id: PlateFoodId, event: MouseEvent) => {
  const el = event.currentTarget as HTMLElement;
  const way = countOf(id) > 1 ? between(el, id) : null;
  const copy = way && spare(el);
  change(id, -1);
  if (!copy) return;
  copy.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: FLY_MS, fill: 'forwards' });
  void fly(copy, way, true).catch(() => undefined).then(() => copy.remove());
};
const leave = (node: Element, done: () => void) => {
  const el = node as HTMLElement;
  const way = between(el, el.dataset.piece as PlateFoodId);
  el.classList.add('leaving');
  if (!way) { done(); return; }
  el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: FLY_MS, fill: 'forwards' });
  void fly(el.querySelector('img')!, way, true).catch(() => undefined).then(done);
};

/* ---------- 数 ---------- */
const energy = computed(() => Math.round(eaten(dish.value, 'intake_calories') ?? 0));
const grams = computed(() => (['intake_carbs_g', 'intake_protein_g', 'intake_fat_g'] as const).map((key) => ({ key, value: eaten(dish.value, key), color: metricColor(key) })));
/* 面板底下的合计和保存键用的就是盘子里这一份；空盘子还没东西可存。 */
watch(() => [dish.value, pieces.value.length] as const, ([next, count]) => meal.offer(count ? next : null), { immediate: true });
/** 拿去细改的那份已经归这一餐，不能两边改同一份；存好了的盘子已经清掉。 */
const remember = () => {
  if (meal.plate.key !== dish.value.key) return;
  const taken = meal.tab === 'quick' && !meal.draft.picking;
  Object.assign(meal.plate, { pieces: pieces.value, at: at.value, dish: taken || !pieces.value.length ? null : dish.value });
};
onBeforeUnmount(() => { meal.offer(null); remember(); });
</script>

<template>
  <div ref="root" class="meal-plate">
    <ul v-if="usuals.length" v-wheel-pan class="usuals" :aria-label="t.usual">
      <li v-for="one in usuals" :key="one.name"><button type="button" :disabled="meal.busy !== null" @click="meal.logUsual(one)">
        <ObjectArt v-if="one.category" :name="`food-${one.category}`" :size="44" flat /><i v-else class="bare" aria-hidden="true" />
        <span><b>{{ one.name }}</b><small v-if="energyOf(one) !== null">{{ formatNumber(Math.round(energyOf(one)!)) }} kcal</small></span>
      </button></li>
    </ul>

    <div class="middle">
      <div class="plate">
        <TransitionGroup :css="false" @leave="leave">
          <button v-for="{ id, count } in pieces" :key="id" type="button" class="piece" :data-piece="id" :style="spotOf(id)" :aria-label="t.removeDish(nameOf(id))" @click="take(id, $event)">
            <ObjectArt :name="`food-${plateFood(id).category}`" :size="124" flat /><Transition name="times"><b v-if="count > 1">×{{ formatNumber(count) }}</b></Transition>
          </button>
        </TransitionGroup>
      </div>
      <div class="numbers">
        <p class="kcal"><NumberDial :model-value="energy" :min="0" :max="5000" :step="10" :disabled="!pieces.length" :label="t.nutrients.intake_calories" :text="formatNumber(energy)" @update:model-value="setEnergy(dish, $event)" /><small>kcal</small></p>
        <!-- 三样营养就是细改的入口：点它，它自己长成那一页。 -->
        <button type="button" class="macros" data-door="edit" :disabled="!pieces.length" :aria-label="t.adjust" @click="$emit('edit', dish)">
          <span class="mix" aria-hidden="true"><i v-for="{ key, value, color } in grams" :key="key" :style="{ flexGrow: value ?? 0, background: color }" /></span>
          <span v-for="{ key, value } in grams" :key="key" class="macro"><span>{{ t.nutrients[key] }}</span><b><RollDigits :value="value === null ? '–' : formatNumber(Math.round(value))" /> g</b></span>
          <Icon name="chevron-right" :size="16" />
        </button>
      </div>
    </div>

    <div :class="['foods', { roomy: longest > 4.5 }]" :style="{ '--fit': longest }">
      <button v-for="food in PLATE_FOODS" :key="food.id" type="button" :class="{ on: countOf(food.id) }" :disabled="!canPut(pieces, food.id)" :data-food="food.id" @click="put(food.id)"><ObjectArt :name="`food-${food.category}`" :size="52" flat /><span>{{ nameOf(food.id) }}</span></button>
    </div>
  </div>
</template>

<style scoped>
.meal-plate { position: relative; display: grid; align-content: start; gap: 16px; min-width: 0; user-select: none; }
button { border: 0; color: var(--ink); font: inherit; cursor: pointer; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.usuals { display: flex; gap: 8px; margin: 0 -22px; padding: 2px 22px; overflow: auto hidden; scrollbar-width: none; list-style: none; -webkit-mask: linear-gradient(90deg, transparent, #000 22px, #000 calc(100% - 40px), transparent); mask: linear-gradient(90deg, transparent, #000 22px, #000 calc(100% - 40px), transparent); }
.usuals li { flex: none; }
.usuals button { display: flex; align-items: center; gap: 8px; height: 60px; padding: 0 16px 0 9px; border-radius: 30px; background: color-mix(in srgb, var(--ink) 6%, transparent); text-align: start; transition: background 200ms ease, scale 200ms ease; }
.usuals button:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); }
.usuals button:active { scale: .96; }
.usuals span { display: grid; line-height: 1.3; }
.usuals b { max-width: 150px; overflow: hidden; font-size: var(--fs-sm); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
small { color: var(--muted); font-size: var(--fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
.bare { width: 44px; height: 44px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 7%, transparent); box-shadow: inset 0 0 0 5px color-mix(in srgb, var(--ink) 5%, transparent); }

.middle { display: grid; grid-template-columns: minmax(0, 1fr) 186px; gap: 18px; align-items: center; }
.plate { position: relative; z-index: 1; height: 180px; border-radius: 34px; background: color-mix(in srgb, var(--ink) 5%, var(--mat-card-solid)); box-shadow: inset 0 0 0 8px color-mix(in srgb, var(--ink) 11%, var(--mat-card-solid)), 0 8px 22px rgb(0 0 0 / .16); }
.piece { position: absolute; width: var(--size); height: var(--size); padding: 0; border-radius: 50%; background: none; translate: -50% -50%; --glide: 640ms cubic-bezier(.45, .05, .2, 1); transition: left var(--glide), top var(--glide), width var(--glide), height var(--glide), scale 240ms ease; }
.piece :deep(img) { width: 100%; height: 100%; }
.piece :deep(.in-air) { position: absolute; inset: 0; object-fit: contain; }
.piece:hover { scale: .95; }
.piece b { position: absolute; right: -2px; bottom: 2px; min-width: 30px; padding: 3px 7px; border-radius: 99px; background: var(--accent); color: var(--accent-ink); font-size: var(--fs-sm); font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.piece.leaving { pointer-events: none; }
.piece.leaving b { opacity: 0; transition: opacity 160ms ease; }
.times-enter-active, .times-leave-active { transition: opacity 180ms ease, scale 260ms cubic-bezier(.3, 1.5, .5, 1); }
.times-enter-from, .times-leave-to { opacity: 0; scale: .5; }

.numbers { display: grid; gap: 10px; min-width: 0; }
.kcal { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: 42px; font-weight: 700; line-height: 1.15; white-space: nowrap; }
.kcal small { font-size: 18px; }
.macros { position: relative; display: grid; gap: 4px; min-width: 0; padding: 12px 34px 12px 14px; border-radius: 20px; background: color-mix(in srgb, var(--ink) 6%, transparent); font-size: var(--fs-sm); text-align: start; transition: background 200ms ease, scale 200ms ease, opacity 200ms ease; }
.macros:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 10%, transparent); }
.macros:active:not(:disabled) { scale: .97; }
.macros:disabled { opacity: .5; cursor: default; }
.macros > :deep(svg) { position: absolute; top: 50%; right: 12px; margin-top: -8px; color: var(--muted); }
.mix { display: flex; gap: 3px; height: 6px; margin-bottom: 4px; }
.mix i { flex: 0 1 6px; min-width: 0; border-radius: 99px; transition: flex-grow 640ms cubic-bezier(.45, .05, .2, 1); }
.macros:disabled .mix i { flex-grow: 1 !important; opacity: .35; }
.macro { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.macro > span { min-width: 0; color: var(--muted); }
.macro b { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }

.foods { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 4px; }
.foods.roomy { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.foods button { container-type: inline-size; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; justify-items: center; gap: 3px; min-width: 0; padding: 8px 0; border-radius: 16px; background: none; font-size: var(--fs-xs); font-weight: 600; line-height: 1.2; text-align: center; transition: background 200ms ease, scale 200ms ease, opacity 200ms ease; }
.foods button:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 7%, transparent); }
.foods button.on, .foods button.on:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 17%, transparent); }
.foods button:active:not(:disabled) { scale: .93; }
.foods button:disabled { opacity: .35; cursor: default; }
.foods span { max-width: 100%; font-size: min(var(--fs-xs), calc(90cqw / var(--fit))); }
@media (max-width: 640px) { .middle { grid-template-columns: minmax(0, 1fr); gap: 14px; } .numbers { grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 6px 24px; } .foods { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .piece, .times-enter-active, .times-leave-active, .usuals button, .foods button { transition: none; } }
</style>

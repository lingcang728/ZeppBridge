/**
 * 「记一餐」的状态：三个入口各有一份草稿，换来换去不丢；存库、撤销、当天合计都在这里。
 *
 * 数怎么算在 lib/food/model.ts，这里只管什么时候读、什么时候写。
 */
import { computed, inject, onBeforeUnmount, provide, reactive, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue';
import { readLastProvider, storeLastProvider } from '../../../composables/useAiTaskHandoff';
import { tauriApi as backend, toUserMessage } from '../../../composables/useTauriApi';
import { useSyncController } from '../../../composables/useSyncController';
import { AI_PROVIDER_BY_ID, AI_PROVIDERS, type AiProvider, type AiProviderId } from '../../../lib/aiProviders';
import { localDateString } from '../../../lib/format';
import { mealPrompt } from '../../../lib/food/aiPrompt';
import { mergeReview, parseAiResult } from '../../../lib/food/aiResult';
import { clockOf, dishReady, eatenAt, fromEntry, mealAt, newDish, toEntry, totalOf, type Dish } from '../../../lib/food/model';
import type { Piece, Spot } from '../../../lib/food/plate';
import { openImage, packPhoto, photoUrl, type CropBox } from '../../../lib/food/photo';
import type { FoodDay, FoodDayItem, FoodFavorite, FoodLocalEntry, FoodPhotoInput, FoodProfile, FoodQuickList, MealType } from '../../../types/food';

export type MealTab = 'quick' | 'manual' | 'ai';
export type MealNotice = 'copied' | 'copiedNoImage' | 'badReply' | 'checkResult' | 'reviewed' | 'undone' | 'saved' | 'fillOnce';
/** 补记以前某一天时，每一餐先给一个常见的钟点。 */
const USUAL: Record<MealType, string> = { breakfast: '08:00', lunch: '12:30', dinner: '18:30', snack: '15:30' };

interface MealPhoto { input: FoodPhotoInput; url: string }
interface Draft { dishes: Dish[]; active: number; picking: boolean }

const createMeal = (date: Ref<string>, onSaved: () => void) => {
  const { markDataChanged } = useSyncController();
  const now = new Date();
  const isToday = computed(() => date.value === localDateString(new Date()));

  const tab = ref<MealTab>('quick');
  const view = ref<'entry' | 'day'>('entry');
  const drafts = reactive<Record<MealTab, Draft>>({
    quick: { dishes: [], active: 0, picking: true },
    manual: { dishes: [newDish('manual')], active: 0, picking: false },
    ai: { dishes: [], active: 0, picking: true },
  });
  const time = ref(isToday.value ? clockOf(now) : USUAL.lunch);
  const meal = ref<MealType>(mealAt(time.value));
  let timeTouched = false;

  const photo = shallowRef<MealPhoto | null>(null);
  /** 问题已经复制出去，等着把 AI 的回答粘回来。 */
  const handed = ref(false);
  /** 从别处带过来的一张图：交给 AI 那页一打开就裁它。 */
  const incoming = shallowRef<File | null>(null);
  /** 没查到的那个条码：AI 认完营养表，和结果记在一起，下回一扫就有。 */
  const wanted = ref<string | null>(null);
  /** 交给哪个 AI：默认上次用的那个，和「交给 AI」页记的是同一个。 */
  const assistant = shallowRef<AiProvider>(readLastProvider() ?? AI_PROVIDERS[0]!);
  const pickAssistant = (id: AiProviderId) => { assistant.value = AI_PROVIDER_BY_ID[id]; storeLastProvider(assistant.value); };
  const editing = ref<{ entry: FoodLocalEntry; dish: Dish; thumb: string | null } | null>(null);
  const day = ref<FoodDay | null>(null);
  const quick = ref<FoodQuickList>({ favorites: [], recent: [] });
  const lastBatch = ref<number | null>(null);
  const busy = ref<'save' | 'lookup' | 'copy' | 'photo' | null>(null);
  const notice = ref<MealNotice | null>(null);
  /** 出错时给人看的那句话，已经按错误码换成界面语言。 */
  const error = ref<string | null>(null);
  let alive = true;

  const draft = computed(() => drafts[tab.value]);
  const dishes = computed(() => (editing.value ? [editing.value.dish] : draft.value.dishes));
  const dish = computed<Dish | null>(() => (editing.value ? editing.value.dish : draft.value.dishes[draft.value.active] ?? null));
  /** 还在挑（列表、条码输入、交接步骤），还是已经有菜可以核对。 */
  const picking = computed(() => !editing.value && (draft.value.picking || !dish.value));
  const filled = computed(() => dishes.value.filter((item) => dishReady(item) || Object.keys(item.profile.nutrients).length > 0));
  /** 盘子里现在这一份：还没放进这一餐，但合计和保存已经按它算。 */
  const offered = shallowRef<Dish | null>(null);
  const offer = (item: Dish | null) => { offered.value = item; };
  /** 盘子里放了什么、合成的那道菜：去别的入口或细改转一圈回来还在。 */
  const plate = { pieces: [] as Piece[], dish: null as Dish | null, key: 0, at: new Map<string, Spot>() };
  const clearPlate = () => { Object.assign(plate, { pieces: [], dish: null, key: 0, at: new Map() }); };
  /** 细改完退回盘子：改过的名字和数都留着。 */
  const backToPlate = () => { clear(); if (dish.value?.key === plate.key) plate.dish = dish.value; reset('quick'); };
  const onPlate = computed(() => picking.value && tab.value === 'quick');
  /** 这一餐已经放进几道，盘子里的是再加的一道。 */
  const adding = computed(() => onPlate.value && draft.value.dishes.length > 0);
  const canSave = computed(() => !busy.value && (onPlate.value ? offered.value !== null && dishReady(offered.value) : !picking.value && filled.value.length > 0 && filled.value.every(dishReady)));

  /** 当天热量：存之前 → 存之后。改一条旧的时先把它原来那份扣掉。 */
  const intake = computed(() => {
    const before = day.value?.totals.intake_calories ?? null;
    if (picking.value && !(onPlate.value && offered.value)) return { before, after: null };
    const added = totalOf(onPlate.value ? [...filled.value, offered.value!] : filled.value, 'intake_calories');
    const replaced = editing.value && editing.value.entry.date === date.value ? totalOf([fromEntry(editing.value.entry)], 'intake_calories') ?? 0 : 0;
    return { before, after: added === null && !replaced ? null : Math.max(0, (before ?? 0) - replaced + (added ?? 0)) };
  });

  const clear = () => { notice.value = null; error.value = null; };
  const attempt = async <T>(kind: NonNullable<typeof busy.value>, work: () => Promise<T>): Promise<T | undefined> => {
    if (busy.value) return undefined;
    busy.value = kind;
    clear();
    try {
      return await work();
    } catch (reason) {
      if (alive) error.value = toUserMessage(reason);
      return undefined;
    } finally {
      busy.value = null;
    }
  };

  let reading = 0;
  const loadDay = async () => {
    const mine = ++reading;
    try {
      const found = await backend.foodDay(date.value);
      if (alive && mine === reading) day.value = found;
    } catch (reason) {
      if (alive && mine === reading) { day.value = null; error.value = toUserMessage(reason); }
    }
  };
  const loadQuick = async () => {
    try { quick.value = await backend.foodQuickList(); } catch (reason) { error.value = toUserMessage(reason); }
  };
  watch(date, () => { day.value = null; if (!timeTouched && !isToday.value) time.value = USUAL[meal.value]; void loadDay(); }, { immediate: true });
  void loadQuick();

  const setMeal = (next: MealType) => {
    meal.value = next;
    if (!timeTouched && !isToday.value) time.value = USUAL[next];
  };
  const setTime = (next: string) => { timeTouched = true; time.value = next; };

  const setTab = (next: MealTab) => { tab.value = next; clear(); };
  const addDish = (item: Dish) => {
    draft.value.dishes.push(item);
    draft.value.active = draft.value.dishes.length - 1;
    draft.value.picking = false;
  };
  const pickProfile = (profile: FoodProfile | FoodFavorite) => {
    clear();
    const { id: _id, ...rest } = profile as FoodFavorite;
    addDish(newDish('favorite', rest));
  };
  const addAnother = () => {
    clear();
    if (tab.value === 'manual') addDish(newDish('manual'));
    else { clearPlate(); draft.value.picking = true; }
  };
  const removeDish = (index: number) => {
    draft.value.dishes.splice(index, 1);
    if (!draft.value.dishes.length) { reset(tab.value); return; }
    draft.value.active = Math.min(draft.value.active, draft.value.dishes.length - 1);
  };
  const dropPhoto = () => {
    if (photo.value) URL.revokeObjectURL(photo.value.url);
    photo.value = null;
  };
  const reset = (which: MealTab) => {
    drafts[which] = { dishes: which === 'manual' ? [newDish('manual')] : [], active: 0, picking: which !== 'manual' };
    if (which === 'ai') { handed.value = false; wanted.value = null; dropPhoto(); }
  };

  const isFavorite = (item: Dish): FoodFavorite | undefined => quick.value.favorites.find((saved) => saved.name === item.profile.name.trim());
  const toggleFavorite = async (item: Dish) => {
    clear();
    try {
      const saved = isFavorite(item);
      if (saved) await backend.foodFavoriteDelete(saved.id);
      else await backend.foodFavoriteSave({ ...item.profile, name: item.profile.name.trim() });
      await loadQuick();
    } catch (reason) { error.value = toUserMessage(reason); }
  };

  /** 把一张图交给 AI；`barcode` 是要一起记住的条码。 */
  const askAi = (file: File, barcode: string | null = null) => {
    setTab('ai');
    draft.value.picking = true;
    handed.value = false;
    wanted.value = barcode;
    incoming.value = file;
  };

  /** 先看自己记过没有，没记过才联网；网上也没有就回 `null`。 */
  const lookup = (barcode: string) => attempt('lookup', async (): Promise<Dish | null> => {
    const known = await backend.foodKnownBarcode(barcode);
    if (known) return newDish('barcode', known);
    try {
      return await fromProduct(barcode);
    } catch (reason) {
      if ((reason as { code?: string })?.code !== 'err.food.product_missing') throw reason;
      return null;
    }
  });
  const fromProduct = async (barcode: string): Promise<Dish> => {
    const product = await backend.foodBarcodeLookup(barcode);
    const amount = product.servingAmount ?? product.packageAmount ?? 100;
    const made = newDish('barcode', {
      name: product.name ?? '',
      spec: [product.brand, product.quantity].filter(Boolean).join(' · ') || null,
      category: product.unit === 'ml' ? 'drink' : 'snack',
      portionAmount: amount,
      portionUnit: product.unit,
      nutrients: Object.fromEntries(Object.entries(product.per100).map(([key, value]) => [key, { value: Math.round(value * amount * 100) / 10_000, source: 'database' as const }])),
      barcode: product.barcode,
    });
    packs.set(made.key, { serving: product.servingAmount, pack: product.packageAmount });
    return made;
  };
  /** 条码查到的放上来核对；空白的那张说一声为什么。 */
  const placeLooked = (found: Dish) => { clear(); addDish(found); if (!found.profile.name) notice.value = 'fillOnce'; };
  /** 条码商品的一份 / 整包各是多少，换份量时给两个现成的。 */
  const packs = reactive(new Map<number, { serving: number | null; pack: number | null }>());

  const setPhoto = (image: ImageBitmap, box: CropBox) => attempt('photo', async () => {
    const packed = await packPhoto(image, box);
    if (!alive) return;
    dropPhoto();
    photo.value = { input: packed.input, url: URL.createObjectURL(packed.preview) };
  });
  const readImage = (file: Blob) => attempt('photo', () => openImage(file));

  /** 刚复制出去的那段问题：里面带着回答格式的例子，不能当成回答认回来。 */
  let asked = '';
  const copyForAi = (open = false) => attempt('copy', async () => {
    const prompt = mealPrompt(editing.value?.dish);
    await putOnClipboard(prompt);
    asked = prompt;
    if (!editing.value) handed.value = true;
    if (open) await backend.openExternalUrl(assistant.value.url);
  });
  const putOnClipboard = async (prompt: string) => {
    const image = editing.value
      ? (editing.value.entry.photoId ? { photoId: editing.value.entry.photoId } : null)
      : (photo.value ? { review: photo.value.input.review } : null);
    if (image) {
      try {
        await backend.foodHandoffCopy(prompt, image);
        notice.value = 'copied';
        return;
      } catch (reason) {
        if ((reason as { code?: string })?.code !== 'err.ai_handoff.unsupported') throw reason;
      }
    }
    await navigator.clipboard.writeText(prompt);
    notice.value = image ? 'copiedNoImage' : 'copied';
  };

  const receive = (reply: string): boolean => {
    clear();
    const found = reply.trim() === asked.trim() ? [] : parseAiResult(reply);
    if (!found.length) { notice.value = 'badReply'; return false; }
    if (editing.value) {
      editing.value.dish = mergeReview(editing.value.dish, found[0]!);
      notice.value = 'reviewed';
    } else {
      if (wanted.value) { found[0]!.profile.barcode = wanted.value; wanted.value = null; }
      // 已经核对过几道、又交了一张：接在后面，不冲掉。
      const kept = drafts.ai.dishes;
      drafts.ai = { dishes: [...kept, ...found], active: kept.length, picking: false };
      handed.value = false;
      tab.value = 'ai';
      notice.value = 'checkResult';
    }
    return true;
  };
  const pasteFromAi = async () => {
    clear();
    try {
      receive(await backend.readClipboardText());
    } catch (reason) {
      // 剪贴板里没有文字时插件给的是一句话，不是错误码。
      if (typeof reason === 'string') notice.value = 'badReply';
      else error.value = toUserMessage(reason);
    }
  };

  /** 从 AI 那边切回来：剪贴板里已经是回答就直接收下；不是就当没看过。 */
  const peekReply = async () => {
    if (!handed.value || busy.value) return;
    try {
      const reply = await backend.readClipboardText();
      if (alive && handed.value && reply.trim() !== asked.trim() && parseAiResult(reply).length) receive(reply);
    } catch { /* 剪贴板里是图片或者读不到：等用户自己点粘贴。 */ }
  };

  const changed = async () => {
    markDataChanged();
    onSaved();
    await Promise.all([loadDay(), loadQuick()]);
  };
  const stopEditing = () => {
    if (editing.value?.thumb) URL.revokeObjectURL(editing.value.thumb);
    editing.value = null;
  };
  const save = () => {
    if (onPlate.value) {
      if (!offered.value) return undefined;
      // 已经有几道了：先放进去一起核对，不各存各的。
      if (adding.value) { addDish(offered.value); return undefined; }
    }
    return store(onPlate.value ? [offered.value!] : filled.value);
  };
  /** 吃惯的那几样：点一下就记好。这一餐已经放了几道时，放进去一起存。 */
  const logUsual = (profile: FoodProfile | FoodFavorite) => {
    if (adding.value) { pickProfile(profile); return undefined; }
    const { id: _id, ...rest } = profile as FoodFavorite;
    return store([newDish('favorite', rest)]);
  };
  const store = (list: readonly Dish[]) => attempt('save', async () => {
    const at = eatenAt(date.value, time.value);
    if (editing.value) {
      await backend.foodUpdate(editing.value.entry.id, toEntry(editing.value.dish, meal.value, at));
      stopEditing();
      lastBatch.value = null;
    } else {
      const saved = await backend.foodSave(list.map((item) => toEntry(item, meal.value, at)), tab.value === 'ai' ? photo.value?.input ?? null : null);
      lastBatch.value = saved.batchId;
      reset(tab.value);
      if (list.some((item) => item.key === plate.key)) clearPlate();
    }
    notice.value = 'saved';
    view.value = 'day';
    await changed();
  });
  const undo = async () => {
    const batch = lastBatch.value;
    if (batch === null) return;
    lastBatch.value = null;
    await attempt('save', async () => { await backend.foodUndoBatch(batch); notice.value = 'undone'; await changed(); });
  };
  const edit = (item: FoodDayItem) => {
    if (!item.local) return;
    clear();
    const entry = item.local;
    // 存库时带的是记录当时的时区，钟点照原文读，不换算到现在的时区。
    time.value = entry.eatenAt.slice(11, 16);
    timeTouched = true;
    meal.value = entry.mealType;
    editing.value = { entry, dish: fromEntry(entry), thumb: null };
    view.value = 'entry';
    if (entry.photoId) {
      void backend.foodPhoto(entry.photoId).then((found) => {
        if (found && alive && editing.value?.entry.id === entry.id) editing.value.thumb = photoUrl(found);
      }).catch(() => undefined);
    }
  };
  const remove = (item: FoodDayItem) => attempt('save', async () => {
    if (item.local) await backend.foodDelete(item.local.id);
    lastBatch.value = null;
    await changed();
  });
  const setHidden = (item: FoodDayItem, hidden: boolean) => attempt('save', async () => {
    if (item.entry.entryKey) await backend.foodSetHidden(date.value, item.entry.entryKey, hidden);
    await changed();
  });

  const showDay = () => { clear(); view.value = 'day'; };
  const showEntry = () => { clear(); stopEditing(); lastBatch.value = null; view.value = 'entry'; };

  onBeforeUnmount(() => { alive = false; dropPhoto(); stopEditing(); });

  return reactive({
    date, isToday, tab, view, time, meal, draft, dishes, dish, picking, photo, handed, incoming, wanted, assistant, pickAssistant, editing, day, quick, packs, intake, busy, notice, error, lastBatch, canSave, onPlate, adding, offer, plate, backToPlate,
    setTab, setMeal, setTime, pickProfile, addAnother, addDish, removeDish, reset, clear,
    isFavorite, toggleFavorite, lookup, askAi, placeLooked, logUsual, readImage, setPhoto, dropPhoto, copyForAi, pasteFromAi, peekReply, receive,
    save, undo, edit, remove, setHidden, showDay, showEntry, stopEditing,
  });
};

export type Meal = ReturnType<typeof createMeal>;
const KEY: InjectionKey<Meal> = Symbol('meal');

export const provideMeal = (date: Ref<string>, onSaved: () => void): Meal => {
  const meal = createMeal(date, onSaved);
  provide(KEY, meal);
  return meal;
};
export const useMeal = (): Meal => inject(KEY)!;

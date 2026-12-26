<script setup lang="ts">
/* 交给 AI 的前两步：把问题（带图）复制过去，再把回答粘回来。应用自己不发任何请求。
 * 从 AI 那边切回来时看一眼剪贴板，已经复制了回答就直接认出来，不用再点一下。 */
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import Icon from '../../Icon.vue';
import CapsuleWheel from '../../CapsuleWheel.vue';
import CropFrame from './CropFrame.vue';
import ImageButton from './ImageButton.vue';
import Swap from '../daily/Swap.vue';
import { FULL_BOX, type CropBox } from '../../../lib/food/photo';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';
import { AI_PROVIDERS } from '../../../lib/aiProviders';

const meal = useMeal();
const t = useMealText();
const helpers = AI_PROVIDERS.map((each) => ({ value: each.id, label: each.label, image: each.localIcon }));
const image = shallowRef<ImageBitmap | null>(null);
const box = ref<CropBox>({ ...FULL_BOX });
const drop = () => { image.value?.close(); image.value = null; };
const open = async (file: File) => {
  const read = await meal.readImage(file);
  if (!read) return;
  drop();
  box.value = { ...FULL_BOX };
  image.value = read;
};
const use = async () => {
  if (!image.value) return;
  await meal.setPhoto(image.value, box.value);
  if (!meal.error) drop();
};
watch(() => meal.incoming, (file) => { if (!file) return; meal.incoming = null; void open(file); }, { immediate: true });
const returned = () => { void meal.peekReply(); };
onMounted(() => window.addEventListener('focus', returned));
onBeforeUnmount(() => { window.removeEventListener('focus', returned); drop(); });
</script>

<template>
  <Swap :id="meal.handed ? 1 : 0" :back="!meal.handed">
    <div v-if="!meal.handed" class="ai">
      <div class="shot">
        <template v-if="image">
          <CropFrame :key="`${image.width}x${image.height}`" v-model="box" :image="image" />
          <p class="hint">{{ t.privacy }}</p>
          <div class="actions">
            <button type="button" class="pill-button" :disabled="meal.busy !== null" @click="use"><Icon name="circle-check" :size="15" />{{ t.usePhoto }}</button>
            <ImageButton class="pill-button quiet" :disabled="meal.busy !== null" @picked="open">{{ t.changePhoto }}</ImageButton>
          </div>
        </template>
        <template v-else-if="meal.photo">
          <img class="preview" :src="meal.photo.url" :alt="t.photo">
          <div class="actions">
            <ImageButton class="pill-button quiet" :disabled="meal.busy !== null" @picked="open">{{ t.changePhoto }}</ImageButton>
            <button type="button" class="pill-button quiet" @click="meal.dropPhoto()">{{ t.removePhoto }}</button>
          </div>
        </template>
        <ImageButton v-else :class="['drop', { reading: meal.busy === 'photo' }]" :disabled="meal.busy !== null" @picked="open">
          <svg viewBox="0 0 48 40" width="54" height="45" aria-hidden="true"><rect x="2" y="2" width="44" height="36" rx="8" /><circle cx="15" cy="14" r="4" /><path d="M4 33l12-11 9 8 8-7 11 9" /></svg>
          <b>{{ t.photo }}</b><span>{{ t.photoHint }}</span>
        </ImageButton>
      </div>
      <div class="side">
        <p v-if="meal.wanted" class="code tabular-nums"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6v12M7.5 6v12M10 6v12M13.5 6v12M16.5 6v12M20 6v12" /></svg>{{ meal.wanted }}</p>
        <p class="say">{{ meal.photo ? t.askWithPhoto(meal.assistant.label) : t.askNoPhoto(meal.assistant.label) }}</p>
        <CapsuleWheel class="who" loop plain :span="210" :items="helpers" :model-value="meal.assistant.id" :disabled="meal.busy !== null" aria-label="AI" @update:model-value="meal.pickAssistant($event)" />
        <button type="button" class="button button-primary main" :disabled="meal.busy !== null || image !== null" @click="meal.copyForAi(true)"><Icon name="copy" :size="17" />{{ t.copyAndOpen(meal.assistant.label) }}</button>
        <button type="button" class="pill-button quiet" :disabled="meal.busy !== null || image !== null" @click="meal.copyForAi()">{{ t.copyOnly }}</button>
      </div>
    </div>
    <div v-else class="paste">
      <span class="logo"><img :src="meal.assistant.localIcon" alt="" width="34" height="34"></span>
      <ol>
        <li>{{ t.pasteThere(meal.assistant.label) }}</li>
        <li>{{ t.copyReply }}</li>
        <li>{{ t.comeBack }}</li>
      </ol>
      <button type="button" class="button button-primary main" :disabled="meal.busy !== null" @click="meal.pasteFromAi()"><Icon name="download" :size="17" />{{ t.stepPaste }}</button>
    </div>
  </Swap>
</template>

<style scoped>
.ai { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); align-items: center; gap: 28px; min-width: 0; }
.shot { display: grid; gap: 10px; min-width: 0; }
.drop { display: grid; place-items: center; align-content: center; gap: 6px; width: 100%; min-height: 260px; padding: 20px; border: 0; border-radius: var(--radius-md); background: var(--mat-inset); color: var(--ink); font: inherit; text-align: center; cursor: pointer; transition: background var(--dur-fast) ease; }
.drop:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.drop:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.drop.reading svg { animation: reading 900ms ease-in-out infinite alternate; }
@keyframes reading { to { opacity: .35; } }
.drop svg { margin-bottom: 6px; fill: none; stroke: var(--subtle); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.drop b { font-size: var(--fs-md); font-weight: 700; }
.drop span, .hint { color: var(--muted); font-size: var(--fs-sm); line-height: 1.45; }
.hint { margin: 0; text-align: center; }
.preview { display: block; max-width: 100%; max-height: 260px; margin: auto; border-radius: var(--radius-sm); box-shadow: 0 0 0 1px var(--mat-line); object-fit: contain; }
.actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.side { display: grid; justify-items: center; gap: 12px; min-width: 0; }
.code { display: flex; align-items: center; gap: 8px; margin: 0; padding: 6px 14px 6px 10px; border-radius: 99px; background: var(--mat-inset); color: var(--muted); font-size: var(--fs-sm); font-weight: 600; }
.code svg { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.say { margin: 0 0 6px; font-size: var(--fs-lg); font-weight: 700; line-height: 1.45; text-align: center; text-wrap: balance; }
.main { width: 100%; max-width: 320px; min-height: 48px; border-radius: 999px; }
.paste { display: grid; justify-items: center; align-content: center; gap: 22px; min-height: 280px; padding: 24px; border-radius: var(--radius-md); background: var(--mat-inset); }
.logo { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 20px; background: #fff; box-shadow: var(--mat-raised-rim); }
ol { display: grid; gap: 8px; margin: 0; padding: 0 0 0 1.3em; font-size: var(--fs-md); line-height: 1.5; }
li::marker { color: var(--subtle); font-weight: 700; }
@media (max-width: 640px) { .ai { grid-template-columns: minmax(0, 1fr); gap: 18px; } .drop { min-height: 190px; } }
</style>

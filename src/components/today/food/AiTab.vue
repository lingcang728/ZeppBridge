<script setup lang="ts">
/* 交给 AI：放图、裁掉隐私、复制过去、把回复粘回来。应用自己不发任何请求。 */
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import Icon from '../../Icon.vue';
import CropFrame from './CropFrame.vue';
import ImageButton from './ImageButton.vue';
import { FULL_BOX, type CropBox } from '../../../lib/food/photo';
import { useMealText } from './meal.i18n';
import { useMeal } from './useMeal';

const meal = useMeal();
const t = useMealText();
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
onBeforeUnmount(drop);
</script>

<template>
  <div class="ai">
    <div class="shot">
      <template v-if="image">
        <CropFrame :key="`${image.width}x${image.height}`" v-model="box" :image="image" />
        <div class="shot-actions">
          <button type="button" class="pill-button" :disabled="meal.busy !== null" @click="use"><Icon name="circle-check" :size="15" />{{ t.usePhoto }}</button>
          <ImageButton class="pill-button quiet" :disabled="meal.busy !== null" @picked="open">{{ t.changePhoto }}</ImageButton>
        </div>
      </template>
      <template v-else-if="meal.photo">
        <img class="preview" :src="meal.photo.url" :alt="t.photo">
        <div class="shot-actions">
          <ImageButton class="pill-button quiet" :disabled="meal.busy !== null" @picked="open">{{ t.changePhoto }}</ImageButton>
          <button type="button" class="pill-button quiet" @click="meal.dropPhoto()">{{ t.removePhoto }}</button>
        </div>
      </template>
      <ImageButton v-else class="drop" :disabled="meal.busy !== null" @picked="open">
        <svg viewBox="0 0 48 40" width="54" height="45" aria-hidden="true"><rect x="2" y="2" width="44" height="36" rx="8" /><circle cx="15" cy="14" r="4" /><path d="M4 33l12-11 9 8 8-7 11 9" /></svg>
        <b>{{ t.photo }}</b><span>{{ t.photoHint }}</span>
      </ImageButton>
      <p class="privacy"><Icon name="info" :size="15" />{{ t.privacy }}</p>
    </div>
    <ol class="steps">
      <li>
        <button type="button" class="step" :disabled="meal.busy !== null || image !== null" @click="meal.copyForAi()">
          <Icon name="copy" :size="20" /><span><b>{{ t.stepCopy }}</b><span>{{ meal.photo ? t.stepCopyHint : t.photoOptional }}</span></span><Icon name="chevron-right" :size="16" />
        </button>
      </li>
      <li>
        <button type="button" class="step" :disabled="meal.busy !== null || image !== null" @click="meal.pasteFromAi()">
          <Icon name="spark" :size="20" /><span><b>{{ t.stepPaste }}</b><span>{{ t.stepPasteHint }}</span></span><Icon name="chevron-right" :size="16" />
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.ai { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: 24px; min-width: 0; }
.shot { display: grid; gap: 10px; min-width: 0; }
.drop { display: grid; place-items: center; align-content: center; gap: 6px; width: 100%; min-height: 240px; padding: 20px; border: 1.5px dashed var(--line-strong); border-radius: var(--radius-md); background: var(--mat-inset); color: var(--ink); font: inherit; text-align: center; cursor: pointer; transition: border-color var(--dur-fast) ease; }
.drop:hover { border-color: var(--accent); }
.drop svg { margin-bottom: 6px; fill: none; stroke: var(--subtle); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.drop span, .step span span { color: var(--muted); font-size: var(--fs-xs); line-height: 1.45; }
b { font-size: var(--fs-sm); font-weight: 600; }
.preview { display: block; max-width: 100%; max-height: 260px; margin: auto; border-radius: var(--radius-sm); box-shadow: 0 0 0 1px var(--mat-line); object-fit: contain; }
.shot-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.privacy { display: flex; align-items: flex-start; gap: 7px; margin: 0; color: var(--muted); font-size: var(--fs-xs); line-height: 1.45; }
.privacy :deep(svg) { flex: none; margin-top: 3px; color: var(--warning); }
.steps { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.step { display: grid; grid-template-columns: 24px minmax(0, 1fr) 16px; align-items: center; gap: 14px; width: 100%; min-height: 88px; padding: 14px 16px; border: 0; border-radius: var(--radius-md); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: inherit; text-align: left; cursor: pointer; transition: transform var(--dur-fast) var(--ease-out); }
.step:hover:not(:disabled) { background: var(--mat-raised-hover); }
.step:active:not(:disabled) { transform: scale(.985); }
.step:disabled { opacity: .5; cursor: default; }
.step > span { display: grid; gap: 3px; min-width: 0; }
.step > :deep(svg:first-child) { color: var(--accent); }
.step > :deep(svg:last-child) { color: var(--subtle); }
@media (max-width: 640px) { .ai { grid-template-columns: minmax(0, 1fr); } }
</style>

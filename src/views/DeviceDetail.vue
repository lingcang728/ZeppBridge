<script setup lang="ts">
/**
 * 单台设备的二级界面。
 *
 * 存在的理由只有一个：**自动识别可能是错的，用户得有一条退路。**
 * 早先只有「未识别」的设备才显示手动指认入口，一旦这台设备被自动认出来、
 * 或者本机已经有它的数据，入口就消失了——识别错了也改不回来。
 *
 * 所以这一页无论识别状态如何，重新选择型号的入口始终在。指认结果会被如实
 * 标注成「你指认的型号」，不会伪装成自动识别。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import ExplainTitle from './settings/sections/LabRowText.vue';
import DeviceRecords from '../components/device/DeviceRecords.vue';
import { deviceRecordsMessages } from '../components/device/deviceRecords.i18n';
import DevicePicker from '../components/DevicePicker.vue';
import DeviceVisual from '../components/DeviceVisual.vue';
import EmptyState from '../components/EmptyState.vue';
import Icon from '../components/Icon.vue';
import FoldTransition from '../components/FoldTransition.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import ObjectArt from '../components/art/ObjectArt.vue';
import { useDeviceRecords } from '../composables/useDeviceRecords';
import { formatFullDateTime } from '../lib/format';
import { useBriefNote } from '../composables/settings/useBriefNote';
import { lessMotion } from '../lib/motion/lessMotion';
import { onMotionEscape } from '../lib/motion/interrupt';
import { deviceStateLabel, useDeviceAssignment, useDeviceHiding, useDevices } from '../composables/useDevices';
import { defineMessages, useMessages } from '../i18n';

defineOptions({ name: 'DeviceDetail' });

const messages = defineMessages(
  {
    notFoundTitle: '找不到这台设备',
    notFoundMessage: '可能已从账号移除，或本机还没识别到。',
    reidentify: '重新识别设备',
    factsAria: '设备信息',
    factOrigin: '型号从哪来',
    factFirmware: '固件',
    factLastData: '最近数据',
    factDeviceId: '设备 ID',
    factsNote: '设备 ID 只在本机用，界面只显示后四位，不写进导出或错误报告。',
    assignTitle: '识别得对吗？',
    assignSub: '识别不对（比如实际是 Balance 2，这里写成别的型号）可随时自己指认。',
    changeModel: '换一台',
    pickModel: '不对，我来指认',
    clearAssignment: '撤销指认，用回自动识别',
    noLocalIdentifier: '这台设备没有可用的本机标识，存不了指认。',
    originUnknown: '未知',
    originUserAssigned: '你上次手动指认的',
    originExact: '内置设备目录精确匹配',
    originAlias: '内置设备目录别名匹配',
    originNoMatchCloud: '没有匹配到（云端没有给出可识别的产品名）',
    originCatalog: '内置设备目录匹配',
    originNoMatch: '没有匹配到',
    hideTitle: '不想在列表里看到它？',
    hideSub: '只从设备列表里藏起来，它记下的数据还在，图表和导出照旧。',
    hideAction: '从设备列表里隐藏',
    hiddenNote: '这台设备已从列表里隐藏，数据照旧。',
    unhideAction: '放回设备列表',
  },
  {
    notFoundTitle: 'Device not found',
    notFoundMessage: 'Removed from the account, or not identified on this machine yet.',
    reidentify: 'Re-identify devices',
    factsAria: 'Device information',
    factOrigin: 'Model source',
    factFirmware: 'Firmware',
    factLastData: 'Latest data',
    factDeviceId: 'Device ID',
    factsNote: 'The device ID stays local — only its last four characters show on screen, and it never reaches exports or error reports.',
    assignTitle: 'Is this right?',
    assignSub: 'If the match is wrong — say it is really a Balance 2 but shows another model — pick the right one yourself.',
    changeModel: 'Pick a different one',
    pickModel: "That's wrong, let me pick",
    clearAssignment: 'Undo pick, back to automatic',
    noLocalIdentifier: 'No local identifier on this device — a pick cannot be saved.',
    originUnknown: 'Unknown',
    originUserAssigned: 'You picked it last time',
    originExact: 'Exact match in the built-in catalog',
    originAlias: 'Alias match in the built-in catalog',
    originNoMatchCloud: 'No match (the cloud gave no recognizable product name)',
    originCatalog: 'Matched in the built-in catalog',
    originNoMatch: 'No match',
    hideTitle: 'Rather not see it in the list?',
    hideSub: 'Only hides it from the device list — its data stays, and charts and exports are unchanged.',
    hideAction: 'Hide from the device list',
    hiddenNote: 'Hidden from the device list; its data is unchanged.',
    unhideAction: 'Show in the device list again',
  },
  {
    notFoundTitle: 'Este dispositivo no está aquí',
    notFoundMessage: 'Puede que ya no esté en la cuenta o que este equipo aún no lo haya identificado.',
    reidentify: 'Volver a identificar dispositivos',
    factsAria: 'Información del dispositivo',
    factOrigin: 'De dónde salió el modelo',
    factFirmware: 'Firmware',
    factLastData: 'Últimos datos',
    factDeviceId: 'ID del dispositivo',
    factsNote: 'El ID del dispositivo solo se usa en este equipo; en pantalla solo salen sus últimos cuatro caracteres y nunca llega a exportaciones ni reportes de error.',
    assignTitle: '¿Es correcto?',
    assignSub: 'Si la coincidencia está mal (por ejemplo, es un Balance 2 y aquí dice otra cosa), indica el modelo tú mismo.',
    changeModel: 'Elegir otro',
    pickModel: 'Está mal, déjame elegir',
    clearAssignment: 'Retirar la elección y volver a lo automático',
    noLocalIdentifier: 'Este dispositivo no tiene identificador local; no se puede guardar una elección.',
    originUnknown: 'Desconocido',
    originUserAssigned: 'Lo elegiste la última vez',
    originExact: 'Coincidencia exacta en el catálogo integrado',
    originAlias: 'Coincidencia por alias en el catálogo integrado',
    originNoMatchCloud: 'Sin coincidencia (la nube no dio un nombre de producto reconocible)',
    originCatalog: 'Coincide con el catálogo integrado',
    originNoMatch: 'Sin coincidencia',
    hideTitle: '¿Prefieres no verlo en la lista?',
    hideSub: 'Solo lo quita de la lista de dispositivos: sus datos se quedan y los gráficos y exportaciones no cambian.',
    hideAction: 'Ocultar de la lista de dispositivos',
    hiddenNote: 'Oculto de la lista de dispositivos; sus datos no cambian.',
    unhideAction: 'Volver a mostrar en la lista',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'views/DeviceDetail',
);
const t = useMessages(messages);

const route = useRoute();
const { models, hiddenModels, loading, initialized, error, load, maskIdentifier } = useDevices();
const { hideBusy, hideError, setHidden } = useDeviceHiding();
const { assignBusy, assignError, assignMessage, assignModel, clearAssignFeedback } = useDeviceAssignment();

const deviceKey = computed(() => String(route.params.deviceKey || '').trim());
// 藏起来的设备也能打开：「放回设备列表」就在这一页。
const model = computed(() => [...models.value, ...hiddenModels.value]
  .find((entry) => entry.deviceKey === deviceKey.value) ?? null);

const recordText = useMessages(deviceRecordsMessages);
const { records, loading: recordsLoading, failed: recordsFailed } = useDeviceRecords(computed(() => model.value?.profile ?? null));
/* 解绑了的旧表，设备列表里没有它的最后时间：拿它最后一条记录的。 */
const lastData = computed(() => (model.value && !model.value.profile.last_data_at && records.value?.last ? formatFullDateTime(records.value.last) : model.value?.lastData));

const pickerOpen = ref(false);
useBriefNote(assignMessage, null);
const assignCard = ref<HTMLElement | null>(null);
/* 选择器开着时光标跟进去（左右键就能翻），收起后回到打开它的那枚按钮；Esc 先收起选择器，不离开这一页。 */
const focusIn = async (selector: string) => {
  await nextTick();
  assignCard.value?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
};
const closePicker = () => {
  pickerOpen.value = false;
  void focusIn('.inline-actions .button');
};
onBeforeUnmount(onMotionEscape(() => {
  if (!pickerOpen.value || document.querySelector('[data-modal-dialog]')) return false;
  if (!assignBusy.value) closePicker();
  return true;
}));

/* 「这个型号是怎么来的」比「型号是什么」更重要：用户要判断该不该改，
   就得先知道现在这个结论是机器猜的、目录里对上的，还是他自己上次指认的。 */
const originLabel = computed(() => {
  const item = model.value;
  if (!item) return t.value.originUnknown;
  if (item.userAssigned) return t.value.originUserAssigned;
  switch (item.matchStatus) {
    case 'exact': return t.value.originExact;
    case 'alias': return t.value.originAlias;
    case 'unknown': return t.value.originNoMatchCloud;
    default: return item.profile.canonical_name ? t.value.originCatalog : t.value.originNoMatch;
  }
});

const openPicker = () => {
  clearAssignFeedback();
  pickerOpen.value = true;
  void focusIn('.device-picker');
  // 选择器在页面下半截，矮窗口里展开的部分会落到屏幕外：长好以后滚到看得全。
  window.setTimeout(() => {
    if (pickerOpen.value) assignCard.value?.scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
  }, 440);
};

const confirmPick = async (catalogId: string) => {
  await assignModel(deviceKey.value, catalogId);
  if (!assignError.value) closePicker();
};

const clearPick = async () => {
  await assignModel(deviceKey.value, '');
  if (!assignError.value) closePicker();
};

onMounted(() => {
  // 这两句提示是几处共用的：上一台设备留下的不带到这一台。
  clearAssignFeedback();
  hideError.value = null;
  if (!initialized.value) void load(false);
});
</script>

<template>
  <section class="page device-page" aria-labelledby="device-detail-title">
    <div v-if="loading && !model" class="detail-loading" aria-live="polite">
      <SkeletonBlock height="150px" /><SkeletonBlock height="200px" />
    </div>

    <EmptyState
      v-else-if="!model"
      art="state-watch"
      :title="t.notFoundTitle"
      :message="error || t.notFoundMessage"
    >
      <button class="button button-secondary" type="button" @click="load(true)">{{ t.reidentify }}</button>
    </EmptyState>

    <div v-else :class="['device-grid', { bare: !records && !recordsLoading }]">
      <section class="surface-card device-hero" :aria-label="t.factsAria">
        <DeviceVisual v-if="model.image" :src="model.image" :alt="model.canonicalName" :kind="model.kind" />
        <span v-else class="hero-art">
          <ObjectArt v-if="model.kind === 'scale'" name="body-scale" :size="84" flat />
          <Icon v-else name="watch" :size="40" />
        </span>
        <div class="hero-copy">
          <h1 id="device-detail-title">{{ model.canonicalName }}</h1>
          <p v-if="model.displayName !== model.canonicalName" class="hero-sub">{{ model.displayName }}</p>
          <span :class="['hero-state', { on: model.state !== 'unknown' && model.state !== 'legacy' }]"><i></i>{{ deviceStateLabel(model.state) }}</span>
        </div>
        <dl>
          <div><dt>{{ t.factLastData }}</dt><dd>{{ lastData }}</dd></div>
          <div><dt>{{ t.factFirmware }}</dt><dd>{{ model.firmware }}</dd></div>
          <div><dt>{{ t.factOrigin }}</dt><dd>{{ originLabel }}</dd></div>
          <div><dt><ExplainTitle heading :title="t.factDeviceId" :detail="t.factsNote" /></dt><dd>{{ maskIdentifier(model.profile.device_id || model.profile.serial) }}</dd></div>
        </dl>
      </section>

      <div class="device-side">
      <section v-if="recordsLoading" class="surface-card act-card" aria-busy="true"><SkeletonBlock height="380px" /></section>
      <DeviceRecords v-else-if="records" :key="model.deviceKey" :records="records" />
      <p v-else-if="recordsFailed" class="surface-card act-card api-error" role="alert">{{ recordText.failed }}</p>

      <section ref="assignCard" class="surface-card act-card">
        <div class="act-row">
          <h2><ExplainTitle heading :title="t.assignTitle" :detail="t.assignSub" /></h2>
          <div :class="['inline-actions', { away: pickerOpen }]">
            <button v-if="model.userAssigned" class="button secondary" type="button" :disabled="assignBusy" @click="clearPick">{{ t.clearAssignment }}</button>
            <button class="button secondary" type="button" :disabled="assignBusy || !model.deviceKey" @click="openPicker">{{ model.userAssigned ? t.changeModel : t.pickModel }}</button>
          </div>
        </div>
        <p v-if="!model.deviceKey" class="hint-line">{{ t.noLocalIdentifier }}</p>
        <FoldTransition>
          <p v-if="assignError" class="api-error" role="alert">{{ assignError }}</p>
          <p v-else-if="assignMessage" class="hint-line ok" role="status">{{ assignMessage }}</p>
        </FoldTransition>
        <!-- 选择器从标题行下面展开，取消时缩回去、按钮淡回来（审计 B2 / C1，2026-10-07）。 -->
        <FoldTransition origin="top right" :scale="0.94" :duration="420" padded>
          <DevicePicker
            v-if="pickerOpen"
            class="picker"
            :model-value="model.profile.canonical_name || model.profile.catalog_id"
            :assigned="model.userAssigned"
            :busy="assignBusy"
            @confirm="confirmPick"
            @clear="clearPick"
            @cancel="closePicker"
          />
        </FoldTransition>
      </section>

      <section v-if="model.deviceKey" class="surface-card act-card">
        <div class="act-row">
          <h2><ExplainTitle heading :title="model.hidden ? t.hiddenNote : t.hideTitle" :detail="t.hideSub" /></h2>
          <button class="button secondary" type="button" :disabled="hideBusy" @click="setHidden(model.deviceKey, !model.hidden)">{{ model.hidden ? t.unhideAction : t.hideAction }}</button>
        </div>
        <FoldTransition><p v-if="hideError" class="api-error" role="alert">{{ hideError }}</p></FoldTransition>
      </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.device-page { width: 100%; display: grid; gap: 16px; align-content: start; }
.detail-loading { display: grid; gap: 12px; }

/* 左边是这台设备，右边是它记下的和两件能做的事；窄了上下排，左边那张横过来。 */
.device-grid { display: grid; grid-template-columns: clamp(300px, 27vw, 400px) minmax(0, 1fr); gap: 16px; }
.device-side { display: flex; min-width: 0; flex-direction: column; gap: 16px; container: device-side / inline-size; }
.device-side > :first-child:not(.act-card) { flex: 1; }
.device-hero { display: flex; flex-wrap: wrap; align-items: center; gap: 16px 22px; padding: 18px 24px; }
.device-hero :deep(.device-visual), .hero-art { width: 92px; height: 108px; flex: 0 0 92px; }
.hero-art { display: grid; place-items: center; color: var(--muted); }
.hero-copy { display: grid; flex: 1 1 14rem; gap: 4px; min-width: 0; }
.hero-copy h1 { margin: 0; color: var(--ink); font-size: 24px; font-weight: 700; }
.hero-sub { margin: 0; color: var(--muted); font-size: var(--fs-md); }
.hero-state { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-sm); }
.hero-state i { width: 7px; height: 7px; border-radius: 50%; background: var(--subtle); }
.hero-state.on i { background: var(--accent); }
.device-hero dl { display: grid; flex: 2 1 26rem; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 28px; margin: 0; }
.device-hero dl > div { display: grid; align-content: start; gap: 2px; min-width: 0; }
.device-hero dt { display: flex; min-height: 26px; align-items: center; color: var(--muted); font-size: var(--fs-xs); }
.device-hero dd { margin: 0; color: var(--ink); font-size: var(--fs-md); overflow-wrap: anywhere; }

@media (min-width: 981px) {
  .device-hero { flex-direction: column; flex-wrap: nowrap; align-items: stretch; justify-content: flex-start; gap: 20px; padding: 24px; }
  .device-hero :deep(.device-visual), .hero-art { width: 100%; height: clamp(240px, 38vh, 380px); flex: 0 0 auto; border-radius: var(--radius-lg); }
  .device-hero :deep(.device-visual img) { padding: 18px; }
  .hero-copy, .device-hero dl { flex: 0 0 auto; }
  .hero-copy h1 { font-size: 28px; }
  .device-hero dl { gap: 16px 20px; }
}
@media (max-width: 980px) { .device-grid { grid-template-columns: minmax(0, 1fr); } }
/* 没有运动和睡眠记录的设备（体重秤）：右边没东西可放，上面一整条是设备，下面两件事并排。 */
.device-grid.bare { grid-template-columns: minmax(0, 1fr); }
.bare .device-hero { flex-flow: row wrap; align-items: center; gap: 20px 32px; }
.bare .device-hero :deep(.device-visual), .bare .hero-art { width: 200px; height: 200px; flex: 0 0 200px; }
.bare .hero-art :deep(.object-art) { width: 160px; height: 160px; }
.bare .hero-copy { flex: 1 1 16rem; }
.bare .device-hero dl { flex: 2 1 26rem; }
.bare .device-side { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr)); align-items: start; }

.surface-card { border: 1px solid var(--mat-line); border-radius: var(--radius-lg); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.act-card { padding: 14px 24px; scroll-margin: 84px 0 24px; }
.act-row { display: flex; flex-wrap: wrap; min-height: 40px; align-items: center; justify-content: space-between; gap: 8px 16px; }
.act-row h2 { flex: 1 1 14rem; min-width: 0; margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 600; }
.inline-actions { display: flex; flex-wrap: wrap; gap: 8px; transition: opacity 200ms ease; }
.inline-actions.away { opacity: 0; visibility: hidden; transition: opacity 200ms ease, visibility 0s 200ms; }
.picker { padding-top: 12px; }
.hint-line, .api-error { margin: 0; padding-top: 8px; color: var(--muted); font-size: var(--fs-sm); }
.hint-line.ok { color: var(--accent); }
.api-error { color: var(--danger); }
</style>

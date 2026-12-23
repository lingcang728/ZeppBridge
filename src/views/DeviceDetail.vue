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
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import GlyphTile from '../components/GlyphTile.vue';
import DevicePicker from '../components/DevicePicker.vue';
import DeviceVisual from '../components/DeviceVisual.vue';
import EmptyState from '../components/EmptyState.vue';
import Icon from '../components/Icon.vue';
import FoldTransition from '../components/FoldTransition.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { deviceStateLabel, useDeviceAssignment, useDeviceHiding, useDevices } from '../composables/useDevices';
import { defineMessages, useMessages } from '../i18n';

defineOptions({ name: 'DeviceDetail' });

const messages = defineMessages(
  {
    heroEyebrow: '设备',
    notFoundTitle: '找不到这台设备',
    notFoundMessage: '可能已从账号移除，或本机还没识别到。',
    reidentify: '重新识别设备',
    factsAria: '设备信息',
    factOrigin: '型号从哪来',
    factFirmware: '固件',
    factLastData: '最近数据',
    factHasLocal: '本机是否有它的数据',
    factDeviceId: '设备 ID',
    hasLocalYes: '有',
    hasLocalNo: '暂无',
    factsNote: '设备 ID 只在本机用，界面只显示后四位，不写进导出或错误报告。',
    assignAria: '型号识别',
    assignTitle: '识别得对吗？',
    assignSub: '识别不对（比如实际是 Balance 2，这里写成别的型号）可随时自己指认。指认只存本机，标注为「你指认的型号」，不伪装成自动识别；也可随时撤销，恢复自动识别。',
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
    hideAria: '在设备列表里隐藏',
    hideTitle: '不想在列表里看到它？',
    hideSub: '只从设备列表里藏起来，它记下的数据还在，图表和导出照旧。',
    hideAction: '从设备列表里隐藏',
    hiddenNote: '这台设备已从列表里隐藏，数据照旧。',
    unhideAction: '放回设备列表',
  },
  {
    heroEyebrow: 'Device',
    notFoundTitle: 'Device not found',
    notFoundMessage: 'Removed from the account, or not identified on this machine yet.',
    reidentify: 'Re-identify devices',
    factsAria: 'Device information',
    factOrigin: 'Model source',
    factFirmware: 'Firmware',
    factLastData: 'Latest data',
    factHasLocal: 'Local data',
    factDeviceId: 'Device ID',
    hasLocalYes: 'Yes',
    hasLocalNo: 'None yet',
    factsNote: 'The device ID stays local — only its last four characters show on screen, and it never reaches exports or error reports.',
    assignAria: 'Model identification',
    assignTitle: 'Is this right?',
    assignSub: 'If the match is wrong — say it is really a Balance 2 but shows another model — pick the right one yourself. Your pick stays on this machine, labeled "model you picked", never passed off as automatic, and can be undone any time.',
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
    hideAria: 'Hide from the device list',
    hideTitle: 'Rather not see it in the list?',
    hideSub: 'Only hides it from the device list — its data stays, and charts and exports are unchanged.',
    hideAction: 'Hide from the device list',
    hiddenNote: 'Hidden from the device list; its data is unchanged.',
    unhideAction: 'Show in the device list again',
  },
  {
    heroEyebrow: 'Dispositivo',
    notFoundTitle: 'Este dispositivo no está aquí',
    notFoundMessage: 'Puede que ya no esté en la cuenta o que este equipo aún no lo haya identificado.',
    reidentify: 'Volver a identificar dispositivos',
    factsAria: 'Información del dispositivo',
    factOrigin: 'De dónde salió el modelo',
    factFirmware: 'Firmware',
    factLastData: 'Últimos datos',
    factHasLocal: 'Datos locales',
    factDeviceId: 'ID del dispositivo',
    hasLocalYes: 'Sí',
    hasLocalNo: 'Aún no',
    factsNote: 'El ID del dispositivo solo se usa en este equipo; en pantalla solo salen sus últimos cuatro caracteres y nunca llega a exportaciones ni reportes de error.',
    assignAria: 'Identificación del modelo',
    assignTitle: '¿Es correcto?',
    assignSub: 'Si la coincidencia está mal (por ejemplo, es un Balance 2 y aquí dice otra cosa), indica el modelo tú mismo. La elección se queda en este equipo marcada como «Modelo que elegiste», sin fingir ser automática, y puedes retirarla cuando quieras para volver a la automática.',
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
    hideAria: 'Ocultar de la lista de dispositivos',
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

const pickerOpen = ref(false);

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
};

const confirmPick = async (catalogId: string) => {
  await assignModel(deviceKey.value, catalogId);
  if (!assignError.value) pickerOpen.value = false;
};

const clearPick = async () => {
  await assignModel(deviceKey.value, '');
  if (!assignError.value) pickerOpen.value = false;
};

onMounted(() => {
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

    <template v-else>
      <section class="device-hero">
        <DeviceVisual v-if="model.image" :src="model.image" :alt="model.canonicalName" :kind="model.kind" />
        <div class="hero-copy">
          <p class="hero-eyebrow">{{ t.heroEyebrow }}</p>
          <h1 id="device-detail-title">{{ model.canonicalName }}</h1>
          <p class="hero-sub">{{ model.displayName }}</p>
          <span :class="['hero-state', { on: model.state !== 'unknown' && model.state !== 'legacy' }]"><i></i>{{ deviceStateLabel(model.state) }}</span>
        </div>
      </section>

      <section class="surface-card facts-card" :aria-label="t.factsAria">
        <dl>
          <div><dt>{{ t.factOrigin }}</dt><dd>{{ originLabel }}</dd></div>
          <div><dt>{{ t.factFirmware }}</dt><dd>{{ model.firmware }}</dd></div>
          <div><dt>{{ t.factLastData }}</dt><dd>{{ model.lastData }}</dd></div>
          <div><dt>{{ t.factHasLocal }}</dt><dd>{{ model.hasLocalData ? t.hasLocalYes : t.hasLocalNo }}</dd></div>
          <div><dt>{{ t.factDeviceId }}</dt><dd>{{ maskIdentifier(model.profile.device_id || model.profile.serial) }}</dd></div>
        </dl>
        <p class="facts-note">
          <GlyphTile name="secure" :size="20" />
          {{ t.factsNote }}
        </p>
      </section>

      <section class="surface-card assign-card" :aria-label="t.assignAria">
        <h2>{{ t.assignTitle }}</h2>
        <p class="assign-sub">{{ t.assignSub }}</p>

        <!-- 「指认型号」：选择器从这枚按钮所在的左上角长出来，取消时缩回去、按钮行淡回来（审计 B2 / C1，2026-10-07）。 -->
        <FoldTransition origin="top left" :scale="0.94">
        <div v-if="!pickerOpen" class="inline-actions">
          <button class="button primary" type="button" :disabled="assignBusy || !model.deviceKey" @click="openPicker">
            <Icon name="watch" :size="15" />{{ model.userAssigned ? t.changeModel : t.pickModel }}
          </button>
          <button
            v-if="model.userAssigned"
            class="button secondary"
            type="button"
            :disabled="assignBusy"
            @click="clearPick"
          >{{ t.clearAssignment }}</button>
        </div>
        </FoldTransition>

        <p v-if="!model.deviceKey" class="hint-line">{{ t.noLocalIdentifier }}</p>
        <p v-if="assignError" class="api-error" role="alert">{{ assignError }}</p>
        <p v-else-if="assignMessage" class="hint-line ok" role="status">{{ assignMessage }}</p>

        <FoldTransition origin="top left" :scale="0.94" :duration="420">
        <DevicePicker
          v-if="pickerOpen"
          :model-value="model.profile.canonical_name || model.profile.catalog_id"
          :busy="assignBusy"
          @confirm="confirmPick"
          @clear="clearPick"
          @cancel="pickerOpen = false"
        />
        </FoldTransition>
      </section>

      <section v-if="model.deviceKey" class="surface-card hide-card" :aria-label="t.hideAria">
        <template v-if="model.hidden">
          <p class="assign-sub">{{ t.hiddenNote }}</p>
          <div class="inline-actions">
            <button class="button secondary" type="button" :disabled="hideBusy" @click="setHidden(model.deviceKey, false)">{{ t.unhideAction }}</button>
          </div>
        </template>
        <template v-else>
          <h2>{{ t.hideTitle }}</h2>
          <p class="assign-sub">{{ t.hideSub }}</p>
          <div class="inline-actions">
            <button class="button secondary" type="button" :disabled="hideBusy" @click="setHidden(model.deviceKey, true)">{{ t.hideAction }}</button>
          </div>
        </template>
        <p v-if="hideError" class="api-error" role="alert">{{ hideError }}</p>
      </section>
    </template>
  </section>
</template>

<style scoped>
.device-page { width: 100%; display: grid; gap: 16px; align-content: start; }
.detail-loading { display: grid; gap: 12px; }

/* 设备主图比列表里的缩略图大一号，上下留够，别把表带切了。 */
.device-hero :deep(.device-visual) { width: 104px; height: 124px; flex-basis: 104px; }
.device-hero {
  display: flex; align-items: center; gap: 20px; padding: 22px;
  border: 1px solid var(--mat-line); border-radius: var(--radius-md); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow);
}
.hero-copy { display: grid; gap: 4px; min-width: 0; }
.hero-eyebrow { margin: 0; color: var(--subtle); font-size: var(--fs-xs); letter-spacing: .12em; text-transform: uppercase; }
.hero-copy h1 { margin: 0; font-size: 24px; font-weight: 700; color: var(--ink); }
.hero-sub { margin: 0; color: var(--muted); font-size: var(--fs-md); }
.hero-state { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; color: var(--muted); font-size: var(--fs-sm); }
.hero-state i { width: 7px; height: 7px; border-radius: 50%; background: var(--subtle); }
.hero-state.on i { background: #7da33e; }

.facts-card, .assign-card, .hide-card { padding: 18px 20px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.facts-card dl { display: grid; gap: 10px; margin: 0; }
.facts-card dl > div { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.facts-card dt { color: var(--muted); font-size: var(--fs-sm); }
.facts-card dd { margin: 0; color: var(--ink); font-size: var(--fs-md); text-align: right; }
.facts-note { display: flex; align-items: center; gap: 8px; margin: 14px 0 0; color: var(--subtle); font-size: var(--fs-xs); }

.assign-card h2, .hide-card h2 { margin: 0 0 6px; font-size: var(--fs-xl); font-weight: 700; color: var(--ink); }
.assign-sub { margin: 0 0 14px; color: var(--muted); font-size: var(--fs-sm); line-height: 1.65; }
.inline-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.hint-line { margin: 10px 0 0; color: var(--muted); font-size: var(--fs-sm); }
.hint-line.ok { color: #b9da77; }
.api-error { margin: 10px 0 0; color: #e2856f; font-size: var(--fs-sm); }

@media (max-width: 640px) {
  .device-hero { flex-direction: column; align-items: flex-start; }
  .facts-card dl > div { flex-direction: column; gap: 2px; }
  .facts-card dd { text-align: left; }
}
</style>

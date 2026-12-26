<script setup lang="ts">
/* 设备：一台设备一行——设备图｜名称｜识别状态｜箭头。整行点进设备二级页
   （固件、最近数据、编号和换型号都在那里）。 */
import { computed, nextTick, ref } from 'vue';
import { useSectionTour } from '../../../composables/useTour';
import { RouterLink } from 'vue-router';
import { openAuthorCompose, prefetchAuthorCompose } from '../../../composables/useAuthorCompose';
import DeviceVisual from '../../../components/DeviceVisual.vue';
import Icon from '../../../components/Icon.vue';
import ObjectArt from '../../../components/art/ObjectArt.vue';
import FoldTransition from '../../../components/FoldTransition.vue';
import { foldIn, foldOut } from '../../../lib/motion/foldBox';
import { useSettingsContext } from '../../../composables/settings/context';
import { useBriefNote } from '../../../composables/settings/useBriefNote';
import { useCardStep } from '../../../composables/settings/useCardStep';
import { useSyncController } from '../../../composables/useSyncController';
import { deviceStateLabel, useDeviceAssignment, useDeviceHiding, useDevices } from '../../../composables/useDevices';
import { useMessages } from '../../../i18n';
import { errorTextFor } from '../../../i18n/errors';
import { backendText } from '../../../i18n/backendText';
import { settingsMessages } from '../../Settings.i18n';
import { deckMessages } from '../deck.i18n';
import { accountCardMessages } from './account.i18n';

const t = useMessages(settingsMessages);
const d = useMessages(deckMessages);
const a = useMessages(accountCardMessages);
const { auth, official } = useSettingsContext();
const { accountRecognized, needsReauth } = auth;
const { appStatus } = useSyncController();
// #128：没有高级数据凭据时，可从已同步的官方运动里恢复设备信息。
// 若仍有高级数据凭据，后端优先用它；不能用官方授权掩盖它的失效状态。
const officialDeviceFallback = computed(() => official.connected.value && appStatus.value?.configured === false);
const canRefreshDevices = computed(() => accountRecognized.value || officialDeviceFallback.value);
const {
  models: deviceModels,
  hiddenModels,
  cache: deviceCache,
  loading: devicesLoading,
  error: deviceError,
  load: loadDevices,
} = useDevices();

/* 设备型号指认：本机推不出来，就问用户——有些账号的设备响应里根本没有任何产品名
   字段。指认动作本身住在设备二级页；这里只显示它留下的结果，状态共享自
   useDeviceAssignment，两处不会各说各话。 */
const { assignError: deviceAssignError, assignMessage: deviceAssignMessage } = useDeviceAssignment();

const deviceRefreshBusy = ref(false);
const deviceRefreshMessage = ref<string | null>(null);
const deviceRefreshError = ref<string | null>(null);
useBriefNote(deviceRefreshMessage, null);

// 空列表没有任何可指认的设备，不能据此声称「检测到未识别设备」。
const unknownDeviceDetected = computed(() =>
  deviceModels.value.some((model) => model.profile.match_status === 'unknown' && model.kind !== 'scale' && !model.profile.legacy));
// 官方回退还没有运动证据时，#128 沿用 not_connected；这不代表官方授权失败。
const officialDevicesPending = computed(() => officialDeviceFallback.value
  && deviceCache.value?.refresh_error_code === 'err.sync.not_connected');

/* 隐藏：只藏列表，数据照旧。点「隐藏」先在那一行下面说清这一点，再点一次才藏。 */
const { hideBusy, hideError, setHidden } = useDeviceHiding();
const confirmHideKey = ref<string | null>(null);
const hiddenOpen = ref(false);
const root = ref<HTMLElement | null>(null);
const inLine = (deviceKey: string, selector: string) =>
  root.value?.querySelector<HTMLElement>(`[data-device="${CSS.escape(deviceKey)}"] ${selector}`)?.focus({ preventScroll: true });
const askHide = async (deviceKey: string) => {
  confirmHideKey.value = deviceKey;
  await nextTick();
  inLine(deviceKey, '.hide-confirm button');
};
const cancelHide = async () => {
  const deviceKey = confirmHideKey.value;
  const back = Boolean(root.value?.querySelector('.hide-confirm')?.contains(document.activeElement));
  confirmHideKey.value = null;
  await nextTick();
  if (deviceKey && back) inLine(deviceKey, '.hide-btn');
};
useCardStep('account', () => confirmHideKey.value !== null, () => void cancelHide());
/* 藏起来 / 恢复：那一行自己收起或展开，下面的跟着让位。 */
const rowIn = (el: Element, done: () => void) => foldIn(el, done, { padded: true });
const rowOut = (el: Element, done: () => void) => foldOut(el, done, { padded: true, even: true });
const confirmHide = async (deviceKey: string) => {
  if (await setHidden(deviceKey, true)) confirmHideKey.value = null;
};
const restore = async (deviceKey: string) => {
  await setHidden(deviceKey, false);
  if (!hiddenModels.value.length) hiddenOpen.value = false;
};

const refreshDevices = async () => {
  if (!canRefreshDevices.value) return;
  deviceRefreshBusy.value = true;
  deviceRefreshMessage.value = null;
  deviceRefreshError.value = null;
  try {
    await loadDevices(true);
    if (officialDevicesPending.value) {
      deviceRefreshMessage.value = t.value.refreshNoNewList;
      return;
    }
    const refreshError = deviceError.value
      || errorTextFor(deviceCache.value?.refresh_error_code)
      || backendText(deviceCache.value?.refresh_error, '');
    if (refreshError || deviceCache.value?.status === 'refresh_failed') {
      deviceRefreshError.value = t.value.refreshFailed(
        refreshError ? t.value.refreshFailedReason(refreshError) : t.value.refreshFailedPeriod,
      );
    } else if (deviceCache.value?.refreshed) {
      deviceRefreshMessage.value = t.value.refreshDone(deviceModels.value.length);
    } else {
      deviceRefreshMessage.value = t.value.refreshNoNewList;
    }
  } finally {
    deviceRefreshBusy.value = false;
  }
};

/* 列表由设置页进来时拉一次（Settings.vue），这里不再挂载时重拉：以前大卡打开到一半这里又发一次，
   列表先变回骨架、数据回来卡再长高，形变的终点跟着跳。已有列表时刷新也不退回骨架。 */
const showSkeleton = computed(() => devicesLoading.value && !deviceModels.value.length);
/* 新手引导：这个板块第一次打开时就地讲一遍（lib/tour/chapters.ts）。 */
useSectionTour('devices');
</script>

<template>
  <section ref="root" class="s-section" aria-labelledby="devices-title" data-tour="devices">
    <div class="s-section-head">
      <h3 id="devices-title">{{ d.secDevices }}</h3>
      <button v-if="canRefreshDevices" class="button secondary compact-btn" type="button" :disabled="deviceRefreshBusy" @click="refreshDevices">
        <Icon name="sync" :size="14" :class="{ spinning: deviceRefreshBusy }" />
        {{ deviceRefreshBusy ? t.identifying : t.identifyDevices }}
      </button>
    </div>
    <FoldTransition padded><div v-if="deviceRefreshError" class="alert danger" role="alert"><Icon name="warning" :size="14" />{{ deviceRefreshError }}</div></FoldTransition>
    <FoldTransition padded><div v-if="deviceRefreshMessage" class="alert success" role="status"><Icon name="circle-check" :size="14" />{{ deviceRefreshMessage }}</div></FoldTransition>
    <FoldTransition padded><div v-if="canRefreshDevices && !officialDevicesPending && deviceError && !deviceRefreshError" class="alert warning" role="status"><Icon name="info" :size="14" />{{ t.deviceErrorPrefix }}{{ deviceError }}</div></FoldTransition>

    <!-- 全都藏起来了就不再说「没识别到设备」：底下「已隐藏 N 台」就是全部。 -->
    <div v-if="showSkeleton || deviceModels.length || !hiddenModels.length" class="s-list">
      <template v-if="showSkeleton">
        <div class="s-row skeleton-row"></div>
        <div class="s-row skeleton-row"></div>
      </template>
      <div v-else-if="!deviceModels.length" class="s-row">
        <Icon name="watch" :size="18" class="empty-icon" />
        <div v-if="!canRefreshDevices" class="s-row-main">
          <span class="s-row-title">{{ a.advanced(needsReauth ? a.stReauth : a.stOff) }}</span>
          <span class="s-row-sub">{{ t.authWebSub }}</span>
        </div>
        <div v-else class="s-row-main"><span class="s-row-sub">{{ appStatus?.data_source === 'official' ? t.noDevicesOfficial : t.noDevices }}</span></div>
      </div>
      <TransitionGroup v-else :css="false" @enter="rowIn" @leave="rowOut">
        <div v-for="model in deviceModels" :key="model.deviceKey || model.canonicalName" class="device-line" :data-device="model.deviceKey">
        <component
          :is="model.deviceKey ? RouterLink : 'div'"
          class="s-row device-row"
          :to="model.deviceKey ? `/devices/${encodeURIComponent(model.deviceKey)}` : undefined"
          :aria-label="model.deviceKey ? `${model.canonicalName} · ${d.deviceOpen}` : undefined"
        >
          <span class="device-art">
            <DeviceVisual v-if="model.image" :src="model.image" :alt="model.canonicalName" :kind="model.kind" compact />
            <ObjectArt v-else-if="model.kind === 'scale'" name="body-scale" :size="40" flat />
            <Icon v-else name="watch" :size="22" />
          </span>
          <div class="s-row-main">
            <span class="s-row-title">{{ model.canonicalName }}</span>
            <span v-if="model.deviceKey" class="s-row-sub">{{ a.deviceCheck }}</span>
          </div>
          <div class="s-row-control">
            <span :class="['state-dot', { on: model.state !== 'unknown' && model.state !== 'legacy' }]">{{ deviceStateLabel(model.state) }}</span>
            <Icon v-if="model.deviceKey" name="chevron-right" :size="18" class="row-chevron" />
          </div>
        </component>
        <button
          v-if="model.deviceKey"
          :class="['hide-btn', { asking: confirmHideKey === model.deviceKey }]"
          type="button"
          :aria-label="`${a.hideDevice} · ${model.canonicalName}`"
          @click="askHide(model.deviceKey)"
        >{{ a.hideDevice }}</button>
        <FoldTransition padded>
        <div v-if="confirmHideKey === model.deviceKey" class="hide-confirm" role="group">
          <p>{{ a.hideConfirm }}</p>
          <div class="hide-confirm-actions">
            <button class="button secondary compact-btn" type="button" :disabled="hideBusy" @click="cancelHide">{{ a.hideCancel }}</button>
            <button class="button primary compact-btn" type="button" :disabled="hideBusy" @click="confirmHide(model.deviceKey)">{{ a.hideConfirmYes }}</button>
          </div>
        </div>
        </FoldTransition>
        </div>
      </TransitionGroup>
    </div>
    <p v-if="hideError" class="api-error" role="alert">{{ hideError }}</p>

    <div v-if="hiddenModels.length" class="s-list hidden-list">
      <button class="s-row hidden-toggle" type="button" :aria-expanded="hiddenOpen" @click="hiddenOpen = !hiddenOpen">
        <span class="s-row-sub">{{ a.hiddenCount(hiddenModels.length) }}</span>
        <Icon name="chevron-down" :size="16" :class="['row-chevron', { open: hiddenOpen }]" />
      </button>
      <FoldTransition>
      <div v-if="hiddenOpen" class="hidden-rows">
        <TransitionGroup :css="false" @enter="rowIn" @leave="rowOut">
        <div v-for="model in hiddenModels" :key="model.deviceKey || model.canonicalName" class="s-row">
          <span class="device-art small">
            <DeviceVisual v-if="model.image" :src="model.image" :alt="model.canonicalName" :kind="model.kind" compact />
            <ObjectArt v-else-if="model.kind === 'scale'" name="body-scale" :size="28" flat />
            <Icon v-else name="watch" :size="18" />
          </span>
          <div class="s-row-main"><span class="s-row-title">{{ model.canonicalName }}</span></div>
          <div class="s-row-control">
            <button class="button secondary compact-btn" type="button" :disabled="hideBusy || !model.deviceKey" @click="restore(model.deviceKey)">{{ a.restoreDevice }}</button>
          </div>
        </div>
        </TransitionGroup>
      </div>
      </FoldTransition>
    </div>

    <div v-if="unknownDeviceDetected && !devicesLoading" class="s-list">
      <div class="diagnostic-panel unknown-device-report" role="status">
        <strong>{{ t.unknownDeviceTitle }}</strong>
        <p>{{ a.unknownShort }}</p>
        <details class="learn-more">
          <summary>{{ a.learnMore }}</summary>
          <p>{{ t.unknownDeviceBodyA }}<strong>{{ t.unknownDeviceNoName }}</strong>{{ t.unknownDeviceBodyB }}</p>
          <p>{{ t.unknownDeviceReport }}</p>
        </details>
        <p v-if="deviceAssignError" class="api-error" role="alert">{{ deviceAssignError }}</p>
        <p v-else-if="deviceAssignMessage" class="hint-line ok">{{ deviceAssignMessage }}</p>
        <!-- 报告随信寄（2026-11-10「写信 = 反馈」）：信纸就地抽出来（2026-11-11 起不用先进信匣），默认附上诊断报告、类型选好「设备」。 -->
        <button type="button" class="button secondary compact-btn write-author" @pointerenter="prefetchAuthorCompose" @focus="prefetchAuthorCompose" @click="openAuthorCompose($event.currentTarget as HTMLElement, 'device')">{{ a.writeToAuthor }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.compact-btn { min-height: 30px; padding: 4px 12px; font-size: var(--fs-xs); }
.write-author { justify-self: start; text-decoration: none; }
/* 悬停高亮是行里面一块圆角的底（四周留几像素），不是撞到边的直角矩形：以前右边硬截在「隐藏」前面、
   左边被外框圆角切掉一角，看着像断了角的选择框。只淡入淡出这层，不动布局。 */
.device-row { position: relative; isolation: isolate; color: inherit; text-decoration: none; }
.device-row::before {
  content: ''; position: absolute; inset: 4px 0 4px 4px; z-index: -1; border-radius: 14px; pointer-events: none;
  background: color-mix(in srgb, var(--ink) 5%, transparent); opacity: 0; transition: opacity var(--dur-fast) ease;
}
a.device-row:hover::before, a.device-row:focus-visible::before { opacity: 1; }
a.device-row:hover .row-chevron { color: var(--ink); transform: translateX(2px); }
.device-art {
  display: grid;
  width: 52px;
  height: 52px;
  flex: 0 0 52px;
  place-items: center;
  overflow: hidden;
  border-radius: 14px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
  color: var(--muted);
}
.device-art :deep(.device-visual) { width: 52px; height: 52px; min-width: 0; min-height: 0; flex: 0 0 52px; border: 0; border-radius: 14px; background: transparent; }
.device-art :deep(.device-visual img) { padding: 5px; }
.learn-more > summary { width: fit-content; color: var(--accent); cursor: pointer; font-size: var(--fs-sm); }
.learn-more[open] > summary { margin-bottom: 6px; color: var(--muted); }
.row-chevron { color: var(--subtle); transition: transform var(--dur-fast) ease, color var(--dur-fast) ease; }
.row-chevron.open { transform: rotate(180deg); }
/* 一台设备一行：整行是链接，「隐藏」是它右边的独立按钮（链接里不能套按钮）。 */
.device-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.device-line > .device-row { min-width: 0; }
.hide-btn {
  margin-right: 12px; padding: 4px 10px; border: 0; border-radius: 999px; background: transparent;
  color: var(--subtle); font: inherit; font-size: var(--fs-xs); cursor: pointer;
  transition: background var(--dur-fast) ease, color var(--dur-fast) ease;
}
/* 问的时候按钮让开、位置留着：撤掉的话左边的状态和箭头会往右跳。 */
.hide-btn.asking { visibility: hidden; }
.hide-btn:hover, .hide-btn:focus-visible { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.hide-confirm { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 0 16px 14px; }
.hide-confirm p { flex: 1 1 16em; margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.5; }
.hide-confirm-actions { display: flex; gap: 8px; }
.hidden-list { margin-top: 10px; }
.hidden-toggle .row-chevron { margin-left: auto; }
.hidden-toggle { width: 100%; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.device-art.small { width: 36px; height: 36px; flex-basis: 36px; border-radius: 10px; }
.device-art.small :deep(.device-visual) { width: 36px; height: 36px; flex-basis: 36px; border-radius: 10px; }
.empty-icon { color: var(--subtle); }
.skeleton-row { min-height: 72px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--ink) 5%, transparent), transparent); background-size: 200% 100%; animation: device-shimmer 1.4s ease-in-out infinite; }
@keyframes device-shimmer { from { background-position: 0 0; } to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton-row { animation: none; } }
</style>

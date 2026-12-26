<script setup lang="ts">
/* 设置页：钱包式卡叠。
 *
 * 总览（/settings）是十张叠着的卡，每张只露出卡头和一句实时状态；点开（/settings/:card）
 * 那张升到最上面摊开，展开后可以左右拖、按按钮或方向键翻到相邻的一张，Esc 回到总览。
 * 各区块的界面和逻辑在 views/settings/sections/，共享状态在 composables/settings/context.ts。 */
import GlassSwitch from '../components/GlassSwitch.vue';
import FoldTransition from '../components/FoldTransition.vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useSectionTour } from '../composables/useTour';
import { useRoute, useRouter } from 'vue-router';
import CardDeck from '../components/deck/CardDeck.vue';
import CardBody from './settings/CardBody.vue';
import ObjectArt from '../components/art/ObjectArt.vue';
import Icon from '../components/Icon.vue';
import AccountConflict from './settings/AccountConflict.vue';
import AuthorByline from '../components/signature/AuthorByline.vue';
import { useSignatureText } from '../components/signature/signature.i18n';
import { provideSettingsContext } from '../composables/settings/context';
import { useDevices } from '../composables/useDevices';
import { useSyncController } from '../composables/useSyncController';
import { useUiScale } from '../composables/useUiScale';
import { cardCloseDestination, historyBackPath } from '../lib/navigation';
import { defaultExportFormat as exportFormat, refreshCardFacts, seenTours } from '../composables/settings/cardFacts';
import { distanceUnit, distanceUnitOptionLabel } from '../lib/units';
import { locale, LOCALE_LABELS, useMessages } from '../i18n';
import { settingsMessages } from './Settings.i18n';
import { deckMessages } from './settings/deck.i18n';
import { labsMessages } from './settings/sections/labs.i18n';
import { syncCardMessages } from './settings/sections/sync.i18n';
import { useServerPush } from '../composables/useServerPush';
import { labFlag } from '../lib/labs';
import { pushMessages } from './settings/sections/push.i18n';
import { useTourText } from '../components/tour/tour.i18n';
import { ALL_CHAPTERS } from '../lib/tour/chapters';
import {
  SETTINGS_CARD_TONES,
  SETTINGS_CARD_IDS,
  isSettingsCardId,
  legacySettingsTarget,
  type SettingsCardId,
} from './settings/cards';

defineOptions({ name: 'Settings' });

const t = useMessages(settingsMessages);
const d = useMessages(deckMessages);
const signatureText = useSignatureText();
const syncCard = useMessages(syncCardMessages);
const labs = useMessages(labsMessages);
const tour = useTourText();
const route = useRoute();
const router = useRouter();
const { statusError, refreshStatus, autoSyncEnabled, autoSyncInterval, setAutoSyncEnabled } = useSyncController();
const { feedback, auth, official, prefs, capability } = provideSettingsContext();
const { dataMessage, dataError } = feedback;
const { loginError, accountConflict, loginConflict, freshStartBusy, accountRecognized, connectionLabel } = auth;
/* 只用高级数据：断开官方授权后，「不是同一个账号」那句也就过时了。 */
const disconnectOfficialForAdvanced = async () => {
  await official.disconnect();
  if (!official.status.value.user_id_masked) loginError.value = null;
};
const { userPrefs, retentionDays } = prefs;
const { currentModels: deviceModels, load: loadDevices } = useDevices();
const { scale } = useUiScale();
/* 「Personal Agent 选项」开着、推送也设好了时，Beta 实验室卡头上多一枚小标：不点开也知道推送开没开。关着时哪儿都没有。 */
const pushLab = labFlag('cloud');
const pushText = useMessages(pushMessages);
const { state: pushState, refresh: refreshPush } = useServerPush();
watch(pushLab, (on) => { if (on) void refreshPush(); }, { immediate: true });
const pushMark = computed(() => {
  const now = pushState.value;
  if (!pushLab.value || !now?.configured) return null;
  if (now.config_error_code || !now.has_secrets) return { tone: 'warn', text: now.config_error_code ? pushText.value.statusBroken : pushText.value.statusNoKey };
  return now.enabled ? { tone: 'ok', text: pushText.value.statusOn } : { tone: 'idle', text: pushText.value.statusOff };
});

/* 展开的是哪张卡：只跟着自己的路由（/settings/:card）走。从卡里点进别的页（账号与设备里的一台设备）时，
   这页还要在形变背后再画一会儿、淡出，那时全局路由已经是设备页、没有 card 参数——以前跟着变成「没展开」，
   展开的卡当场收回成卡叠、底下几张冒出来，形变背后整块背景一下子换掉（闪一下）。离开期间停在离开时那张。 */
const onSettings = () => route.name === 'Settings';
const ownCard = ref<SettingsCardId | null>(isSettingsCardId(route.params.card) ? route.params.card : null);
watch(() => [route.name, route.params.card], () => {
  if (onSettings()) ownCard.value = isSettingsCardId(route.params.card) ? route.params.card : null;
});
const activeId = computed<SettingsCardId | null>(() => ownCard.value);
// Account conflicts need the page-level recovery actions even on a login card.
const loginErrorShownInline = computed(() =>
  (activeId.value === 'account' || activeId.value === 'advanced')
  && !accountConflict.value && !loginConflict.value
  && auth.loginStatus.value.state === 'failed' && loginError.value === auth.loginMessage.value);

watch(activeId, refreshCardFacts, { immediate: true });

const titles = computed<Record<SettingsCardId, string>>(() => ({
  account: d.value.cardAccount,
  sync: syncCard.value.cardTitleUpdates,
  archive: d.value.cardArchive,
  data: d.value.cardData,
  ai: d.value.cardAi,
  display: d.value.cardDisplay,
  labs: labs.value.cardTitle,
  guide: tour.value.cardTitle,
  privacy: d.value.cardPrivacy,
  advanced: d.value.cardAdvanced,
}));

/* 卡头上那一句状态：不点开也能看出每一块现在是什么样。 */
const summaries = computed<Record<SettingsCardId, string>>(() => {
  const overview = capability.capabilityOverview.value;
  return {
    account: accountRecognized.value
      ? d.value.sumAccount(connectionLabel.value, deviceModels.value.length)
      : official.connected.value
        ? d.value.sumAccount(t.value.officialConnected, deviceModels.value.length)
        : d.value.sumAccountOff,
    sync: autoSyncEnabled.value ? d.value.sumSyncOn(autoSyncInterval.value) : d.value.sumSyncOff,
    archive: userPrefs.value?.archive_enabled ? d.value.sumArchiveOn : d.value.sumArchiveOff(retentionDays.value),
    data: overview ? d.value.sumData(capability.capabilityAvailable.value.length, overview.items.length) : d.value.sumDataLoading,
    ai: d.value.sumAi(exportFormat.value.toUpperCase()),
    display: d.value.sumDisplay(LOCALE_LABELS[locale.value], distanceUnitOptionLabel(distanceUnit.value), scale.value),
    labs: labs.value.summary,
    guide: tour.value.seenCount(ALL_CHAPTERS.filter((id) => seenTours.value.has(id)).length, ALL_CHAPTERS.length),
    privacy: d.value.sumPrivacy,
    advanced: d.value.sumAdvanced,
  };
});

const toneColor = (tone: string) => (tone === 'neutral' ? 'var(--glyph-neutral)' : `var(--${tone})`);
/** 内容只有几行的卡：展开后收窄（CardDeck 的 is-narrow）。 */
const NARROW_CARDS: readonly SettingsCardId[] = ['display', 'labs', 'privacy'];
const cards = computed(() => SETTINGS_CARD_IDS.map((id) => ({
  id,
  /* 实验室开着推送时内容多（演示、表单），不收窄。 */
  narrow: NARROW_CARDS.includes(id) && !(id === 'labs' && pushLab.value),
  tone: toneColor(SETTINGS_CARD_TONES[id]),
  title: titles.value[id],
  summary: summaries.value[id],
})));

const openCard = (id: string) => { void router.push(`/settings/${id}`); };
/* 关卡：从卡组打开的回卡组，从别处（概览的「管理」）打开的回那一处。 */
const closeDeck = () => {
  const target = cardCloseDestination(historyBackPath());
  if (target.viaHistory) router.back();
  else void router.push(target.path);
};
let changeSeq = 0;
const changeCard = async (id: string, done: () => void) => {
  const seq = ++changeSeq;
  await router.replace(`/settings/${id}`);
  await nextTick();
  if (seq === changeSeq) done();
};

/* 旧链接（数据健康页的「去重新连接」等）指向 #connection，重新连接的按钮在「账号与设备」卡上。 */
const redirectLegacy = () => {
  if (!onSettings()) return;
  const target = legacySettingsTarget(route.hash, route.query.focus);
  if (target) void router.replace(`/settings/${target}`);
  else if (route.params.card && !activeId.value) void router.replace('/settings');
};
watch(() => [route.hash, route.query.focus, route.params.card], redirectLegacy);

/* 读偏好要等一会儿：等回来时页面可能已经卸载了，那就别再挂监听（R16）。 */
let disposed = false;
onMounted(async () => {
  redirectLegacy();
  void capability.loadCapabilityOverview();
  void loadDevices();
  await prefs.load();
  if (disposed) return;
  await Promise.all([auth.attach(), official.attach()]);
});
/** 卡组总览当前的形态（CardDeck 报上来）：页头说明按它换一句。 */
const deckLayout = ref<'cover' | 'list'>('list');

onUnmounted(() => {
  disposed = true;
  auth.detach();
  official.detach();
});
/* 新手引导：这个板块第一次打开时就地讲一遍（lib/tour/chapters.ts）。 */
useSectionTour('settings', () => route.path === '/settings');
</script>

<template>
  <section class="page settings-page" aria-labelledby="settings-title">
    <header class="page-header">
      <div>
        <h1 id="settings-title">{{ t.title }}</h1>
        <p class="page-intro">{{ deckLayout === 'list' ? d.pageIntro : d.pageIntroDeck }}</p>
      </div>
    </header>

    <div class="alerts">
    <FoldTransition padded><div v-if="statusError" class="alert danger" role="alert">
      <Icon name="warning" :size="15" />{{ statusError }}
      <button type="button" @click="() => refreshStatus()">{{ t.retry }}</button>
    </div></FoldTransition>
    <FoldTransition padded><div v-if="official.accountConflict.value && !loginError" class="alert warning" role="status">
      <Icon name="info" :size="15" />
      <span class="alert-body">
        <template v-if="official.failureConflict.value">
          {{ official.failureText.value }}
          <AccountConflict :pair="official.failureConflict.value" rejected="official" />
        </template>
        <span :class="{ 'alert-note': official.failureConflict.value }">{{ t.newAccountWarning }}</span>
      </span>
      <button type="button" :disabled="freshStartBusy" @click="auth.startFresh">{{ t.freshStart }}</button>
    </div></FoldTransition>
    <FoldTransition padded><div v-if="loginError && !loginErrorShownInline" class="alert danger" role="alert">
      <Icon name="warning" :size="15" />
      <span class="alert-body">
        {{ loginError }}
        <AccountConflict
          v-if="loginConflict"
          :pair="loginConflict"
          rejected="advanced"
          :busy="official.busy.value"
          @disconnect-official="disconnectOfficialForAdvanced"
        />
        <span v-if="accountConflict" class="alert-note">{{ t.newAccountWarning }}</span>
      </span>
      <button v-if="accountConflict" type="button" :disabled="freshStartBusy" @click="auth.startFresh">{{ t.freshStart }}</button>
    </div></FoldTransition>
    <FoldTransition padded><div v-if="dataMessage" class="alert success" role="status"><Icon name="circle-check" :size="15" />{{ dataMessage }}</div></FoldTransition>
    <FoldTransition padded><div v-if="dataError" class="alert danger" role="alert"><Icon name="warning" :size="15" />{{ dataError }}</div></FoldTransition>
    </div>

    <CardDeck :cards="cards" :active-id="activeId" @open="openCard" @close="closeDeck" @change="changeCard" @layout="deckLayout = $event">
      <template #face="{ card, centered }">
        <div :class="['face', { centered }]">
          <ObjectArt :name="`set-${card.id}`" :size="84" flat />
          <div class="face-copy">
            <strong class="face-title">{{ card.title }}</strong>
            <span class="face-summary">{{ card.summary }}</span>
          </div>
          <span class="face-open" aria-hidden="true">{{ d.openCard }}<Icon name="arrow-right" :size="14" /></span>
        </div>
      </template>
      <template #head="{ card, expanded }">
        <ObjectArt :name="`set-${card.id}`" :size="52" flat />
        <div class="card-copy">
          <component :is="expanded ? 'h2' : 'strong'" class="card-title">{{ card.title }}</component>
          <span class="card-summary">{{ card.summary }}</span>
        </div>
      </template>

      <template #quick="{ card }">
        <GlassSwitch
          v-if="card.id === 'sync'"
          :aria-label="d.autoSyncToggle"
          :model-value="autoSyncEnabled"
          @update:model-value="setAutoSyncEnabled(!autoSyncEnabled)"
        />
        <span v-else-if="card.id === 'labs' && pushMark" :class="['cloud-mark', pushMark.tone]" :title="pushText.secTitle">
          <Icon name="send" :size="14" />{{ pushMark.text }}
        </span>
      </template>

      <template #body="{ card }">
        <KeepAlive :max="10">
          <CardBody :key="card.id" :id="card.id" />
        </KeepAlive>
      </template>
    </CardDeck>

    <!-- 作者落款：所有卡片之后，像信的落款；平时看不到，翻到底才在。 -->
    <AuthorByline class="settings-byline" :motto="signatureText.motto" />
  </section>
</template>

<!-- 各区块共用的 s-* 排版基元：全局、随设置页 chunk 加载一次（见文件头注释）。 -->
<style src="./settings/settings-base.css"></style>
<style scoped>
/* 行宽收在 1000px 以内：设置是一行一行的「标签 — 控件」，拉满 1400px 时标签和
   控件隔着半个屏幕，就是之前那种「留白过多」。 */
.page { display: grid; width: 100%; max-width: 1120px; min-width: 0; margin: 0 auto; gap: 18px; }
/* 设置页不裁横向溢出：拖着大卡往外甩、coverflow 两侧的卡都会越过页面的左右边，全局的 overflow-x: clip
   会在页面边上切出一条竖直的硬边（限宽居中以后，这条边就落在窗口中间）。窗口本身（#main-content）仍然裁。 */
.page { overflow-x: visible; }
.page-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; min-width: 0; }
h1, p { margin-top: 0; }
h1 { font-size: 26.5px; font-weight: 700; color: var(--ink); }
.page-intro { margin-bottom: 0; color: var(--muted); font-size: var(--fs-sm); }
.settings-byline { margin-top: 36px; --byline-line: var(--mat-line); --byline-motto-size: var(--fs-sm); --byline-sign-height: 50px; }
/* 间距跟着每条提示走、一起展开收起：没有提示时这一格不占地方。 */
.alerts { display: grid; min-width: 0; margin-bottom: -18px; }
.alerts > .alert { margin-bottom: 18px; }
.alert { display: flex; align-items: flex-start; gap: 7px; padding: 9px 12px; border: 1px solid var(--mat-line); border-radius: var(--radius-sm); background: var(--mat-card); color: var(--muted); font-size: var(--fs-sm); }
.alert.success { color: var(--accent); }
.alert.danger { color: var(--danger); }
.alert button { margin-left: auto; border: 0; background: transparent; color: inherit; cursor: pointer; font-size: var(--fs-sm); }
.alert.warning { color: var(--warning); }
.alert-body { display: grid; gap: 4px; min-width: 0; }
.alert-note { color: var(--muted); }
.alert-body ~ button { flex: none; text-decoration: underline; text-underline-offset: 3px; }
.alert button:disabled { cursor: progress; opacity: .6; }

.card-copy { display: grid; flex: 1 1 auto; min-width: 0; gap: 2px; }
/* 卡包里每张只露出卡头那一段：名字折成两行时放不下摘要，摘要整行让掉，不露半截字。 */
.card-copy:not(:has(h2)) { display: flex; flex-flow: column wrap; justify-content: center; height: calc(var(--fs-lg) * 1.3 + var(--fs-sm) * 1.6 + 4px); overflow: hidden; }
.card-copy:not(:has(h2)) > * { flex: none; width: 100%; }
.card-title { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 650; line-height: 1.3; }
.card-summary { overflow: hidden; color: var(--subtle); font-size: var(--fs-sm); text-overflow: ellipsis; white-space: nowrap; }
.card-body { display: grid; gap: 22px; min-width: 0; }

/* coverflow 里立着的那张卡的正面：图标在上，标题和状态压在下半部。 */
.face { display: flex; height: 100%; flex-direction: column; justify-content: space-between; gap: 12px; }
.face-copy { display: grid; gap: 6px; min-width: 0; }
.face-title { color: var(--ink); font-size: 25px; font-weight: 700; letter-spacing: -.01em; line-height: 1.2; }
.face-summary { color: var(--muted); font-size: var(--fs-sm); line-height: 1.45; }
.face-open { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; padding: 5px 12px; border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); font-size: var(--fs-xs); font-weight: 600;
  opacity: 0; translate: 0 6px; transition: opacity var(--dur-base) ease, translate var(--dur-base) var(--ease-out); }
.face.centered .face-open { opacity: 1; translate: 0 0; }
.card-body > :deep(.s-section + .s-section) { margin-top: 0; }
.cloud-mark { display: inline-flex; max-width: 15em; align-items: center; gap: 5px; padding: 4px 10px; overflow: hidden; border-radius: 999px;
  background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.cloud-mark > svg { flex: none; }
.cloud-mark.ok { color: var(--accent); }
.cloud-mark.warn { color: var(--danger); }
</style>

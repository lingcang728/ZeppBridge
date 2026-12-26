<script setup lang="ts">
/* 账号：一行连接状态（官方授权 · 高级数据，两条各报各的，互不冒充）+ 一个主按钮，
   按钮永远是此刻最该做的那一步。网页登录、手动填写、复制授权链接都在高级卡的「登录方式」。 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import CredentialRecovery from '../../../components/CredentialRecovery.vue';
import Icon from '../../../components/Icon.vue';
import FoldTransition from '../../../components/FoldTransition.vue';
import ModalDialog from '../../../components/ModalDialog.vue';
import WhyHalfColumns from '../../../components/WhyHalfColumns.vue';
import WhyHalfData from '../../../components/WhyHalfData.vue';
import { whyHalfDataMessages } from '../../../components/WhyHalfData.i18n';
import { useSettingsContext } from '../../../composables/settings/context';
import { useSyncController } from '../../../composables/useSyncController';
import { openLetterBoxSheet } from '../../../composables/useLetterBoxSheet';
import { useFirstLetterText } from '../../../components/letters/firstLetter.i18n';
import { mailState } from '../../../services/mailState';
import { revealWeeklyReport } from '../../../lib/revealWeeklyReport';
import { locale, useMessages } from '../../../i18n';
import { CONNECT_ROUTE } from '../../../lib/advancedOnly';
import { openFaq } from '../../../lib/faqLink';
import { linksShown } from '../../../lib/tour/stage';
import { settingsMessages } from '../../Settings.i18n';
import { deckMessages } from '../deck.i18n';
import { accountCardMessages } from './account.i18n';
import { workoutToolsMessages } from '../../../components/WorkoutTools.i18n';

const d = useMessages(deckMessages);
const a = useMessages(accountCardMessages);
const w = useMessages(whyHalfDataMessages);
const t = useMessages(settingsMessages);
const tools = useMessages(workoutToolsMessages);
/* 「为什么有些数据没有？」常驻在这张卡上：只连官方授权的人看到一半数据时，第一个来找的就是这里。
   一条都没连过时，两条连接的对照直接摊在连接按钮上面，先看清再连；连上任意一条就收回这个入口。
   两边的状态都读到了才算「没连」，连着的人不会先闪一下对照。 */
const whyOpen = ref(false);
const { appStatus, isSyncing, syncProgress, dataReady, pickUpReady } = useSyncController();
const router = useRouter();
const route = useRoute();
/* 第一封来信里的「两条连接各能拿到什么」带着 ?why=1 过来：直接把那张对照摊开。 */
watch(() => route.query.why, (value) => { if (value === '1' && route.path === CONNECT_ROUTE) whyOpen.value = true; }, { immediate: true });

/* 第一次使用（体验评估 #1）：刚连上账号的人停在这张卡里，要看得到第一次同步走到哪了、下一步去哪。
   同步中：连上了、正在取第几项；取到数据以后：第一封来信寄到了就去读它（从这颗按钮长出信匣），没有就去概览看「这一周」。
   以后的同步不再出这一行。 */
const letter = useFirstLetterText();
const firstButton = ref<HTMLElement | null>(null);
const firstSyncing = computed(() => isSyncing.value && !appStatus.value?.last_cloud_sync_at);
const firstReady = computed(() => dataReady.value.phase === 'ready' && dataReady.value.firstRun && !isSyncing.value);
const hasFirstLetter = computed(() => firstReady.value && mailState.first);
const firstLine = computed(() => {
  if (firstReady.value) return d.value.firstReady;
  const progress = syncProgress.value;
  return progress ? d.value.firstSyncing(progress.current, progress.total) : d.value.firstSyncingPlain;
});
const goOverview = () => {
  if (firstReady.value) pickUpReady('pickup');
  void router.push('/').then(() => revealWeeklyReport());
};

const {
  connected, configuredOnly, needsReauth, accountRecognized, loginBusy, loginInProgress, loginStatus, loginMessage,
  startLogin, cancelLogin, recoverCredentials, manualAuthBusy, verifyAndSync, clearAuth,
} = useSettingsContext().auth;
const official = useSettingsContext().official;

const name = computed(() =>
  official.status.value.nickname?.trim() || official.status.value.user_id_masked
  || appStatus.value?.masked_user_id || a.value.accountFallback);
const initial = computed(() => name.value.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || 'Z');

const officialState = computed(() => {
  if (official.waiting.value) return a.value.stWaiting;
  if (official.connected.value) return a.value.stOn;
  return official.needsReauth.value ? a.value.stReauth : a.value.stOff;
});
const advancedState = computed(() => {
  if (loginInProgress.value) return a.value.stSigningIn;
  if (connected.value) return a.value.stOn;
  if (needsReauth.value) return a.value.stReauth;
  if (configuredOnly.value) return a.value.stUnverified;
  return loginStatus.value.state === 'failed' ? a.value.stFailed : a.value.stOff;
});
const statusLine = computed(() => [a.value.official(officialState.value), a.value.advanced(advancedState.value)].join(' · '));
const anyConnected = computed(() => official.connected.value || accountRecognized.value);
const pendingSave = computed(() => Boolean(official.status.value.credential_recovery));
const compareOpen = computed(() => linksShown.value || !pendingSave.value && Boolean(appStatus.value) && official.known.value && !anyConnected.value && !official.needsReauth.value && !needsReauth.value);

/** 只放一个按钮：官方没连先连官方；官方好了，再看高级数据要不要验证或登录。 */
type Action = { label: string; primary: boolean; disabled: boolean; run: () => unknown };
const action = computed<Action | null>(() => {
  // Starting another login here would discard the pending authorization.
  if (pendingSave.value) return null;
  if (official.waiting.value) return { label: a.value.cancel, primary: false, disabled: official.busy.value, run: official.cancel };
  if (!official.connected.value) {
    return { label: official.needsReauth.value ? a.value.reauth : a.value.connect, primary: true, disabled: official.busy.value, run: official.start };
  }
  if (loginInProgress.value) return { label: a.value.cancel, primary: false, disabled: loginBusy.value, run: cancelLogin };
  if (configuredOnly.value) return { label: a.value.verify, primary: false, disabled: isSyncing.value, run: verifyAndSync };
  if (!connected.value) return { label: a.value.connectAdvanced, primary: false, disabled: loginBusy.value, run: startLogin };
  return null;
});
</script>

<template>
  <section id="account-section" class="s-section" aria-labelledby="account-title">
    <div class="s-section-head"><h3 id="account-title">{{ d.secAccount }}</h3></div>
    <div class="s-list">
      <FoldTransition padded><div v-if="firstSyncing || firstReady" class="s-row first-run" role="status">
        <span :class="['first-dot', { done: firstReady }]" aria-hidden="true"></span>
        <div class="s-row-main"><span class="s-row-title">{{ firstLine }}</span></div>
        <div class="s-row-control">
          <button ref="firstButton" :class="['button', firstReady ? 'primary' : 'secondary']" type="button"
            @click="hasFirstLetter ? openLetterBoxSheet(firstButton, 'letters') : goOverview()">{{ hasFirstLetter ? letter.read : d.goOverview }}</button>
        </div>
      </div></FoldTransition>
      <FoldTransition padded><div v-if="compareOpen" class="s-row is-block compare" data-tour="links"><WhyHalfColumns /></div></FoldTransition>
      <div class="s-row">
        <span class="account-avatar" :class="{ muted: !anyConnected }" aria-hidden="true">{{ initial }}</span>
        <div class="s-row-main">
          <span class="s-row-title">{{ name }}</span>
          <span class="s-row-sub">{{ statusLine }}</span>
        </div>
        <div v-if="action" class="s-row-control">
          <button :class="['button', action.primary ? 'primary' : 'secondary']" type="button" :disabled="action.disabled" @click="action.run">
            {{ action.label }}
          </button>
        </div>
      </div>
      <!-- 官方授权在等浏览器那边：说清楚会自动连上，也给一个马上去查的按钮（浏览器显示已授权、这里还在等的时候）。 -->
      <FoldTransition padded><div v-if="official.waiting.value" class="s-row">
        <div class="s-row-main"><span class="s-row-sub">{{ a.waitingHint }}</span><button type="button" class="why-link" @click="openFaq('relay', locale)">{{ t.officialWhy }}</button></div>
        <div class="s-row-control">
          <!-- 浏览器没打开授权页（#156）：复制链接自己粘到浏览器里，比「立即检查」要紧。 -->
          <button v-if="official.browserTrouble.value" class="button primary" type="button" @click="official.copyLink">
            <Icon :name="official.linkCopied.value ? 'check' : 'link'" :size="14" />{{ official.linkCopied.value ? t.linkCopied : t.copyAuthLink }}
          </button>
          <button class="button secondary" type="button" :disabled="official.checking.value" @click="official.checkNow">{{ a.checkNow }}</button>
        </div>
      </div></FoldTransition>
      <FoldTransition padded><div v-if="!compareOpen" class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ w.title }}</span>
          <span class="s-row-sub">{{ a.whySub }}</span>
        </div>
        <div class="s-row-control">
          <button class="pill-button" type="button" @click="whyOpen = true">{{ a.learnMore }}</button>
        </div>
      </div></FoldTransition>
      <!--
        「退出账号」放在这里，而不是埋在高级里。
        两个人在 Reddit 上问同一句话：「我怎么退出？找不到 logout 按钮。」
        （p71rsj2、p7497lq）后端 `clear_auth` 本来就只清凭据、保留本机历史。
      -->
      <FoldTransition padded><div v-if="appStatus?.auth_configuration_present || appStatus?.configured" class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.logoutTitle }}</span>
          <span class="s-row-sub">{{ a.logoutSub }}</span>
        </div>
        <div class="s-row-control">
          <button class="button danger-button" type="button" @click="clearAuth">{{ a.logoutShort }}</button>
        </div>
      </div></FoldTransition>
      <p v-if="appStatus?.auth_configuration_present && !appStatus?.credential_available" class="s-note" role="status">{{ tools.credentialHint }}</p>
    </div>
    <FoldTransition><p v-if="official.failureText.value" class="api-error" role="alert"><Icon name="info" :size="13" />{{ official.failureText.value }}</p></FoldTransition>
    <CredentialRecovery v-if="official.status.value.credential_recovery"
      :recovery="official.status.value.credential_recovery" :busy="official.busy.value"
      @retry="official.recover" @discard="official.cancel" />
    <CredentialRecovery v-if="loginStatus.credential_recovery" kind="advanced"
      :recovery="loginStatus.credential_recovery" :busy="loginBusy || manualAuthBusy"
      @retry="recoverCredentials" @discard="cancelLogin" />
    <FoldTransition><p v-if="official.waiting.value && official.waitingText.value" class="hint-line" role="status"><Icon name="info" :size="13" />{{ official.waitingText.value }}</p></FoldTransition>
    <!-- 等了 45 秒还没领到：多半是浏览器连不上回调地址 zeppbridge.pages.dev（#160）。 -->
    <FoldTransition><p v-if="official.waiting.value && official.callbackSlow.value && !official.browserTrouble.value" class="hint-line" role="status"><Icon name="info" :size="13" />{{ t.officialCallbackSlow }}</p></FoldTransition>
    <FoldTransition>
      <p v-if="loginInProgress && loginMessage" class="hint-line"><Icon name="info" :size="13" />{{ loginMessage }}</p>
      <p v-else-if="loginStatus.state === 'failed' && loginMessage" class="api-error" role="alert"><Icon name="info" :size="13" />{{ loginMessage }}</p>
    </FoldTransition>
    <ModalDialog v-if="whyOpen" labelledby="why-half-title" :max-width="760" @close="whyOpen = false">
      <div class="why-dialog">
        <WhyHalfData title-id="why-half-title" />
        <footer><button class="button primary" type="button" @click="whyOpen = false">{{ w.close }}</button></footer>
      </div>
    </ModalDialog>
  </section>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
/* 第一次同步那一行：同步中是一颗呼吸的强调色圆点，取到数据以后定住。 */
.first-run { background: color-mix(in srgb, var(--accent) 7%, transparent); }
.first-dot { flex: none; width: 9px; height: 9px; margin: 0 14px 0 13px; border-radius: 50%; background: var(--accent); animation: first-breathe 1.6s ease-in-out infinite; }
.first-dot.done { animation: none; }
@keyframes first-breathe { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .first-dot { animation: none; } }
.account-avatar {
  display: grid;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  place-items: center;
  border-radius: 11px;
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-display, inherit);
  font-size: var(--fs-lg);
  font-weight: 700;
}
.why-dialog { padding: 20px; }
.why-dialog footer { display: flex; justify-content: flex-end; margin-top: 24px; }
.why-dialog footer .button { min-height: 44px; min-width: 110px; }
.account-avatar.muted { background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--subtle); }
</style>

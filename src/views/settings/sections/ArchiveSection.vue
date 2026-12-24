<script setup lang="ts">
/* 「归档与存储」卡：保留多久（含「一直保留」= 长期归档）、本机占用、补全更早的历史、备份入口。
 * 补拉的起点、自动续传、估算和覆盖账本都在「明细」里（HistoryArchivePanel）。 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import HistoryArchivePanel from '../../../components/HistoryArchivePanel.vue';
import KintsugiCalendar from '../../../components/archive/KintsugiCalendar.vue';
import TakeAllRow from './TakeAllRow.vue';
import Icon from '../../../components/Icon.vue';
import TransferChoice from '../../../components/transfer/TransferChoice.vue';
import TransferPage from '../../../components/transfer/TransferPage.vue';
import { transferMessages } from '../../../components/transfer/transfer.i18n';
import CsvExportRow from './CsvExportRow.vue';
import FitArchiveRow from './FitArchiveRow.vue';
import SegmentTrack from '../../../components/SegmentTrack.vue';
import { useSettingsContext } from '../../../composables/settings/context';
import { useHistoryBackfill } from '../../../composables/useHistoryBackfill';
import { useSyncController } from '../../../composables/useSyncController';
import { backend, isDesktop, toUserMessage } from '../../../lib/bridge';
import { formatBytes, formatWhen } from '../../../lib/format';
import { useMessages } from '../../../i18n';
import { settingsMessages } from '../../Settings.i18n';
import { archiveCardMessages } from './archive.i18n';
import { ownShort } from '../../../lib/shortLabel';
import { confirmDialog } from '../../../composables/useConfirm';

const t = useMessages(settingsMessages);
const a = useMessages(archiveCardMessages);
const router = useRouter();
const { appStatus } = useSyncController();
const { feedback, prefs } = useSettingsContext();
const { userPrefs, retentionDays, retentionCutoffDate, storageEstimate, savePrefs, applyPrefsChange } = prefs;

const backfill = useHistoryBackfill(() => userPrefs.value, applyPrefsChange);
const { ledger, busy, remaining, stopRequested, isSyncing, fromDate, wouldBeCleanedUp, stopReasonText, customMin } = backfill;

const FOREVER = 'forever';
const keepItems = computed(() => [
  ...[30, 90, 180].map((days) => ({ value: days, label: t.value.days(days) })),
  { value: 365, label: a.value.year },
  // 葡语五项加起来比这一行宽 2px：放不下时「永久」退到短名（SegmentTrack 的回退梯子）。
  { value: FOREVER, label: a.value.forever, short: ownShort(archiveCardMessages, (tree) => tree.foreverShort) },
]);
const keepChoice = computed<number | string>(() => (userPrefs.value?.archive_enabled ? FOREVER : retentionDays.value));
const keepSub = computed(() => (keepChoice.value === FOREVER ? a.value.keepForeverSub : t.value.retentionCutoff(retentionCutoffDate.value)));

const keepBusy = ref(false);
const pickKeep = async (value: string | number) => {
  const current = userPrefs.value;
  if (!current || keepBusy.value || value === keepChoice.value) return;
  if (value === FOREVER) {
    await backfill.toggleArchive();
    return;
  }
  const days = Number(value);
  if (!current.archive_enabled) {
    retentionDays.value = days;
    await savePrefs();
    return;
  }
  /* 从「一直保留」退回某个天数 = 关掉长期归档并换保留期：一次写进去，只问一次。 */
  if (!(await confirmDialog({ text: backfill.t.value.confirmDisableArchive, confirm: 'change', danger: true }))) return;
  keepBusy.value = true;
  try {
    applyPrefsChange(await backend.setUserPrefs(days, current.history_sync_days, false));
  } catch (error) {
    feedback.dataError.value = toUserMessage(error, t.value.prefsSaveFailed);
  } finally {
    keepBusy.value = false;
  }
};

const size = computed(() => {
  const bytes = storageEstimate.value?.database_bytes ?? appStatus.value?.storage?.database_bytes;
  return typeof bytes === 'number' && bytes > 0 ? formatBytes(bytes) : null;
});
const since = computed(() => {
  const earliest = appStatus.value?.coverage?.earliest_day;
  return earliest ? a.value.sizeSince(earliest.slice(0, 7)) : a.value.sizeEmpty;
});

const filledSub = computed(() => {
  const months = (ledger.value?.streams ?? [])
    .map((stream) => stream.persisted_from)
    .filter((from): from is string => Boolean(from))
    .map((from) => from.slice(0, 7))
    .sort();
  if (!months.length) return a.value.neverFilled;
  return remaining.value > 0 ? a.value.filledToLeft(months[0], remaining.value) : a.value.filledTo(months[0]);
});
const detailsOpen = ref(false);
/* 金继月历上点「补上它」：起点改成那个月，明细跟着打开——进度、出错原因都在那里。 */
const fillFrom = (month: string) => {
  detailsOpen.value = true;
  void backfill.fillFrom(month);
};
const runDisabled = computed(() => busy.value || isSyncing.value || !fromDate.value || wouldBeCleanedUp.value || Boolean(stopReasonText.value));

const latestBackup = ref<string | null>(null);
onMounted(async () => {
  if (!isDesktop()) return;
  try {
    const list = await backend.listBackups();
    const stamps = list.map((item) => item.created_at).sort();
    latestBackup.value = stamps[stamps.length - 1] ?? null;
  } catch {
    latestBackup.value = null;
  }
});
const backupSub = computed(() => {
  const when = formatWhen(latestBackup.value);
  return when ? a.value.backupLatest(when) : a.value.backupNone;
});
const move = useMessages(transferMessages);
/* 换机与重装就在这张卡里打开：先问带走还是恢复，选了才换成那一页。 */
const choosing = ref(false);
const transferRow = ref<HTMLElement | null>(null);
const transferMode = ref<'take' | 'restore' | null>(null);
const chooseTransfer = (mode: 'take' | 'restore') => { choosing.value = false; transferMode.value = mode; };
const openBackup = () => { void router.push({ path: '/settings/advanced', hash: '#backup' }); };
</script>

<template>
  <TransferPage v-if="transferMode" v-model:mode="transferMode" @back="transferMode = null" />
  <template v-else>
  <section class="s-section" aria-labelledby="keep-title">
    <div class="s-section-head"><h3 id="keep-title">{{ a.secKeep }}</h3></div>
    <div class="s-list">
      <div class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.keepTitle }}</span>
          <span class="s-row-sub">{{ keepSub }}</span>
        </div>
        <div class="s-row-control">
          <SegmentTrack
            compact
            :items="keepItems"
            :model-value="keepChoice"
            :disabled="!userPrefs || keepBusy || busy"
            :aria-label="t.retentionAria"
            @update:model-value="pickKeep"
          />
        </div>
      </div>
      <div class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.sizeTitle }}</span>
          <span class="s-row-sub">{{ since }}</span>
        </div>
        <div class="s-row-control"><span class="s-value">{{ size ?? '—' }}</span></div>
      </div>
    </div>
  </section>

  <section class="s-section" aria-labelledby="history-title">
    <div class="s-section-head"><h3 id="history-title">{{ a.secHistory }}</h3></div>
    <div class="s-list">
      <div class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.fillTitle }}</span>
          <span class="s-row-sub">{{ filledSub }}</span>
        </div>
        <div class="s-row-control s-actions">
          <button class="button secondary" type="button" :aria-expanded="detailsOpen" aria-controls="archive-details" @click="detailsOpen = !detailsOpen">
            {{ a.details }}
          </button>
          <button v-if="busy" class="button secondary" type="button" :disabled="stopRequested" @click="backfill.stopBackfill">
            {{ stopRequested ? backfill.t.value.stopping : backfill.t.value.stopBackfill }}
          </button>
          <button class="button primary" type="button" :disabled="runDisabled" @click="backfill.runBackfill">
            {{ busy ? backfill.t.value.backfilling : (remaining > 0 ? backfill.t.value.continueBackfill : backfill.t.value.startBackfill) }}
          </button>
        </div>
      </div>
      <div v-if="ledger" class="s-row is-block">
        <KintsugiCalendar
          :months="ledger.months ?? []"
          :earliest="customMin"
          :busy="busy || isSyncing"
          :t="a"
          @fill="fillFrom"
        />
      </div>
      <div v-if="detailsOpen" id="archive-details" class="details-rows">
        <HistoryArchivePanel :state="backfill" :prefs="userPrefs" />
      </div>
    </div>
  </section>

  <section class="s-section" aria-labelledby="move-title">
    <div class="s-section-head"><h3 id="move-title">{{ a.secMove }}</h3></div>
    <div class="s-list">
      <button class="s-row nav-row" type="button" @click="openBackup">
        <span class="nav-icon"><Icon name="clock" :size="20" /></span>
        <span class="s-row-main">
          <span class="s-row-title">{{ a.backupTitle }}</span>
          <span class="s-row-sub">{{ backupSub }}</span>
        </span>
        <Icon name="chevron-right" :size="18" />
      </button>
      <button ref="transferRow" class="s-row nav-row" type="button" @click="choosing = true">
        <span class="nav-icon"><Icon name="export" :size="20" /></span>
        <span class="s-row-main">
          <span class="s-row-title">{{ move.title }}</span>
          <span class="s-row-sub">{{ move.rowSub }}</span>
        </span>
        <Icon name="chevron-right" :size="18" />
      </button>
    </div>
  </section>

  <section class="s-section" aria-labelledby="export-title">
    <div class="s-section-head"><h3 id="export-title">{{ a.secExport }}</h3></div>
    <div class="s-list">
      <FitArchiveRow />
      <CsvExportRow />
      <TakeAllRow />
    </div>
  </section>
  </template>
  <TransferChoice v-if="choosing" :origin="transferRow" @close="choosing = false" @choose="chooseTransfer" />
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.s-value { color: var(--ink); font-family: var(--font-mono); font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.s-actions { flex-wrap: nowrap; }
/* 整行可点、通往另一页的行。 */
.nav-row { width: 100%; border: 0; background: transparent; color: var(--ink); font: inherit; text-align: start; cursor: pointer; transition: background-color var(--dur-fast) ease; }
.nav-row:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.nav-row:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.nav-row > :last-child { flex: none; color: var(--muted); }
.nav-icon { display: grid; width: 40px; height: 40px; flex: none; place-items: center; border-radius: 12px; background: color-mix(in srgb, var(--ink) 6%, transparent); box-shadow: inset 0 0 0 1px var(--mat-line); }
/* 明细几行缩进一点、底色淡一层，看得出它们属于上面那一行；仍是同一块列表里的细线行。 */
.details-rows { display: grid; background: color-mix(in srgb, var(--ink) 3%, transparent); }
.details-rows > :deep(.s-row) { padding-left: 34px; }
</style>

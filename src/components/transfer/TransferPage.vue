<script setup lang="ts">
/* 换机与重装：在「归档与存储」卡里就地打开的一页。左边一只档案夹，右边是带走的东西或核对的结果。 */
import { computed } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import GlassSwitch from '../GlassSwitch.vue';
import Icon from '../Icon.vue';
import SegmentTrack from '../SegmentTrack.vue';
import FoldTransition from '../FoldTransition.vue';
import { useTransfer } from '../../composables/useTransfer';
import { formatBytes, formatDate, formatNumber } from '../../lib/format';

const props = defineProps<{ mode: 'take' | 'restore' }>();
const emit = defineEmits<{ back: []; 'update:mode': [mode: 'take' | 'restore'] }>();

const {
  t, summary, pending, preview, withPreferences, busy, error, note, tooNew,
  exportPackage, pickPackage, replaceAndRestart, restart, cancelRestore,
} = useTransfer();

const modes = computed(() => [
  { value: 'take' as const, label: t.value.take },
  { value: 'restore' as const, label: t.value.restore },
]);
const count = (value: number | undefined) => (typeof value === 'number' ? formatNumber(value) : '—');
const day = (value: string | null | undefined) => (value ? formatDate(value, 'auto') : '—');

/** 档案夹下面那两行：带走时是本机的大小，恢复时是换机包的日期。 */
const caption = computed(() => {
  if (props.mode === 'take') return { big: summary.value?.bytes ? formatBytes(summary.value.bytes) : '—', small: day(new Date().toISOString()) };
  return preview.value ? { big: day(preview.value.created_at), small: t.value.fromVersion(preview.value.app_version) } : null;
});
const rows = computed(() => {
  const from = preview.value;
  if (!from) return [];
  return [
    { key: 'workouts', label: t.value.workouts, from: count(from.table_counts.workouts), here: count(from.current_table_counts.workouts) },
    { key: 'nights', label: t.value.nights, from: count(from.table_counts.sleep_sessions), here: count(from.current_table_counts.sleep_sessions) },
  ];
});
</script>

<template>
  <section class="transfer" aria-labelledby="transfer-title">
    <button type="button" class="transfer-back" @click="emit('back')"><Icon name="arrow-left" :size="16" />{{ t.back }}</button>
    <div class="transfer-head">
      <h3 id="transfer-title">{{ t.title }}</h3>
      <SegmentTrack :items="modes" :model-value="mode" :disabled="Boolean(busy)" :aria-label="t.modeAria" @update:model-value="emit('update:mode', $event)" />
    </div>

    <div class="transfer-body">
      <figure :class="['transfer-folder', { 'is-empty': mode === 'restore' && !preview && !pending }]">
        <ObjectArt name="folder-archive" :size="220" />
        <figcaption v-if="caption"><strong>{{ caption.big }}</strong><span>{{ caption.small }}</span></figcaption>
      </figure>

      <Transition name="side" mode="out-in">
      <div v-if="mode === 'take'" key="take" class="transfer-side">
        <div class="s-list">
          <div class="s-row">
            <div class="s-row-main">
              <span class="s-row-title">{{ t.library }}</span>
              <span class="s-row-sub">{{ summary && !summary.bytes ? t.empty : t.libraryHas(count(summary?.workouts), count(summary?.nights)) }}</span>
            </div>
            <Icon class="transfer-check" name="check" :size="18" />
          </div>
          <div v-if="summary?.photos" class="s-row">
            <div class="s-row-main">
              <span class="s-row-title">{{ t.photos }}</span>
              <span class="s-row-sub">{{ t.photoCount(count(summary.photos)) }}</span>
            </div>
            <Icon class="transfer-check" name="check" :size="18" />
          </div>
          <div class="s-row">
            <div class="s-row-main">
              <span id="transfer-prefs" class="s-row-title">{{ t.prefs }}</span>
              <span class="s-row-sub">{{ t.prefsSub }}</span>
            </div>
            <GlassSwitch v-model="withPreferences" :disabled="Boolean(busy)" aria-labelledby="transfer-prefs" />
          </div>
        </div>
        <div class="transfer-notes">
          <p>{{ t.signIn }}</p>
          <p class="warn">{{ t.notEncrypted }}</p>
        </div>
        <FoldTransition>
          <p v-if="error" class="transfer-note bad" role="alert">{{ error }}</p>
          <p v-else-if="note" class="transfer-note good" role="status"><Icon name="check" :size="14" />{{ note }}</p>
        </FoldTransition>
        <div class="transfer-actions">
          <button type="button" class="button primary" :disabled="Boolean(busy) || !summary?.bytes" @click="exportPackage">
            {{ busy === 'export' ? t.saving : t.save }}
          </button>
        </div>
      </div>

      <div v-else-if="pending" key="pending" class="transfer-side">
        <div class="transfer-lead"><strong>{{ t.waiting }}</strong><span>{{ t.waitingSub }}</span></div>
        <p v-if="error" class="transfer-note bad" role="alert">{{ error }}</p>
        <div class="transfer-actions">
          <button type="button" class="button secondary" :disabled="Boolean(busy)" @click="cancelRestore">{{ t.cancel }}</button>
          <button type="button" class="button primary" :disabled="Boolean(busy)" @click="restart">{{ t.restart }}</button>
        </div>
      </div>

      <div v-else-if="preview" key="preview" class="transfer-side">
        <table class="transfer-table">
          <thead><tr><td></td><th scope="col">{{ t.inPackage }}</th><th scope="col">{{ t.onThisPc }}</th></tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.key"><th scope="row">{{ row.label }}</th><td class="lead">{{ row.from }}</td><td>{{ row.here }}</td></tr>
          </tbody>
        </table>
        <div class="s-list">
          <div class="s-row">
            <span class="s-row-title">{{ t.since }}</span>
            <span class="s-row-control">{{ day(preview.coverage.earliest_sample_at) }}</span>
          </div>
          <div class="s-row">
            <span class="s-row-title">{{ t.until }}</span>
            <span class="s-row-control">{{ day(preview.coverage.latest_sample_at) }}</span>
          </div>
          <div v-if="preview.photos" class="s-row">
            <span class="s-row-title">{{ t.photos }}</span>
            <span class="s-row-control">{{ t.photoCount(count(preview.photos)) }}</span>
          </div>
          <div v-if="preview.has_preferences" class="s-row">
            <div class="s-row-main">
              <span id="transfer-prefs-in" class="s-row-title">{{ t.prefs }}</span>
              <span class="s-row-sub">{{ t.prefsSub }}</span>
            </div>
            <GlassSwitch v-model="withPreferences" :disabled="Boolean(busy)" aria-labelledby="transfer-prefs-in" />
          </div>
        </div>
        <div class="transfer-notes"><p :class="{ warn: tooNew }">{{ tooNew ? t.newer : t.replaceNote }}</p></div>
        <p v-if="error" class="transfer-note bad" role="alert">{{ error }}</p>
        <div class="transfer-actions">
          <button type="button" class="button secondary" :disabled="Boolean(busy)" @click="pickPackage">{{ t.pickAnother }}</button>
          <button type="button" class="button primary" :disabled="Boolean(busy) || tooNew" @click="replaceAndRestart">
            {{ busy === 'stage' ? t.replacing : t.replace }}
          </button>
        </div>
      </div>

      <div v-else key="start" class="transfer-side is-start">
        <button type="button" class="button primary" :disabled="Boolean(busy)" @click="pickPackage">{{ busy === 'inspect' ? t.checking : t.pick }}</button>
        <p class="transfer-hint">{{ t.pickHint }}</p>
        <p v-if="error" class="transfer-note bad" role="alert">{{ error }}</p>
      </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.transfer { display: grid; gap: 18px; min-width: 0; }
.transfer-back { display: inline-flex; justify-self: start; align-items: center; gap: 8px; padding: 6px 12px 6px 8px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font-size: var(--fs-sm); cursor: pointer; }
.transfer-back:hover { background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); }
.transfer-back:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.transfer-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 20px; padding: 0 4px 16px; border-bottom: 1px solid var(--mat-line); }
h3 { margin: 0; color: var(--ink); font-size: var(--fs-xl); font-weight: 700; }
.transfer-body { display: grid; grid-template-columns: minmax(200px, 280px) minmax(0, 1fr); align-items: center; gap: 24px 36px; }
.transfer-folder { display: grid; justify-items: center; gap: 14px; margin: 0; }
.transfer-folder.is-empty { opacity: .72; }
figcaption { display: grid; justify-items: center; gap: 2px; text-align: center; }
figcaption strong { font-size: var(--fs-2xl); font-variant-numeric: tabular-nums; }
figcaption span { color: var(--muted); font-size: var(--fs-sm); }
.transfer-side { display: grid; gap: 14px; min-width: 0; }
.side-enter-active { transition: opacity .24s ease-out; }
.side-leave-active { transition: opacity .13s ease-in; }
.side-enter-from, .side-leave-to { opacity: 0; }
.transfer-side.is-start { justify-items: start; }
.transfer-check { margin: 0 12px; color: var(--accent); }
.transfer-notes { display: grid; gap: 4px; padding: 0 4px; }
.transfer-notes p, .transfer-hint { margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }
.transfer-notes .warn { color: var(--warning); }
.transfer-note { display: flex; align-items: center; gap: 6px; margin: 0; padding: 0 4px; font-size: var(--fs-sm); }
.transfer-note.good { color: var(--accent); }
.transfer-note.bad { color: var(--danger); }
.transfer-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; }
.transfer-lead { display: grid; gap: 4px; }
.transfer-lead strong { font-size: var(--fs-lg); }
.transfer-lead span { color: var(--muted); font-size: var(--fs-sm); }
.transfer-table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.transfer-table th, .transfer-table td { padding: 8px 16px; text-align: end; }
.transfer-table th { color: var(--muted); font-size: var(--fs-sm); font-weight: 500; }
.transfer-table [scope='row'] { color: var(--ink); font-size: var(--fs-md); text-align: start; }
.transfer-table td { color: var(--muted); font-size: var(--fs-lg); }
.transfer-table .lead { color: var(--ink); font-weight: 700; }
.s-row-control { color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
@media (max-width: 820px) {
  .transfer-body { grid-template-columns: minmax(0, 1fr); }
}
</style>

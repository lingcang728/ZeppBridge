<script setup lang="ts">
/* 数据健康页最上面：把这一页的情况连同检查办法一起复制给本机的 Agent。
   提示词自带一份快照（只有状态、条数和日期，没有健康读数），没连 MCP 的 Agent 也能查。 */
import { computed, onMounted, ref } from 'vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import { copyTextToClipboard } from '../../composables/useAiHandoff';
import { useBriefNote } from '../../composables/settings/useBriefNote';
import { backend } from '../../lib/bridge';
import type { DataHealth, StageState } from '../../types';
import { useMessages } from '../../i18n';
import { agentCheckMessages } from './agentCheck.i18n';

const props = defineProps<{ health: DataHealth }>();
const t = useMessages(agentCheckMessages);

const cli = ref('');
onMounted(async () => {
  cli.value = (await backend.getMcpSidecar().catch(() => null))?.cli_path ?? '';
});

const stage = ({ state, error_kind }: StageState) => (error_kind ? `${state} (${error_kind})` : state);
const snapshot = computed(() => {
  const { database, timings, streams } = props.health;
  return JSON.stringify({
    last_cloud_sync_at: timings.last_cloud_sync_at ?? null,
    last_cloud_sync_outcome: timings.last_cloud_sync_outcome ?? null,
    newest_sample_at: timings.newest_sample_at ?? null,
    pending_normalization: database.pending_normalization,
    normalizer_replay_pending: database.normalizer_replay_pending ?? false,
    last_integrity_check: database.last_integrity_check ?? null,
    streams: streams.map(({ stream, cadence, fetch, parse, write, raw_records, canonical_records, coverage }) => ({
      stream, cadence, fetch: stage(fetch), parse: stage(parse), write: stage(write), raw_records, canonical_records,
      window_days: coverage.window_days, observed_days: coverage.observed_days, gap_total: coverage.gap_total, gap_dates: coverage.gap_dates,
      latest_observed_at: coverage.latest_observed_at ?? null,
    })),
  }, null, 1);
});
const prompt = computed(() => t.value.prompt(cli.value, props.health.generated_at, snapshot.value));

const note = ref<{ ok: boolean; text: string } | null>(null);
useBriefNote(note, null, (value) => !!value?.ok);
const copy = async () => {
  try {
    await copyTextToClipboard(prompt.value);
    note.value = { ok: true, text: t.value.copied };
  } catch {
    note.value = { ok: false, text: t.value.copyFailed };
  }
};
</script>

<template>
  <section class="agent-card" aria-labelledby="agent-check-title">
    <div class="agent-row">
      <div class="agent-main">
        <h2 id="agent-check-title">{{ t.title }}</h2>
        <p>{{ t.lead }}</p>
      </div>
      <button class="button primary" type="button" @click="copy"><Icon name="copy" :size="15" />{{ t.copy }}</button>
    </div>
    <FoldTransition>
      <p v-if="note" :class="['agent-note', { bad: !note.ok }]" :role="note.ok ? 'status' : 'alert'">{{ note.text }}</p>
    </FoldTransition>
    <details>
      <summary>{{ t.preview }}</summary>
      <pre tabindex="0">{{ prompt }}</pre>
    </details>
  </section>
</template>

<style scoped>
.agent-card { padding: 20px 24px 16px; border-radius: var(--radius-lg); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.agent-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 24px; }
.agent-main { flex: 1 1 16rem; min-width: 0; }
.agent-main h2 { margin: 0; color: var(--ink); font-size: var(--fs-2xl); font-weight: 600; }
.agent-main p { margin: 4px 0 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.6; }
.agent-note { margin: 0; padding-top: 10px; color: var(--accent); font-size: var(--fs-sm); }
.agent-note.bad { color: var(--danger); }
summary { width: fit-content; margin-top: 10px; padding: 4px 0; color: var(--muted); font-size: var(--fs-xs); }
summary:hover { color: var(--ink); }
pre { max-height: 260px; margin: 8px 0 6px; padding: 14px 16px; overflow: auto; border-radius: var(--radius-sm); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow);
  color: var(--ink); font-family: var(--font-sans); font-size: var(--fs-xs); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
</style>

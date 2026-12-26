<script setup lang="ts">
/* MCP（3.1.2 起界面叫「本地 AI」）：一句话说清是什么，连接按钮，工具名做成小标签。
 *
 * 以前这里有六段说明（跳过提示、和「交给 AI」的比较、为什么不写教程、工具列表、
 * 分发方式…），配置步骤本来就是让用户把提示词丢给 AI 去问的，界面上不用再讲一遍。
 * 将复制的提示词和 AI 能用的工具默认收起，想先看看的人点开就行。 */
import { computed, ref } from 'vue';
import FoldTransition from '../../../components/FoldTransition.vue';
import Icon from '../../../components/Icon.vue';
import McpConnectRow from './McpConnectRow.vue';
import McpPublishRow from './McpPublishRow.vue';
import AutoPasteRow from './AutoPasteRow.vue';
import SuggestCardsRow from './SuggestCardsRow.vue';
import McpTaskScopes from './McpTaskScopes.vue';
import McpScopeRow from './McpScopeRow.vue';
import McpWritesRow from './McpWritesRow.vue';
import { useBriefNote } from '../../../composables/settings/useBriefNote';
import type { McpSidecar } from '../../../lib/bridge/types';
import { genericMcpConfig } from '../../../lib/mcpClients';
import { useMessages } from '../../../i18n';
import { settingsMessages } from '../../Settings.i18n';
import { deckMessages } from '../deck.i18n';
import { aiCardMessages } from './ai.i18n';

const t = useMessages(settingsMessages);
const d = useMessages(deckMessages);
const a = useMessages(aiCardMessages);

/* 和 zeppbridge-mcp 的 tools/list 一一对应（顺序同 docs/reference/cli-and-mcp*.md 的工具表）。 */
const MCP_TOOLS = computed(() => [
  { name: 'list_workouts', detail: t.value.mcpToolListWorkouts },
  { name: 'get_workout_insight', detail: t.value.mcpToolWorkoutInsight },
  { name: 'get_workout_detail', detail: t.value.mcpToolWorkoutDetail },
  { name: 'get_workout_series', detail: t.value.mcpToolWorkoutSeries },
  { name: 'get_metric_series', detail: t.value.mcpToolMetricSeries },
  { name: 'get_food_data', detail: t.value.mcpToolFoodData },
  { name: 'get_food_entry', detail: a.value.toolFoodEntry },
  { name: 'list_available_metrics', detail: t.value.mcpToolAvailableMetrics },
  { name: 'get_metric_records', detail: t.value.mcpToolMetricRecords },
  { name: 'list_sleep_sessions', detail: t.value.mcpToolSleepSessions },
  { name: 'get_sleep_detail', detail: t.value.mcpToolSleepDetail },
  { name: 'list_life_events', detail: t.value.mcpToolLifeEvents },
  { name: 'get_data_health', detail: t.value.mcpToolDataHealth },
  { name: 'get_training_context', detail: a.value.toolTrainingContext },
  { name: 'get_athlete_profile', detail: a.value.toolAthleteProfile },
  { name: 'get_training_plan', detail: a.value.toolTrainingPlan },
  { name: 'draft_training_plan', detail: a.value.toolDraftPlan },
  { name: 'publish_training_plan', detail: a.value.toolPublishPlan },
  { name: 'propose_coach_note', detail: a.value.toolCoachNote },
  { name: 'save_injury', detail: a.value.toolSaveInjury },
  { name: 'save_life_event', detail: a.value.toolSaveLifeEvent },
  { name: 'save_race', detail: a.value.toolSaveRace },
  { name: 'save_shoe', detail: a.value.toolSaveShoe },
  { name: 'annotate_workout', detail: a.value.toolAnnotate },
  { name: 'set_workout_type', detail: a.value.toolSetType },
  { name: 'save_food_entry', detail: a.value.toolSaveFood },
  { name: 'sync_now', detail: a.value.toolSync },
  { name: 'export_data', detail: a.value.toolExport },
]);

/* 安装包附带了 zeppbridge-mcp 时，配置里直接填真实路径（由 McpConnectRow 读回）。 */
const sidecar = ref<McpSidecar | null>(null);
const connectRow = ref<InstanceType<typeof McpConnectRow> | null>(null);
/* 「只给共享任务」改了：重读一次，连接按钮复制的命令和「范围对不上」的提示跟着变。 */
const onScopeChanged = () => { void connectRow.value?.refresh(); };
const mcpConfigExample = computed(() => genericMcpConfig(sidecar.value, t.value.mcpConfigPathPlaceholder));

const mcpMessage = ref<{ ok: boolean; text: string } | null>(null);
useBriefNote(mcpMessage, null, (note) => !!note?.ok);
const copy = async (text: string, done: string, failed: string) => {
  try {
    await navigator.clipboard.writeText(text);
    mcpMessage.value = { ok: true, text: done };
  } catch {
    mcpMessage.value = { ok: false, text: failed };
  }
};
const copyCliPath = () => {
  if (sidecar.value?.cli_path) void copy(sidecar.value.cli_path, a.value.cliCopied, t.value.mcpConfigCopyFailed);
};
const copyMcpPrompt = () => copy(t.value.mcpSetupPrompt, t.value.mcpPromptCopied, t.value.mcpPromptCopyFailed);
const copyMcpConfig = () => copy(
  mcpConfigExample.value,
  sidecar.value?.path ? a.value.configReady : t.value.mcpConfigCopied,
  t.value.mcpConfigCopyFailed,
);
</script>

<template>
  <section class="s-section" aria-labelledby="mcp-title">
    <div class="s-section-head">
      <h3 id="mcp-title">{{ d.secMcp }}</h3>
      <span class="s-meta">{{ t.mcpBadge }}</span>
    </div>
    <div class="s-list">
      <div class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.lead }}</span>
        </div>
      </div>
      <McpConnectRow ref="connectRow" @sidecar="sidecar = $event" />
      <!-- 命令行工具随应用附带（3.1.1 起）：只给路径，脚本、计划任务怎么调由用户自己定。 -->
      <div v-if="sidecar?.cli_path" class="s-row">
        <div class="s-row-main">
          <span class="s-row-title">{{ a.cliTitle }}</span>
          <code class="s-row-sub cli-path">{{ sidecar.cli_path }}</code>
        </div>
        <button class="button secondary" type="button" @click="copyCliPath">
          <Icon name="copy" :size="14" />{{ a.cliCopy }}
        </button>
      </div>
      <div class="s-row">
        <span class="s-row-sub other-label">{{ a.otherClients }}</span>
        <div class="s-actions">
          <button class="button primary" type="button" @click="copyMcpPrompt">
            <Icon name="copy" :size="14" />{{ t.mcpCopyPrompt }}
          </button>
          <button class="button secondary" type="button" @click="copyMcpConfig">
            <Icon name="copy" :size="14" />{{ t.mcpCopyConfig }}
          </button>
        </div>
        <FoldTransition>
          <p v-if="mcpMessage" :class="['copy-note', mcpMessage.ok ? 'hint-line ok' : 'api-error']" :role="mcpMessage.ok ? 'status' : 'alert'">{{ mcpMessage.text }}</p>
        </FoldTransition>
      </div>
      <details class="s-row is-block prompt-fold">
        <summary>{{ d.mcpPreview }}</summary>
        <pre class="mcp-config"><code>{{ t.mcpSetupPrompt }}</code></pre>
        <p class="s-row-sub tools-label">{{ a.toolsLabel }}</p>
        <div class="mcp-tools">
          <code v-for="tool in MCP_TOOLS" :key="tool.name" class="chip" :title="tool.detail">{{ tool.name }}</code>
        </div>
      </details>
      <AutoPasteRow />
      <SuggestCardsRow />
      <McpPublishRow />
      <!-- 「只给共享任务」的说明写着「每条都能在下面撤销」：改动记录排在它下面。 -->
      <McpScopeRow v-if="sidecar" :initial="!!sidecar.task_only" @changed="onScopeChanged" />
      <McpWritesRow />
      <McpTaskScopes />
    </div>
  </section>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.copy-note { flex: 1 1 100%; }
.prompt-fold { display: block; padding-block: 16px; }
.prompt-fold > summary { color: var(--accent); font-size: var(--fs-sm); cursor: pointer; }
.mcp-config { max-height: 220px; margin: 10px 0 0; padding: 12px 14px; overflow: auto; border-radius: var(--radius-sm); background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--ink); font-family: var(--font-sans); font-size: var(--fs-xs); line-height: 1.7; white-space: pre-wrap; }
.mcp-config code { color: inherit; font-family: inherit; font-size: inherit; }
.tools-label { margin: 12px 0 0; }
.other-label { flex: none; }
.cli-path { font-family: var(--font-mono); word-break: break-all; }
.mcp-tools { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.mcp-tools .chip { color: var(--ink); font-family: var(--font-mono); cursor: help; }
</style>

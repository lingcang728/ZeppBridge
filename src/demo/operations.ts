/** Mutable operations are isolated in this iframe's memory. No disk, account or network access. */
import type { DemoData } from './dataset';
import { DAYS } from './dataset';
import { createDemoDataHealth } from './dataHealth';
import { deviceCatalog } from '../lib/deviceCatalog';
import { demoCapabilities, demoDevices, demoLedger, demoLocalApi, demoPrefs, demoStorageEstimate } from './facts';
import { demoTemplates, demoTaskList } from './ai';
import { applyTemplateToDraft, newTaskDraft } from '../lib/aiTask/draft';
import { templateName } from '../lib/aiTask/prompt';
import { autoTaskTitle } from '../lib/aiTask/title';
import { useBridgeText } from '../components/ai/bridge/bridge.i18n';
import { demoText } from './texts';
import { at, dayKey, iso } from './rng';
import { FALLBACK_APP_VERSION } from '../lib/appVersion';
import type { AiTask, AiTaskTemplate, McpWrite } from '../lib/bridge/types';
import type { BackupManifest, LifeEvent, PendingRestore, DeviceProfile } from '../types';
import type { AiExchange } from '../types/timeBridge';
import type { DemoPlan } from './plan';

export type DemoHandler = (args: Record<string, unknown>) => unknown;
export const createDemoOperations = (data: DemoData, plan: DemoPlan) => {
  const now = () => iso(data.now);
  let prefs = { ...demoPrefs(), ai_profile_note: '' }, localApi = demoLocalApi(), token = 'demo-only-not-a-real-token', mcpTaskOnly = false;
  let pending: PendingRestore | null = null;
  const devices = demoDevices(data);
  const initial = { ...newTaskDraft(), id: 'demo-task-1', title: demoTaskList(data)[0].title, created_at: now(), updated_at: now() };
  const mcpWrites: Array<{ id: number; tool: string; kind: McpWrite['kind']; target_id: string; textKey: 'mcpWriteNote' | 'mcpWriteTrip'; action: McpWrite['action']; source_name: string | null; created_at: string; undone_at: string | null }> = [
    { id: 1, tool: 'propose_coach_note', kind: 'coach_note', target_id: '2', textKey: 'mcpWriteNote', action: 'created', source_name: 'Claude', created_at: iso(at(data.now, -3, 9, 15)), undone_at: null },
    { id: 2, tool: 'save_life_event', kind: 'life_event', target_id: '2', textKey: 'mcpWriteTrip', action: 'created', source_name: 'Claude', created_at: iso(at(data.now, -11, 20, 40)), undone_at: null },
  ];
  const renderMcpWrites = (): McpWrite[] => mcpWrites.map(({ textKey, ...row }) => ({ ...row, label: demoText()[textKey] }));
  /* 攒了一阵子的样子：几个方向各问过一次，最早的两个超过 30 天（收进「更早」）。名字、问题都用正式版自己的写法，不另写文案。 */
  type Ask = 'sleepQuestion' | 'workoutQuestion' | 'weekQuestion' | 'foodQuestion' | 'nextQuestion';
  const words = useBridgeText();
  const seeds = ([
    ['demo-task-sleep', 1, 8, 'sleep_review', 'sleepQuestion', 0],
    ['demo-task-run', 4, 21, null, 'workoutQuestion', 2],
    ['demo-task-week', 9, 20, 'week_review', 'weekQuestion', 0],
    ['demo-task-food', 41, 19, 'food_recovery', 'foodQuestion', 0],
    ['demo-task-next', 63, 9, 'next_week', 'nextQuestion', 0],
  ] as Array<[string, number, number, string | null, Ask, number]>).map(([id, days, hour, templateId, ask, workouts]) => {
    const when = at(data.now, -days, hour, 12), template = demoTemplates().find(t => t.id === templateId);
    const picked = data.workouts.filter(w => new Date(w.start_time) <= when).sort((a, b) => b.start_time.localeCompare(a.start_time)).slice(0, workouts);
    const base = template ? applyTemplateToDraft(newTaskDraft(), template) : newTaskDraft();
    const text = () => ({ title: autoTaskTitle(base, picked, template ? templateName(template) : null, when), prompt: words.value[ask] });
    return { text, said: text(), task: { ...base, ...text(), id, workout_ids: picked.map(w => w.workout_id), created_at: iso(when), updated_at: iso(when) } as AiTask };
  });
  let initialTitle = initial.title;
  const past = seeds.map(seed => seed.task);
  /* 语言包比演示数据到得晚、也可能中途换语言：取列表时按当前语言重写，用户自己改过的不动。 */
  const relabel = () => {
    const first = demoTaskList(data)[0].title, wasFirst = initialTitle, mine = tasks.get(initial.id), sentFirst = exchanges.find(e => e.id === 'demo-exchange-1');
    if (mine?.title === wasFirst) mine.title = first;
    if (sentFirst?.question === wasFirst) sentFirst.question = first;
    initialTitle = first;
    for (const seed of seeds) {
      const next = seed.text(), was = seed.said, task = tasks.get(seed.task.id), sent = exchanges.find(e => e.id === `demo-exchange-${seed.task.id}`);
      if (task?.title === was.title) task.title = next.title;
      if (task?.prompt === was.prompt) task.prompt = next.prompt;
      if (sent) sent.question = next.prompt;
      seed.said = next;
    }
  };
  const tasks = new Map<string, AiTask>([initial, ...past].map(t => [t.id, t])), pinned = new Set<string>([initial.id]);
  const templates = new Map<string, AiTaskTemplate>();
  const events: LifeEvent[] = [
    { id: 1, title: demoText().lifeEvent, category: 'training', startDate: dayKey(at(data.now, -24)), endDate: null, notes: '', epoch: true, createdAt: now(), updatedAt: now() },
    { id: 2, title: demoText().lifeTrip, category: 'travel', startDate: dayKey(at(data.now, -11)), endDate: dayKey(at(data.now, -8)), notes: '', epoch: false, createdAt: now(), updatedAt: now() },
    { id: 3, title: demoText().lifeCold, category: 'health', startDate: dayKey(at(data.now, -52)), endDate: dayKey(at(data.now, -46)), notes: '', epoch: false, createdAt: now(), updatedAt: now() },
    { id: 4, title: demoText().lifeShift, category: 'routine', startDate: dayKey(at(data.now, -150)), endDate: null, notes: '', epoch: true, createdAt: now(), updatedAt: now() },
  ];
  const exchanges: AiExchange[] = [{ id: 'demo-exchange-1', task_id: initial.id, provider: 'chatgpt', question: initial.title, days_before: 13,
    categories: initial.categories, workout_ids: [], personal_note: '', sent_at: now(), md_path: 'ZeppBridge.md',
    plan_draft_id: 'demo-draft', received_at: now(), publish_id: null, publish_state: null, undone: false,
    document: plan.state().drafts[0]?.document ?? null, plan: plan.preview().check },
  ...past.slice(0, 3).map((t, i): AiExchange => ({ id: `demo-exchange-${t.id}`, task_id: t.id, provider: ['claude', 'chatgpt', 'gemini'][i]!, question: t.prompt, days_before: Math.max(...t.categories.map(c => c.days_before)),
    categories: t.categories, workout_ids: t.workout_ids, personal_note: '', sent_at: t.updated_at, md_path: 'ZeppBridge.md',
    plan_draft_id: null, received_at: null, publish_id: null, publish_state: null, undone: false, document: null, plan: null }))];
  const counts = { sleep_sessions: data.sleeps.length, workouts: data.workouts.length, heart_rate: data.heart.length,
    daily_metrics: Object.values(data.metrics).reduce((s, p) => s + p.length, 0) };
  const makeBackup = (id: string, offset: number): BackupManifest => ({ id, created_at: iso(at(data.now, offset)), app_version: FALLBACK_APP_VERSION,
    schema_version: 35, normalizer_revision: 'demo-1', kind: 'manual', coverage: { earliest_sample_at: iso(at(data.now, 1 - DAYS)), latest_sample_at: now(), last_cloud_sync_at: now() },
    table_counts: { ...counts }, bytes: 28_431_360, sha256: 'd'.repeat(64), integrity_ok: true, pinned: false });
  const backups = [makeBackup('demo-backup-2', -1), makeBackup('demo-backup-1', -8)];
  let filledFrom: string | undefined;
  const getBackup = (id: unknown) => { const b = backups.find(b => b.id === id); if (!b) throw Object.assign(new Error('Unknown sample backup'), { code: 'err.backup.not_found' }); return b; };
  const verification = (id: unknown) => ({ id: getBackup(id).id, file_present: true, bytes_match: true, sha256_match: true, integrity_ok: true, problem: null });
  const dataHealth = createDemoDataHealth(data);
  const handlers: Record<string, DemoHandler> = {
    get_user_prefs: () => ({ ...prefs }),
    set_user_prefs: a => { prefs = { ...prefs, retention_days: Number(a.retentionDays), history_sync_days: Number(a.historySyncDays), archive_enabled: a.archiveEnabled === undefined ? prefs.archive_enabled : !!a.archiveEnabled }; return { ...prefs }; },
    ai_profile_save: a => { prefs.ai_profile_note = String(a.note ?? ''); },
    list_life_events: a => events.filter(e => (!a.start || (e.endDate ?? e.startDate) >= String(a.start)) && (!a.end || e.startDate <= String(a.end))),
    save_life_event: a => { const input = a.input as LifeEvent, id = input.id ?? Math.max(0, ...events.map(e => e.id)) + 1; const old = events.findIndex(e => e.id === id); const value = { ...input, id, createdAt: now(), updatedAt: now() }; if (old < 0) events.push(value); else events[old] = value; return id; },
    delete_life_event: a => { const i = events.findIndex(e => e.id === a.id); if (i >= 0) events.splice(i, 1); },
    ai_task_list: () => (relabel(), [...tasks.values()].sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || b.updated_at.localeCompare(a.updated_at)).map(t => ({ id: t.id, title: t.title, template_id: t.template_id, workout_count: t.workout_ids.length, updated_at: t.updated_at, mcp_shared: t.mcp_shared, pinned: pinned.has(t.id),
      categories: t.categories.filter(c => c.enabled).map(c => c.category) }))),
    ai_prompt_versions: a => { const t = tasks.get(String(a.id)); return t ? [{ id: 1, prompt: t.prompt.trim() || t.title, replaced_at: new Date(Date.now() - 9 * 864e5).toISOString() }] : []; },
    ai_prompt_export: a => `C:/Users/demo/Desktop/ZeppBridge AI/${tasks.get(String(a.id))?.title ?? 'prompt'}.zbprompt`,
    ai_prompt_import: () => { const t = structuredClone([...tasks.values()][0]!); t.id = `demo-task-${tasks.size + 2}`; t.workout_ids = []; t.updated_at = now(); tasks.set(t.id, t); return structuredClone(t); },
    ai_task_get: a => { const t = tasks.get(String(a.id)); if (!t) throw Object.assign(new Error('Unknown sample task'), { code: 'err.ai_task.not_found' }); return structuredClone(t); },
    ai_task_save: a => { const t = structuredClone(a.task as AiTask); t.id ||= `demo-task-${tasks.size + 2}`; t.updated_at = now(); tasks.set(t.id, t); return structuredClone(t); },
    ai_task_delete: a => { tasks.delete(String(a.id)); },
    ai_task_delete_many: a => (a.ids as string[]).flatMap(id => { const task = tasks.get(id); tasks.delete(id); return task ? [{ task, pinned: pinned.has(id) }] : []; }),
    ai_task_restore: a => { for (const item of a.items as Array<{ task: AiTask; pinned: boolean }>) { tasks.set(item.task.id, structuredClone(item.task)); if (item.pinned) pinned.add(item.task.id); } },
    ai_task_set_pinned: a => { if (a.pinned) pinned.add(String(a.id)); else pinned.delete(String(a.id)); },
    ai_template_list: () => [...demoTemplates(), ...templates.values()],
    ai_template_save: a => { const t = structuredClone(a.template as AiTaskTemplate); t.id ||= `demo-template-${templates.size + 1}`; templates.set(t.id, t); return t; },
    ai_template_delete: a => { templates.delete(String(a.id)); },
    ai_task_attachment_stat: () => [],
    ai_exchange_list: () => (relabel(), exchanges.map(e => ({ ...e, document: e.plan_draft_id ? plan.state().drafts[0]?.document ?? e.document : null, publish_state: !e.plan || plan.state().drafts.length ? null : 'sent' }))),
    ai_exchange_rename: a => { const e = exchanges.find(x => x.id === a.id); if (!e) return false; const title = String(a.title ?? '').trim(); e.title = title ? title.slice(0, 120) : null; return true; },
    ai_exchange_delete: a => { const i = exchanges.findIndex(x => x.id === a.id); if (i < 0) return false; exchanges.splice(i, 1); return true; },
    get_device_profile: a => [...devices.profiles, ...devices.hidden_profiles].find(p => p.device_id === a.deviceId) ?? devices.profiles[0], get_device_profiles: () => devices,
    set_device_model_override: a => {
      const key = String(a.deviceKey ?? '').toLowerCase();
      const own = (p: DeviceProfile) => (p.device_id || p.serial || '').toLowerCase() === key;
      const picked = deviceCatalog.find(entry => entry.catalog_id === a.catalogId);
      const fresh = demoDevices(data), original = [...fresh.profiles, ...fresh.hidden_profiles].find(own);
      for (const profile of [...devices.profiles, ...devices.hidden_profiles].filter(own)) {
        const { catalog_id, canonical_name, image_key, kind } = picked ?? original!;
        Object.assign(profile, { catalog_id, canonical_name, image_key, kind, match_status: picked ? 'user_assigned' : original!.match_status });
      }
    },
    set_device_hidden: a => {
      const key = String(a.deviceKey ?? '').toLowerCase();
      const [from, to] = a.hidden ? [devices.profiles, devices.hidden_profiles] : [devices.hidden_profiles, devices.profiles];
      const i = from.findIndex(p => (p.device_id || p.serial || '').toLowerCase() === key);
      if (i >= 0) to.push({ ...from.splice(i, 1)[0], hidden: !!a.hidden });
    },
    get_local_api_status: () => ({ ...localApi }),
    get_mcp_sidecar: () => ({ path: 'C:\\Demo\\ZeppBridge\\zeppbridge-mcp.exe', data_dir_env: null, task_only: mcpTaskOnly }),
    mcp_writes_list: () => renderMcpWrites(),
    mcp_write_undo: a => {
      const row = mcpWrites.find(item => item.id === Number(a.id));
      if (row && !row.undone_at) row.undone_at = new Date().toISOString();
      return renderMcpWrites();
    },
    set_mcp_task_only: a => { mcpTaskOnly = !!a.on; return mcpTaskOnly; },
    save_mcp_bundle: () => 'Demo/ZeppBridge.mcpb',
    set_local_api_enabled: a => { localApi = { ...localApi, enabled: !!a.enabled, running: !!a.enabled, token_present: !!a.enabled }; return { ...localApi }; },
    reveal_local_api_token: () => token, rotate_local_api_token: () => { token += '-rotated'; return token; },
    get_storage_estimate: a => demoStorageEstimate(data, Number(a.days ?? DAYS)),
    get_data_health: dataHealth.health, run_database_integrity_check: dataHealth.checkIntegrity,
    compact_raw_payloads: () => ({ compacted: counts.heart_rate, skipped: 0, bytesBefore: 28_431_360, bytesAfter: 20_431_360 }),
    reprocess_local_data: () => (dataHealth.replayed(), { total_records: Object.values(counts).reduce((a, b) => a + b, 0), streams: { ...counts }, message: '' }),
    get_coverage_ledger: () => demoLedger(data, filledFrom), reset_coverage_ledger: () => demoLedger(data, filledFrom = undefined), retry_failed_backfill_chunks: () => demoLedger(data, filledFrom),
    start_history_backfill: a => { const from = String(a.fromDate).slice(0, 7); if (!filledFrom || from < filledFrom) filledFrom = from; return demoLedger(data, filledFrom); },
    probe_data_capabilities: () => demoCapabilities(data).items.filter(i => i.records > 0).map(i => ({ ...i, surface: 'v2_events', cadence: 'continuous', eventType: i.stream, subType: '', fields: ['timestamp', 'value'] })),
    list_backups: () => backups, create_manual_backup: () => { const b = makeBackup(`demo-backup-${backups.length + 1}`, 0); backups.unshift(b); return b; },
    verify_backup: a => verification(a.backupId), set_backup_pinned: a => { const b = getBackup(a.backupId); b.pinned = !!a.pinned; return b; },
    get_restore_preview: a => ({ manifest: getBackup(a.backupId), verification: verification(a.backupId), compatibility: 'same_schema', current_schema_version: 35, current_table_counts: counts, can_restore: true, blocker: null }),
    stage_restore: a => { pending = { backup_id: getBackup(a.backupId).id, staged_at: now(), rollback_backup_id: backups[0].id }; return pending; },
    get_transfer_summary: () => ({ workouts: data.workouts.length, nights: data.sleeps.length, photos: 0, bytes: 28_431_360 }),
    export_transfer: () => 21_804_032,
    inspect_transfer: () => { const m = makeBackup('demo-transfer', -3); return { created_at: m.created_at, app_version: m.app_version, schema_version: m.schema_version, current_schema_version: m.schema_version, coverage: m.coverage, table_counts: m.table_counts, current_table_counts: { ...m.table_counts, workouts: 0, sleep_sessions: 0 }, photos: 12, has_preferences: true, compatibility: 'same_schema' }; },
    stage_transfer: () => { pending = { backup_id: 'demo-transfer', staged_at: now(), rollback_backup_id: backups[0].id }; return { pending, preferences: {} }; },
    restart_for_restore: () => null,
    get_pending_restore: () => pending, cancel_pending_restore: () => { pending = null; },
    cleanup_old_data: () => ({ deleted: 0 }), open_data_folder: () => null,
    save_fit_export: () => ({ path: 'Demo/ZeppBridge', record_count: data.workouts.length, bytes: 284_320, generated_at: now(), file_count: data.workouts.length }),
    prepare_ai_handoff: () => ({ mode: 'attachment', clipboardText: '', filePath: 'Demo/ZeppBridge.md', bytes: 24320, records: data.sleeps.length, redactions: [], metadata: { preciseRouteIncluded: false, authenticationFieldsRemoved: true, identityFieldsRemoved: true } }),
    // The website demonstrates the native file-copy step without touching the visitor's clipboard.
    ai_handoff_copy_file: () => null,
    submit_diagnostic_report: () => ({ status: 'simulated', report_id: 'demo-local', submitted: false }),
  };
  return { handlers, exchanges };
};

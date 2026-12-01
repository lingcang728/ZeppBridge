import { describe, expect, it } from 'vitest';
import {
  AI_TASK_PROMPT_MAX,
  applyTemplateToDraft,
  dropLegacyMetricExclusions,
  isTaskDirty,
  newTaskDraft,
  taskSnapshot,
} from '../draft';
import { defaultCategoryRanges } from '../categories';
import type { AiTaskTemplate } from '../../bridge/types';

const template = (patch: Partial<AiTaskTemplate> = {}): AiTaskTemplate => ({
  schema_version: 1,
  id: 'tpl-1',
  builtin: true,
  name: 'Template',
  name_code: null,
  categories: defaultCategoryRanges().map((range) =>
    range.category === 'sleep' ? { ...range, days_before: 30 } : range),
  detail_level: 'detailed',
  prompt_template: 'seed prompt',
  prompt_code: null,
  default_summaries: [],
  required_series: [],
  created_at: '',
  updated_at: '',
  ...patch,
});

describe('newTaskDraft', () => {
  it('隐私默认值：精确 GPS 关、MCP 关、无附件', () => {
    const task = newTaskDraft();
    expect(task.include_precise_gps).toBe(false);
    expect(task.mcp_shared).toBe(false);
    expect(task.attachments).toEqual([]);
    expect(task.id).toBe('');
    expect(task.schema_version).toBe(1);
  });

  it('数据类别默认启用，内容类别（personal_note/attachment）默认关', () => {
    const task = newTaskDraft();
    const byCategory = new Map(task.categories.map((range) => [range.category, range]));
    expect(byCategory.get('sleep')?.enabled).toBe(true);
    expect(byCategory.get('personal_note')?.enabled).toBe(false);
    expect(byCategory.get('attachment')?.enabled).toBe(false);
    expect(byCategory.get('sleep')?.days_before).toBe(13);
  });
});

describe('applyTemplateToDraft', () => {
  it('模板带方向与推荐范围；问题、运动、附件原样保留', () => {
    const task = {
      ...newTaskDraft(),
      prompt: 'my own question',
      workout_ids: ['w-1'],
      attachments: [{
        id: 'a-1', path: 'C:\\x\\report.pdf', display_name: 'report.pdf',
        kind: 'pdf' as const, byte_len: 10, added_at: '2026-01-01T00:00:00Z',
      }],
      personal_note: 'keep me',
    };
    const next = applyTemplateToDraft(task, template());
    expect(next.template_id).toBe('tpl-1');
    expect(next.detail_level).toBe('detailed');
    expect(next.prompt).toBe('my own question');
    expect(next.workout_ids).toEqual(['w-1']);
    expect(next.attachments).toHaveLength(1);
    expect(next.personal_note).toBe('keep me');
    expect(next.categories.find((range) => range.category === 'sleep')?.days_before).toBe(30);
  });

  it('内容类别（附件、个人说明）的开关跟内容走，不被模板覆盖', () => {
    const task = {
      ...newTaskDraft(),
      categories: newTaskDraft().categories.map((range) =>
        range.category === 'attachment' ? { ...range, enabled: true } : range),
    };
    const next = applyTemplateToDraft(task, template({
      categories: defaultCategoryRanges().map((range) =>
        range.category === 'attachment' ? { ...range, enabled: false } : range),
    }));
    expect(next.categories.find((range) => range.category === 'attachment')?.enabled).toBe(true);
  });
});

describe('taskSnapshot / isTaskDirty', () => {
  it('字段顺序与运动/附件顺序不影响快照', () => {
    const a = { ...newTaskDraft(), workout_ids: ['b', 'a'], title: 't' };
    const b = { ...newTaskDraft(), workout_ids: ['a', 'b'], title: 't' };
    expect(taskSnapshot(a)).toBe(taskSnapshot(b));
  });

  it('脏标记：改了才算脏', () => {
    const task = newTaskDraft();
    const baseline = taskSnapshot(task);
    expect(isTaskDirty(task, baseline)).toBe(false);
    expect(isTaskDirty({ ...task, prompt: 'x' }, baseline)).toBe(true);
    expect(isTaskDirty({ ...task, id: 'server-set', created_at: 't', updated_at: 't' }, baseline)).toBe(false);
  });
});

describe('dropLegacyMetricExclusions', () => {
  it('旧任务的 excluded_metrics 清空并计数；其余字段不动', () => {
    const task = newTaskDraft();
    task.categories = task.categories.map((range) =>
      range.category === 'sleep' ? { ...range, excluded_metrics: ['rem_minutes', 'deep_minutes'] } : range);
    const { task: cleaned, droppedCount } = dropLegacyMetricExclusions(task);
    expect(droppedCount).toBe(2);
    expect(cleaned.categories.find((range) => range.category === 'sleep')?.excluded_metrics).toEqual([]);
    expect(cleaned.title).toBe(task.title);
    expect(cleaned.workout_ids).toBe(task.workout_ids);
  });

  it('不带饮食是界面上能选的，留着、不算旧排除', () => {
    const task = newTaskDraft();
    task.categories = task.categories.map((range) =>
      range.category === 'body' ? { ...range, excluded_metrics: ['food'] }
        : range.category === 'sleep' ? { ...range, excluded_metrics: ['food'] } : range);
    const { task: cleaned, droppedCount } = dropLegacyMetricExclusions(task);
    expect(droppedCount).toBe(1);
    expect(cleaned.categories.find((range) => range.category === 'body')?.excluded_metrics).toEqual(['food']);
  });

  it('换模板不会把饮食带回来，专门问饮食的那个除外', () => {
    const task = newTaskDraft();
    task.categories = task.categories.map((range) => (range.category === 'body' ? { ...range, excluded_metrics: ['food'] } : range));
    const bodyOf = (id: string) => applyTemplateToDraft(task, template({ id })).categories.find((range) => range.category === 'body');
    expect(bodyOf('week_review')?.excluded_metrics).toEqual(['food']);
    expect(bodyOf('food_recovery')?.excluded_metrics).toEqual([]);
  });

  it('没有排除时原样返回同一对象（droppedCount = 0）', () => {
    const task = newTaskDraft();
    const { task: cleaned, droppedCount } = dropLegacyMetricExclusions(task);
    expect(droppedCount).toBe(0);
    expect(cleaned).toBe(task);
  });
});

describe('AI_TASK_PROMPT_MAX', () => {
  it('提示词上限是设计稿的 500', () => {
    expect(AI_TASK_PROMPT_MAX).toBe(500);
  });
});

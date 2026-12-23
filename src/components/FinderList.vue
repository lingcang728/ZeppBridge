<script setup lang="ts" generic="T extends FinderOption">
/**
 * 可搜索的分段列表：搜索框在上，下面分「最近」「全部」这样几段；↑ ↓ 挑、回车选。
 * 焦点一直在搜索框里。运动类型（workout/TypePicker）和力量动作（today/strength/ExerciseFinder）共用；
 * 搜什么、怎么分段由调用方算好传进来。
 */
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import Icon from './Icon.vue';
import { imeBusy } from '../lib/ime';

export interface FinderOption { value: string }
export interface FinderSection<O> { key: string; title: string; options: readonly O[] }

const props = defineProps<{
  sections: readonly FinderSection<T>[];
  /** 搜索框里的字。 */
  query: string;
  placeholder: string;
  label: string;
  empty: string;
  /** 现在用着的那一项：打开时停在它上面。 */
  current?: string | null;
}>();
const emit = defineEmits<{ 'update:query': [string]; choose: [option: T] }>();
defineSlots<{ option(props: { option: T; current: boolean }): unknown; filter?(): unknown; head?(): unknown; foot?(): unknown }>();

const id = useId();
const input = ref<HTMLInputElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const active = ref(0);
const flat = computed(() => props.sections.flatMap((section) => section.options.map((option) => ({ section: section.key, option }))));
const starts = computed(() => {
  let at = 0;
  return props.sections.map((section) => { const start = at; at += section.options.length; return start; });
});

const scrollActive = () => { void nextTick(() => listEl.value?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })); };
onMounted(() => {
  const at = props.current == null ? -1 : flat.value.map((entry) => entry.option.value).lastIndexOf(props.current);
  active.value = Math.max(0, at);
  // 等外面的弹窗挂好再拿焦点：早了，弹窗会把这个输入框当成「从哪里打开的」。
  void nextTick(() => input.value?.focus({ preventScroll: true }));
  if (at > 0) scrollActive();
});
/* 换了搜的字或换了筛选：回到第一项。 */
watch(() => [props.query, props.sections] as const, () => { active.value = 0; if (listEl.value) listEl.value.scrollTop = 0; });

const onKey = (event: KeyboardEvent) => {
  // 输入法组字时上下键在挑候选、回车在上屏：别当成挑列表项。
  if (imeBusy(event)) return;
  const count = flat.value.length;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!count) return;
    active.value = (active.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
    scrollActive();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const entry = flat.value[active.value];
    if (entry) emit('choose', entry.option);
  }
};
</script>

<template>
  <div class="finder">
    <label class="finder-search">
      <Icon name="search" :size="16" />
      <input ref="input" :value="query" type="search" :placeholder="placeholder" :aria-label="placeholder" role="combobox" :aria-controls="`${id}-list`"
        aria-expanded="true" autocomplete="off" :aria-activedescendant="flat.length ? `${id}-${active}` : undefined"
        @input="emit('update:query', ($event.target as HTMLInputElement).value)" @keydown="onKey" />
    </label>
    <slot name="filter" />
    <div :id="`${id}-list`" ref="listEl" class="finder-list" role="listbox" :aria-label="label">
      <slot name="head" />
      <template v-for="(section, s) in sections" :key="section.key">
        <p v-if="section.title" class="finder-section" role="presentation">{{ section.title }}</p>
        <button v-for="(option, i) in section.options" :id="`${id}-${starts[s]! + i}`" :key="`${section.key}-${option.value}`" type="button" role="option" tabindex="-1"
          :class="['finder-option', { 'is-current': option.value === current }]" :data-active="starts[s]! + i === active" :aria-selected="option.value === current"
          @pointermove="active = starts[s]! + i" @click="emit('choose', option)">
          <slot name="option" :option="option" :current="option.value === current" />
        </button>
      </template>
      <p v-if="!flat.length" class="finder-empty">{{ empty }}</p>
      <slot name="foot" />
    </div>
  </div>
</template>

<style scoped>
.finder { display: grid; gap: 10px; min-width: 0; }
.finder-search { display: flex; align-items: center; gap: 10px; padding: 0 16px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); transition: background var(--dur-fast) ease; }
.finder-search:focus-within { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.finder-search input { flex: 1; min-width: 0; height: 44px; border: 0; background: transparent; color: var(--ink); font: inherit; outline: none; }
.finder-search input::-webkit-search-cancel-button { filter: grayscale(1); }
.finder-list { display: grid; grid-auto-rows: max-content; align-content: start; gap: 2px; height: min(52vh, 420px); overflow-y: auto; overscroll-behavior: contain; }
.finder-section { margin: 8px 0 2px; padding: 0 10px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 650; }
.finder-option { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; min-height: 36px; padding: 6px 10px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; }
.finder-option[data-active="true"] { background: color-mix(in srgb, var(--ink) 7%, transparent); }
.finder-option.is-current { color: var(--accent); font-weight: 650; }
.finder-empty { margin: 16px 0; color: var(--subtle); font-size: var(--fs-sm); text-align: center; }
</style>

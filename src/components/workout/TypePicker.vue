<script setup lang="ts">
/* 运动类型纠正：点当前类型，弹出可搜索的列表。
   以前是一枚 220px 宽的横向滚轮装了 129 项，找「壁球」得一格一格拨过去；滚轮适合三四个
   选项，不适合一百多个。外观仍是一枚胶囊，里面换成搜索 + 列表，最近用过的排在最上面。 */
import { computed, ref } from 'vue';
import FinderList from '../FinderList.vue';
import Icon from '../Icon.vue';
import ModalDialog from '../ModalDialog.vue';
import ObjectArt from '../art/ObjectArt.vue';
import { sportArt } from '../../lib/sportArt';
import { defineMessages, useMessages } from '../../i18n';

const props = defineProps<{
  modelValue: string;
  items: { value: string; label: string }[];
  disabled?: boolean;
  label: string;
  /** 不画那枚胶囊，由外面（运动详情的「⋯」）调 show() 打开。 */
  bare?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const messages = defineMessages(
  {
    title: '改成哪种运动',
    search: '搜索运动类型',
    recent: '最近用过',
    all: '全部类型',
    noMatch: '没有匹配的类型',
    current: '当前',
    close: '关闭',
  },
  {
    title: 'Change the workout type',
    search: 'Search workout types',
    recent: 'Recently used',
    all: 'All types',
    noMatch: 'No matching type',
    current: 'Current',
    close: 'Close',
  },
  {
    title: 'Cambiar el tipo de entrenamiento',
    search: 'Buscar tipos de entrenamiento',
    recent: 'Usados recientemente',
    all: 'Todos los tipos',
    noMatch: 'Ningún tipo coincide',
    current: 'Actual',
    close: 'Cerrar',
  },
  'components/workout/TypePicker',
);
const t = useMessages(messages);

const RECENT_KEY = 'zeppbridge-type-override-recent';
const readRecent = (): string[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
};

const open = ref(false);
const query = ref('');
const recent = ref<string[]>([]);

const currentLabel = computed(() =>
  props.items.find((item) => item.value === props.modelValue)?.label ?? props.items[0]?.label ?? '');

const normalize = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, '');
/** 列表分两段：没输入时「最近用过」在上；输入后只剩匹配项（名字或目录 key 里含这串字）。 */
const sections = computed(() => {
  const needle = normalize(query.value);
  if (needle) {
    const hits = props.items.filter((item) => normalize(item.label).includes(needle) || normalize(item.value).includes(needle));
    return [{ key: 'all', title: '', options: hits }];
  }
  const byValue = new Map(props.items.map((item) => [item.value, item]));
  const recentOptions = recent.value.map((value) => byValue.get(value)).filter((item) => !!item && item.value !== '');
  return [
    ...(recentOptions.length ? [{ key: 'recent', title: t.value.recent, options: recentOptions as typeof props.items }] : []),
    { key: 'all', title: recentOptions.length ? t.value.all : '', options: props.items },
  ];
});

const show = () => {
  if (props.disabled) return;
  recent.value = readRecent();
  query.value = '';
  open.value = true;
};
const close = () => { open.value = false; };
defineExpose({ show });

const choose = (value: string) => {
  if (value) {
    const next = [value, ...readRecent().filter((item) => item !== value)].slice(0, 5);
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* 记不住就算了 */ }
  }
  open.value = false;
  if (value !== props.modelValue) emit('update:modelValue', value);
};
</script>

<template>
  <button v-if="!bare" type="button" class="type-picker pill-button" :disabled="disabled" :aria-label="`${label} · ${currentLabel}`"
    aria-haspopup="dialog" @click="show">
    <span>{{ currentLabel }}</span><Icon name="chevron-down" :size="14" />
  </button>
  <ModalDialog v-if="open" labelledby="type-picker-title" @close="close">
    <div class="tp-head">
      <h2 id="type-picker-title">{{ t.title }}</h2>
      <button type="button" class="tp-close" :aria-label="t.close" @click="close"><Icon name="x" :size="16" /></button>
    </div>
    <FinderList v-model:query="query" :sections="sections" :placeholder="t.search" :label="label" :empty="t.noMatch" :current="modelValue" @choose="choose($event.value)">
      <template #option="{ option, current }">
        <!-- 一百多张图：滚到跟前才下载。第一项是「不改」，不是运动，图的位置空着、名字照样对齐。 -->
        <span class="tp-name"><i><ObjectArt v-if="option.value" :name="sportArt(option.value)" :size="36" flat loading="lazy" /></i>{{ option.label }}</span>
        <small v-if="current" class="tp-current"><Icon name="check" :size="14" />{{ t.current }}</small>
      </template>
    </FinderList>
  </ModalDialog>
</template>

<style scoped>
/* 选中的类型是一个值、不是主要动作：不用胶囊按钮默认的 600 粗体（运动页小字太重）。 */
.type-picker { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; max-width: 240px; font-weight: 500; }
.type-picker span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.tp-head h2 { margin: 0; font-size: var(--fs-lg); }
.tp-close { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); cursor: pointer; }
.tp-close:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.tp-name { display: flex; align-items: center; gap: 12px; min-width: 0; }
.tp-name i { flex: none; width: 36px; height: 36px; }
.tp-current { flex: none; display: inline-flex; align-items: center; gap: 4px; color: var(--accent); font-size: var(--fs-xs); }
</style>

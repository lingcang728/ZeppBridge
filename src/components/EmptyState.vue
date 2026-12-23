<script setup lang="ts">
/* 整页没东西可看时的样子：一张实物图、一句发生了什么、一句接下来怎么办，按钮放在插槽里。 */
import ObjectArt from './art/ObjectArt.vue';

withDefaults(defineProps<{
  title: string;
  message: string;
  tone?: 'empty' | 'error';
  /** 实物图的名字；不给就按状态选：没有记录是空抽屉，读取失败是拔开的插头。 */
  art?: string;
}>(), { tone: 'empty', art: undefined });
</script>

<template>
  <div class="state-panel" :role="tone === 'error' ? 'alert' : undefined">
    <ObjectArt :name="art ?? (tone === 'error' ? 'state-unplugged' : 'state-empty')" :size="132" />
    <div class="state-copy">
      <h2>{{ title }}</h2>
      <p>{{ message }}</p>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.state-panel { display: flex; align-items: center; gap: 28px; max-width: 640px; padding: 32px 8px; }
.state-copy { min-width: 0; }
h2 { margin: 0 0 6px; color: var(--ink); font-size: var(--fs-3xl); font-weight: 700; text-wrap: balance; }
p { max-width: 34em; margin: 0; color: var(--muted); font-size: var(--fs-md); line-height: 1.6; text-wrap: pretty; }
.state-copy :deep(.button) { margin-top: 18px; }
@media (max-width: 560px) { .state-panel { flex-direction: column; align-items: flex-start; gap: 14px; padding: 16px 4px; } }
</style>

<script setup lang="ts">
/* 「交给 AI」走到第几步。前面走过的能点回去。 */
import Icon from '../../Icon.vue';
import { useMealText } from './meal.i18n';

defineProps<{ step: number }>();
defineEmits<{ go: [step: number] }>();
const t = useMealText();
</script>

<template>
  <ol class="steps">
    <li v-for="(name, index) in t.aiSteps" :key="index" :class="{ on: index === step, done: index < step }" :aria-current="index === step ? 'step' : undefined">
      <button type="button" :disabled="index >= step" @click="$emit('go', index)"><i><Icon v-if="index < step" name="check" :size="14" :stroke="2.4" /><template v-else>{{ index + 1 }}</template></i>{{ name }}</button>
    </li>
  </ol>
</template>

<style scoped>
.steps { display: flex; align-items: center; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; min-width: 0; }
li + li { flex: 1 1 auto; }
li + li::before { content: ''; flex: 1 1 16px; height: 2px; margin: 0 10px; border-radius: 2px; background: var(--mat-line-hover); transition: background 300ms ease; }
li.done + li::before { background: var(--accent); }
button { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0; border: 0; border-radius: 999px; background: none; color: var(--subtle); font: inherit; font-size: var(--fs-sm); white-space: nowrap; cursor: pointer; transition: color 240ms ease; }
button:disabled { cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
i { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--mat-inset); color: inherit; font-style: normal; font-weight: 700; transition: background 240ms ease, color 240ms ease; }
.on button { color: var(--ink); font-weight: 700; }
.on i { background: var(--ink); color: var(--bg); }
.done button { color: var(--muted); }
.done i { color: var(--accent); }
@media (max-width: 640px) { li + li::before { margin: 0 6px; } li:not(.on) button { font-size: 0; gap: 0; } li:not(.on) i { font-size: var(--fs-sm); } }
</style>

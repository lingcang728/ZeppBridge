<script setup lang="ts">
/* 换机与重装：先问这台电脑是要带走还是恢复。 */
import Icon from '../Icon.vue';
import ModalDialog from '../ModalDialog.vue';
import { useMessages } from '../../i18n';
import { transferMessages } from './transfer.i18n';

defineProps<{ origin?: HTMLElement | null }>();
const emit = defineEmits<{ close: []; choose: [mode: 'take' | 'restore'] }>();
const t = useMessages(transferMessages);
</script>

<template>
  <ModalDialog labelledby="transfer-choice-title" :max-width="600" :origin="origin" @close="emit('close')">
    <div class="tc">
      <header>
        <div>
          <h2 id="transfer-choice-title">{{ t.title }}</h2>
          <p>{{ t.ask }}</p>
        </div>
        <button type="button" class="tc-close" :aria-label="t.close" @click="emit('close')"><Icon name="x" :size="16" /></button>
      </header>
      <button type="button" class="tc-option" @click="emit('choose', 'take')">
        <span class="tc-icon take"><Icon name="export" :size="24" /></span>
        <span class="tc-text"><strong>{{ t.takeChoice }}</strong><span>{{ t.takeChoiceSub }}</span></span>
        <Icon name="chevron-right" :size="18" />
      </button>
      <button type="button" class="tc-option" @click="emit('choose', 'restore')">
        <span class="tc-icon restore"><Icon name="download" :size="24" /></span>
        <span class="tc-text"><strong>{{ t.restoreChoice }}</strong><span>{{ t.restoreChoiceSub }}</span></span>
        <Icon name="chevron-right" :size="18" />
      </button>
      <p class="tc-note">{{ t.oneWay }}</p>
    </div>
  </ModalDialog>
</template>

<style scoped>
.tc { display: grid; gap: 6px; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 8px; }
h2 { margin: 0; font-size: var(--fs-xl); }
header p { margin: 4px 0 0; color: var(--muted); font-size: var(--fs-md); }
.tc-close { display: grid; width: 36px; height: 36px; flex: none; place-items: center; border: 1px solid var(--mat-line); border-radius: 50%; background: var(--mat-inset); color: var(--ink); cursor: pointer; }
.tc-option { display: flex; align-items: center; gap: 16px; min-width: 0; padding: 16px 12px; border: 0; border-radius: var(--radius-md); background: transparent; color: var(--ink); text-align: start; cursor: pointer; transition: background-color var(--dur-fast) ease; }
.tc-option + .tc-option { box-shadow: 0 -1px 0 var(--mat-line); }
.tc-option:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.tc-option:focus-visible, .tc-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.tc-option > :last-child { flex: none; color: var(--muted); }
.tc-icon { --tone: var(--accent); display: grid; width: 50px; height: 50px; flex: none; place-items: center; border-radius: 14px; background: color-mix(in srgb, var(--tone) 22%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 40%, transparent); }
.tc-icon.restore { --tone: var(--pace); }
.tc-text { display: grid; flex: 1; gap: 3px; min-width: 0; }
.tc-text strong { font-size: var(--fs-lg); font-weight: 650; }
.tc-text > span { color: var(--muted); font-size: var(--fs-sm); line-height: 1.5; }
.tc-note { margin: 10px 12px 0; color: var(--subtle); font-size: var(--fs-sm); }
</style>

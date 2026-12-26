<script setup lang="ts">
/**
 * 「今日一问」收起后的那一条：就在卡原来的位置，当天有效。叠着的提醒还没回完时先不出来，回完了才在原处接上。
 *
 * 形变由卡那头放（SuggestCards，lib/motion/chipFlight.ts），飞的时候这一条藏着、不占地方，板落定、撤掉的同一帧它亮出来。
 * 点它：标上「从这一条长回来」，把卡放回去，卡那头接着放形变。设置里把「今日一问」整个关掉时它也不出。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import { suggestAvailable, suggestChip, suggestCompany, suggestMorph, useSuggestCards } from '../../composables/useSuggestCards';
import { reducedMotion } from '../../lib/motion/cards';
import { useSuggestText } from './suggest.i18n';

const t = useSuggestText();
const prefs = useSuggestCards();
const bar = ref<HTMLButtonElement | null>(null);
const present = computed(() => prefs.enabled() && suggestAvailable.value);
const shown = computed(() => present.value && suggestMorph.value === 'idle' && prefs.minimized() && !suggestCompany.value);
watch(bar, (value) => { suggestChip.value = value; }, { flush: 'post' });
onBeforeUnmount(() => { suggestChip.value = null; });

const restore = () => {
  if (!shown.value || suggestMorph.value !== 'idle') return;
  if (!reducedMotion()) suggestMorph.value = 'from-chip';
  prefs.restore();
};
</script>

<template>
  <div v-if="present" :class="['ask-dock', { 'is-docked': shown }]">
    <button ref="bar" type="button" class="ask-bar" :aria-label="t.restore" :aria-hidden="!shown || undefined" :tabindex="shown ? undefined : -1" @click="restore">
      <Icon name="spark" :size="15" /><span>{{ t.aria }}</span><Icon name="chevron-down" :size="16" class="ask-more" />
    </button>
  </div>
</template>

<style scoped>
/* 藏着的时候不占地方，但框还在原处：卡收起、长回来都要量它。 */
.ask-dock { position: relative; height: 0; margin-bottom: -16px; }
.ask-dock:not(.is-docked) { visibility: hidden; pointer-events: none; }
.ask-dock.is-docked { height: 46px; margin-bottom: 0; }
.ask-bar { position: absolute; inset: 0 0 auto; display: flex; align-items: center; gap: 7px; height: 46px; padding: 0 16px 0 24px; border: 0;
  border-radius: 23px; background: var(--mat-card-solid); box-shadow: var(--mat-rim), var(--mat-shadow);
  color: var(--accent); font: 700 var(--fs-xs) var(--font-sans); letter-spacing: .06em; text-align: start; cursor: pointer; }
.ask-bar > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ask-more { color: var(--subtle); transition: translate var(--dur-base) var(--ease-out), color var(--dur-fast) ease; }
.ask-bar:hover .ask-more { color: var(--ink); translate: 0 2px; }
.ask-bar:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
</style>

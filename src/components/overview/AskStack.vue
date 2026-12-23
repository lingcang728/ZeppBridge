<script setup lang="ts">
/* 「今天」栏等人回一句话的几张叠在一起：昨晚的信号偏离平时、早安打卡、练完打分、AI 想记住的事。
   各自有话要问才出现；回过的往旁边滑走，原位留一条「已记下 · 撤销」，过几秒自己收起（useAnswers）。 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import CardStack from './CardStack.vue';
import DeviationCard from './DeviationCard.vue';
import FeedbackCard from '../feedback/FeedbackCard.vue';
import SleepJournalCard from '../sleepJournal/SleepJournalCard.vue';
import CoachInboxCard from '../coachNotes/CoachInboxCard.vue';
import Icon from '../Icon.vue';
import { answered, flushAnswers, stage, undo, type Answer } from '../../composables/useAnswers';
import { growInPlace } from '../../lib/motion/reflow';
import { defineMessages, useMessages } from '../../i18n';

const messages = defineMessages(
  { aria: '等你回应', saved: '已记下', undo: '撤销' },
  { aria: 'Waiting for your reply', saved: 'Noted', undo: 'Undo' },
  { aria: 'Esperan tu respuesta', saved: 'Anotado', undo: 'Deshacer' },
  'components/overview/AskStack',
);
const t = useMessages(messages);
const ASKS = [{ key: 'deviation' }, { key: 'journal' }, { key: 'feedback' }, { key: 'coach' }] as const;
const stack = ref<InstanceType<typeof CardStack> | null>(null);

/** 画着的那一条：来和走都让下面的卡滑过去，不一下跳。 */
const note = shallowRef<Answer | null>(null);
watch(answered, (next) => { void growInPlace(stack.value?.root ?? null, () => { note.value = next; }); });

const onHidden = () => { if (document.visibilityState === 'hidden') void flushAnswers(); };
const leave = () => { void flushAnswers(); };
const enter = () => { stage.value = stack.value; };
onMounted(() => { enter(); document.addEventListener('visibilitychange', onHidden); window.addEventListener('pagehide', leave); });
onActivated(enter);
onDeactivated(() => { stage.value = null; leave(); });
onBeforeUnmount(() => {
  stage.value = null;
  leave();
  document.removeEventListener('visibilitychange', onHidden);
  window.removeEventListener('pagehide', leave);
});
</script>

<template>
  <CardStack ref="stack" :items="ASKS" :label="t.aria">
    <template #deviation><DeviationCard /></template>
    <template #journal><SleepJournalCard /></template>
    <template #feedback><FeedbackCard /></template>
    <template #coach><CoachInboxCard /></template>
    <template v-if="note" #foot>
      <span class="ask-undo" role="status"><Icon name="check" :size="15" />{{ t.saved }}<button type="button" @click="undo">{{ t.undo }}</button></span>
    </template>
  </CardStack>
</template>

<style scoped>
.card-stack :deep(.stack-pile) { --card-min: 216px; }
.ask-undo { display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 5px 0 13px; border-radius: 999px; background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--muted); font-size: var(--fs-sm); animation: ask-undo-in var(--dur-base) var(--ease-out); }
.ask-undo button { min-height: 26px; padding: 0 12px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); font: 700 var(--fs-sm) var(--font-sans); cursor: pointer; }
.ask-undo button:hover { background: color-mix(in srgb, var(--ink) 16%, transparent); }
.ask-undo button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
@keyframes ask-undo-in { from { opacity: 0; scale: .94; } }
</style>

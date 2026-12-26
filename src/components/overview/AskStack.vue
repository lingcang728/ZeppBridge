<script setup lang="ts">
/* 「今天」栏的第一张：平时就是今日一问；有事要问的时候，提醒叠在它上面（昨晚的信号偏离平时、早安打卡、练完打分、
   AI 想记住的事），回过一张滑走一张，最后露出今日一问。整叠一直一样高，来去都不推动下面的内容。
   回过的那张能撤销五秒，那枚小钮在「今天」标题右边（AskUndo）。 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import CardStack from './CardStack.vue';
import DeviationCard from './DeviationCard.vue';
import FeedbackCard from '../feedback/FeedbackCard.vue';
import SleepJournalCard from '../sleepJournal/SleepJournalCard.vue';
import CoachInboxCard from '../coachNotes/CoachInboxCard.vue';
import SuggestCards from './SuggestCards.vue';
import { flushAnswers, stage } from '../../composables/useAnswers';
import { suggestCompany } from '../../composables/useSuggestCards';
import { useMessages } from '../../i18n';
import { askStackMessages } from './AskStack.i18n';

const t = useMessages(askStackMessages);
const ASKS = [{ key: 'deviation' }, { key: 'journal' }, { key: 'feedback' }, { key: 'coach' }, { key: 'ask' }] as const;
const stack = ref<InstanceType<typeof CardStack> | null>(null);

const waiting = computed(() => (stack.value?.present ?? []).filter((key: string) => key !== 'ask').length);
watch(waiting, (count) => { suggestCompany.value = count; }, { immediate: true, flush: 'sync' });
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
  <CardStack ref="stack" :items="ASKS" :label="t.aria" :level="218">
    <template #deviation><DeviationCard /></template>
    <template #journal><SleepJournalCard /></template>
    <template #feedback><FeedbackCard /></template>
    <template #coach><CoachInboxCard /></template>
    <template #ask><SuggestCards /></template>
  </CardStack>
</template>

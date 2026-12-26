<script setup lang="ts">
/**
 * 概览上的「AI 想记住」小卡（批次 7，AI 记忆收件箱）：收件箱里最新的一条，「记住 / 不要」两个按钮。
 *
 * 和跑后打分同一种中性小板；收件箱空了整张不画。还有别的就给一个「还有 N 条」的入口去 /ai/memory，
 * 那里能改了再记、能删、能导出。MCP 那边提议不会推数据版本，所以回到概览、窗口回到前台时也重读。
 */
import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useCoachNotes } from '../../composables/useCoachNotes';
import { useRevisionReload } from '../../composables/useRevisionReload';
import ObjectArt from '../art/ObjectArt.vue';
import { lessMotion } from '../../lib/motion/lessMotion';
import { paced } from '../../lib/motion/timing';
import { useCoachNotesText } from './coachNotes.i18n';

const t = useCoachNotesText();
const store = useCoachNotes();
const { waiting, busy, error } = store;

const reload = () => { void store.load(); };
const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
onMounted(() => { reload(); document.addEventListener('visibilitychange', onVisible); });
onActivated(reload);
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));
useRevisionReload(reload);

const head = computed(() => waiting.value[0] ?? null);
const slip = ref<HTMLElement | null>(null);
const book = ref<HTMLElement | null>(null);
/** 记住：纸条折小，落进旁边的本子里，再从收件箱拿走。 */
const keep = async () => {
  const note = head.value, from = slip.value?.getBoundingClientRect(), to = book.value?.getBoundingClientRect();
  if (!note) return;
  let flight: Animation | undefined;
  if (from && to && !lessMotion()) {
    const x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2;
    flight = slip.value!.animate([
      { transform: 'rotate(-.6deg)', opacity: 1 },
      { transform: `translate(${x * 0.45}px, ${y - 26}px) rotate(3deg) scale(.62)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x}px, ${y}px) rotate(7deg) scale(.12)`, opacity: 0 },
    ], { duration: paced(420), easing: 'cubic-bezier(.4, .1, .3, 1)', fill: 'forwards' });
    book.value!.animate([{ transform: 'none' }, { transform: 'none', offset: 0.62 }, { transform: 'scale(1.09)', offset: 0.8 }, { transform: 'none' }], { duration: paced(520), easing: 'ease' });
    await flight.finished.catch(() => undefined);
  }
  await store.reply(note.id, true);
  flight?.cancel();
};
const others = computed(() => Math.max(0, waiting.value.length - 1));
</script>

<template>
  <section v-if="head" class="coach-inbox" role="group" :aria-label="t.wants">
    <header class="ci-head">
      <small>{{ head.source_name ? t.wantsFrom(head.source_name) : t.wants }}</small>
      <RouterLink v-if="others" class="ci-more" to="/ai/memory">{{ t.more(others) }}</RouterLink>
    </header>
    <div class="ci-desk">
      <p ref="slip" class="ci-text">{{ head.text }}</p>
      <span ref="book" class="ci-book" aria-hidden="true"><ObjectArt name="log-notebook" :size="76" /></span>
    </div>
    <footer class="ci-actions">
      <span v-if="error" class="ci-error" role="status">{{ error }}</span>
      <button type="button" class="pill-button quiet" :disabled="busy" @click="store.reply(head.id, false)">{{ t.reject }}</button>
      <button type="button" class="pill-button ci-keep" :disabled="busy" @click="keep">{{ t.remember }}</button>
    </footer>
  </section>
</template>

<style scoped>
/* 和跑后打分那块同一种中性小板。 */
.coach-inbox { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px 14px; padding: 14px 16px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--ink) 4%, transparent); box-shadow: inset 0 0 0 1px var(--mat-line); }
.ci-head { display: flex; align-items: baseline; gap: 10px; }
.ci-head small { flex: 1; min-width: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; overflow-wrap: anywhere; }
.ci-more { color: var(--accent); font-size: var(--fs-xs); text-decoration: none; }
.ci-more:hover { text-decoration: underline; }
/* 一张纸条放在本子旁边：点「记住」它就夹进本子里。 */
.ci-desk { display: flex; align-items: center; justify-content: space-between; gap: 18px; min-width: 0; }
.ci-text { flex: 0 1 auto; max-width: 30em; margin: 0; padding: 14px 20px 15px; border-radius: 4px 4px 14px 4px; background: #fbf6e9; box-shadow: 0 1px 0 rgb(255 255 255 / .6) inset, 0 8px 18px -8px rgb(0 0 0 / .4); color: #2b2a26; font-size: var(--fs-lg); font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; transform: rotate(-.6deg); }
/* 深色下不用亮白的纸：会从整屏里跳出来。 */
[data-theme="dark"] .ci-text { background: var(--mat-raised); box-shadow: var(--mat-raised-rim), 0 8px 18px -8px rgb(0 0 0 / .6); color: var(--ink); }
.ci-book { flex: none; margin-right: 6px; }
.ci-desk { grid-column: 1 / -1; }
/* 两枚回话跟在标题后面，和别的提醒一样。 */
.ci-actions { grid-column: 2; grid-row: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.ci-keep { border-color: transparent; background: var(--accent); color: var(--accent-ink, #fff); }
.ci-error { flex: 1; color: var(--warning); font-size: var(--fs-xs); }
</style>

<script setup lang="ts">
/**
 * 信匣这一页（/letters）：内容在 components/letters/LetterBoxPanel.vue，和顶栏长按信件打开的浮层共用。
 * 这里只把路由上的 `?tab=` / `?write=` 交给它，外加新手引导。
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import LetterBoxPanel from '../components/letters/LetterBoxPanel.vue';
import AuthorByline from '../components/signature/AuthorByline.vue';
import { useSignatureText } from '../components/signature/signature.i18n';
import { useSectionTour } from '../composables/useTour';

defineOptions({ name: 'LetterBox' });

const route = useRoute();
const queryText = (value: unknown) => (typeof value === 'string' ? value : null);
const tab = computed(() => queryText(route.query.tab));
const write = computed(() => queryText(route.query.write));

/* 新手引导：这个板块第一次打开时就地讲一遍（lib/tour/chapters.ts）。 */
useSectionTour('letters');

const signatureText = useSignatureText();
</script>

<template>
  <section class="page letter-box" aria-labelledby="letter-box-title">
    <LetterBoxPanel :tab="tab" :write="write" title-id="letter-box-title" />
    <!-- 作者落款：信匣是作者说话的地方，底下落一枚签名（顶栏长按打开的浮层里不放）。 -->
    <AuthorByline class="letter-byline" :motto="signatureText.motto" />
  </section>
</template>

<style scoped>
.letter-byline { margin-top: 48px; --byline-line: var(--mat-line); --byline-motto-size: var(--fs-sm); --byline-sign-height: 50px; }
</style>

<script setup lang="ts">
/**
 * 作者落款：一条细线，左边一句话，右边手写签名。用在设置页底部、信匣底部和官网下载区。
 * 是落款，不是说明：不写「由谁开发」，不加动效，也不抢页面的主角。
 * 一句话由调用方传进来（应用和官网各有一套语言），签名按语言自己选「凌苍」或 LingCang。
 * 有 href 时签名可以点（官网指向工作室页），没有就只是落款。
 */
import AuthorSignature from './AuthorSignature.vue';
import type { SignatureScript } from './signature';

defineProps<{ motto: string; script?: SignatureScript; href?: string }>();
</script>

<template>
  <footer class="author-byline">
    <p class="byline-motto">{{ motto }}</p>
    <a v-if="href" class="byline-sign" :href="href" target="_blank" rel="noopener noreferrer"><AuthorSignature :script="script" /></a>
    <span v-else class="byline-sign"><AuthorSignature :script="script" /></span>
  </footer>
</template>

<style scoped>
.author-byline {
  display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 32px;
  padding-top: var(--byline-gap, 22px);
  border-top: 1px solid var(--byline-line, color-mix(in srgb, currentColor 12%, transparent));
}
.byline-motto {
  flex: 1 1 14em; min-width: 0; margin: 0; padding-bottom: .35em;
  color: var(--muted); font-size: var(--byline-motto-size, 15px); line-height: 1.5; text-wrap: pretty;
}
.byline-sign { display: block; flex: none; height: var(--byline-sign-height, 46px); margin-left: auto; color: var(--ink); }
a.byline-sign { border-radius: 6px; transition: opacity 180ms ease; }
a.byline-sign:hover { opacity: .72; }
a.byline-sign:focus-visible { outline: 2px solid var(--accent); outline-offset: 6px; }
</style>

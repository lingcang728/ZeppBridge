<script setup lang="ts">
/**
 * 作者的手写签名：作者亲手写的「凌苍」「LingCang」描成矢量轮廓，三个平台长得一样，不依赖系统字体。
 * 简体、繁体中文写「凌苍」，其余语言写 LingCang；落款、信末、官网都用这一枚。
 *
 * 轮廓数据约 24 KB，按需 import()，不进首屏。宽高比写在 SIZES 里，数据到之前先按比例占位，版面不跳。
 * 颜色跟着 currentColor 走，深浅两套主题都不用另外配。
 */
import { computed, onMounted, shallowRef } from 'vue';
import { locale } from '../../i18n';
import { SIGNATURE_SIZES, signatureScript, type SignatureScript } from './signature';

type Outlines = Record<SignatureScript, { name: string; d: string }>;
let pending: Promise<Outlines> | null = null;
let loaded: Outlines | null = null;
const loadOutlines = () => (pending ??= import('../../assets/signature/signatures.json').then((mod) => (loaded = mod.default as Outlines)));

const props = defineProps<{ script?: SignatureScript }>();
const which = computed<SignatureScript>(() => props.script ?? signatureScript(locale.value));
const size = computed(() => SIGNATURE_SIZES[which.value]);
const outlines = shallowRef<Outlines | null>(loaded);
onMounted(() => { if (!outlines.value) void loadOutlines().then((data) => { outlines.value = data; }, () => undefined); });
</script>

<template>
  <svg
    class="author-signature"
    :viewBox="`0 0 ${size.width} ${size.height}`"
    :style="{ aspectRatio: `${size.width} / ${size.height}` }"
    role="img"
    :aria-label="size.name"
  >
    <path v-if="outlines" fill="currentColor" fill-rule="evenodd" :d="outlines[which].d" />
  </svg>
</template>

<style scoped>
.author-signature { display: block; width: auto; height: 100%; overflow: visible; }
</style>

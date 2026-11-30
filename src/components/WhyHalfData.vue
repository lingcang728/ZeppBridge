<script setup lang="ts">
/* 「为什么有些数据没有？」的正文。设置页账号卡的弹窗和 3.0.2 更新说明第一页共用这一份，
   改措辞只改 WhyHalfData.i18n.ts。两条连接左右对照（窄屏上下叠，WhyHalfColumns），各自能拿到什么
   一枚枚列出来，不再是四段长文。 */
import WhyHalfColumns from './WhyHalfColumns.vue';
import { useMessages } from '../i18n';
import { whyHalfDataMessages } from './WhyHalfData.i18n';

defineProps<{ titleId: string }>();
const t = useMessages(whyHalfDataMessages);
</script>

<template>
  <div class="why-half">
    <h3 :id="titleId">{{ t.title }}</h3>
    <p class="why-lead">{{ t.lead }}</p>
    <WhyHalfColumns />
    <p class="why-footer">{{ t.footer }}</p>
  </div>
</template>

<style scoped>
.why-half h3 { margin: 0; font-size: var(--fs-md); font-weight: 700; line-height: 1.4; letter-spacing: -.01em; }
.why-lead { margin: 6px 0 16px; color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; }
.why-footer { margin: 14px 0 0; color: var(--subtle); font-size: var(--fs-2xs); line-height: 1.65; }
</style>

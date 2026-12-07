<script setup lang="ts">
/* Beta 实验室一行的标题和说明：说明不铺在行里，标题旁一枚「?」，点开是和指标「?」同一套的玻璃浮层
   （GlassPopover：从按钮里长出来、Esc / 点外面关、关时缩回按钮）。不在行里就地展开，行高不跳、按钮不挪。
   状态、路径、报错这些由各行自己接在后面，照常显示。 */
import { computed, ref } from 'vue';
import { sentencesOf } from '../../../lib/readableText';
import GlassPopover from '../../../components/GlassPopover.vue';
import Icon from '../../../components/Icon.vue';

/** detail 给几段时每段之间空得更开；每段里一句一行（lib/readableText.ts），不挤成一整块小字。
    heading：放进分区标题（h3）里用，字号字重跟着标题走，不套设置行的标题样式。 */
const props = defineProps<{ title: string; detail: string | string[]; heading?: boolean }>();
const blocks = computed(() => (Array.isArray(props.detail) ? props.detail : [props.detail]).map(sentencesOf));
const open = ref(false);
const button = ref<HTMLElement | null>(null);
const titleId = `lab-${Math.random().toString(36).slice(2, 9)}`;
</script>

<template>
  <span :class="[heading ? 'lab-heading' : 's-row-title', 'lab-title']">
    {{ title }}
    <button ref="button" type="button" class="lab-more" aria-haspopup="dialog" :aria-expanded="open" :aria-label="title" @click="open = true">
      <Icon name="help" :size="14" />
    </button>
  </span>
  <GlassPopover v-if="open" :anchor="button" :labelledby="titleId" :width="360" @close="open = false">
    <h2 :id="titleId" class="lab-pop-title" data-pop-item><span class="lab-pop-mark"><Icon name="help" :size="15" /></span>{{ title }}</h2>
    <div class="lab-pop-body" data-pop-item>
      <div v-for="(lines, b) in blocks" :key="b" class="lab-pop-block">
        <p v-for="(line, i) in lines" :key="i" :class="{ lead: b === 0 && i === 0 }">{{ line }}</p>
      </div>
    </div>
  </GlassPopover>
</template>

<style scoped src="../settings-local.css"></style>
<style scoped>
.lab-title { display: inline-flex; align-items: center; gap: 8px; }
/* 和指标卡的「?」同一枚小胶囊（MetricInfoButton 的 .metric-info），只是小一号，跟着设置行的字号。 */
.lab-more { display: inline-grid; flex: none; place-items: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 999px;
  background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); color: var(--muted); cursor: pointer;
  transition: background var(--dur-base) ease, color var(--dur-base) ease, transform 160ms ease; }
.lab-more:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); color: var(--ink); }
.lab-more:active { transform: scale(.92); }
.lab-more[aria-expanded='true'] { background: color-mix(in srgb, var(--accent) 14%, var(--mat-inset)); color: var(--accent); }
.lab-more:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.lab-pop-title { display: flex; align-items: center; gap: 10px; margin: 2px 0 4px; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; line-height: 1.3; letter-spacing: -.01em; }
.lab-pop-mark { display: inline-grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 9px; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
/* 正文：一句一行、行间留白；第一句是正文色（说的是「这是什么」），其余淡一档。几段之间一道细线。 */
.lab-pop-body { display: grid; gap: 12px; padding-top: 12px; border-top: 1px solid var(--mat-line); }
.lab-pop-block { display: grid; gap: 8px; }
.lab-pop-block + .lab-pop-block { padding-top: 12px; border-top: 1px solid var(--mat-line); }
.lab-pop-block p { margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.65; }
.lab-pop-block p.lead { color: var(--ink); font-weight: 500; }
</style>

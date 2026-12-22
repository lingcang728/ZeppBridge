<script setup lang="ts">
/* 概览上的年度回顾请柬：一叠背面朝上的牌。12 月 15 日到第二年 1 月底出现，关掉之后这一年不再问。 */
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import Icon from '../Icon.vue';
import { useMessages } from '../../i18n';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { today } from '../../lib/currentDay';
import { recapSeason, recapYear } from '../../lib/recap/season';
import { recapMessages } from './recap.i18n';
import './recap.css';

const STORAGE_KEY = 'zeppbridge.recap.dismissed';
const read = () => { try { return Number(window.localStorage.getItem(STORAGE_KEY)); } catch { return 0; } };

const t = useMessages(recapMessages);
const dismissed = ref(read());
const day = computed(() => dayKey(today()));
const year = computed(() => recapYear(day.value));
const shown = computed(() => recapSeason(day.value) && dismissed.value < year.value);
const dismiss = () => {
  dismissed.value = year.value;
  try { window.localStorage.setItem(STORAGE_KEY, String(year.value)); } catch { /* 本机存储不可用：这次先收起。 */ }
};
</script>

<template>
  <div v-if="shown" class="recap-invite">
    <RouterLink class="invite-card" data-morph-card :to="{ path: '/recap', query: { year: String(year) } }">
      <span class="invite-deck" aria-hidden="true"><i v-for="n in 3" :key="n" class="recap-back" :data-stacked="n < 3 ? '' : undefined">{{ String(year).slice(2) }}</i></span>
      <span class="invite-copy"><strong>{{ t.invite(year) }}</strong><small>{{ t.inviteSub }}</small></span>
      <Icon name="chevron-right" :size="20" />
    </RouterLink>
    <button type="button" class="invite-close" :aria-label="t.dismiss" :title="t.dismiss" @click="dismiss"><Icon name="x" :size="14" /></button>
  </div>
</template>

<style scoped>
.recap-invite { position: relative; }
.invite-card { display: flex; align-items: center; gap: 22px; min-height: 96px; padding: 14px 60px 14px 24px; overflow: hidden; border-radius: var(--radius-lg); background: #f1e7d3; color: #1d1a14; text-decoration: none; box-shadow: var(--mat-shadow); }
.invite-card:focus-visible, .invite-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.invite-deck { position: relative; width: 104px; height: 84px; flex: none; }
.invite-deck i { position: absolute; display: grid; place-items: center; font-size: 26px; font-style: normal; font-weight: 800; letter-spacing: -.03em; top: 4px; left: 22px; width: 58px; height: 78px; border-radius: 8px; box-shadow: 0 0 0 1px rgba(241, 231, 211, .5), 0 5px 12px rgba(29, 26, 20, .28); transition: transform var(--dur-base) var(--ease-out); }
.invite-deck i:nth-child(1) { transform: translateX(-16px) rotate(-9deg); }
.invite-deck i:nth-child(3) { transform: translateX(16px) rotate(9deg); }
.invite-card:hover .invite-deck i:nth-child(1) { transform: translateX(-22px) rotate(-13deg); }
.invite-card:hover .invite-deck i:nth-child(3) { transform: translateX(22px) rotate(13deg); }
.invite-copy { display: grid; flex: 1; gap: 2px; min-width: 0; }
.invite-copy strong { font-size: var(--fs-xl); font-weight: 750; }
.invite-copy small { font-size: var(--fs-sm); opacity: .74; }
.invite-close { position: absolute; top: 10px; right: 10px; display: grid; width: 28px; height: 28px; place-items: center; border: 0; border-radius: 50%; background: transparent; color: #1d1a14; opacity: .6; cursor: pointer; }
.invite-close:hover { background: rgba(29, 26, 20, .1); opacity: 1; }
</style>

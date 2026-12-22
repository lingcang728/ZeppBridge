<script setup lang="ts">
/* 概览上的年度回顾请柬：一叠背面朝上的牌。关掉收成标题旁的小胶囊（RecapChip），点胶囊再长回来。 */
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import Icon from '../Icon.vue';
import { useMessages } from '../../i18n';
import { useRecapInvite } from '../../composables/useRecapInvite';
import { recapMessages } from './recap.i18n';
import RecapBack from './RecapBack.vue';
import { lookOf } from '../../lib/recap/palette';

const t = useMessages(recapMessages);
const { year, inSeason, folded, card: holder, dismiss } = useRecapInvite();
const STACK = [lookOf('places'), lookOf('records'), lookOf('cover')];
const card = ref<HTMLElement | null>(null);
watch(card, (el) => { holder.value = el; }, { flush: 'post' });
</script>

<template>
  <div v-if="inSeason && !folded" ref="card" class="recap-invite">
    <RouterLink class="invite-card" data-morph-card :to="{ path: '/recap', query: { year: String(year) } }">
      <span class="invite-deck" aria-hidden="true"><i v-for="(look, n) in STACK" :key="look.art" :data-stacked="n < 2 ? '' : undefined"><RecapBack :look="look" /></i></span>
      <span class="invite-copy"><strong>{{ t.invite(year) }}</strong><small>{{ t.inviteSub }}</small></span>
      <Icon name="chevron-right" :size="20" />
    </RouterLink>
    <button type="button" class="invite-close" :aria-label="t.dismiss" :title="t.dismiss" @click="dismiss"><Icon name="x" :size="14" /></button>
  </div>
</template>

<style scoped>
.recap-invite { position: relative; border-radius: var(--radius-lg); }
.invite-card { display: flex; align-items: center; gap: 22px; min-height: 96px; padding: 14px 60px 14px 24px; overflow: hidden; border-radius: var(--radius-lg); background: #f1e7d3; color: #1d1a14; text-decoration: none; box-shadow: var(--mat-shadow); }
.invite-card:focus-visible, .invite-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.invite-deck { position: relative; width: 104px; height: 84px; flex: none; }
.invite-deck i { position: absolute; overflow: hidden; top: 4px; left: 22px; width: 58px; height: 78px; border-radius: 8px; box-shadow: 0 0 0 1px rgba(241, 231, 211, .5), 0 5px 12px rgba(29, 26, 20, .28); transition: transform var(--dur-base) var(--ease-out); }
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

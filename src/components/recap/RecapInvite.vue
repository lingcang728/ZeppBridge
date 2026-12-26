<script setup lang="ts">
/* 概览上的年度回顾请柬：一叠背面朝上的牌。关掉收成标题旁的小胶囊（RecapChip），点胶囊再长回来。 */
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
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
      <span class="invite-copy"><strong>{{ t.invite(year) }}</strong></span>
      <svg class="invite-go" viewBox="0 0 48 24" aria-hidden="true"><path d="M2 14.4C12 9.4 26 8.8 41 11.6l-.4 2C26 11.6 13 11.8 2.6 15.4ZM33.4 3.8c3 3.6 6.6 6.4 12.2 8.6-5.2 1.8-9.2 4.6-12 9.2l-2-1.4c2-3.4 4.6-5.8 7.8-7.5-3.4-1.8-6-4.2-8-7.4Z" /></svg>
    </RouterLink>
    <button type="button" class="invite-close" :aria-label="t.dismiss" :title="t.dismiss" @click="dismiss"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4.5 4.7c5 3.5 10.3 8.9 15.4 15l-1.4 1.1C13.3 15.400 8.200 10.300 3.200 6.300ZM19.700 3.700C14.300 8.700 9.300 14.200 5.400 20.600L3.700 19.500C7.700 13.200 12.700 7.500 18.200 2.500Z" /></svg></button>
  </div>
</template>

<style scoped>
.recap-invite { --invite-paper: #f1e7d3; --invite-ink: #1d1a14; position: relative; border-radius: var(--radius-lg); }
.invite-card { display: flex; align-items: center; gap: 22px; min-height: 80px; padding: 8px 68px 8px 20px; overflow: hidden; border-radius: var(--radius-lg); background: var(--invite-paper); color: var(--invite-ink); text-decoration: none; box-shadow: var(--mat-shadow); }
.invite-card:focus-visible, .invite-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.invite-deck { position: relative; width: 104px; height: 84px; margin: -8px -8px -8px 0; flex: none; scale: .8; }
.invite-deck i { position: absolute; overflow: hidden; top: 4px; left: 22px; width: 58px; height: 78px; border-radius: 8px; box-shadow: 0 0 0 1px rgba(241, 231, 211, .5), 0 5px 12px rgba(29, 26, 20, .28); transition: transform var(--dur-base) var(--ease-out); }
.invite-deck i:nth-child(1) { transform: translateX(-16px) rotate(-9deg); }
.invite-deck i:nth-child(3) { transform: translateX(16px) rotate(9deg); }
.invite-card:hover .invite-deck i:nth-child(1) { transform: translateX(-22px) rotate(-13deg); }
.invite-card:hover .invite-deck i:nth-child(3) { transform: translateX(22px) rotate(13deg); }
.invite-copy { display: grid; flex: 1; gap: 2px; min-width: 0; }
.invite-copy strong { font-size: var(--fs-xl); font-weight: 750; }
.invite-close { position: absolute; top: calc(50% - 20px); right: 12px; display: grid; width: 40px; height: 40px; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--invite-ink); opacity: .8; cursor: pointer; }
.invite-go { width: 44px; height: 22px; flex: none; fill: currentColor; transition: translate var(--dur-base) var(--ease-out); }
.invite-card:hover .invite-go { translate: 5px 0; }
.invite-close svg { fill: currentColor; stroke: currentColor; stroke-width: .9; stroke-linejoin: round; }
.invite-close:hover { background: color-mix(in srgb, var(--invite-ink) 12%, transparent); opacity: 1; }
</style>

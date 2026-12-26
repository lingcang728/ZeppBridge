<script setup lang="ts">
/* 年度回顾请柬收起后，留在概览标题旁的小胶囊。 */
import { ref, watch } from 'vue';
import MiniChip from '../overview/MiniChip.vue';
import { useMessages } from '../../i18n';
import { useRecapInvite } from '../../composables/useRecapInvite';
import { recapMessages } from './recap.i18n';
import RecapBack from './RecapBack.vue';
import { lookOf } from '../../lib/recap/palette';

const t = useMessages(recapMessages);
const { year, inSeason, folded, flying, chip, restore } = useRecapInvite();
/** 和请柬上那叠一样的牌，缩到胶囊里。 */
const DECK = [lookOf('places'), lookOf('records'), lookOf('cover')];
const holder = ref<InstanceType<typeof MiniChip> | null>(null);
watch(holder, (value) => { chip.value = value?.el ?? null; }, { flush: 'post' });
</script>

<template>
  <MiniChip v-if="inSeason" ref="holder" :label="t.invite(year)" :title="t.invite(year)" :shown="folded && !flying" @restore="restore">
    <span class="mini-deck"><i v-for="look in DECK" :key="look.art"><RecapBack :look="look" /></i></span>
  </MiniChip>
</template>

<style scoped>
.mini-deck { position: relative; display: block; width: 30px; height: 22px; }
.mini-deck i { position: absolute; top: 1px; left: 8px; width: 15px; height: 20px; overflow: hidden; border-radius: 3px; box-shadow: 0 0 0 .5px rgb(241 231 211 / .55), 0 1px 3px rgb(0 0 0 / .3); }
.mini-deck i:nth-child(1) { transform: translateX(-6px) rotate(-12deg); }
.mini-deck i:nth-child(2) { transform: translateX(6px) rotate(12deg); }
</style>

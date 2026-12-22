<script setup lang="ts">
/* 年度回顾请柬收起后，留在概览标题旁的小胶囊。 */
import { ref, watch } from 'vue';
import MiniChip from '../overview/MiniChip.vue';
import { useMessages } from '../../i18n';
import { useRecapInvite } from '../../composables/useRecapInvite';
import { recapMessages } from './recap.i18n';

const t = useMessages(recapMessages);
const { year, inSeason, folded, flying, chip, restore } = useRecapInvite();
const holder = ref<InstanceType<typeof MiniChip> | null>(null);
watch(holder, (value) => { chip.value = value?.el ?? null; }, { flush: 'post' });
</script>

<template>
  <MiniChip v-if="inSeason" ref="holder" icon="cards" :label="t.invite(year)" :title="t.invite(year)" :shown="folded && !flying" @restore="restore" />
</template>

<script setup lang="ts">
import { defineMessages, useMessages } from '../../i18n';
import { PANEL_TITLE_ID } from './panels';

const messages = defineMessages({ title: '力量训练' }, { title: "Strength training" }, undefined, 'components/today/StrengthPanel');
const t = useMessages(messages);
defineProps<{ date: string }>();
defineEmits<{ back: []; saved: [] }>();
</script>

<template>
  <h2 :id="PANEL_TITLE_ID">{{ t.title }}</h2>
</template>

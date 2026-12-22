<script setup lang="ts">
import { defineMessages, useMessages } from '../../i18n';
import { PANEL_TITLE_ID } from './panels';

const messages = defineMessages({ title: '记一餐' }, { title: "Log a meal" }, undefined, 'components/today/MealPanel');
const t = useMessages(messages);
defineProps<{ date: string }>();
defineEmits<{ back: []; saved: [] }>();
</script>

<template>
  <h2 :id="PANEL_TITLE_ID">{{ t.title }}</h2>
</template>

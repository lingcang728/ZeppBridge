<script setup lang="ts">
/* 只连了 Zepp 官方授权时，如实说一句哪些指标官方没有（见 docs/reference/official-api-facts.zh-CN.md §3）。两边都连、或者只连旧通道时只在 empty（同步过却一样都没有）时出现。 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import Icon from './Icon.vue';
import { useSyncController } from '../composables/useSyncController';
import { useMessages } from '../i18n';
import { officialOnlyNoteMessages as messages } from './OfficialOnlyNote.i18n';

/* topic=workouts：运动列表上那一句，只说运动；overview：概览上缺的指标已经有灰态卡，这里只补它们没说的；
   默认是身体状态页的总说明。 */
/* empty：同步过了，官方接口却只回了 PAI（#181，海外的谷歌登录账号遇到过）。这时说清楚是官方那边空，不是没同步。 */
const props = defineProps<{ topic?: 'overview' | 'workouts'; empty?: boolean }>();
const t = useMessages(messages);
const { appStatus } = useSyncController();
const source = computed(() => appStatus.value?.data_source);
/* 连了高级数据（both / legacy）同步后仍然一样都没有：两条线路都空，多半是登录的不是 Zepp App 里那个账号。 */
const advancedEmpty = computed(() => !!props.empty && (source.value === 'both' || source.value === 'legacy'));
const visible = computed(() => source.value === 'official' || advancedEmpty.value);
</script>

<template>
  <p v-if="visible" class="official-note" role="note">
    <Icon name="info" :size="15" />
    <span>{{ advancedEmpty ? t.emptyAdvanced : props.empty ? t.empty : props.topic === 'workouts' ? t.workouts : props.topic === 'overview' ? t.short : t.text }}</span>
    <RouterLink class="pill-button" to="/settings/account">{{ advancedEmpty ? t.checkAccount : t.action }}</RouterLink>
  </p>
</template>

<style scoped>
/* 页面级的提示条：细线描边、无底无投影——卡片材质只给主信息区的卡。 */
.official-note { display: flex; align-items: center; gap: 10px; margin: 0; padding: 10px 14px; border: 1px solid var(--mat-line); border-radius: var(--radius-md); color: var(--muted); font-size: var(--fs-sm); line-height: 1.55; }
.official-note span { flex: 1; min-width: 0; }
.official-note .pill-button { flex: none; }
</style>

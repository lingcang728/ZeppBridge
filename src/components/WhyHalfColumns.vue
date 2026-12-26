<script setup lang="ts">
/* 两条连接各能拿到什么：全部数据摆成一片，拖上面的胶囊，能拿到的那几样亮起来，拿不到的暗着。
   高级数据是加在官方授权上的，所以只有「官方授权」和「+ 高级数据」两档，登录要注意的事跟着这一档出。
   「为什么有些数据没有？」弹窗、3.0.2 更新说明第一页、账号卡（一条都没连时、新手引导里）共用这一份。 */
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import FoldTransition from './FoldTransition.vue';
import SegmentTrack from './SegmentTrack.vue';
import ObjectArt from './art/ObjectArt.vue';
import { useMessages } from '../i18n';
import { whyHalfDataMessages } from './WhyHalfData.i18n';

/** 一打开停在哪一档。 */
const props = withDefaults(defineProps<{ start?: 'official' | 'both' }>(), { start: 'official' });
const t = useMessages(whyHalfDataMessages);
const list = (value: string) => value.split('|').map((item) => item.trim()).filter(Boolean);
/** 和 officialHas / advancedHas 两份清单一一对应。 */
const OFFICIAL_ART = ['body-heart', 'night-moon', 'sport-run-figure', 'import-route', 'body-aerobic', 'body-scale'];
const ADVANCED_ART = ['data-heart-rate', 'data-body', 'sport-tai-chi', 'set-sync', 'data-recovery', 'data-training-load', 'sport-ride', 'food-rice-bowl', 'state-watch', 'set-archive'];

type Link = 'official' | 'both';
const link = ref<Link>(props.start);
const links = computed(() => [
  { value: 'official' as const, label: t.value.officialName },
  { value: 'both' as const, label: `+ ${t.value.advancedName}` },
]);
const tiles = computed(() => [
  ...list(t.value.officialHas).map((label, index) => ({ label, art: OFFICIAL_ART[index]!, extra: false, order: 0 })),
  ...list(t.value.advancedHas).map((label, index) => ({ label, art: ADVANCED_ART[index]!, extra: true, order: index })),
]);
const on = (extra: boolean) => !extra || link.value === 'both';
</script>

<template>
  <div class="links">
    <SegmentTrack v-model="link" class="links-pick" :items="links" :aria-label="t.lead" no-wrap />
    <ul class="links-grid">
      <li v-for="tile in tiles" :key="tile.label" :class="{ on: on(tile.extra) }" :style="{ '--i': tile.order }">
        <ObjectArt :name="tile.art" :size="52" flat />
        <span>{{ tile.label }}</span>
      </li>
    </ul>
    <div class="links-how">
      <p><Icon name="globe" :size="15" />{{ t.officialLogin }}</p>
      <FoldTransition>
        <div v-if="link === 'both'" class="links-more">
          <p><Icon name="user" :size="15" />{{ t.advancedLogin }}</p>
          <p><Icon name="mail" :size="15" /><span>{{ t.advancedNoThirdParty }}<br>{{ t.advancedBind }}</span></p>
          <p><Icon name="lock" :size="15" />{{ t.advancedKeep }}</p>
        </div>
      </FoldTransition>
    </div>
  </div>
</template>

<style scoped>
.links { display: grid; gap: 18px; width: 100%; min-width: 0; container-type: inline-size; }
.links-pick { justify-self: center; }
.links-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
.links-grid li { position: relative; display: grid; justify-items: center; align-content: start; gap: 8px; min-width: 0; padding: 14px 6px 12px; border-radius: var(--radius-sm); }
/* 亮起来的底是一层淡入的板，不改边框和尺寸，一片格子不会跟着挪。 */
.links-grid li::before { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--mat-inset); box-shadow: var(--mat-inset-shadow); opacity: 0; transition: opacity 320ms ease calc(var(--i) * 34ms); }
.links-grid :deep(.object-art), .links-grid span { position: relative; opacity: .2; transition: opacity 320ms ease calc(var(--i) * 34ms), transform 460ms cubic-bezier(.3, 1.4, .5, 1) calc(var(--i) * 34ms); }
.links-grid :deep(.object-art) { transform: scale(.86); }
.links-grid span { max-width: 100%; opacity: .5; color: var(--ink); font-size: var(--fs-xs); font-weight: 600; line-height: 1.35; text-align: center; overflow-wrap: break-word; hyphens: auto; }
.links-grid li.on::before { opacity: 1; }
.links-grid li.on :deep(.object-art) { opacity: 1; transform: none; }
.links-grid li.on span { opacity: 1; }
.links-how p { display: flex; align-items: flex-start; gap: 9px; margin: 0; color: var(--ink); font-size: var(--fs-xs); line-height: 1.6; }
.links-how :deep(svg) { flex: none; margin-top: 3px; color: var(--accent); }
.links-more { display: grid; gap: 8px; padding-top: 8px; }
@container (max-width: 860px) { .links-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .links-grid li::before, .links-grid :deep(.object-art), .links-grid span { transition: none; } }
</style>

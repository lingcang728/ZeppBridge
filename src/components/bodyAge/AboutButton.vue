<script setup lang="ts">
/* 「怎么算的」：这次估算的范围、用了哪段时间的数据，下面是能点开的论文。每个系数的完整核对表在 docs/reference/body-age.md。 */
import { computed } from 'vue';
import InfoNote from '../InfoNote.vue';
import Icon from '../Icon.vue';
import ObjectArt from '../art/ObjectArt.vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import { formatDate } from '../../lib/format';
import { useBodyAgeText } from './bodyAge.i18n';
import { FACTOR_ART } from './factors';
import { backend } from '../../lib/bridge';

const props = defineProps<{ report: BodyAgeReport }>();

const t = useBodyAgeText();
/** 这次估算的范围、用了哪段时间的数据。 */
const how = computed(() => {
  const { range, windowDays, asOf } = props.report;
  const basis = t.value.basis(windowDays, formatDate(asOf, 'auto'));
  return range ? `${t.value.rangeLabel} ${t.value.ageValue(`${Math.round(range[0])}–${Math.round(range[1])}`)}
${basis}` : basis;
});
/** 每一项依据的论文，文献名不翻译。 */
const PAPERS = [
  { art: FACTOR_ART.sleep, name: 'Windred 2024', doi: '10.1093/sleep/zsad253' },
  { art: FACTOR_ART.steps, name: 'Paluch 2022', doi: '10.1016/S2468-2667(21)00302-9' },
  { art: FACTOR_ART.aerobic, name: 'Arem 2015', doi: '10.1001/jamainternmed.2015.0533' },
  { art: FACTOR_ART.aerobic, name: 'Gebel 2015', doi: '10.1001/jamainternmed.2015.0541' },
  { art: FACTOR_ART.strength, name: 'Momma 2022', doi: '10.1136/bjsports-2021-105061' },
  { art: FACTOR_ART.vo2max, name: 'Kodama 2009', doi: '10.1001/jama.2009.681' },
  { art: FACTOR_ART.resting_hr, name: 'Zhang 2016', doi: '10.1503/cmaj.150535' },
  { art: 'body-blood', name: 'Levine 2018', doi: '10.18632/aging.101414' },
].map((paper) => ({ ...paper, url: `https://doi.org/${paper.doi}` }));
const read = (url: string) => { void backend.openExternalUrl(url).catch(() => undefined); };
</script>

<template>
  <InfoNote :label="t.title" :what="t.about" :how="how" trust="computed">
    <section class="info-section" data-pop-item><h3>{{ t.sources }}</h3><ul><li v-for="paper in PAPERS" :key="paper.doi"><a :href="paper.url" @click.prevent="read(paper.url)"><ObjectArt :name="paper.art" :size="26" flat /><span>{{ paper.name }}</span><Icon name="external" :size="14" /></a></li></ul></section>
  </InfoNote>
</template>

<style scoped>
ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 2px 8px; margin: 0 -8px; padding: 0; list-style: none; }
a { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 10px; color: var(--ink); font-size: var(--fs-sm); text-decoration: none; white-space: nowrap; }
a:hover { background: var(--mat-inset); }
a:focus-visible { outline: 2px solid var(--focus); }
a > :last-child { margin-inline-start: auto; color: var(--muted); }
</style>

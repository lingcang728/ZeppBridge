<script setup lang="ts">
/**
 * 一张牌（精修批次 7.2，第三轮 A2 重排）：日牌或一叠（周 / 月）。只管长相，点、横扫、键盘都在牌桌里处理。
 *
 * - 正面：左上「周四 ◆」；右下只留花色点 + 日期数字（数字倒放像真扑克，汉字不倒放——第二轮「周四」整串倒转 180°）。
 *   正中是日期和读数：数字大、单位小一号、整串不折行，放不下按估出来的宽度一起缩字号（lib/cards/faceValue.ts）。
 * - 一叠：标题只占一行，平均值独占一行，「7 天里几天有记录」画成一排小点；一天都没记录的叠整张压暗、缩小一点，
 *   正中一枚「没有记录」小胶囊（第二轮整块大「—」）。后面垫两张歪着的牌，看上去是一摞。
 * - `selectable`：牌角一枚圆：空的 = 能选，写着数 = 选了一叠里的几张，打勾 = 选满；选上的牌抬起一点。
 *   一叠点牌面是展开，点这枚圆才是整叠选（`data-pick`，牌桌认它）。`pcard-glow` 是一圈只淡入淡出的光，牌桌用它闪一下。
 * 没有记录的日子照样是一张牌，读数写「—」，整张压暗、不能挑。
 */
import { computed } from 'vue';
import Icon, { type IconName } from '../Icon.vue';
import { useCardsText } from './cards.i18n';
import { faceFit, splitFaceValue, textFit } from '../../lib/cards/faceValue';
import type { GroupCoverage, GroupKind } from '../../lib/cards/deck';

const props = withDefaults(defineProps<{
  kind: 'day' | 'group';
  top: string;
  title: string;
  value?: string | null;
  unit?: string | null;
  /** 右下角的数字（日牌是几号）。 */
  corner?: string | null;
  /** 一叠里每天：没记录 false / 有记录 true / 已挑进收集箱 'picked'（画成小点，已挑的点亮，1A·A5）。 */
  dots?: Array<boolean | 'picked'> | null;
  disabled?: boolean;
  /** 一叠一天记录都没有。 */
  empty?: boolean;
  focused?: boolean;
  tint?: string;
  /** 图标（运动牌）。 */
  icon?: IconName | null;
  /** 双读数牌（乳酸阈值）：第二行读数、单位、颜色。牌面左上 tint、右下 tint2 对角斜切。 */
  value2?: string | null;
  unit2?: string | null;
  tint2?: string | null;
  /** 一叠是一周、一个月、一季还是一年（10-08 H11：日牌 / 周叠 / 月叠厚薄、浓淡不同，一眼分得出；季、年叠沿用月叠的样子）。 */
  deck?: GroupKind | null;
  /** 没有记录的一叠是「还没补拉」（虚线）还是「云端没有」（3.0.4，读覆盖账本）；null 就是普通的「没有记录」。 */
  coverage?: GroupCoverage;
  /** 牌角带那枚选择圆。 */
  selectable?: boolean;
  picked?: 'some' | 'all' | null;
  /** 一叠里挑了几张。 */
  pickedCount?: number;
  /** 发牌桌：第二行读数（配速、心率、HRV 之类，小一号）。 */
  note?: string | null;
  /** 发牌桌：牌面小图——轨迹缩略（`route`，100×100）或心率小线（`line`，100×30），lib/cards/faceValue.ts 画的 path。 */
  sketch?: { kind: 'route' | 'line'; d: string } | null;
}>(), {
  note: null, sketch: null, deck: null, coverage: null, selectable: false, picked: null, pickedCount: 0, value2: null, unit2: null, tint2: null, value: null, unit: null, corner: null, dots: null, disabled: false, empty: false, focused: false, tint: 'var(--accent)', icon: null });
const t = useCardsText();
const parts = computed(() => splitFaceValue(props.value, props.unit));
const parts2 = computed(() => (props.tint2 ? splitFaceValue(props.value2, props.unit2) : []));
const fit = computed(() => ({ '--fit': String(Math.max(faceFit(parts.value), parts2.value.length ? faceFit(parts2.value) : 0)), '--tfit': String(textFit(props.title)), ...(props.tint2 ? { '--tint2': props.tint2 } : {}) }));
</script>

<template>
  <button type="button" :class="['pcard', kind, deck, picked ? `picked-${picked}` : null, coverage ? `cov-${coverage}` : null, { disabled, focused, empty, duo: !!tint2 }]" :style="{ '--tint': tint, ...fit }" :aria-disabled="disabled || undefined">
    <span class="pcard-face">
      <span class="corner tl" aria-hidden="true"><small>{{ top }}</small><i></i></span>
      <span class="pcard-main">
        <Icon v-if="icon" class="pcard-icon" :name="icon" :size="22" />
        <strong class="pcard-title">{{ title }}</strong>
        <span v-if="kind === 'group' && empty" class="pcard-none-pill">{{ coverage === 'not_backfilled' ? t.notBackfilled : coverage === 'cloud_empty' ? t.cloudEmpty : t.noRecord }}</span>
        <template v-else-if="tint2 && kind === 'day'">
          <span :class="['pcard-value', { none: !parts.length }]"><template v-if="parts.length"><template v-for="(part, i) in parts" :key="i"><b v-if="part.n">{{ part.n }}</b><small v-else>{{ part.u }}</small></template></template><template v-else>—</template></span>
          <span :class="['pcard-value', 'second', { none: !parts2.length }]"><template v-if="parts2.length"><template v-for="(part, i) in parts2" :key="i"><b v-if="part.n">{{ part.n }}</b><small v-else>{{ part.u }}</small></template></template><template v-else>—</template></span>
        </template>
        <span v-else-if="parts.length" class="pcard-value"><template v-for="(part, i) in parts" :key="i"><b v-if="part.n">{{ part.n }}</b><small v-else>{{ part.u }}</small></template></span>
        <span v-else class="pcard-value none">—</span>
        <small v-if="note" class="pcard-note">{{ note }}</small>
        <svg v-if="sketch" :class="['pcard-sketch', sketch.kind]" :viewBox="sketch.kind === 'route' ? '0 0 100 100' : '0 0 100 30'" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path :d="sketch.d" /></svg>
        <span v-if="dots && dots.length" :class="['pcard-dots', { 'has-picked': dots.includes('picked') }]" aria-hidden="true" :style="{ '--cols': Math.min(7, dots.length) }"><i v-for="(on, i) in dots" :key="i" :class="{ on: on === true, picked: on === 'picked' }"></i></span>
      </span>
      <span class="corner br" aria-hidden="true"><b v-if="corner">{{ corner }}</b><i></i></span>
      <span v-if="selectable" class="pcard-mark" data-pick aria-hidden="true"><i><Icon name="check" :size="14" /></i><b>{{ pickedCount || '' }}</b></span>
    </span>
    <span class="pcard-glow" aria-hidden="true"></span>
  </button>
</template>

<style scoped src="./PlayingCard.css"></style>

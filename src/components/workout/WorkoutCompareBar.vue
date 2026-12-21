<script setup lang="ts">
/**
 * 运动详情页原位叠图激活时的顶部对照结论条：
 * 一眼看懂「本次 vs 哪次、共同里程、效率/体感结论、最大差异公里段」，
 * 支持原地换一次对照记录、直达对照记录或一键带两次记录和实测结论去问 AI。
 */
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import GlassPopover from '../GlassPopover.vue';
import { formatDistance } from '../../lib/format';
import { paceSecondsPerBigUnit, temperatureUnitLabel, toTemperature } from '../../lib/units';
import { workoutTitle } from '../../lib/workouts';
import { armPageMorph } from '../../composables/usePageMorph';
import { useLaunchAsk } from '../../composables/useLaunchAsk';
import { intlLocale } from '../../i18n';
import type { DistanceOverlayResult } from '../../lib/workoutCompare';
import type { OverlayPeer } from '../../composables/useWorkoutOverlay';
import type { Workout } from '../../types';
import { useCompareText } from './compare.i18n';

const props = defineProps<{
  primary: Workout;
  peer: Workout | null;
  peers: OverlayPeer[];
  overlay: DistanceOverlayResult | null;
  loading?: boolean;
  loadFailed?: boolean;
}>();
const emit = defineEmits<{
  select: [workoutId: string | null];
  close: [];
}>();

const router = useRouter();
const t = useCompareText();
const { launchAsk } = useLaunchAsk();

const switcherOpen = ref(false);
const switcherBtn = ref<HTMLElement | null>(null);
const switcherPop = ref<InstanceType<typeof GlassPopover> | null>(null);

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));
const fullDate = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso));

const fmtDeltaSec = (deltaSecPerKm: number) => {
  const scaled = Math.abs(Math.round(paceSecondsPerBigUnit(Math.abs(deltaSecPerKm)) ?? Math.abs(deltaSecPerKm)));
  const min = Math.floor(scaled / 60);
  const sec = scaled % 60;
  return min > 0 ? `${min}'${String(sec).padStart(2, '0')}"` : `${sec}"`;
};
const fmtDeltaTemp = (deltaC: number) => {
  const unit = temperatureUnitLabel();
  const base = toTemperature(0) ?? 0;
  const converted = Math.abs(Math.round((toTemperature(deltaC) ?? deltaC) - base));
  return `${converted}${unit}`;
};

const verdict = computed(() => {
  const kind = props.overlay?.diff.verdict;
  if (!kind) return null;
  if (kind === 'moreEfficient') return { label: t.value.verdictMoreEfficient, tone: 'good' };
  if (kind === 'higherCost') return { label: t.value.verdictHigherCost, tone: 'warn' };
  if (kind === 'harderEffort') return { label: t.value.verdictHarderEffort, tone: 'accent' };
  return { label: t.value.verdictSimilar, tone: 'neutral' };
});

const facts = computed<string[]>(() => {
  const diff = props.overlay?.diff;
  if (!diff) return [];
  const items: string[] = [];
  if (diff.sharedPaceDeltaSecPerKm != null) {
    if (Math.abs(diff.sharedPaceDeltaSecPerKm) <= 2) items.push(t.value.factPaceSame);
    else if (diff.sharedPaceDeltaSecPerKm < 0) items.push(t.value.factPaceFaster(fmtDeltaSec(diff.sharedPaceDeltaSecPerKm)));
    else items.push(t.value.factPaceSlower(fmtDeltaSec(diff.sharedPaceDeltaSecPerKm)));
  }
  if (diff.sharedHrDeltaBpm != null && Math.abs(diff.sharedHrDeltaBpm) >= 2) {
    items.push(diff.sharedHrDeltaBpm < 0
      ? t.value.factHrLower(Math.abs(diff.sharedHrDeltaBpm))
      : t.value.factHrHigher(diff.sharedHrDeltaBpm));
  }
  if (diff.tempDeltaC != null && Math.abs(diff.tempDeltaC) >= 2) {
    items.push(diff.tempDeltaC < 0
      ? t.value.factTempCooler(fmtDeltaTemp(diff.tempDeltaC))
      : t.value.factTempWarmer(fmtDeltaTemp(diff.tempDeltaC)));
  }
  if (diff.biggestDivergence) {
    const d = diff.biggestDivergence;
    const range = d.startKm === d.endKm ? `${d.startKm}` : `${d.startKm}–${d.endKm}`;
    const sign = d.hrDeltaBpm > 0 ? '+' : '−';
    items.push(t.value.factDivergeKm(range, `${sign}${Math.abs(d.hrDeltaBpm)} bpm`));
  }
  return items;
});

const summaryLine = computed(() => facts.value.join(' · '));

const choosePeer = async (id: string) => {
  await switcherPop.value?.close();
  emit('select', id);
};

const openPeerDetail = async () => {
  if (!props.peer) return;
  const target = `/workouts/${props.peer.workout_id}`;
  await switcherPop.value?.close();
  armPageMorph(switcherBtn.value, target, { anySize: true });
  await router.push(target);
};

const askCompare = (event: MouseEvent) => {
  if (!props.peer) return;
  const labelA = `${fullDate(props.primary.start_time)} · ${workoutTitle(props.primary)}`;
  const labelB = `${fullDate(props.peer.start_time)} · ${workoutTitle(props.peer)}`;
  const summary = [verdict.value?.label, summaryLine.value].filter(Boolean).join('：');
  void launchAsk({
    preset: {
      key: 'workoutCompare',
      categories: ['workout', 'sleep', 'recovery', 'training'],
      days: 14,
      daysBy: { workout: 1, sleep: 3, recovery: 7, training: 14 },
      detail: 'detailed',
    },
    prompt: t.value.comparePrompt(labelA, labelB, summary),
    workoutIds: [props.primary.workout_id, props.peer.workout_id],
    sourceEl: (event.currentTarget as HTMLElement | null) ?? null,
    anySize: true,
  });
};
</script>

<template>
  <section class="compare-bar" role="region" :aria-label="t.overlayPopTitle">
    <div class="bar-legend">
      <span class="leg-a"><i class="sw-solid" aria-hidden="true" />{{ t.overlayCurrent }}</span>
      <span class="leg-vs" aria-hidden="true">vs</span>
      <button
        ref="switcherBtn"
        type="button"
        class="peer-switch"
        aria-haspopup="dialog"
        :aria-expanded="switcherOpen"
        @click="switcherOpen = true"
      >
        <i class="sw-dashed" aria-hidden="true" />
        <span class="peer-label">
          {{ peer ? `${shortDate(peer.start_time)} ${workoutTitle(peer)}` : '…' }}
        </span>
        <span v-if="overlay && overlay.sharedMeters > 0" class="peer-shared">
          {{ t.overlayShared(formatDistance(overlay.sharedMeters)) }}
        </span>
        <Icon name="chevron-down" :size="13" class="peer-caret" />
      </button>
      <GlassPopover
        v-if="switcherOpen"
        ref="switcherPop"
        :anchor="switcherBtn"
        labelledby="compare-bar-pop-title"
        :width="320"
        @close="switcherOpen = false"
      >
        <h2 id="compare-bar-pop-title" class="pop-title" data-pop-item>{{ t.overlayPopTitle }}</h2>
        <div class="pop-list" data-pop-item>
          <button
            v-for="item in peers"
            :key="item.workoutId"
            type="button"
            :class="['pop-item', { active: peer?.workout_id === item.workoutId }]"
            @click="choosePeer(item.workoutId)"
          >
            <span class="pop-date">{{ shortDate(item.startTime) }}</span>
            <span class="pop-name">{{ item.title }}</span>
            <span class="pop-meta">
              <template v-if="item.distanceM">{{ formatDistance(item.distanceM) }}</template>
              <template v-if="item.avgHr"> · {{ item.avgHr }} bpm</template>
            </span>
          </button>
        </div>
        <div class="pop-foot" data-pop-item>
          <button v-if="peer" type="button" class="pop-link" @click="openPeerDetail">
            {{ t.overlayOpenPeer }}<Icon name="arrow-right" :size="13" />
          </button>
          <button type="button" class="pop-link is-close" @click="emit('close')">
            {{ t.overlayExit }}
          </button>
        </div>
      </GlassPopover>
    </div>

    <div class="bar-takeaway">
      <span v-if="loading" class="bar-state">{{ t.overlayLoading }}</span>
      <span v-else-if="loadFailed" class="bar-state is-err" role="alert">{{ t.overlayLoadFailed }}</span>
      <template v-else-if="overlay && verdict">
        <span :class="['verdict-pill', `is-${verdict.tone}`]">{{ verdict.label }}</span>
        <span v-if="summaryLine" class="takeaway-text">{{ summaryLine }}</span>
      </template>
    </div>

    <div class="bar-actions">
      <button v-if="peer && overlay" type="button" class="ask-btn" @click="askCompare">
        <Icon name="spark" :size="13" />{{ t.askAi }}
      </button>
      <button type="button" class="close-btn" :aria-label="t.overlayExit" :title="t.overlayExit" @click="emit('close')">
        <Icon name="x" :size="14" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.compare-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 9px 14px;
  border-radius: var(--radius-lg);
  background: var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
  font-size: var(--fs-xs);
}
.bar-legend {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex: none;
  min-width: 0;
}
.leg-a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink);
  font-weight: 650;
  white-space: nowrap;
}
.leg-vs { color: var(--subtle); font-weight: 600; }
.sw-solid { width: 12px; height: 2.5px; border-radius: 2px; background: var(--heart); flex: none; }
.sw-dashed { width: 12px; border-top: 2px dashed var(--subtle); flex: none; }

.peer-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 999px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
  color: var(--ink);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.peer-switch:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); }
.peer-switch:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.peer-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.peer-shared {
  padding-left: 6px;
  border-left: 1px solid var(--mat-line);
  color: var(--subtle);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.peer-caret { color: var(--subtle); flex: none; }

.bar-takeaway {
  display: flex;
  flex: 1 1 240px;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}
.bar-state { color: var(--muted); }
.bar-state.is-err { color: var(--danger); }
.verdict-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: var(--fs-2xs);
  font-weight: 700;
  white-space: nowrap;
}
.verdict-pill.is-good { background: color-mix(in srgb, var(--training) 15%, transparent); color: var(--training); }
.verdict-pill.is-warn { background: color-mix(in srgb, var(--heart) 15%, transparent); color: var(--heart); }
.verdict-pill.is-accent { background: color-mix(in srgb, var(--pace) 15%, transparent); color: var(--pace); }
.verdict-pill.is-neutral { background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--muted); }
.takeaway-text {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}

.bar-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  flex: none;
}
.ask-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 11px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
  font: inherit;
  font-size: var(--fs-xs);
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.ask-btn:hover { background: color-mix(in srgb, var(--accent) 24%, transparent); }
.ask-btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.close-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--muted);
  cursor: pointer;
}
.close-btn:hover { background: color-mix(in srgb, var(--ink) 14%, transparent); color: var(--ink); }
.close-btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.pop-title { margin: 2px 0 4px; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; }
.pop-list { display: grid; gap: 4px; }
.pop-item {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-xs);
  text-align: left;
  cursor: pointer;
}
.pop-item:hover { background: color-mix(in srgb, var(--ink) 7%, transparent); }
.pop-item.active { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.pop-date { color: var(--subtle); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pop-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pop-meta { color: var(--subtle); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pop-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--mat-line);
}
.pop-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
}
.pop-link:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.pop-link.is-close { color: var(--muted); }
</style>

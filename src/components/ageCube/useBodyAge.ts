/** 年龄魔方页的数据：读一次给齐，改设置 / 记血检以后重读。 */
import { computed, onMounted, ref, watch } from 'vue';
import type { BloodTest, BodyAgeOverview, BodyAgeSettings, LabValues } from '../../types/bodyAge';
import { useSyncController } from '../../composables/useSyncController';
import { backend, isDesktop, toUserMessage } from '../../lib/bridge';
import { createLoadSeq } from '../../lib/loadSeq';
import { afterMotion } from '../../lib/motion/budget';
import { pageQuery } from '../../lib/pageQueries';
import { cached, forgetReads, peek } from '../../lib/readCache';
import { useAgeCubeText } from './ageCube.i18n';

export const useBodyAge = () => {
  const t = useAgeCubeText();
  const { dataRevision } = useSyncController();
  // 从概览点进来之前多半已经预先读好了：第一帧就用它。
  const overview = ref<BodyAgeOverview | null>(isDesktop() ? peek(pageQuery.bodyAge())?.value ?? null : null);
  const error = ref<string | null>(null);
  const seq = createLoadSeq();
  const load = async (fresh = false) => {
    const mine = seq.next();
    error.value = null;
    if (!isDesktop()) { error.value = t.value.desktopOnly; return; }
    if (fresh) forgetReads('body_age');
    try {
      const next = await cached(pageQuery.bodyAge());
      if (seq.isCurrent(mine)) overview.value = next;
    } catch (cause) {
      if (seq.isCurrent(mine)) error.value = toUserMessage(cause, t.value.loadFailed);
    }
  };
  onMounted(() => { if (overview.value) afterMotion(() => { void load(); }); else void load(); });
  watch(dataRevision, () => { void load(); });

  return {
    overview, error, load,
    report: computed(() => overview.value?.report ?? null),
    saveSettings: async (settings: BodyAgeSettings) => { await backend.bodyAgeSaveSettings(settings); await load(true); },
    /** 改了抽血日期就是挪到那一天：先存新的，再删掉原来那次。 */
    saveBlood: async (drawnOn: string, values: LabValues, previous: BloodTest | null) => {
      await backend.bloodTestSave(drawnOn, values);
      if (previous && previous.drawnOn !== drawnOn) await backend.bloodTestDelete(previous.id);
      await load(true);
    },
    removeBlood: async (id: number) => { await backend.bloodTestDelete(id); await load(true); },
  };
};

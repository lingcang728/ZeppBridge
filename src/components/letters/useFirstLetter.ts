/**
 * 本机的第一封来信（没有就是 null）：信匣「来信」栏打开时读一次；信匣开着的时候它寄到了也跟上。
 * `ready` 之前不知道有没有，别急着写「还没有来信」。
 */
import { onMounted, ref, shallowRef, watch } from 'vue';
import { backend } from '../../lib/bridge';
import { mailState } from '../../services/mailState';
import type { FirstLetter } from '../../types/letters';

export function useFirstLetter() {
  const first = shallowRef<{ id: number; letter: FirstLetter } | null>(null);
  const ready = ref(false);
  const load = async () => {
    try {
      const row = (await backend.dataLettersState()).letters.find((letter) => letter.kind === 'first' && letter.first);
      first.value = row?.first ? { id: row.id, letter: row.first } : null;
    } catch { /* 读不到就当没有，作者来信照常摆 */ }
    ready.value = true;
  };
  onMounted(load);
  watch(() => mailState.first, (arrived) => { if (arrived && !first.value) void load(); });
  return { first, ready };
}

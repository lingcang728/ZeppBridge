import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

export function useShowcase(root: Ref<HTMLElement | null>) {
  const near = ref(false), hidden = ref(false), reduced = ref(false), paused = ref(false), optedIn = ref(false), finished = ref(false);
  /** 离视口超过一屏半：演示框可以整个卸掉，回来时再装（near 在 420px 内装，两条线隔开，来回滚不会反复装卸）。 */
  const far = ref(true);
  // Adjacent stories (sleep and workouts) play together. Each keeps its own clock.
  const visible = ref(false);
  const running = computed(() => visible.value && !finished.value && !hidden.value && !paused.value && (!reduced.value || optedIn.value));
  let preload: IntersectionObserver | undefined, visibility: IntersectionObserver | undefined, distance: IntersectionObserver | undefined, query: MediaQueryList | undefined;
  const preference = () => { reduced.value = query?.matches ?? false; };
  const tabVisibility = () => { hidden.value = document.hidden; };
  const reset = () => { finished.value = false; };
  const finish = () => { finished.value = true; };
  const play = () => { finished.value = false; optedIn.value = true; paused.value = false; };
  const toggle = () => { if (paused.value || (reduced.value && !optedIn.value)) play(); else paused.value = true; };
  onMounted(() => {
    query = matchMedia('(prefers-reduced-motion: reduce)'); preference(); tabVisibility();
    query.addEventListener('change', preference);
    document.addEventListener('visibilitychange', tabVisibility);
    preload = new IntersectionObserver(entries => {
      for (const entry of entries) near.value = entry.isIntersecting;
    }, { rootMargin: '420px 0px' });
    distance = new IntersectionObserver(entries => {
      for (const entry of entries) far.value = !entry.isIntersecting;
    }, { rootMargin: '150% 0px' });
    visibility = new IntersectionObserver(entries => {
      for (const entry of entries) {
        visible.value = entry.isIntersecting && entry.intersectionRect.height > 0;
      }
    }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20), rootMargin: '-72px 0px -4% 0px' });
    if (root.value) { preload.observe(root.value); visibility.observe(root.value); distance.observe(root.value); }
  });
  onBeforeUnmount(() => {
    preload?.disconnect(); visibility?.disconnect(); distance?.disconnect();
    query?.removeEventListener('change', preference); document.removeEventListener('visibilitychange', tabVisibility);
  });
  return { near, far, running, paused, reduced, optedIn, play, toggle, reset, finish };
}

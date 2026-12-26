import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { isTauri, toUserMessage } from './useTauriApi';
import { createLoadSeq } from '../lib/loadSeq';
import { cached, peek, type Query } from '../lib/readCache';

/** 后端一次最多给这么多条（commands/data 的 MAX_PAGE_SIZE）。 */
const MAX_PAGE = 500;

/**
 * 睡眠列表和运动列表共用的分页状态（审计 R03）：首页、加载更多、请求代次、按 id 去重。
 *
 * 分页，不是上限：以前写死 `getRecentSleep(500)`，后端 SQL 又只有 LIMIT 没有 OFFSET，
 * 第 501 条之后的记录在应用里根本没有入口（Reddit p6zxyo7）。每页 200：首屏更快，
 * 「加载更多」按一下就有下一批。
 *
 * `items` 是后端返回的**原始**条数（运动页的「可展示」过滤由页面自己做）：offset 必须
 * 和后端的行号对得上，不然越翻越漏。同步在翻页途中插进新记录会让边界上出现一条重复——
 * 按 id 去一次重，比前端维护游标简单，也不会因一次同步就把整个列表推翻重来。
 */
export function usePagedRecords<T>(options: {
  loadPage: (limit: number, offset: number) => Promise<{ items: T[]; total: number }>;
  idOf: (item: T) => string;
  /** 取失败时的兜底文案（后端错误码取不到本地化文本时用）。 */
  failedText: () => string;
  pageSize?: number;
  /** 首页（offset 0、一页大小）走的查询：预加载读好了的话，第一帧就是列表，不放骨架（lib/pageQueries.ts）。
   *  返回 null = 此刻看的不是那一份（运动页切到「已隐藏」），照常走 loadPage。 */
  firstPage?: () => Query<{ items: T[]; total: number }> | null;
}) {
  const pageSize = options.pageSize ?? 200;
  const items = shallowRef<T[]>([]);
  const loading = ref(true);
  const firstQuery = options.firstPage?.() ?? null;
  const first = isTauri() && firstQuery ? peek(firstQuery) : null;
  /** 第一帧用的是先前读好的首页（页面挂载时的重读可以等形变放完）。 */
  const preloaded = Boolean(first);
  const loadingMore = ref(false);
  const error = ref<string | null>(null);
  /** 列表已经有内容时的重查失败：保留旧列表，只在旁边说一句。 */
  const staleError = ref<string | null>(null);
  const total = ref(first?.value.total ?? 0);
  if (first) {
    items.value = first.value.items;
    loading.value = false;
  }
  const epoch = createLoadSeq();
  const hasMore = computed(() => items.value.length < total.value);

  /** 从 `offset` 起取 `count` 条。后端一次最多给 500 条，多的分几趟取。 */
  const readRange = async (count: number, offset: number) => {
    const got: T[] = [];
    let known = 0;
    for (;;) {
      const page = await options.loadPage(Math.min(MAX_PAGE, count - got.length), offset + got.length);
      got.push(...page.items);
      known = page.total;
      if (!page.items.length || got.length >= count || offset + got.length >= known) return { items: got, total: known };
    }
  };
  /** 重读回来和手上一字不差的，留着原来那一条：没变的行不用跟着重画。 */
  const keepSame = (next: T[]) => {
    const old = new Map(items.value.map((item) => [options.idOf(item), item]));
    const merged = next.map((item) => {
      const before = old.get(options.idOf(item));
      return before && JSON.stringify(before) === JSON.stringify(item) ? before : item;
    });
    return merged.length > 0 && merged.length === items.value.length && merged.every((item, i) => item === items.value[i]) ? items.value : merged;
  };

  /*
   * 数据变了之后的重查也走这里：取回「至少已经加载过的那么多」条，而不是退回第一页。
   * 这两页放进缓存就是为了保住滚动位置，以前任何一次同步都把 600 行退回 200 行。
   * 失败时不把好好的列表换成错误卡（重放期间库忙是常态），只有本来就空才显示错误。
   */
  const load = async () => {
    const seq = epoch.next();
    const keep = Math.max(pageSize, items.value.length);
    // 列表已经在（预先读好的首页、或者上一次的结果）：留着原地换，不退回骨架。
    if (!items.value.length) loading.value = true;
    error.value = null;
    staleError.value = null;
    if (!isTauri()) {
      items.value = [];
      total.value = 0;
      loading.value = false;
      return;
    }
    try {
      const query = keep === pageSize ? options.firstPage?.() : null;
      const page = await (query ? cached(query) : readRange(keep, 0));
      if (!epoch.isCurrent(seq)) return;
      items.value = keepSame(page.items);
      total.value = page.total;
    } catch (cause) {
      if (!epoch.isCurrent(seq)) return;
      const text = toUserMessage(cause, options.failedText());
      if (items.value.length) staleError.value = text;
      else error.value = text;
    } finally {
      if (epoch.isCurrent(seq)) loading.value = false;
    }
  };

  /* 剩下的提前读好、先不画：换到月 / 年、或者滚到底时手上就有，不用等一页一页补。 */
  let ahead: { seq: number; from: number; page: Promise<{ items: T[]; total: number }> } | null = null;
  const warm = () => {
    if (loading.value || !hasMore.value) return null;
    const seq = epoch.current(), from = items.value.length;
    if (ahead?.seq !== seq || ahead.from !== from) {
      const mine = { seq, from, page: readRange(total.value - from, from) };
      mine.page.catch(() => { if (ahead === mine) ahead = null; });
      ahead = mine;
    }
    return ahead.page;
  };
  /** 一次把剩下的全接上。 */
  const loadAll = async () => {
    while (loadingMore.value) await new Promise((resolve) => { setTimeout(resolve, 40); });
    warm();
    await loadMore();
  };

  const loadMore = async () => {
    if (loadingMore.value || loading.value || !hasMore.value) return;
    const seq = epoch.current();
    loadingMore.value = true;
    try {
      const ready = ahead?.seq === seq && ahead.from === items.value.length ? ahead.page : null;
      const page = await (ready ?? options.loadPage(pageSize, items.value.length));
      if (!epoch.isCurrent(seq)) return;
      const seen = new Set(items.value.map(options.idOf));
      items.value = [...items.value, ...page.items.filter((item) => !seen.has(options.idOf(item)))];
      total.value = page.total;
    } catch (cause) {
      if (!epoch.isCurrent(seq)) return;
      // 已经显示着的那几页不能因为「下一页」失败就整页换成错误卡。
      staleError.value = toUserMessage(cause, options.failedText());
    } finally {
      // loadingMore 是这一次调用自己的标记，不像 loading 会被更新的 load() 接手——
      // 没有别人会清它，所以即使代次在等待中过期了也要在这里复位。
      loadingMore.value = false;
    }
  };

  /*
   * 滚到底自己读下一页（issue #143：「列表停在 2026 年 6 月，更早的打不开」——那正是第 200 条，
   * 「加载更多」按钮在底下没被看到）。页面把 `sentinel` 绑在按钮那一行上；按钮留着，
   * 不支持 IntersectionObserver 或读失败之后还能手动点。提前 600px 开读，滚到底时下一页已经在了。
   */
  const sentinel = ref<HTMLElement | null>(null);
  let observer: IntersectionObserver | null = null;
  const stop = watch(sentinel, (element) => {
    observer?.disconnect();
    observer = null;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver(async (entries) => {
      // 读失败过就停下，等人手动点，不在底下反复撞同一个错误。
      if (!entries.some((entry) => entry.isIntersecting) || staleError.value) return;
      await loadMore();
      // 读完一页它可能仍在视野里（这一页很短）：重新观察一次，让观察器再报一次当前状态。
      if (observer === watcher && sentinel.value === element) { watcher.unobserve(element); watcher.observe(element); }
    }, { rootMargin: '600px 0px' });
    observer = watcher;
    observer.observe(element);
  });
  onBeforeUnmount(() => { stop(); observer?.disconnect(); observer = null; });
  /** 模板里 `:ref="sentinelRef"` 绑到「加载更多」那一行。 */
  const sentinelRef = (element: unknown) => { sentinel.value = element instanceof HTMLElement ? element : null; };

  return { items, loading, loadingMore, error, staleError, total, hasMore, load, loadMore, loadAll, warm, preloaded, sentinelRef };
}

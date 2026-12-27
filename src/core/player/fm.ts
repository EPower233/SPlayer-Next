/**
 * 私人 FM（支持回退历史栈与手动跳过反馈）
 */

import type { Track } from "@shared/types/player";
import type { PersonalFmOptions } from "@shared/types/platform/netease";
import { fetchPersonalFm, submitFmSkip, submitFmTrash } from "@/apis/recommend/netease";
import { useStatusStore } from "@/stores/status";

/** 剩余曲目不足此数时后台续推，FM 单次返回约 3 首 */
const FM_PREFETCH_AHEAD = 1;
/** FM 可回退的历史曲目上限 */
const MAX_FM_HISTORY = 50;

let pool: Track[] = [];
let history: Track[] = [];
/** 续推在途 promise，并发复用 */
let fetchingPromise: Promise<void> | null = null;
/** FM 模式切换版本号，避免旧模式在途拉取污染新模式队列 */
let fmEpoch = 0;

/** 响应式历史栈长度，供播放器上一首按钮启用判断 */
const historyCount = ref(0);

const syncHistoryCount = (): void => {
  historyCount.value = history.length;
};

/** 私人 FM 当前是否存在可回退的上一首 */
export const canGoPrev = computed(() => historyCount.value > 0);

/** 当前 FM 曲目；池空返回 null */
export const current = (): Track | null => pool[0] ?? null;

/** 池是否非空 */
export const hasTracks = (): boolean => pool.length > 0;

/** 拉一批新曲目追加到池末 */
const fetchMore = (): Promise<void> => {
  if (fetchingPromise) return fetchingPromise;
  const epoch = fmEpoch;
  fetchingPromise = (async () => {
    try {
      const more = (await fetchPersonalFm(useStatusStore().fmOptions)) ?? [];
      if (epoch !== fmEpoch) return;
      const seen = new Set(pool.map((track) => track.id));
      const fresh = more.filter((track) => !seen.has(track.id));
      if (fresh.length > 0) pool = [...pool, ...fresh];
    } catch (error) {
      console.error("[fm] 拉取失败:", error);
    } finally {
      if (epoch === fmEpoch) {
        fetchingPromise = null;
      }
    }
  })();
  return fetchingPromise;
};

/** 剩余曲目临近阈值时后台续推 */
const maybeFetch = (): void => {
  if (pool.length <= FM_PREFETCH_AHEAD) void fetchMore();
};

/** 弹出队头并保证剩余至少一首，无可用曲目返回 null */
const advance = async (recordHistory = true): Promise<Track | null> => {
  const prevTrack = pool[0];
  if (recordHistory && prevTrack) {
    history = [...history.slice(-(MAX_FM_HISTORY - 1)), prevTrack];
    syncHistoryCount();
  }
  pool = pool.slice(1);
  maybeFetch();
  if (pool.length === 0) {
    await fetchMore();
    if (pool.length === 0) return null;
  }
  return current();
};

/**
 * 启动私人 FM 播放
 * @param options - 可选的 FM 模式与场景选项
 * @returns 首曲 Track 实例，无可用曲目时返回 null
 */
export const start = async (options?: PersonalFmOptions): Promise<Track | null> => {
  const status = useStatusStore();
  const currentOptions = status.fmOptions ?? { mode: "DEFAULT" };
  if (options) {
    const isDifferentMode =
      options.mode !== currentOptions.mode || options.submode !== currentOptions.submode;
    if (isDifferentMode) {
      fmEpoch++;
      fetchingPromise = null;
      status.fmOptions = { ...options };
      pool = [];
      history = [];
      syncHistoryCount();
    }
  }
  if (pool.length === 0) await fetchMore();
  return current();
};

/**
 * 自然推进到下一首（不触发手动跳过反馈）
 * @returns 下一首 Track 实例，池空时返回 null
 */
export const next = (): Promise<Track | null> => advance(true);

/**
 * 手动跳过当前曲目并上报 FM 跳过反馈
 * @param playedSec - 当前曲目已播放秒数
 * @returns 下一首 Track 实例，池空时返回 null
 */
export const skipCurrent = async (playedSec?: number): Promise<Track | null> => {
  const track = current();
  if (track) {
    const options = useStatusStore().fmOptions;
    void submitFmSkip(track.id, playedSec, options).catch((error) =>
      console.error("[fm] 跳过反馈失败:", error),
    );
  }
  return advance(true);
};

/**
 * 回退到上一首已播 FM 曲目
 * @returns 上一首 Track 实例，无历史时返回 null
 */
export const prev = (): Track | null => {
  if (history.length === 0) return null;
  const previous = history[history.length - 1];
  history = history.slice(0, -1);
  syncHistoryCount();
  pool = [previous, ...pool];
  return current();
};

/**
 * 减少推荐并切到下一首（不记入可回退历史）
 * @param playedSec - 当前曲目已播放秒数，作为算法反馈
 * @returns 下一首 Track 实例，池空时返回 null
 */
export const dislikeCurrent = async (playedSec?: number): Promise<Track | null> => {
  const track = current();
  if (!track) return null;
  // API 失败不阻塞推进
  void submitFmTrash(track.id, playedSec).catch((error) =>
    console.error("[fm] 减少推荐失败:", error),
  );
  return advance(false);
};

/** 测试辅助：清空 FM 队列与回退栈 */
export const resetForTest = (): void => {
  fmEpoch++;
  pool = [];
  history = [];
  fetchingPromise = null;
  syncHistoryCount();
};

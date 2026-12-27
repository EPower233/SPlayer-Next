import localforage from "localforage";
import type { Track } from "@shared/types/player";
import type { Platform, PlatformProfile } from "@shared/types/platform";
import {
  fetchDailyHistoryDates,
  fetchDailyHistoryDetail,
  fetchDailySongs,
} from "@/apis/recommend/netease";
import { useUserStore } from "@/stores/user";

const MAX_SEARCH_HISTORY = 20;
/** 每日推荐归档保留天数 */
const MAX_DAILY_ARCHIVE = 14;

const cacheDb = localforage.createInstance({ name: "splayer", storeName: "data-cache" });

/** 每日推荐逻辑日切换时刻：每日 6:00 更新，0-6 点仍算前一天 */
const DAILY_REFRESH_HOUR = 6;

/** 每日推荐逻辑日 key */
const todayKey = (): string =>
  new Date(Date.now() - DAILY_REFRESH_HOUR * 3600 * 1000).toDateString();

/** 一天的每日推荐 */
export interface DailyRecommendEntry {
  /** 本地日期 key（Date.toDateString()，可被 new Date() 解析回 Date） */
  date: string;
  /** 当天推荐曲目 */
  tracks: Track[];
}

/**
 * 通用本地数据 store
 * 用于沉淀那些跨页面、需持久化、但不归属任何业务模块的小块数据
 */
export const useDataStore = defineStore(
  "data",
  () => {
    /** 搜索历史（最新在前，去重，最多 20 条） */
    const searchHistory = ref<string[]>([]);

    /** 写入搜索历史 */
    const addSearchHistory = (keyword: string): void => {
      const word = keyword.trim();
      if (!word) return;
      const next = [word, ...searchHistory.value.filter((existing) => existing !== word)];
      if (next.length > MAX_SEARCH_HISTORY) next.length = MAX_SEARCH_HISTORY;
      searchHistory.value = next;
    };

    /** 移除某条搜索历史 */
    const removeSearchHistory = (keyword: string): void => {
      searchHistory.value = searchHistory.value.filter((existing) => existing !== keyword);
    };

    /** 清空搜索历史 */
    const clearSearchHistory = (): void => {
      searchHistory.value = [];
    };

    const user = useUserStore();

    /** 每日推荐归档 */
    let dailyArchive: DailyRecommendEntry[] = [];
    /** 当前内存归档归属的 userId */
    let dailyArchiveUserId: number | null = null;
    /** 账号切换版本号，用于使旧账号在途请求失效 */
    let dailyEpoch = 0;
    /** 今日每日推荐曲目 */
    const dailyRecommend = shallowRef<Track[]>([]);
    /** 历史每日推荐（不含今日，最新在前） */
    const dailyHistory = shallowRef<DailyRecommendEntry[]>([]);
    /** 云端历史每日推荐日期列表（YYYY-MM-DD，最新在前） */
    const cloudDailyDates = shallowRef<string[]>([]);
    /** 云端历史每日推荐曲目缓存（key 为 YYYY-MM-DD） */
    const cloudDailyTracks = shallowRef<Record<string, Track[]>>({});
    /** 进行中的拉取，去重并发调用 */
    let dailyRecommendLoading: Promise<Track[]> | null = null;
    let cloudDailyDatesLoading: Promise<string[]> | null = null;
    const cloudDailyDetailLoading = new Map<string, Promise<Track[]>>();

    /** 读取当前登录账号 userId（已登出为 null） */
    const getCurrentDailyUid = (): number | null =>
      user.isLoggedIn === false ? null : (user.profile?.userId ?? null);

    /** 账号变更或登出时清空日推缓存并使旧在途请求失效 */
    const resetDailyForUser = (nextUid: number | null): void => {
      dailyEpoch++;
      dailyArchive = [];
      dailyArchiveUserId = nextUid;
      dailyRecommend.value = [];
      dailyHistory.value = [];
      cloudDailyDates.value = [];
      cloudDailyTracks.value = {};
      dailyRecommendLoading = null;
      cloudDailyDatesLoading = null;
      cloudDailyDetailLoading.clear();
    };

    watch(getCurrentDailyUid, (nextUid) => {
      if (nextUid !== dailyArchiveUserId) {
        resetDailyForUser(nextUid);
      }
    });

    /** 用归档刷新今日 / 历史两个对外 ref */
    const syncDaily = (): void => {
      const head = dailyArchive[0];
      const todayReady = head?.date === todayKey();
      dailyRecommend.value = todayReady ? (head?.tracks ?? []) : [];
      dailyHistory.value = todayReady ? dailyArchive.slice(1) : dailyArchive;
    };

    /**
     * 取每日推荐曲目：当天已有直接返回，否则按 IndexedDB → 网络 顺序获取
     * 缓存按 userId 分键（`daily-recommend-archive:${uid}`）
     * 新一天的数据会把旧数据沉淀进历史归档（IndexedDB 持久化，保留近 14 天）
     * 逻辑日以 6:00 为界，失败返回空数组。各处可直接调用，已就绪时即时返回
     * @param force - 强制重新拉取并覆盖当天归档
     */
    const ensureDailyRecommend = async (force = false): Promise<Track[]> => {
      const uid = getCurrentDailyUid();
      if (uid == null) {
        if (dailyArchiveUserId !== null) resetDailyForUser(null);
        return [];
      }
      // 用户切换 → 丢弃旧用户的内存归档与在途请求，避免串数据
      if (dailyArchiveUserId !== uid) {
        resetDailyForUser(uid);
      }
      const cacheKey = `daily-recommend-archive:${uid}`;
      const head = dailyArchive[0];
      if (!force && head?.date === todayKey() && head.tracks.length > 0) {
        return dailyRecommend.value;
      }
      if (dailyRecommendLoading) return dailyRecommendLoading;
      const epoch = dailyEpoch;
      dailyRecommendLoading = (async () => {
        try {
          if (dailyArchive.length === 0) {
            const cached = await cacheDb.getItem<DailyRecommendEntry[]>(cacheKey).catch(() => null);
            if (epoch !== dailyEpoch || getCurrentDailyUid() !== uid) return [];
            if (cached?.length) {
              dailyArchive = cached;
              syncDaily();
            }
          }
          const cachedHead = dailyArchive[0];
          if (!force && cachedHead?.date === todayKey() && cachedHead.tracks.length > 0) {
            return dailyRecommend.value;
          }
          const tracks = await fetchDailySongs();
          if (epoch !== dailyEpoch || getCurrentDailyUid() !== uid) return [];
          if (tracks.length > 0) {
            // 当天已在归档则覆盖，否则前插为新的一天
            const rest =
              dailyArchive[0]?.date === todayKey() ? dailyArchive.slice(1) : dailyArchive;
            dailyArchive = [{ date: todayKey(), tracks }, ...rest].slice(0, MAX_DAILY_ARCHIVE);
            syncDaily();
            cacheDb.setItem(cacheKey, dailyArchive).catch(() => {});
          }
          return dailyRecommend.value;
        } catch (error) {
          console.warn("[data] daily recommend failed:", error);
          return epoch === dailyEpoch ? dailyRecommend.value : [];
        } finally {
          if (epoch === dailyEpoch) {
            dailyRecommendLoading = null;
          }
        }
      })();
      return dailyRecommendLoading;
    };

    /**
     * 拉取云端历史每日推荐可用日期列表（按 userId 隔离）
     * @param force - 是否强制刷新
     */
    const ensureCloudDailyDates = async (force = false): Promise<string[]> => {
      const uid = getCurrentDailyUid();
      if (uid == null) {
        if (dailyArchiveUserId !== null) resetDailyForUser(null);
        return [];
      }
      if (dailyArchiveUserId !== uid) {
        resetDailyForUser(uid);
      }
      if (!force && cloudDailyDates.value.length > 0) return cloudDailyDates.value;
      if (cloudDailyDatesLoading) return cloudDailyDatesLoading;
      const epoch = dailyEpoch;
      cloudDailyDatesLoading = (async () => {
        try {
          const dates = await fetchDailyHistoryDates();
          if (epoch !== dailyEpoch || getCurrentDailyUid() !== uid) return [];
          cloudDailyDates.value = dates;
          return cloudDailyDates.value;
        } catch (error) {
          console.warn("[data] cloud daily history dates failed:", error);
          return epoch === dailyEpoch ? cloudDailyDates.value : [];
        } finally {
          if (epoch === dailyEpoch) {
            cloudDailyDatesLoading = null;
          }
        }
      })();
      return cloudDailyDatesLoading;
    };

    /**
     * 懒加载指定 YYYY-MM-DD 日期的云端历史日推歌曲列表
     * @param isoDate - YYYY-MM-DD 日期
     */
    const loadCloudDailyDetail = async (isoDate: string): Promise<Track[]> => {
      const uid = getCurrentDailyUid();
      if (uid == null) {
        if (dailyArchiveUserId !== null) resetDailyForUser(null);
        return [];
      }
      if (dailyArchiveUserId !== uid) {
        resetDailyForUser(uid);
      }
      const existing = cloudDailyTracks.value[isoDate];
      if (existing && existing.length > 0) return existing;
      const inflight = cloudDailyDetailLoading.get(isoDate);
      if (inflight) return inflight;
      const epoch = dailyEpoch;
      const task = (async () => {
        const cacheKey = `daily-cloud-detail:${uid}:${isoDate}`;
        try {
          const cached = await cacheDb.getItem<Track[]>(cacheKey).catch(() => null);
          if (epoch !== dailyEpoch || getCurrentDailyUid() !== uid) return [];
          if (cached && cached.length > 0) {
            cloudDailyTracks.value = { ...cloudDailyTracks.value, [isoDate]: cached };
            return cached;
          }
          const tracks = await fetchDailyHistoryDetail(isoDate);
          if (epoch !== dailyEpoch || getCurrentDailyUid() !== uid) return [];
          if (tracks.length > 0) {
            cloudDailyTracks.value = { ...cloudDailyTracks.value, [isoDate]: tracks };
            cacheDb.setItem(cacheKey, tracks).catch(() => {});
          }
          return tracks;
        } catch (error) {
          console.warn(`[data] cloud daily detail (${isoDate}) failed:`, error);
          return [];
        } finally {
          if (epoch === dailyEpoch) {
            cloudDailyDetailLoading.delete(isoDate);
          }
        }
      })();
      cloudDailyDetailLoading.set(isoDate, task);
      return task;
    };

    /** 辅助平台登录资料 */
    const platformProfiles = ref<Partial<Record<Platform, PlatformProfile>>>({});

    /**
     * 获取指定平台的登录资料
     * @param platform - 平台标识
     */
    const getPlatformProfile = (platform: Platform): PlatformProfile | null =>
      platformProfiles.value[platform] ?? null;

    /**
     * 设置指定平台的登录资料
     * @param platform - 平台标识
     * @param profile - 资料对象，为 null 时清除该平台
     */
    const setPlatformProfile = (platform: Platform, profile: PlatformProfile | null): void => {
      const next = { ...platformProfiles.value };
      if (profile) {
        next[platform] = profile;
      } else {
        delete next[platform];
      }
      platformProfiles.value = next;
    };

    /**
     * 清除指定平台的登录资料
     * @param platform - 平台标识
     */
    const clearPlatformProfile = (platform: Platform): void => {
      setPlatformProfile(platform, null);
    };

    return {
      searchHistory,
      addSearchHistory,
      removeSearchHistory,
      clearSearchHistory,
      dailyRecommend,
      dailyHistory,
      cloudDailyDates,
      cloudDailyTracks,
      ensureDailyRecommend,
      ensureCloudDailyDates,
      loadCloudDailyDetail,
      platformProfiles,
      getPlatformProfile,
      setPlatformProfile,
      clearPlatformProfile,
    };
  },
  {
    persist: {
      storage: localStorage,
      pick: ["searchHistory", "platformProfiles"],
    },
  },
);

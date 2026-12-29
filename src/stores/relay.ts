/**
 * NCM 跨端播放接力（PlayContinue / relay/*）服务与状态管理
 *
 * 与 Android `PlayContinueHandleImp` 行为对齐：
 * - 仅上报 NCM 曲目与播放队列窗口（默认最多 50 首）
 * - 处于一起听（Listen Together）房间时自动暂停跨端接力上报，避免状态互相打架
 * - 支持一键拉取云端或指定设备的播放队列和毫秒级进度并续播
 */

import type { RepeatMode, ShuffleMode, Track } from "@shared/types/player";
import { netease as neteaseApi } from "@/apis/netease";
import { songsByIds } from "@/apis/song/netease";
import { useUserStore } from "@/stores/user";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { useTogetherStore } from "@/stores/together";
import { useMultiTogetherStore } from "@/stores/multiTogether";
import * as queue from "@/stores/queue";
import * as playback from "@/services/playback";
import * as player from "@/core/player";

/** 跨端接力设备信息（对齐 Android DeviceSetting） */
export interface RelayDeviceSetting {
  id: string;
  name: string;
  osType: string;
  icon?: string;
  enable: boolean;
  groupName?: string;
}

/** 跨端接力拉取结果（对齐 Android RelayInfoVO） */
export interface RelayPulledInfo {
  deviceId?: string;
  sessionId?: string;
  relayMode?: string;
  playMode?: string;
  sourceId?: string;
  sourceType?: string;
  resourceIds: string[];
  currentResourceId: string | null;
  progressMs: number;
}

/** 跨端接力服务端配置（对齐 Android RelayConfigVO） */
export interface RelayServerConfig {
  enable: boolean;
  radioProgressInterval: number;
  snapshotSize: number;
}

const DEFAULT_SNAPSHOT_SIZE = 50;
const PROGRESS_SUBMIT_INTERVAL_MS = 25_000;
const AUTO_CONTINUE_TIMEOUT_MS = 3000;

/** 将播放器模式映射为 NCM 接力 playMode */
export const mapPlayModeForRelay = (repeatMode: RepeatMode, shuffleMode: ShuffleMode): string => {
  if (repeatMode === "one") return "SINGLE_LOOP";
  if (shuffleMode === "on") return "SHUFFLE";
  return "ORDER";
};

/** 围绕当前播放位置截取最多 snapshotSize 首 NCM 曲目窗口 */
export const buildRelayResourceWindow = (
  tracks: readonly Track[],
  currentIndex: number,
  snapshotSize = DEFAULT_SNAPSHOT_SIZE,
): Array<{ id: string; type: "SONG" }> => {
  const ncmEntries = tracks
    .map((track, idx) => ({ track, idx }))
    .filter((entry) => entry.track.source === "netease" && /^\d+$/.test(entry.track.id));
  if (ncmEntries.length === 0) return [];
  const cap = Math.max(1, Math.min(snapshotSize, 100));
  if (ncmEntries.length <= cap) {
    return ncmEntries.map((entry) => ({ id: entry.track.id, type: "SONG" }));
  }
  const pivot = Math.max(
    0,
    ncmEntries.findIndex((entry) => entry.idx >= currentIndex),
  );
  const half = Math.floor(cap / 2);
  let start = Math.max(0, pivot - half);
  if (start + cap > ncmEntries.length) start = Math.max(0, ncmEntries.length - cap);
  return ncmEntries.slice(start, start + cap).map((entry) => ({
    id: entry.track.id,
    type: "SONG",
  }));
};

/** 解析 relay/setting/show 响应为扁平设备列表 */
export const parseRelayDevices = (body: unknown): RelayDeviceSetting[] => {
  const data = (body as { data?: { groups?: unknown[] }; groups?: unknown[] })?.data ?? body;
  const groups = (data as { groups?: unknown[] })?.groups;
  if (!Array.isArray(groups)) return [];
  const devices: RelayDeviceSetting[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    if (!group || typeof group !== "object") continue;
    const g = group as { name?: string; title?: string; devices?: unknown[]; items?: unknown[] };
    const groupName = String(g.name ?? g.title ?? "").trim() || undefined;
    for (const raw of g.devices ?? g.items ?? []) {
      if (!raw || typeof raw !== "object") continue;
      const d = raw as {
        id?: string;
        deviceId?: string;
        name?: string;
        osType?: string;
        icon?: string;
        enable?: boolean;
      };
      const id = String(d.id ?? d.deviceId ?? "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      devices.push({
        id,
        name: String(d.name ?? id),
        osType: String(d.osType ?? ""),
        icon: d.icon,
        enable: Boolean(d.enable),
        groupName,
      });
    }
  }
  return devices;
};

/** 解析 relay/play/pull 响应为标准跨端进度结构 */
export const parseRelayPullInfo = (body: unknown): RelayPulledInfo | null => {
  const data = (body as { data?: unknown })?.data ?? body;
  if (!data || typeof data !== "object") return null;
  const raw = data as {
    deviceId?: string;
    sessionId?: string;
    relayMode?: string;
    playMode?: string;
    sourceId?: string;
    sourceType?: string;
    resources?: Array<{ id?: string | number; type?: string }>;
    currentPlayState?: {
      resourceId?: string | number;
      resourceType?: string;
      progress?: number;
    };
  };
  const resourceIds: string[] = [];
  const seen = new Set<string>();
  for (const res of raw.resources ?? []) {
    const id = String(res?.id ?? "").trim();
    const type = String(res?.type ?? "SONG").toUpperCase();
    if (!id || (type && type !== "SONG" && type !== "4") || seen.has(id)) continue;
    seen.add(id);
    resourceIds.push(id);
  }
  const currentId = raw.currentPlayState?.resourceId
    ? String(raw.currentPlayState.resourceId).trim()
    : (resourceIds[0] ?? null);
  if (currentId && !seen.has(currentId)) {
    resourceIds.unshift(currentId);
  }
  if (resourceIds.length === 0) return null;
  const progressMs = Math.max(0, Number(raw.currentPlayState?.progress ?? 0) || 0);
  return {
    deviceId: raw.deviceId,
    sessionId: raw.sessionId,
    relayMode: raw.relayMode,
    playMode: raw.playMode,
    sourceId: raw.sourceId,
    sourceType: raw.sourceType,
    resourceIds,
    currentResourceId: currentId,
    progressMs,
  };
};

export const useRelayStore = defineStore(
  "relay",
  () => {
    /** 启动或登录时自动接回云端进度，与本机上报开关独立 */
    const autoContinueEnabled = ref(true);
    /** 自动上报本机播放队列与进度 */
    const autoSubmitEnabled = ref(false);
    /** 跨端接力弹窗开关 */
    const dialogOpen = ref(false);
    /** 跨端设备列表 */
    const devices = shallowRef<RelayDeviceSetting[]>([]);
    /** 服务端配置 */
    const serverConfig = shallowRef<RelayServerConfig>({
      enable: true,
      radioProgressInterval: 25,
      snapshotSize: DEFAULT_SNAPSHOT_SIZE,
    });
    /** 状态标记 */
    const loadingDevices = ref(false);
    const pulling = ref(false);
    const submitting = ref(false);
    const lastSyncedAt = ref<number | null>(null);
    const lastError = ref("");

    const createSessionId = (): string =>
      `sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let sessionId = createSessionId();
    let stopSnapshotWatch: (() => void) | null = null;
    let requestEpoch = 0;
    let pullToken = 0;
    let configToken = 0;
    let progressTimer: ReturnType<typeof setInterval> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    /** 读取当前登录账号标识（未登录为 null） */
    const getCurrentUserKey = (): string | null => {
      const user = useUserStore();
      if (!user.isLoggedIn) return null;
      const uid = user.profile?.userId;
      return uid != null ? String(uid) : "__logged_in__";
    };

    /** 入房、在房和离房期间都不能让接力读写播放队列 */
    const isTogetherOccupied = (): boolean => {
      const pair = useTogetherStore();
      const multi = useMultiTogetherStore();
      return pair.isActive || pair.isBusy || multi.isActive || multi.isBusy;
    };

    const resetAccountState = (): void => {
      requestEpoch++;
      pullToken++;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      devices.value = [];
      serverConfig.value = {
        enable: true,
        radioProgressInterval: 25,
        snapshotSize: DEFAULT_SNAPSHOT_SIZE,
      };
      loadingDevices.value = false;
      pulling.value = false;
      submitting.value = false;
      lastSyncedAt.value = null;
      lastError.value = "";
      sessionId = createSessionId();
    };

    const canUploadNow = (): boolean => {
      const user = useUserStore();
      const media = useMediaStore();
      // 对齐 Android utils.l4 + datasource.a：服务端 RelayConfigVO.enable 为总开关，关闭时阻断自动上传与进度上报
      if (
        !user.isLoggedIn ||
        pulling.value ||
        !autoSubmitEnabled.value ||
        !serverConfig.value.enable
      ) {
        return false;
      }
      // 一起听进行中时暂停跨端接力上报（对齐 Android PlayContinueHandleImp）
      if (isTogetherOccupied()) return false;
      if (!media.track || media.track.source !== "netease") return false;
      return /^\d+$/.test(media.track.id);
    };

    /** 拉取服务端接力配置 */
    const fetchConfig = async (): Promise<void> => {
      const startUserKey = getCurrentUserKey();
      if (startUserKey === null) return;
      const epoch = requestEpoch;
      const token = ++configToken;
      try {
        const body = await neteaseApi.relay_config_get<{
          data?: Partial<RelayServerConfig>;
        }>();
        if (token !== configToken || epoch !== requestEpoch || getCurrentUserKey() !== startUserKey)
          return;
        if (body?.data) {
          serverConfig.value = {
            enable: body.data.enable ?? true,
            radioProgressInterval: Math.max(
              10,
              Number(body.data.radioProgressInterval ?? 25) || 25,
            ),
            snapshotSize: Math.max(
              10,
              Number(body.data.snapshotSize ?? DEFAULT_SNAPSHOT_SIZE) || DEFAULT_SNAPSHOT_SIZE,
            ),
          };
        }
      } catch {
        // 使用默认参数兜底
      }
    };

    /** 刷新账号下支持跨端接力的设备列表 */
    const refreshDevices = async (): Promise<void> => {
      const startUserKey = getCurrentUserKey();
      if (startUserKey === null) {
        devices.value = [];
        return;
      }
      const epoch = requestEpoch;
      loadingDevices.value = true;
      lastError.value = "";
      try {
        const body = await neteaseApi.relay_setting_show({ all: true, settingKey: "RELAY_SWITCH" });
        if (epoch !== requestEpoch || getCurrentUserKey() !== startUserKey) return;
        devices.value = parseRelayDevices(body);
      } catch (err) {
        if (epoch !== requestEpoch || getCurrentUserKey() !== startUserKey) return;
        lastError.value = err instanceof Error ? err.message : String(err);
      } finally {
        if (epoch === requestEpoch) loadingDevices.value = false;
      }
    };

    /** 切换某设备的跨端接力开关 */
    const setDeviceRelayEnabled = async (deviceId: string, enable: boolean): Promise<boolean> => {
      const startUserKey = getCurrentUserKey();
      if (startUserKey === null) return false;
      const epoch = requestEpoch;
      const prev = devices.value;
      devices.value = prev.map((d) => (d.id === deviceId ? { ...d, enable } : d));
      try {
        await neteaseApi.relay_setting_update({
          targetDeviceId: deviceId,
          enable,
          settingKey: "RELAY_SWITCH",
        });
        return epoch === requestEpoch && getCurrentUserKey() === startUserKey;
      } catch (err) {
        if (epoch === requestEpoch && getCurrentUserKey() === startUserKey) {
          devices.value = prev;
          lastError.value = err instanceof Error ? err.message : String(err);
        }
        return false;
      }
    };

    /** 上报当前播放队列与播放状态 */
    const submitCurrentSnapshot = async (force = false): Promise<boolean> => {
      if (!force && !canUploadNow()) return false;
      const startUserKey = getCurrentUserKey();
      const status = useStatusStore();
      const media = useMediaStore();
      if (
        startUserKey === null ||
        !serverConfig.value.enable ||
        isTogetherOccupied() ||
        !media.track ||
        media.track.source !== "netease" ||
        !/^\d+$/.test(media.track.id)
      ) {
        return false;
      }
      const epoch = requestEpoch;
      const resources = buildRelayResourceWindow(
        queue.queue.value,
        status.playIndex,
        serverConfig.value.snapshotSize,
      );
      if (resources.length === 0) {
        resources.push({ id: media.track.id, type: "SONG" });
      }
      const progress = Math.max(0, Math.round(playback.getCurrentTime()));
      submitting.value = true;
      try {
        await neteaseApi.relay_songlist_submit({
          songListSubmitReq: {
            sessionId,
            relayMode: status.fmMode ? "FM" : "NORMAL",
            playMode: mapPlayModeForRelay(status.repeatMode, status.shuffleMode),
            sourceType: media.playbackContext?.originType ?? "PLAYLIST",
            sourceId: media.playbackContext?.originId ?? "",
            resources,
            currentPlayState: {
              resourceId: media.track.id,
              resourceType: "SONG",
              progress,
            },
          },
        });
        if (epoch !== requestEpoch || getCurrentUserKey() !== startUserKey) return false;
        lastSyncedAt.value = Date.now();
        return true;
      } catch {
        return false;
      } finally {
        if (epoch === requestEpoch) submitting.value = false;
      }
    };

    /** 仅上报当前播放进度（心跳） */
    const submitPlayStateOnly = async (): Promise<void> => {
      if (!canUploadNow()) return;
      const startUserKey = getCurrentUserKey();
      const media = useMediaStore();
      if (startUserKey === null || !media.track) return;
      const epoch = requestEpoch;
      const progress = Math.max(0, Math.round(playback.getCurrentTime()));
      try {
        await neteaseApi.relay_play_state_submit({
          playStateSubmitReq: {
            sessionId,
            currentPlayState: {
              resourceId: media.track.id,
              resourceType: "SONG",
              progress,
            },
          },
        });
        if (epoch === requestEpoch && getCurrentUserKey() === startUserKey) {
          lastSyncedAt.value = Date.now();
        }
      } catch {
        // 心跳上报失败不打扰播放
      }
    };

    /** 拉取云端进度，自动接力时让位于用户操作及房间恢复 */
    const pullAndContinue = async (
      targetDeviceId?: string,
      automatic = false,
    ): Promise<
      { ok: true; trackCount: number; currentTitle: string } | { ok: false; error: string }
    > => {
      const startUserKey = getCurrentUserKey();
      if (startUserKey === null) {
        return { ok: false, error: "请先登录 NCM 账号" };
      }
      if (isTogetherOccupied()) {
        return { ok: false, error: "请先退出一起听房间再拉取跨端进度" };
      }
      const token = ++pullToken;
      const epoch = requestEpoch;
      const status = useStatusStore();
      const initialQueue = queue.queue.value;
      const initialTrack = useMediaStore().track;
      const initialPosition = status.position;
      let timer: ReturnType<typeof setTimeout> | undefined;
      // 即使本轮请求返回前已经退出房间，也不能恢复入房前的接力
      let interrupted = false;
      const stopWatchingRoom = watch(
        isTogetherOccupied,
        (occupied) => {
          if (occupied) interrupted = true;
        },
        { flush: "sync" },
      );
      /** 自动接力在等待云端时不能覆盖本机新选择 */
      const getAbortReason = (beforePlay = true): string | null => {
        if (token !== pullToken || epoch !== requestEpoch || getCurrentUserKey() !== startUserKey) {
          return "账号或拉取状态已变化，已取消本次跨端接力";
        }
        if (interrupted || isTogetherOccupied()) {
          return "已进入一起听房间，已取消本次跨端接力";
        }
        if (
          automatic &&
          beforePlay &&
          (!autoContinueEnabled.value ||
            !serverConfig.value.enable ||
            status.isPlaying ||
            status.trackLoading ||
            status.fmMode ||
            queue.queue.value !== initialQueue ||
            useMediaStore().track !== initialTrack ||
            status.position !== initialPosition)
        ) {
          return "本机播放状态已变化，已取消自动接力";
        }
        return null;
      };

      pulling.value = true;
      lastError.value = "";
      try {
        // 仅限制启动时等待云端的时间，播放器开始加载后由播放器管理超时
        const deadline = automatic
          ? new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("自动接力超时")), AUTO_CONTINUE_TIMEOUT_MS);
            })
          : null;
        /** 手动拉取沿用接口本身的超时设置 */
        const waitFor = <T>(task: Promise<T>) => (deadline ? Promise.race([task, deadline]) : task);
        if (automatic) {
          await waitFor(fetchConfig());
          const reason = getAbortReason();
          if (reason) return { ok: false, error: reason };
        }
        const body = await waitFor(
          neteaseApi.relay_play_pull(targetDeviceId ? { targetDeviceId } : {}),
        );
        const abortedAfterPull = getAbortReason();
        if (abortedAfterPull) return { ok: false, error: abortedAfterPull };

        const info = parseRelayPullInfo(body);
        if (!info || info.resourceIds.length === 0) {
          return { ok: false, error: "云端暂无可接力的播放进度" };
        }
        const tracks = await waitFor(songsByIds(info.resourceIds));
        const abortedAfterSongs = getAbortReason();
        if (abortedAfterSongs) return { ok: false, error: abortedAfterSongs };

        if (tracks.length === 0) {
          return { ok: false, error: "未能获取接力曲目详情" };
        }
        const foundIndex = info.currentResourceId
          ? tracks.findIndex((tr) => tr.id === info.currentResourceId)
          : 0;
        if (info.currentResourceId && foundIndex === -1) {
          return {
            ok: false,
            error: "云端当前播放曲目缺失或已下架，无法对齐播放进度",
          };
        }
        const targetIndex = foundIndex;
        clearTimeout(timer);
        const autoPlay = !automatic || useSettingsStore().system.player.autoPlay;
        await player.playFrom(tracks, {
          startIndex: targetIndex,
          startPosition: info.progressMs,
          autoPlay,
        });
        const abortedAfterPlay = getAbortReason(false);
        if (abortedAfterPlay) return { ok: false, error: abortedAfterPlay };

        if (
          useMediaStore().track?.id !== tracks[targetIndex]?.id ||
          (status.state !== "playing" && status.state !== "paused")
        ) {
          return { ok: false, error: "未能加载接力歌曲" };
        }
        if (info.sessionId) sessionId = info.sessionId;
        lastSyncedAt.value = Date.now();
        return {
          ok: true,
          trackCount: tracks.length,
          currentTitle: tracks[targetIndex]?.title ?? "",
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!automatic && token === pullToken && epoch === requestEpoch) {
          lastError.value = message;
        }
        return { ok: false, error: message };
      } finally {
        clearTimeout(timer);
        stopWatchingRoom();
        if (token === pullToken) {
          pulling.value = false;
        }
      }
    };

    /** 仅在账号准备好且本机空闲时自动接力 */
    const autoContinue = async (): Promise<boolean> => {
      const status = useStatusStore();
      if (
        !autoContinueEnabled.value ||
        !useUserStore().profile?.userId ||
        pulling.value ||
        isTogetherOccupied() ||
        status.isPlaying ||
        status.trackLoading ||
        status.fmMode
      )
        return false;
      return (await pullAndContinue(undefined, true)).ok;
    };

    const scheduleSnapshotSubmit = (): void => {
      if (!canUploadNow()) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void submitCurrentSnapshot();
      }, 2000);
    };

    // 先作废旧账号的请求再接回新进度，避免两个监听器乱序取消刚开始的续播
    watch(getCurrentUserKey, (userKey) => {
      resetAccountState();
      if (userKey === null || !stopSnapshotWatch) return;
      if (autoContinueEnabled.value) {
        void autoContinue();
      } else if (autoSubmitEnabled.value) {
        void fetchConfig();
      }
    });

    /** 在播放器初始化后安装跨端接力监听 */
    const install = (): void => {
      if (stopSnapshotWatch) return;
      const media = useMediaStore();
      const status = useStatusStore();

      stopSnapshotWatch = watch(
        () => [media.track?.id, status.repeatMode, status.shuffleMode, autoSubmitEnabled.value],
        () => scheduleSnapshotSubmit(),
      );

      // 首次启动的续播由播放器在检查一起听房间后触发
      if (getCurrentUserKey() !== null && autoSubmitEnabled.value) void fetchConfig();

      progressTimer = setInterval(() => {
        if (status.isPlaying && canUploadNow()) {
          void submitPlayStateOnly();
        }
      }, PROGRESS_SUBMIT_INTERVAL_MS);
    };

    /** 测试或退出时清理定时器 */
    const dispose = (): void => {
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      stopSnapshotWatch?.();
      stopSnapshotWatch = null;
    };
    onScopeDispose(dispose);

    return {
      autoContinueEnabled,
      autoContinue,
      autoSubmitEnabled,
      dialogOpen,
      devices,
      serverConfig,
      loadingDevices,
      pulling,
      submitting,
      lastSyncedAt,
      lastError,
      fetchConfig,
      refreshDevices,
      setDeviceRelayEnabled,
      submitCurrentSnapshot,
      submitPlayStateOnly,
      pullAndContinue,
      install,
      dispose,
    };
  },
  {
    persist: {
      storage: localStorage,
      pick: ["autoSubmitEnabled", "autoContinueEnabled"],
    },
  },
);

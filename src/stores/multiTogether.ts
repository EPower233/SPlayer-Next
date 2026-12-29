/**
 * NCM 多人一起听（Multi-User）与跟听（Follow Listen, isFLT）会话状态管理
 *
 * 与双人一起听（src/stores/together.ts）互相独立、互不干扰：
 * - 多人房采用服务端权威时钟点歌台模型，本地暂停仅影响自己，恢复时自动对齐服务端进度
 * - 跟听房采用房主单向播放同步 + 听众推歌模型
 * - 任一模式活跃期间，跨端播放接力自动暂停上报
 */

import type { Track } from "@shared/types/player";
import {
  TOGETHER_ROOM_ENDED_CODE,
  buildFollowTogetherShareLink,
  buildMultiTogetherShareLink,
  isTogetherEligibleTrack,
  isValidTogetherRoomId,
  type TogetherMember,
} from "@shared/types/together";
import { netease as neteaseApi } from "@/apis/netease";
import { songsByIds } from "@/apis/song/netease";
import { useUserStore } from "@/stores/user";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useTogetherStore } from "@/stores/together";
import * as queue from "@/stores/queue";
import * as playback from "@/services/playback";
import * as player from "@/core/player";
import { toast } from "@/composables/useToast";
import i18n from "@/i18n";

/** 多人/跟听会话类型 */
export type ExtendedTogetherMode = "multi" | "follow";

/** 点歌台歌曲项 */
export interface MultiRoomSongEntry {
  songId: string;
  bizId: number;
  title: string;
  artists: string;
  cover?: string;
  durationMs: number;
  adderName?: string;
  likeCount?: number;
}

/** 房间文字聊天消息 */
export interface MultiRoomChatMessage {
  id: string;
  userId: string;
  nickname: string;
  avatarUrl?: string;
  content: string;
  time: number;
}

/** 多人房点歌台操作码（对齐 Android wa0/v.java） */
export type MultiSongOperateCode = 1 | 2 | 3 | 4 | 5 | 7;

const DEFAULT_HEARTBEAT_SEC = 5;
const DRIFT_SYNC_THRESHOLD_MS = 2800;
const RESUME_SYNC_THRESHOLD_MS = 250;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** 优先使用业务层的拒绝原因，忽略 NCM 常见的空白顶层消息 */
const roomFailureMessage = (body: unknown, fallback: string): string => {
  const raw = asRecord(body);
  const data = asRecord(raw?.data) ?? raw;
  const reasons = [
    data?.failedMessage,
    data?.bizFilterMessage,
    asRecord(data?.errorMsg)?.message,
    data?.message,
    raw?.message,
    raw?.msg,
  ];
  for (const reason of reasons) {
    if (typeof reason === "string" && reason.trim()) return reason.trim();
  }
  if (typeof data?.existRoomId === "string" && data.existRoomId.trim()) {
    return i18n.global.t("together.roomConflict");
  }
  return fallback;
};

/** 有些房间接口在请求成功后会单独拒绝业务操作 */
const isRoomOperationRejected = (body: unknown): boolean => {
  const raw = asRecord(body);
  const data = asRecord(raw?.data) ?? raw;
  return (
    (raw?.code != null && Number(raw.code) !== 200) ||
    data?.success === false ||
    data?.result === false ||
    data?.hintType === "MESSAGE_FILTER" ||
    asRecord(data?.errorMsg)?.isFailure === true
  );
};

/** 写入被拒绝时复用原有的退房与错误提示流程 */
const confirmRoomOperation = (body: unknown): void => {
  if (isRoomEndedError(body)) throw body;
  if (isRoomOperationRejected(body)) {
    throw new Error(roomFailureMessage(body, i18n.global.t("together.reason.rejected")));
  }
};

/** 创建和加入共用业务确认，禁止把冲突房号当成新房号 */
const confirmRoom = (body: unknown, mode: ExtendedTogetherMode, target?: string): string => {
  const raw = asRecord(body);
  const data = asRecord(raw?.data) ?? raw;
  const snapshot = mode === "multi" ? asRecord(data?.multiLtRoomSnapshot) : null;
  const id =
    snapshot?.roomId ??
    asRecord(snapshot?.multiRoomInfoDTO)?.roomId ??
    data?.roomId ??
    asRecord(data?.roomInfo)?.roomId;
  const roomId = typeof id === "string" || typeof id === "number" ? String(id).trim() : "";
  if (Number(raw?.code) === 200 && !isRoomOperationRejected(body)) {
    if (isValidTogetherRoomId(roomId) && (!target || target === roomId)) return roomId;
    if (target && mode === "multi" && data?.success === true && id == null) return target;
  }
  const t = i18n.global.t;
  const fallback = target
    ? t("together.joinRejected")
    : mode === "multi"
      ? t("together.multi.createFailed")
      : t("together.follow.createFailed");
  throw new Error(roomFailureMessage(body, fallback));
};

/** 跟听的参与标识仅对本次入房有效，不能用房号或账号代替 */
const readFollowUniqueId = (body: unknown): string | undefined => {
  const data = asRecord(asRecord(body)?.data);
  const id = asRecord(data?.roomPrivilege)?.relatedUniqueId;
  if (typeof id === "number" && Number.isSafeInteger(id) && id >= 0) return String(id);
  return typeof id === "string" && id.trim() ? id : undefined;
};

/** 判断接口异常是否表示一起听房间已结束（NCM 业务码 488） */
export const isRoomEndedError = (err: unknown): boolean => {
  const obj = asRecord(err);
  if (!obj) return false;
  if (Number(obj.status) === TOGETHER_ROOM_ENDED_CODE) return true;
  if (Number(obj.code) === TOGETHER_ROOM_ENDED_CODE) return true;
  const body = asRecord(obj.body);
  if (body && Number(body.code) === TOGETHER_ROOM_ENDED_CODE) return true;
  return false;
};

/** 解析多人房单首歌曲信息 */
export const parseMultiSongEntry = (raw: unknown): MultiRoomSongEntry | null => {
  const obj = asRecord(raw);
  if (!obj) return null;
  const songInfo = asRecord(obj.songInfo) ?? asRecord(obj.song) ?? obj;
  const songId = String(obj.songId ?? songInfo.id ?? "").trim();
  if (!/^\d+$/.test(songId)) return null;
  const rawArtists = (songInfo.ar ?? songInfo.artists) as Array<{ name?: string }> | undefined;
  const artists = Array.isArray(rawArtists)
    ? rawArtists
        .map((a) => String(a?.name ?? "").trim())
        .filter(Boolean)
        .join(" / ")
    : String(obj.artistName ?? "");
  const album = asRecord(songInfo.al) ?? asRecord(songInfo.album);
  const userInfo = asRecord(obj.userInfo) ?? asRecord(obj.addUser);
  return {
    songId,
    bizId: Number(obj.songBizId ?? obj.bizId ?? 0) || 0,
    title: String(songInfo.name ?? obj.songName ?? `Song ${songId}`),
    artists,
    cover: typeof album?.picUrl === "string" ? album.picUrl : undefined,
    durationMs: Number(obj.songDuration ?? songInfo.dt ?? songInfo.duration ?? 0) || 0,
    adderName: typeof userInfo?.nickname === "string" ? userInfo.nickname : undefined,
    likeCount: typeof obj.likeCount === "number" ? obj.likeCount : undefined,
  };
};

/** 解析多人房 / 跟听房成员列表 */
export const parseRoomMembers = (rawList: unknown): TogetherMember[] => {
  if (!Array.isArray(rawList)) return [];
  const members: TogetherMember[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const obj = asRecord(item);
    if (!obj) continue;
    const u = asRecord(obj.userInfo) ?? asRecord(obj.user) ?? obj;
    const userId = String(u.userId ?? u.uid ?? u.id ?? "").trim();
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    members.push({
      userId,
      nickname: String(u.nickname ?? u.name ?? userId),
      avatarUrl: String(u.avatarUrl ?? u.avatar ?? "").replace(/^http:\/\//i, "https://"),
    });
  }
  return members;
};

/** 解析多人房聊天消息列表 */
export const parseMultiChatMessages = (rawList: unknown): MultiRoomChatMessage[] => {
  if (!Array.isArray(rawList)) return [];
  const messages: MultiRoomChatMessage[] = [];
  for (const item of rawList) {
    const obj = asRecord(item);
    if (!obj) continue;
    const u = asRecord(obj.user) ?? asRecord(obj.fromUser) ?? {};
    const text = asRecord(obj.imChatRoomMsgBody)?.text ?? obj.content ?? obj.msg ?? obj.text;
    const content = typeof text === "string" ? text.trim() : "";
    if (!content) continue;
    const time = Number(obj.time ?? obj.sendTime ?? Date.now()) || Date.now();
    const userId = String(u.userId ?? obj.sendUid ?? obj.userId ?? "");
    const id = String(
      asRecord(obj.serverExt)?.msgId ??
        obj.msgId ??
        obj.id ??
        `${userId}-${time}-${content.slice(0, 12)}`,
    );
    const avatar = u.avatarUrl ?? obj.avatarUrl;
    messages.push({
      id,
      userId,
      nickname: String(u.nickname ?? obj.nickname ?? userId ?? "听友"),
      avatarUrl: typeof avatar === "string" ? avatar.replace(/^http:\/\//i, "https://") : undefined,
      content,
      time,
    });
  }
  return messages.sort((a, b) => a.time - b.time);
};

export const useMultiTogetherStore = defineStore("multiTogether", () => {
  const state = ref<"idle" | "starting" | "active" | "leaving">("idle");
  const mode = ref<ExtendedTogetherMode | null>(null);
  const roomId = ref("");
  const roomTitle = ref("");
  const creatorId = ref("");
  const roomType = ref<1 | 2>(1);
  const localMutedFollow = ref(false);
  const currentSong = shallowRef<MultiRoomSongEntry | null>(null);
  const nextSongs = shallowRef<MultiRoomSongEntry[]>([]);
  const playedTimeMs = ref(0);
  const songDurationMs = ref(0);
  const members = shallowRef<TogetherMember[]>([]);
  const chatMessages = shallowRef<MultiRoomChatMessage[]>([]);
  const sendingChat = ref(false);
  const operating = ref(false);
  const lastError = ref("");

  const isActive = computed(() => state.value === "active");
  const isBusy = computed(() => state.value === "starting" || state.value === "leaving");

  const shareLink = computed(() => {
    if (!roomId.value) return "";
    const myUid = useUserStore().profile?.userId
      ? String(useUserStore().profile?.userId)
      : undefined;
    if (mode.value === "follow") return buildFollowTogetherShareLink(roomId.value, myUid);
    return buildMultiTogetherShareLink(roomId.value, myUid, currentSong.value?.songId);
  });

  let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  let sessionToken = 0;
  let boundUserId: string | null = null;
  let followUniqueId: string | undefined;
  let followPausedByHost = false;
  let clockSampleAt: number | null = null;
  let lastSyncedSongId = "";
  let heartbeatCycleCount = 0;
  let multiRequestId = 0;
  let detailsRequestId = 0;
  let playbackRevision = 0;

  /** 读取当前登录账号标识（动态调用 store 以兼容响应式换号与测试 mock） */
  const getCurrentUserId = (): string | null => {
    const user = useUserStore();
    if (!user.isLoggedIn) return null;
    const uid = user.profile?.userId;
    return uid != null ? String(uid) : "__logged_in__";
  };

  /** 校验当前会话版本、绑定账号与房间 ID 是否仍然有效 */
  const isSessionValid = (token: number, expectedRoomId?: string): boolean => {
    if (token !== sessionToken) return false;
    if (boundUserId === null || getCurrentUserId() !== boundUserId) return false;
    if (expectedRoomId !== undefined && roomId.value !== expectedRoomId) return false;
    return true;
  };

  const isActiveSessionValid = (token: number, expectedRoomId: string): boolean =>
    state.value === "active" && isSessionValid(token, expectedRoomId);

  const stopTimers = (): void => {
    if (heartbeatTimer) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  /** 清理会话标识和定时器，防止跨房间或换号后复用 */
  const resetSession = (): void => {
    sessionToken++;
    boundUserId = null;
    followUniqueId = undefined;
    followPausedByHost = false;
    clockSampleAt = null;
    stopTimers();
    state.value = "idle";
    mode.value = null;
    roomId.value = "";
    roomTitle.value = "";
    creatorId.value = "";
    localMutedFollow.value = false;
    currentSong.value = null;
    nextSongs.value = [];
    playedTimeMs.value = 0;
    songDurationMs.value = 0;
    members.value = [];
    chatMessages.value = [];
    sendingChat.value = false;
    operating.value = false;
    lastSyncedSongId = "";
    heartbeatCycleCount = 0;
  };

  const handleRoomEnded = (targetMode: ExtendedTogetherMode | null): void => {
    toast.info(targetMode === "follow" ? "跟听房间已结束" : "多人一起听房间已结束");
    resetSession();
  };

  // 账号登出或切换时立即销毁旧账号的房间会话，停止心跳并清空成员和聊天
  watch(getCurrentUserId, (nextUid) => {
    lastError.value = "";
    if (boundUserId !== null && nextUid !== boundUserId) {
      resetSession();
    }
  });

  /** 上次心跳和恢复操作之间房间仍在播放，需要补上这段时间 */
  const roomPosition = (): number => {
    const elapsed = clockSampleAt === null ? 0 : Math.max(0, Date.now() - clockSampleAt);
    const position = playedTimeMs.value + elapsed;
    return songDurationMs.value > 0 ? Math.min(position, songDurationMs.value - 1) : position;
  };

  /** 对齐房间曲目与时钟，复用跟听已查到的曲目并保留听众主动暂停 */
  const syncLocalPlayerToServerClock = async (
    songId: string,
    token: number,
    expectedRoomId: string,
    { forcePlay = false, track }: { forcePlay?: boolean; track?: Track } = {},
  ): Promise<void> => {
    if (!songId || !/^\d+$/.test(songId)) return;
    const requestId = multiRequestId;
    const revision = ++playbackRevision;
    const canSync = (): boolean =>
      isActiveSessionValid(token, expectedRoomId) &&
      requestId === multiRequestId &&
      revision === playbackRevision &&
      !localMutedFollow.value &&
      !followPausedByHost;
    if (!canSync()) return;
    const media = useMediaStore();
    const status = useStatusStore();

    const sameSong = media.track?.source === "netease" && media.track.id === songId;
    if (!sameSong || lastSyncedSongId !== songId) {
      const target = track ?? (await songsByIds([songId]))[0];
      if (!canSync()) return;
      if (!target) return;
      await player.playNow(target);
      if (!canSync()) return;
      lastSyncedSongId = songId;
      const position = roomPosition();
      if (position > RESUME_SYNC_THRESHOLD_MS) {
        await player.seek(position);
      }
      return;
    }

    if (status.isPlaying || forcePlay) {
      const localPos = playback.getCurrentTime();
      const position = roomPosition();
      const threshold = forcePlay ? RESUME_SYNC_THRESHOLD_MS : DRIFT_SYNC_THRESHOLD_MS;
      if (Math.abs(localPos - position) > threshold) {
        if (!canSync()) return;
        await player.seek(position);
      }
      if (forcePlay && !status.isPlaying) {
        if (!canSync()) return;
        await player.play();
      }
    }
  };

  /** 只采纳本房间的在线成员快照，账号在其他设备切房时不能混入新房成员 */
  const applyMultiMembers = (body: unknown, targetRoomId: string): void => {
    const snapshot = asRecord(asRecord(asRecord(body)?.data)?.multiLtRoomSnapshot);
    if (
      !snapshot ||
      (snapshot.roomId ?? asRecord(snapshot.multiRoomInfoDTO)?.roomId) !== targetRoomId
    )
      return;
    const list = asRecord(snapshot.multiLtRoomUserAgg)?.onlineUserInfos;
    if (Array.isArray(list)) members.value = parseRoomMembers(list);
  };

  /** 并行拉取房间快照和历史记录，忽略被后一次刷新取代的响应 */
  const refreshMultiDetails = async (targetRoomId: string, token: number): Promise<void> => {
    if (!isActiveSessionValid(token, targetRoomId)) return;
    const requestId = ++detailsRequestId;
    const [usersRes, msgRes] = await Promise.allSettled([
      neteaseApi.together_multi_status({}),
      neteaseApi.together_multi_msg_history({ roomId: targetRoomId, limit: 30 }),
    ]);
    if (requestId !== detailsRequestId || !isActiveSessionValid(token, targetRoomId)) return;
    if (usersRes.status === "fulfilled") applyMultiMembers(usersRes.value, targetRoomId);
    if (msgRes.status === "fulfilled") {
      const data = asRecord(msgRes.value?.data) ?? asRecord(msgRes.value);
      const list = data?.records ?? data?.msgs ?? data?.messages ?? data?.list;
      const parsed = parseMultiChatMessages(list);
      if (parsed.length > 0) chatMessages.value = parsed;
    }
  };

  /** 定时刷新和点歌后的刷新共用同一序号，仅最新请求可以更新播放器并安排下一次心跳 */
  const refreshMultiHeartbeat = async (token: number, targetRoomId: string): Promise<void> => {
    if (!isActiveSessionValid(token, targetRoomId)) return;
    const requestId = ++multiRequestId;
    const isCurrent = (): boolean =>
      requestId === multiRequestId && isActiveSessionValid(token, targetRoomId);
    stopTimers();
    let delay = DEFAULT_HEARTBEAT_SEC;
    try {
      const body = await neteaseApi.together_multi_heartbeat({ roomId: targetRoomId });
      if (!isCurrent()) return;
      delay = await applyMultiHeartbeat(body, token, targetRoomId, requestId);
    } catch (err) {
      if (isCurrent()) throw err;
    } finally {
      if (isCurrent() && delay > 0) scheduleNextHeartbeat(delay, token, targetRoomId);
    }
  };

  /** 应用一次多人房心跳响应并规划下次心跳 */
  const applyMultiHeartbeat = async (
    body: unknown,
    token: number,
    expectedRoomId: string,
    requestId: number,
  ): Promise<number> => {
    if (requestId !== multiRequestId || !isActiveSessionValid(token, expectedRoomId)) return 0;
    const raw = asRecord(body);
    if (!raw) return DEFAULT_HEARTBEAT_SEC;
    if (Number(raw.code) === TOGETHER_ROOM_ENDED_CODE) {
      handleRoomEnded("multi");
      return 0;
    }
    const data = asRecord(raw.data) ?? raw;
    const playInfo = asRecord(data.roomPlaySongInfo) ?? data;

    const current = parseMultiSongEntry(playInfo.playSong);
    if (current) currentSong.value = current;

    const rawNext = playInfo.nextSongs;
    if (Array.isArray(rawNext)) {
      nextSongs.value = rawNext
        .map(parseMultiSongEntry)
        .filter((entry): entry is MultiRoomSongEntry => entry !== null);
    }

    const played = Math.max(0, Number(playInfo.playedTime ?? data.playedTime ?? 0) || 0);
    const dur = Math.max(0, Number(playInfo.songDuration ?? current?.durationMs ?? 0) || 0);
    playedTimeMs.value = played;
    clockSampleAt = Date.now();
    songDurationMs.value = dur;

    if (current) {
      await syncLocalPlayerToServerClock(current.songId, token, expectedRoomId);
    }
    if (requestId !== multiRequestId || !isActiveSessionValid(token, expectedRoomId)) return 0;

    const nextSec = Math.max(
      3,
      Math.min(
        12,
        Number(playInfo.heartBeatDuration ?? data.heartBeatDuration ?? DEFAULT_HEARTBEAT_SEC) ||
          DEFAULT_HEARTBEAT_SEC,
      ),
    );
    heartbeatCycleCount++;
    if (heartbeatCycleCount % 2 === 1 && roomId.value === expectedRoomId) {
      void refreshMultiDetails(expectedRoomId, token);
    }
    return nextSec;
  };

  /** 跟听 488 也可能表示参与标识失效，通过状态接口确认房间再决定是否结束 */
  const checkFollowMembership = async (token: number, targetRoomId: string): Promise<number> => {
    const status = await neteaseApi.follow_listen_status({}).catch(() => null);
    if (!isActiveSessionValid(token, targetRoomId)) return 0;
    const data = asRecord(status?.data);
    if (status?.code !== 200 || !data || !("roomInfo" in data)) return DEFAULT_HEARTBEAT_SEC;
    const room = asRecord(data.roomInfo);
    if (data.roomInfo === null || (room?.roomId && room.roomId !== targetRoomId)) {
      handleRoomEnded("follow");
      return 0;
    }
    if (room?.roomId !== targetRoomId) return DEFAULT_HEARTBEAT_SEC;
    const id = readFollowUniqueId(status);
    if (id && id !== followUniqueId) {
      followUniqueId = id;
      return DEFAULT_HEARTBEAT_SEC;
    }
    // 同一标识已被拒绝，保留退出入口，不持续发起无效心跳
    toast.warning(i18n.global.t("together.follow.syncStopped"));
    return 0;
  };

  /** 合并跟听首次和定时心跳的错误处理，避免把参与标识失效误判为退房 */
  const refreshFollowHeartbeat = async (
    token: number,
    targetRoomId: string,
    reportPlayback: boolean,
  ): Promise<number> => {
    const track = useMediaStore().track;
    const body = await neteaseApi
      .follow_listen_heartbeat({
        roomId: targetRoomId,
        bizUniqueId: followUniqueId,
        ...(reportPlayback && track && isTogetherEligibleTrack(track)
          ? {
              songId: track.id,
              progress: Math.max(0, Math.round(playback.getCurrentTime())),
              playing: useStatusStore().isPlaying,
            }
          : {}),
      })
      .catch((error: unknown) => {
        if (isRoomEndedError(error)) return { code: TOGETHER_ROOM_ENDED_CODE };
        throw error;
      });
    if (!isActiveSessionValid(token, targetRoomId)) return 0;
    if (isRoomEndedError(body)) return checkFollowMembership(token, targetRoomId);
    return applyFollowHeartbeat(body, token, targetRoomId);
  };

  /** 房主只上报播放器，听众按心跳中的明确播放状态跟随 */
  const applyFollowHeartbeat = async (
    body: unknown,
    token: number,
    expectedRoomId: string,
  ): Promise<number> => {
    if (!isActiveSessionValid(token, expectedRoomId)) return 0;
    const raw = asRecord(body);
    if (!raw) return DEFAULT_HEARTBEAT_SEC;
    const data = asRecord(raw.data) ?? raw;
    const isHost = creatorId.value === boundUserId;
    const resumeFromHost = followPausedByHost && data.playing === true;
    if (!isHost && typeof data.playing === "boolean") {
      followPausedByHost = !data.playing;
      if (followPausedByHost && !localMutedFollow.value && useStatusStore().isPlaying) {
        await player.pause();
        if (!isActiveSessionValid(token, expectedRoomId)) return 0;
      }
    }
    const songId = String(
      data.songId ?? asRecord(data.playingSong)?.songId ?? asRecord(data.currentSong)?.id ?? "",
    ).trim();
    const progress = data.progress ?? data.playedTime;
    const hasPosition = progress != null && Number.isFinite(Number(progress));
    if (hasPosition || currentSong.value?.songId !== songId) {
      playedTimeMs.value = hasPosition ? Math.max(0, Math.round(Number(progress))) : 0;
    }
    clockSampleAt = !followPausedByHost && hasPosition ? Date.now() : null;
    if (songId && /^\d+$/.test(songId)) {
      const local = useMediaStore().track;
      const sameSong = local?.source === "netease" && local.id === songId;
      if (
        followPausedByHost &&
        !localMutedFollow.value &&
        sameSong &&
        hasPosition &&
        Math.abs(playback.getCurrentTime() - playedTimeMs.value) > RESUME_SYNC_THRESHOLD_MS
      ) {
        // 暂停通知可能晚一个心跳，暂停后回到房主实际停下的位置
        await player.seek(playedTimeMs.value);
        if (!isActiveSessionValid(token, expectedRoomId)) return 0;
      }
      let track: Track | undefined;
      if (!currentSong.value || currentSong.value.songId !== songId) {
        track = sameSong ? local : (await songsByIds([songId]).catch(() => [] as Track[]))[0];
        if (!isActiveSessionValid(token, expectedRoomId)) return 0;
        if (track) {
          currentSong.value = {
            songId: track.id,
            bizId: 0,
            title: track.title,
            artists: track.artists.map((a) => a.name).join(" / "),
            cover: track.cover,
            durationMs: track.duration,
          };
          songDurationMs.value = track.duration;
        }
      }
      if (!isHost && currentSong.value?.songId === songId) {
        await syncLocalPlayerToServerClock(songId, token, expectedRoomId, {
          forcePlay: resumeFromHost,
          track,
        });
      }
      if (!isActiveSessionValid(token, expectedRoomId)) return 0;
    }
    const userList = data.members ?? data.users ?? data.roomUsers;
    if (Array.isArray(userList)) {
      members.value = parseRoomMembers(userList);
    }
    return DEFAULT_HEARTBEAT_SEC;
  };

  /** 只在原房间和原账号仍有效时上报下一次心跳 */
  const scheduleNextHeartbeat = (delaySec: number, token: number, targetRoomId: string): void => {
    stopTimers();
    if (!isActiveSessionValid(token, targetRoomId) || delaySec <= 0) return;
    heartbeatTimer = setTimeout(async () => {
      if (!isActiveSessionValid(token, targetRoomId)) return;
      const currentMode = mode.value;
      try {
        if (currentMode === "multi") {
          await refreshMultiHeartbeat(token, targetRoomId);
        } else if (currentMode === "follow") {
          const next = await refreshFollowHeartbeat(token, targetRoomId, true);
          if (next > 0 && isActiveSessionValid(token, targetRoomId)) {
            scheduleNextHeartbeat(next, token, targetRoomId);
          }
        }
      } catch (err) {
        if (!isActiveSessionValid(token, targetRoomId)) return;
        if (isRoomEndedError(err)) {
          handleRoomEnded(currentMode);
          return;
        }
        if (currentMode === "follow")
          scheduleNextHeartbeat(DEFAULT_HEARTBEAT_SEC, token, targetRoomId);
      }
    }, delaySec * 1000);
  };

  /** 阻止重复建房或覆盖仍在同步的会话 */
  const ensureCanStart = (): boolean => {
    if (isActive.value || state.value === "starting") return false;
    if (!useUserStore().isLoggedIn) {
      toast.warning("请先登录 NCM 账号");
      return false;
    }
    if (useTogetherStore().isActive || useTogetherStore().isBusy) {
      toast.warning("请先退出当前的双人一起听房间");
      return false;
    }
    return true;
  };

  /** 房间确认后首次同步短暂失败时保留会话，避免用户重复建房 */
  const handleStartFailure = (token: number, err: unknown): boolean => {
    if (!isSessionValid(token)) return false;
    if (isRoomEndedError(err)) {
      handleRoomEnded(mode.value);
      return false;
    }
    if (isActive.value && roomId.value) {
      if (mode.value === "follow")
        scheduleNextHeartbeat(DEFAULT_HEARTBEAT_SEC, token, roomId.value);
      toast.warning(i18n.global.t("together.syncRetry"));
      return true;
    }
    const message = err instanceof Error ? err.message.trim() : "";
    lastError.value = roomFailureMessage(
      asRecord(err)?.body,
      message || i18n.global.t("together.joinRejected"),
    );
    toast.error(lastError.value);
    resetSession();
    return false;
  };

  /** 创建多人一起听房间（默认私密好友房 type=1） */
  const createMultiRoom = async (type: 1 | 2 = 1): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    const uid = getCurrentUserId();
    if (!uid) return false;
    const media = useMediaStore();
    const eligible = queue.queue.value.filter(isTogetherEligibleTrack);
    const seedTrack =
      media.track && isTogetherEligibleTrack(media.track) ? media.track : eligible[0];
    if (!seedTrack) {
      toast.warning("请先播放或添加至少一首 NCM 歌曲再创建多人房");
      return false;
    }

    resetSession();
    const token = ++sessionToken;
    boundUserId = uid;
    state.value = "starting";
    mode.value = "multi";
    roomType.value = type;
    lastError.value = "";
    try {
      // NCM 从起播曲目本身开始取最多五首，不能用队首或已播曲目补齐
      const start = eligible.findIndex((track) => track.id === seedTrack.id);
      const nextSongIds = start < 0 ? [] : eligible.slice(start, start + 5).map((tr) => tr.id);
      const res = await neteaseApi.together_multi_create({
        type,
        from: "LISTEN_TOGETHER",
        songId: seedTrack.id,
        playedTime:
          media.track === seedTrack ? Math.max(0, Math.round(playback.getCurrentTime())) : 0,
        nextSongIds,
      });
      if (!isSessionValid(token)) return false;
      const newRoomId = confirmRoom(res, "multi");
      applyMultiMembers(res, newRoomId);
      roomId.value = newRoomId;
      creatorId.value = String(useUserStore().profile?.userId ?? "");
      state.value = "active";
      await refreshMultiHeartbeat(token, newRoomId);
      if (!isActiveSessionValid(token, newRoomId)) return false;
      toast.success("已创建多人一起听房间");
      return true;
    } catch (err) {
      return handleStartFailure(token, err);
    }
  };

  /** 加入多人一起听房间 */
  const joinMultiRoom = async (targetRoomId: string, inviterId?: string): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    const uid = getCurrentUserId();
    if (!uid) return false;
    resetSession();
    const token = ++sessionToken;
    boundUserId = uid;
    state.value = "starting";
    mode.value = "multi";
    lastError.value = "";
    try {
      await neteaseApi
        .together_multi_landing({
          roomId: targetRoomId,
          ...(inviterId ? { inviterUid: inviterId } : {}),
        })
        .catch(() => {});
      if (!isSessionValid(token)) return false;
      const ack = await neteaseApi.together_multi_ack({
        roomId: targetRoomId,
        agree: true,
        ...(inviterId ? { inviterUid: inviterId } : {}),
      });
      if (!isSessionValid(token)) return false;
      roomId.value = confirmRoom(ack, "multi", targetRoomId);
      applyMultiMembers(ack, targetRoomId);
      state.value = "active";
      await refreshMultiHeartbeat(token, targetRoomId);
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      toast.success("已加入多人一起听房间");
      return true;
    } catch (err) {
      return handleStartFailure(token, err);
    }
  };

  /** 创建跟听房间（isFLT=true） */
  const createFollowRoom = async (title = "一起听歌"): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    const uid = getCurrentUserId();
    if (!uid) return false;
    const media = useMediaStore();
    const eligible = queue.queue.value.filter(isTogetherEligibleTrack);
    const seed = media.track && isTogetherEligibleTrack(media.track) ? media.track : eligible[0];
    if (!seed) {
      toast.warning(i18n.global.t("together.needNcmTrack"));
      return false;
    }
    resetSession();
    const token = ++sessionToken;
    boundUserId = uid;
    state.value = "starting";
    mode.value = "follow";
    roomTitle.value = title;
    lastError.value = "";
    try {
      const res = await neteaseApi.follow_listen_create({
        roomTitle: title,
        roomType: "NORMAL",
        songId: seed.id,
        songIds: eligible.map((track) => track.id),
      });
      if (!isSessionValid(token)) return false;
      const newRoomId = confirmRoom(res, "follow");
      followUniqueId = readFollowUniqueId(res);
      roomId.value = newRoomId;
      creatorId.value = String(useUserStore().profile?.userId ?? "");
      state.value = "active";
      scheduleNextHeartbeat(DEFAULT_HEARTBEAT_SEC, token, newRoomId);
      toast.success("已创建跟听房间");
      return true;
    } catch (err) {
      return handleStartFailure(token, err);
    }
  };

  /** 加入跟听房间（isFLT=true） */
  const joinFollowRoom = async (targetRoomId: string, inviterId?: string): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    const uid = getCurrentUserId();
    if (!uid) return false;
    resetSession();
    const token = ++sessionToken;
    boundUserId = uid;
    state.value = "starting";
    mode.value = "follow";
    lastError.value = "";
    try {
      const res = await neteaseApi.follow_listen_join({
        roomId: targetRoomId,
        ...(inviterId ? { inviterId } : {}),
      });
      if (!isSessionValid(token)) return false;
      roomId.value = confirmRoom(res, "follow", targetRoomId);
      followUniqueId = readFollowUniqueId(res);
      state.value = "active";
      const nextSec = await refreshFollowHeartbeat(token, targetRoomId, false);
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      if (nextSec === 0) return true;
      scheduleNextHeartbeat(nextSec, token, targetRoomId);
      toast.success("已加入跟听房间");
      return true;
    } catch (err) {
      return handleStartFailure(token, err);
    }
  };

  /** 多人房点歌台操作（1 推歌 / 2 顶歌 / 3 点赞 / 4 切歌 / 5 红心 / 7 删除） */
  const operateMultiSong = async (
    songId: string,
    operate: MultiSongOperateCode,
    bizId = 0,
  ): Promise<boolean> => {
    const targetRoomId = roomId.value;
    const token = sessionToken;
    if (!isActiveSessionValid(token, targetRoomId) || mode.value !== "multi" || !targetRoomId) {
      return false;
    }
    operating.value = true;
    try {
      const result = await neteaseApi.together_multi_song_operate({
        roomId: targetRoomId,
        songId,
        bizId,
        operate,
      });
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      confirmRoomOperation(result);
      await refreshMultiHeartbeat(token, targetRoomId);
      return isActiveSessionValid(token, targetRoomId);
    } catch (err) {
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      if (isRoomEndedError(err)) {
        handleRoomEnded("multi");
        return false;
      }
      toast.error(err instanceof Error ? err.message : "房间点歌操作失败");
      return false;
    } finally {
      if (token === sessionToken) operating.value = false;
    }
  };

  /** 向跟听房推荐一首歌 */
  const recommendSongToFollowRoom = async (songId: string): Promise<boolean> => {
    const targetRoomId = roomId.value;
    const token = sessionToken;
    if (!isActiveSessionValid(token, targetRoomId) || mode.value !== "follow" || !targetRoomId) {
      return false;
    }
    operating.value = true;
    try {
      const result = await neteaseApi.follow_listen_rcmd_song({ roomId: targetRoomId, songId });
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      confirmRoomOperation(result);
      toast.success("已向房主推荐此歌曲");
      return true;
    } catch (err) {
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      if (isRoomEndedError(err)) {
        handleRoomEnded("follow");
        return false;
      }
      toast.error(err instanceof Error ? err.message : "推荐歌曲失败");
      return false;
    } finally {
      if (token === sessionToken) operating.value = false;
    }
  };

  /** 发送多人房文字消息 */
  const sendChatMessage = async (text: string): Promise<boolean> => {
    const content = text.trim();
    const targetRoomId = roomId.value;
    const token = sessionToken;
    if (
      !content ||
      !isActiveSessionValid(token, targetRoomId) ||
      mode.value !== "multi" ||
      !targetRoomId ||
      sendingChat.value
    ) {
      return false;
    }
    sendingChat.value = true;
    try {
      const result = await neteaseApi.together_multi_chat_send({
        roomId: targetRoomId,
        content,
        type: 0,
      });
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      confirmRoomOperation(result);
      const profile = useUserStore().profile;
      chatMessages.value = [
        ...chatMessages.value,
        {
          id: `local-${Date.now()}`,
          userId: String(profile?.userId ?? ""),
          nickname: profile?.nickname ?? "我",
          avatarUrl: profile?.avatarUrl,
          content,
          time: Date.now(),
        },
      ];
      return true;
    } catch (err) {
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      if (isRoomEndedError(err)) {
        handleRoomEnded("multi");
        return false;
      }
      toast.error(err instanceof Error ? err.message : "发送房间消息失败");
      return false;
    } finally {
      if (token === sessionToken) sendingChat.value = false;
    }
  };

  /** 邀请好友进入当前多人房 */
  const inviteFriends = async (userIds: string[]): Promise<boolean> => {
    const targetRoomId = roomId.value;
    const token = sessionToken;
    if (
      !isActiveSessionValid(token, targetRoomId) ||
      mode.value !== "multi" ||
      !targetRoomId ||
      userIds.length === 0
    ) {
      return false;
    }
    try {
      const result = await neteaseApi.together_multi_invite({
        roomId: targetRoomId,
        inviteUids: userIds,
      });
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      confirmRoomOperation(result);
      toast.success("已发送多人一起听邀请");
      return true;
    } catch (err) {
      if (!isActiveSessionValid(token, targetRoomId)) return false;
      if (isRoomEndedError(err)) {
        handleRoomEnded("multi");
        return false;
      }
      toast.error(err instanceof Error ? err.message : "邀请好友失败");
      return false;
    }
  };

  /** 切换本地暂停同步 / 恢复并追齐服务端进度 */
  const toggleLocalFollowPause = async (): Promise<void> => {
    const targetRoomId = roomId.value;
    const token = sessionToken;
    if (!isActiveSessionValid(token, targetRoomId)) return;
    localMutedFollow.value = !localMutedFollow.value;
    if (localMutedFollow.value) {
      await player.pause();
    } else if (mode.value === "follow" && creatorId.value === boundUserId) {
      await player.play();
    } else if (currentSong.value) {
      await syncLocalPlayerToServerClock(currentSong.value.songId, token, targetRoomId, {
        forcePlay: true,
      });
    }
  };

  /** 退出多人房或跟听房 */
  const leaveRoom = async (): Promise<void> => {
    if (state.value === "idle") return;
    const currentRoomId = roomId.value;
    const currentMode = mode.value;
    const leaveToken = ++sessionToken;
    boundUserId = null;
    state.value = "leaving";
    stopTimers();
    try {
      if (currentRoomId) {
        if (currentMode === "multi") {
          await neteaseApi.together_multi_exit({ roomId: currentRoomId, exitType: "NORMAL_END" });
        } else if (currentMode === "follow") {
          await neteaseApi.follow_listen_exit({ roomId: currentRoomId, uniqueId: followUniqueId });
        }
      }
    } catch {
      // 离房请求异常也需清理本地会话
    } finally {
      if (leaveToken === sessionToken) {
        resetSession();
      }
    }
  };

  return {
    state,
    mode,
    roomId,
    roomTitle,
    creatorId,
    roomType,
    localMutedFollow,
    currentSong,
    nextSongs,
    playedTimeMs,
    songDurationMs,
    members,
    chatMessages,
    sendingChat,
    operating,
    lastError,
    isActive,
    isBusy,
    shareLink,
    createMultiRoom,
    joinMultiRoom,
    createFollowRoom,
    joinFollowRoom,
    operateMultiSong,
    recommendSongToFollowRoom,
    sendChatMessage,
    inviteFriends,
    toggleLocalFollowPause,
    leaveRoom,
    resetSession,
  };
});

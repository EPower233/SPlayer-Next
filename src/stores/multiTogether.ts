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

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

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
    bizId: Number(obj.bizId ?? 0) || 0,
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
    const userId = String(u.userId ?? u.id ?? "").trim();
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
    const content = String(obj.content ?? obj.msg ?? obj.text ?? "").trim();
    if (!content) continue;
    const time = Number(obj.time ?? obj.sendTime ?? Date.now()) || Date.now();
    const userId = String(u.userId ?? obj.userId ?? "");
    const id = String(obj.msgId ?? obj.id ?? `${userId}-${time}-${content.slice(0, 12)}`);
    messages.push({
      id,
      userId,
      nickname: String(u.nickname ?? obj.nickname ?? userId ?? "听友"),
      avatarUrl:
        typeof u.avatarUrl === "string"
          ? u.avatarUrl.replace(/^http:\/\//i, "https://")
          : undefined,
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
  let lastSyncedSongId = "";
  let heartbeatCycleCount = 0;

  const stopTimers = (): void => {
    if (heartbeatTimer) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const resetSession = (): void => {
    sessionToken++;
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
    lastSyncedSongId = "";
    heartbeatCycleCount = 0;
  };

  /** 将服务端权威曲目和时钟对齐到本地播放器（本地暂停时不打扰） */
  const syncLocalPlayerToServerClock = async (
    songId: string,
    serverPlayedMs: number,
    forcePlay = false,
  ): Promise<void> => {
    if (!songId || !/^\d+$/.test(songId)) return;
    if (localMutedFollow.value && !forcePlay) return;
    const media = useMediaStore();
    const status = useStatusStore();

    const sameSong = media.track?.source === "netease" && media.track.id === songId;
    if (!sameSong || lastSyncedSongId !== songId) {
      const tracks = await songsByIds([songId]);
      if (tracks.length === 0) return;
      lastSyncedSongId = songId;
      await player.playNow(tracks[0]);
      if (serverPlayedMs > 1200) {
        await player.seek(serverPlayedMs);
      }
      return;
    }

    if (status.isPlaying || forcePlay) {
      const localPos = playback.getCurrentTime();
      if (Math.abs(localPos - serverPlayedMs) > DRIFT_SYNC_THRESHOLD_MS) {
        await player.seek(serverPlayedMs);
      }
      if (forcePlay && !status.isPlaying) {
        await player.play();
      }
    }
  };

  /** 拉取多人房成员与聊天历史 */
  const refreshMultiDetails = async (targetRoomId: string, token: number): Promise<void> => {
    const [usersRes, msgRes] = await Promise.allSettled([
      neteaseApi.together_multi_users({ roomId: targetRoomId, limit: 50 }),
      neteaseApi.together_multi_msg_history({ roomId: targetRoomId, limit: 30 }),
    ]);
    if (token !== sessionToken) return;
    if (usersRes.status === "fulfilled") {
      const data = asRecord(usersRes.value?.data) ?? asRecord(usersRes.value);
      const list = data?.users ?? data?.userList ?? data?.members ?? data?.list;
      const parsed = parseRoomMembers(list);
      if (parsed.length > 0) members.value = parsed;
    }
    if (msgRes.status === "fulfilled") {
      const data = asRecord(msgRes.value?.data) ?? asRecord(msgRes.value);
      const list = data?.msgs ?? data?.messages ?? data?.list;
      const parsed = parseMultiChatMessages(list);
      if (parsed.length > 0) chatMessages.value = parsed;
    }
  };

  /** 应用一次多人房心跳响应并规划下次心跳 */
  const applyMultiHeartbeat = async (body: unknown, token: number): Promise<number> => {
    const raw = asRecord(body);
    if (!raw) return DEFAULT_HEARTBEAT_SEC;
    if (Number(raw.code) === TOGETHER_ROOM_ENDED_CODE) {
      toast.info("多人一起听房间已结束");
      resetSession();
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
    songDurationMs.value = dur;

    if (current) {
      await syncLocalPlayerToServerClock(current.songId, played);
    }

    const nextSec = Math.max(
      3,
      Math.min(
        12,
        Number(playInfo.heartBeatDuration ?? data.heartBeatDuration ?? DEFAULT_HEARTBEAT_SEC) ||
          DEFAULT_HEARTBEAT_SEC,
      ),
    );
    heartbeatCycleCount++;
    if (heartbeatCycleCount % 2 === 1 && roomId.value) {
      void refreshMultiDetails(roomId.value, token);
    }
    return nextSec;
  };

  /** 应用一次跟听房心跳与歌单响应 */
  const applyFollowHeartbeat = async (body: unknown, token: number): Promise<number> => {
    const raw = asRecord(body);
    if (!raw) return DEFAULT_HEARTBEAT_SEC;
    if (Number(raw.code) === TOGETHER_ROOM_ENDED_CODE) {
      toast.info("跟听房间已结束");
      resetSession();
      return 0;
    }
    const data = asRecord(raw.data) ?? raw;
    const songId = String(
      data.songId ?? asRecord(data.playingSong)?.songId ?? asRecord(data.currentSong)?.id ?? "",
    ).trim();
    const played = Math.max(0, Number(data.progress ?? data.playedTime ?? 0) || 0);
    playedTimeMs.value = played;
    if (songId && /^\d+$/.test(songId)) {
      if (!currentSong.value || currentSong.value.songId !== songId) {
        const tracks = await songsByIds([songId]).catch(() => [] as Track[]);
        if (token !== sessionToken) return 0;
        if (tracks[0]) {
          currentSong.value = {
            songId: tracks[0].id,
            bizId: 0,
            title: tracks[0].title,
            artists: tracks[0].artists.map((a) => a.name).join(" / "),
            cover: tracks[0].cover,
            durationMs: tracks[0].duration,
          };
          songDurationMs.value = tracks[0].duration;
        }
      }
      await syncLocalPlayerToServerClock(songId, played);
    }
    const userList = data.members ?? data.users ?? data.roomUsers;
    if (Array.isArray(userList)) {
      members.value = parseRoomMembers(userList);
    }
    return DEFAULT_HEARTBEAT_SEC;
  };

  const scheduleNextHeartbeat = (delaySec: number, token: number): void => {
    stopTimers();
    if (token !== sessionToken || state.value !== "active" || delaySec <= 0) return;
    heartbeatTimer = setTimeout(async () => {
      if (token !== sessionToken || state.value !== "active" || !roomId.value) return;
      try {
        if (mode.value === "multi") {
          const res = await neteaseApi.together_multi_heartbeat({ roomId: roomId.value });
          if (token !== sessionToken) return;
          const next = await applyMultiHeartbeat(res, token);
          if (next > 0) scheduleNextHeartbeat(next, token);
        } else if (mode.value === "follow") {
          const media = useMediaStore();
          const status = useStatusStore();
          const res = await neteaseApi.follow_listen_heartbeat({
            roomId: roomId.value,
            ...(media.track?.source === "netease" ? { songId: media.track.id } : {}),
            progress: Math.round(playback.getCurrentTime()),
            playStatus: status.isPlaying ? "PLAY" : "PAUSE",
          });
          if (token !== sessionToken) return;
          const next = await applyFollowHeartbeat(res, token);
          if (next > 0) scheduleNextHeartbeat(next, token);
        }
      } catch {
        if (token === sessionToken && state.value === "active") {
          scheduleNextHeartbeat(DEFAULT_HEARTBEAT_SEC, token);
        }
      }
    }, delaySec * 1000);
  };

  const ensureCanStart = (): boolean => {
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

  /** 创建多人一起听房间（默认私密好友房 type=1） */
  const createMultiRoom = async (type: 1 | 2 = 1): Promise<boolean> => {
    if (!ensureCanStart()) return false;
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
    state.value = "starting";
    mode.value = "multi";
    roomType.value = type;
    lastError.value = "";
    try {
      const nextSongIds = eligible
        .filter((tr) => tr.id !== seedTrack.id)
        .slice(0, 20)
        .map((tr) => tr.id);
      const res = await neteaseApi.together_multi_create({
        type,
        songId: seedTrack.id,
        playedTime:
          media.track?.id === seedTrack.id ? Math.max(0, Math.round(playback.getCurrentTime())) : 0,
        nextSongIds,
      });
      if (token !== sessionToken) return false;
      const data = asRecord(res?.data) ?? asRecord(res);
      const newRoomId = String(data?.roomId ?? asRecord(data?.roomInfo)?.roomId ?? "").trim();
      if (!newRoomId) {
        throw new Error(String(res?.message ?? res?.msg ?? "创建多人一起听房间失败"));
      }
      roomId.value = newRoomId;
      creatorId.value = String(useUserStore().profile?.userId ?? "");
      state.value = "active";
      const hb = await neteaseApi.together_multi_heartbeat({ roomId: newRoomId });
      if (token !== sessionToken) return false;
      const nextSec = await applyMultiHeartbeat(hb, token);
      if (nextSec > 0) scheduleNextHeartbeat(nextSec, token);
      toast.success("已创建多人一起听房间");
      return true;
    } catch (err) {
      lastError.value = err instanceof Error ? err.message : String(err);
      toast.error(lastError.value);
      resetSession();
      return false;
    }
  };

  /** 加入多人一起听房间 */
  const joinMultiRoom = async (targetRoomId: string, inviterId?: string): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    resetSession();
    const token = ++sessionToken;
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
      const ack = await neteaseApi.together_multi_ack({
        roomId: targetRoomId,
        agree: true,
        ...(inviterId ? { inviterUid: inviterId } : {}),
      });
      if (token !== sessionToken) return false;
      if (Number(ack?.code) !== 200) {
        throw new Error(String(ack?.message ?? ack?.msg ?? "加入多人房失败"));
      }
      roomId.value = targetRoomId;
      state.value = "active";
      const hb = await neteaseApi.together_multi_heartbeat({ roomId: targetRoomId });
      if (token !== sessionToken) return false;
      const nextSec = await applyMultiHeartbeat(hb, token);
      if (nextSec > 0) scheduleNextHeartbeat(nextSec, token);
      toast.success("已加入多人一起听房间");
      return true;
    } catch (err) {
      lastError.value = err instanceof Error ? err.message : String(err);
      toast.error(lastError.value);
      resetSession();
      return false;
    }
  };

  /** 创建跟听房间（isFLT=true） */
  const createFollowRoom = async (title = "一起听歌"): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    const media = useMediaStore();
    const seed =
      media.track && isTogetherEligibleTrack(media.track)
        ? media.track
        : queue.queue.value.find(isTogetherEligibleTrack);
    resetSession();
    const token = ++sessionToken;
    state.value = "starting";
    mode.value = "follow";
    roomTitle.value = title;
    lastError.value = "";
    try {
      const res = await neteaseApi.follow_listen_create({
        roomTitle: title,
        roomType: "NORMAL",
        ...(seed ? { songId: seed.id } : {}),
      });
      if (token !== sessionToken) return false;
      const data = asRecord(res?.data) ?? asRecord(res);
      const newRoomId = String(data?.roomId ?? asRecord(data?.roomInfo)?.roomId ?? "").trim();
      if (!newRoomId) {
        throw new Error(String(res?.message ?? res?.msg ?? "创建跟听房间失败"));
      }
      roomId.value = newRoomId;
      creatorId.value = String(useUserStore().profile?.userId ?? "");
      state.value = "active";
      scheduleNextHeartbeat(DEFAULT_HEARTBEAT_SEC, token);
      toast.success("已创建跟听房间");
      return true;
    } catch (err) {
      lastError.value = err instanceof Error ? err.message : String(err);
      toast.error(lastError.value);
      resetSession();
      return false;
    }
  };

  /** 加入跟听房间（isFLT=true） */
  const joinFollowRoom = async (targetRoomId: string, inviterId?: string): Promise<boolean> => {
    if (!ensureCanStart()) return false;
    resetSession();
    const token = ++sessionToken;
    state.value = "starting";
    mode.value = "follow";
    lastError.value = "";
    try {
      const res = await neteaseApi.follow_listen_join({
        roomId: targetRoomId,
        ...(inviterId ? { inviterId } : {}),
      });
      if (token !== sessionToken) return false;
      if (Number(res?.code) !== 200) {
        throw new Error(String(res?.message ?? res?.msg ?? "加入跟听房间失败"));
      }
      roomId.value = targetRoomId;
      state.value = "active";
      const hb = await neteaseApi.follow_listen_heartbeat({ roomId: targetRoomId });
      if (token !== sessionToken) return false;
      const nextSec = await applyFollowHeartbeat(hb, token);
      if (nextSec > 0) scheduleNextHeartbeat(nextSec, token);
      toast.success("已加入跟听房间");
      return true;
    } catch (err) {
      lastError.value = err instanceof Error ? err.message : String(err);
      toast.error(lastError.value);
      resetSession();
      return false;
    }
  };

  /** 多人房点歌台操作（1 推歌 / 2 顶歌 / 3 点赞 / 4 切歌 / 5 红心 / 7 删除） */
  const operateMultiSong = async (
    songId: string,
    operate: MultiSongOperateCode,
    bizId = 0,
  ): Promise<boolean> => {
    if (!isActive.value || mode.value !== "multi" || !roomId.value) return false;
    operating.value = true;
    try {
      await neteaseApi.together_multi_song_operate({
        roomId: roomId.value,
        songId,
        bizId,
        operate,
      });
      const token = sessionToken;
      const hb = await neteaseApi.together_multi_heartbeat({ roomId: roomId.value });
      if (token === sessionToken) await applyMultiHeartbeat(hb, token);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "房间点歌操作失败");
      return false;
    } finally {
      operating.value = false;
    }
  };

  /** 向跟听房推荐一首歌 */
  const recommendSongToFollowRoom = async (songId: string): Promise<boolean> => {
    if (!isActive.value || mode.value !== "follow" || !roomId.value) return false;
    operating.value = true;
    try {
      await neteaseApi.follow_listen_rcmd_song({ roomId: roomId.value, songId });
      toast.success("已向房主推荐此歌曲");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "推荐歌曲失败");
      return false;
    } finally {
      operating.value = false;
    }
  };

  /** 发送多人房文字消息 */
  const sendChatMessage = async (text: string): Promise<boolean> => {
    const content = text.trim();
    if (
      !content ||
      !isActive.value ||
      mode.value !== "multi" ||
      !roomId.value ||
      sendingChat.value
    ) {
      return false;
    }
    sendingChat.value = true;
    try {
      await neteaseApi.together_multi_chat_send({
        roomId: roomId.value,
        content,
        type: 0,
      });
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
      toast.error(err instanceof Error ? err.message : "发送房间消息失败");
      return false;
    } finally {
      sendingChat.value = false;
    }
  };

  /** 邀请好友进入当前多人房 */
  const inviteFriends = async (userIds: string[]): Promise<boolean> => {
    if (!isActive.value || mode.value !== "multi" || !roomId.value || userIds.length === 0) {
      return false;
    }
    try {
      await neteaseApi.together_multi_invite({
        roomId: roomId.value,
        inviteUids: userIds,
      });
      toast.success("已发送多人一起听邀请");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "邀请好友失败");
      return false;
    }
  };

  /** 切换本地暂停同步 / 恢复并追齐服务端进度 */
  const toggleLocalFollowPause = async (): Promise<void> => {
    localMutedFollow.value = !localMutedFollow.value;
    if (localMutedFollow.value) {
      await player.pause();
    } else if (currentSong.value) {
      await syncLocalPlayerToServerClock(currentSong.value.songId, playedTimeMs.value, true);
    }
  };

  /** 退出多人房或跟听房 */
  const leaveRoom = async (): Promise<void> => {
    if (state.value === "idle") return;
    const currentRoomId = roomId.value;
    const currentMode = mode.value;
    state.value = "leaving";
    stopTimers();
    try {
      if (currentRoomId) {
        if (currentMode === "multi") {
          await neteaseApi.together_multi_exit({ roomId: currentRoomId, exitType: "NORMAL_END" });
        } else if (currentMode === "follow") {
          await neteaseApi.follow_listen_exit({ roomId: currentRoomId, exitType: "NORMAL_END" });
        }
      }
    } catch {
      // 离房请求异常也需清理本地会话
    } finally {
      resetSession();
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

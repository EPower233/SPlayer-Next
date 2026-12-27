/**
 * NCM 跟随一起听（Follow Listen Together, isFLT=true）接口
 * 对齐 Android 9.6.48 `/api/follow/listen/*` 协议，写接口禁用自动重试
 */

import { isValidTogetherSongId, TOGETHER_SONGS_MAX } from "@shared/types/together";
import { API_DOMAIN } from "../core/config";
import { createAndroidOption, type Query } from "../core/option";
import type { RequestOptions } from "../core/request";
import type { NeteaseModule } from "../core/types";

const createFollowOption = (query: Query, retry?: false): RequestOptions => ({
  ...createAndroidOption(query),
  domain: API_DOMAIN,
  ...(retry === false ? { retry: false } : {}),
});

/** 按实际播放顺序构造跟听初始歌单，截断长队列时保留当前曲目 */
export const follow_listen_create: NeteaseModule = async (query, request) => {
  const current = String(query.songId ?? "");
  if (!isValidTogetherSongId(current)) throw new Error("跟听需要有效的 NCM 起播歌曲");
  const ids = Array.isArray(query.songIds)
    ? query.songIds.map(String).filter(isValidTogetherSongId)
    : [];
  const index = ids.indexOf(current);
  if (index < 0) ids.unshift(current);
  const start = Math.max(
    0,
    Math.min(index - TOGETHER_SONGS_MAX / 2, ids.length - TOGETHER_SONGS_MAX),
  );
  const songIds = ids.slice(start, start + TOGETHER_SONGS_MAX).map(Number);
  return request(
    "/api/follow/listen/create/room",
    {
      roomTitle: String(query.roomTitle ?? "一起听歌"),
      roomType: String(query.roomType ?? "NORMAL"),
      initPlaylist: JSON.stringify({
        mode: "ORDER_LOOP",
        playingSongId: Number(current),
        originSongIds: songIds,
        playSongIds: songIds,
        playlistId: 0,
      }),
    },
    createFollowOption(query, false),
  );
};

/** 加入跟听房间 */
export const follow_listen_join: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/join/room",
    {
      roomId: String(query.roomId ?? ""),
      ...(query.inviterId ? { inviterId: String(query.inviterId) } : {}),
    },
    createFollowOption(query, false),
  );

/** 跟听退房使用本次参与标识，与心跳字段名不同 */
export const follow_listen_exit: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/room/exit",
    {
      roomId: String(query.roomId ?? ""),
      ...(query.uniqueId ? { uniqueId: String(query.uniqueId) } : {}),
      listenSongNums: Number(query.listenSongNums ?? 0),
    },
    createFollowOption(query, false),
  );

/** 查询当前账号跟听状态 */
export const follow_listen_status: NeteaseModule = (query, request) =>
  request("/api/follow/listen/status/get", {}, createFollowOption(query));

/** 跟听心跳的歌曲和进度使用字符串，播放状态使用布尔值 */
export const follow_listen_heartbeat: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/room/heartbeat",
    {
      roomId: String(query.roomId ?? ""),
      ...(query.bizUniqueId ? { bizUniqueId: String(query.bizUniqueId) } : {}),
      checkJson: JSON.stringify({
        ...(query.songId ? { songId: String(query.songId) } : {}),
        ...(query.progress !== undefined ? { progress: String(query.progress) } : {}),
        ...(typeof query.playing === "boolean" ? { playing: query.playing } : {}),
      }),
    },
    createFollowOption(query),
  );

/** 获取跟听房间全部待播与当前歌单 */
export const follow_listen_playlist: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/room/playlist/getAll",
    { roomId: String(query.roomId ?? "") },
    createFollowOption(query),
  );

/** 听众向跟听房主推荐歌曲 */
export const follow_listen_rcmd_song: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/user/rcmd/song",
    {
      roomId: String(query.roomId ?? ""),
      songId: Number(query.songId ?? 0),
    },
    createFollowOption(query, false),
  );

/** 跟听房间内歌曲操作（切歌 / 置顶 / 删除等） */
export const follow_listen_song_operate: NeteaseModule = (query, request) =>
  request(
    "/api/follow/listen/room/song/operate",
    {
      roomId: String(query.roomId ?? ""),
      songId: Number(query.songId ?? 0),
      operate: String(query.operate ?? "ADD"),
    },
    createFollowOption(query, false),
  );

export const FOLLOW_LISTEN_MODULE_NAMES = [
  "follow_listen_create",
  "follow_listen_join",
  "follow_listen_exit",
  "follow_listen_status",
  "follow_listen_heartbeat",
  "follow_listen_playlist",
  "follow_listen_rcmd_song",
  "follow_listen_song_operate",
] as const;

export const followListenModules: Record<
  (typeof FOLLOW_LISTEN_MODULE_NAMES)[number],
  NeteaseModule
> = {
  follow_listen_create,
  follow_listen_join,
  follow_listen_exit,
  follow_listen_status,
  follow_listen_heartbeat,
  follow_listen_playlist,
  follow_listen_rcmd_song,
  follow_listen_song_operate,
};

/**
 * NCM 多人一起听（Listen Together Multi）房间、点歌台与聊天室接口
 * 对齐 Android 9.6.48 `wa0/v.java` 协议，写接口禁用自动重试
 */

import { API_DOMAIN } from "../core/config";
import { createAndroidOption, type Query } from "../core/option";
import type { RequestOptions } from "../core/request";
import type { NeteaseModule } from "../core/types";

const createMultiOption = (query: Query, retry?: false): RequestOptions => ({
  ...createAndroidOption(query),
  domain: API_DOMAIN,
  ...(retry === false ? { retry: false } : {}),
});

const serializeIdArray = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const ids = value.map((item) => String(item).trim()).filter((item) => /^\d+$/.test(item));
    return `[${ids.join(",")}]`;
  }
  return "[]";
};

/** 创建多人一起听房间（type=1 私密好友房，type=2 公开匹配房） */
export const together_multi_create: NeteaseModule = (query, request) => {
  const data: Record<string, unknown> = {
    type: Number(query.type ?? 1),
    songId: Number(query.songId ?? 0),
    groupIds: serializeIdArray(query.groupIds),
    inviteUids: serializeIdArray(query.inviteUids),
    from: String(query.from ?? "CREATE"),
    playedTime: Number(query.playedTime ?? 0),
    nextSongIds: serializeIdArray(query.nextSongIds),
  };
  return request("/api/listen/together/multi/room/create", data, createMultiOption(query, false));
};

/** 查询多人房落地页预览信息 */
export const together_multi_landing: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/landing/info/get",
    {
      roomId: String(query.roomId ?? ""),
      ...(query.inviterUid ? { inviterUid: String(query.inviterUid) } : {}),
    },
    createMultiOption(query),
  );

/** 加入 / 同意进入多人房 */
export const together_multi_ack: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/ack",
    {
      roomId: String(query.roomId ?? ""),
      agree: query.agree ?? true,
      inviterUid: query.inviterUid ? Number(query.inviterUid) : 0,
    },
    createMultiOption(query, false),
  );

/** 查询当前账号所在多人房状态 */
export const together_multi_status: NeteaseModule = (query, request) =>
  request("/api/listen/together/multi/match/status/get", {}, createMultiOption(query));

/** 多人房心跳（返回服务端权威当前曲目、待播队列与 playedTime 毫秒时钟） */
export const together_multi_heartbeat: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/heartbeat",
    { roomId: String(query.roomId ?? "") },
    createMultiOption(query),
  );

/**
 * 多人房点歌台操作
 * operate: 1 推歌入队 / 2 顶歌 / 3 点赞 / 4 切下一首 / 5 红心 / 7 删除待播曲目
 */
export const together_multi_song_operate: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/song/operate",
    {
      roomId: String(query.roomId ?? ""),
      songId: Number(query.songId ?? 0),
      bizId: Number(query.bizId ?? 0),
      operate: Number(query.operate ?? 1),
    },
    createMultiOption(query, false),
  );

/** 退出多人房 */
export const together_multi_exit: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/exit",
    {
      roomId: String(query.roomId ?? ""),
      exitType: String(query.exitType ?? "NORMAL_END"),
    },
    createMultiOption(query, false),
  );

/** 获取多人房成员列表 */
export const together_multi_users: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/room/user/list",
    {
      roomId: String(query.roomId ?? ""),
      limit: Number(query.limit ?? 50),
      offset: Number(query.offset ?? 0),
    },
    createMultiOption(query),
  );

/** 获取多人房待播歌单 */
export const together_multi_wait_songs: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/wait/song/list",
    { roomId: String(query.roomId ?? "") },
    createMultiOption(query),
  );

/** 获取多人房已播歌单 */
export const together_multi_played_songs: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/played/song/list",
    { roomId: String(query.roomId ?? "") },
    createMultiOption(query),
  );

/** 历史记录的分页参数必须使用 JSON，首屏不携带游标 */
export const together_multi_msg_history: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/match/msg/history",
    {
      roomId: String(query.roomId ?? ""),
      direction: 0,
      page: JSON.stringify({ size: Number(query.limit ?? 30) }),
    },
    createMultiOption(query),
  );

/** 发送多人房文字消息 */
export const together_multi_chat_send: NeteaseModule = (query, request) =>
  request(
    "/api/middle/im/chatroom/send",
    {
      roomId: String(query.roomId ?? ""),
      content: String(query.content ?? ""),
      type: Number(query.type ?? 0),
    },
    createMultiOption(query, false),
  );

/** 邀请好友加入多人房 */
export const together_multi_invite: NeteaseModule = (query, request) =>
  request(
    "/api/listen/together/multi/invite",
    {
      roomId: String(query.roomId ?? ""),
      groupIds: serializeIdArray(query.groupIds),
      inviteUids: serializeIdArray(query.inviteUids),
    },
    createMultiOption(query, false),
  );

export const MULTI_TOGETHER_MODULE_NAMES = [
  "together_multi_create",
  "together_multi_landing",
  "together_multi_ack",
  "together_multi_status",
  "together_multi_heartbeat",
  "together_multi_song_operate",
  "together_multi_exit",
  "together_multi_users",
  "together_multi_wait_songs",
  "together_multi_played_songs",
  "together_multi_msg_history",
  "together_multi_chat_send",
  "together_multi_invite",
] as const;

export const multiTogetherModules: Record<
  (typeof MULTI_TOGETHER_MODULE_NAMES)[number],
  NeteaseModule
> = {
  together_multi_create,
  together_multi_landing,
  together_multi_ack,
  together_multi_status,
  together_multi_heartbeat,
  together_multi_song_operate,
  together_multi_exit,
  together_multi_users,
  together_multi_wait_songs,
  together_multi_played_songs,
  together_multi_msg_history,
  together_multi_chat_send,
  together_multi_invite,
};

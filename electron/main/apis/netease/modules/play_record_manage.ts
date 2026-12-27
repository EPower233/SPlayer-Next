/**
 * NCM 云端最近播放记录扩展接口（专辑 / 歌单 / 删除 / 清空）
 */

import { createAndroidOption, createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

export const PLAY_RECORD_MODULE_NAMES = [
  "record_recent_album",
  "record_recent_playlist",
  "record_recent_delete",
  "record_recent_clear",
] as const;

const record_recent_album: NeteaseModule = (query, request) =>
  request(
    "/api/play-record/album/list",
    { limit: Number(query.limit ?? 50) },
    createOption(query, "weapi"),
  );

const record_recent_playlist: NeteaseModule = (query, request) =>
  request(
    "/api/play-record/playlist/list",
    { limit: Number(query.limit ?? 50) },
    createOption(query, "weapi"),
  );

const record_recent_delete: NeteaseModule = (query, request) => {
  const ids = Array.isArray(query.resourceIds)
    ? query.resourceIds.map(String)
    : String(query.resourceIds ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
  return request(
    "/api/play-record/batch/delete",
    {
      resourceIds: JSON.stringify(ids),
      resourceType: String(query.resourceType ?? "SONG"),
    },
    { ...createAndroidOption(query), retry: false },
  );
};

const record_recent_clear: NeteaseModule = (query, request) =>
  request(
    "/api/play-record/clear",
    { resourceType: String(query.resourceType ?? "SONG") },
    { ...createAndroidOption(query), retry: false },
  );

export const playRecordModules: Record<(typeof PLAY_RECORD_MODULE_NAMES)[number], NeteaseModule> = {
  record_recent_album,
  record_recent_playlist,
  record_recent_delete,
  record_recent_clear,
};

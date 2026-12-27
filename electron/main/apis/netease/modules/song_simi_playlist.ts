/**
 * 包含这首歌的相似歌单推荐
 *
 * params:
 * - id / songid 歌曲 ID
 * - limit       返回条数，默认 12
 */

import { createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const song_simi_playlist: NeteaseModule = (query, request) =>
  request(
    "/api/discovery/simiPlaylist",
    {
      songid: String(query.songid ?? query.id ?? ""),
      limit: Number(query.limit ?? 12),
      offset: Number(query.offset ?? 0),
    },
    createOption(query, "weapi"),
  );

export default song_simi_playlist;

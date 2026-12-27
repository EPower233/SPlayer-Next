/**
 * 单曲相似歌曲推荐
 *
 * params:
 * - id / songid 歌曲 ID
 * - limit       返回条数，默认 20
 */

import { createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const song_simi_songs: NeteaseModule = (query, request) =>
  request(
    "/api/v1/discovery/simiSong",
    {
      songid: String(query.songid ?? query.id ?? ""),
      limit: Number(query.limit ?? 20),
      offset: Number(query.offset ?? 0),
    },
    createOption(query, "weapi"),
  );

export default song_simi_songs;

/**
 * 指定日期的历史每日推荐歌曲列表（需登录）
 *
 * params:
 * - date YYYY-MM-DD
 *
 * 响应：`{ code: 200, data: { songs: NeteaseSong[] } }`
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const recommend_songs_history_detail: NeteaseModule = (query, request) => {
  const date = String(query.date ?? "").trim();
  return request(
    "/api/discovery/recommend/songs/history/detail",
    { date },
    createAndroidOption(query),
  );
};

export default recommend_songs_history_detail;

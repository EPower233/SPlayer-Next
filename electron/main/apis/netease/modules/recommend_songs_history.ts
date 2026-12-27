/**
 * 历史每日推荐可用日期列表（需登录）
 *
 * 响应：`{ code: 200, data: { dates: string[] } }`
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const recommend_songs_history: NeteaseModule = (query, request) =>
  request("/api/discovery/recommend/songs/history/recent", {}, createAndroidOption(query));

export default recommend_songs_history;

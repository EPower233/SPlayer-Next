/**
 * NCM 精品歌单分类标签列表
 *
 * 响应：`{ code: 200, tags: [{ id, name, category }] }`
 */

import { createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const playlist_highquality_tags: NeteaseModule = (query, request) =>
  request("/api/playlist/highquality/tags", {}, createOption(query, "weapi"));

export default playlist_highquality_tags;

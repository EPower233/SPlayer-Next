/**
 * 获取单曲智能动态音效（SmartAE）标识
 *
 * params:
 * - songId / id 歌曲 ID
 *
 * 响应：`{ code: 200, data: { soundKey: string } }`
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const smart_sound_get: NeteaseModule = (query, request) => {
  const songId = String(query.songId ?? query.id ?? "").trim();
  return request("/api/usertool/smart/sound/get", { songId }, createAndroidOption(query));
};

export default smart_sound_get;

/**
 * 批量获取单曲智能自定义音效参数
 *
 * params:
 * - songIds / ids 歌曲 ID（数组或逗号分隔字符串）
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const song_diy_sound_param: NeteaseModule = (query, request) => {
  const raw = query.songIds ?? query.ids ?? "";
  const list = Array.isArray(raw)
    ? raw.map((v) => String(v).trim()).filter(Boolean)
    : String(raw)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
  return request(
    "/api/vip-auth/diy/sound/song/param",
    { songIds: JSON.stringify(list) },
    createAndroidOption(query),
  );
};

export default song_diy_sound_param;

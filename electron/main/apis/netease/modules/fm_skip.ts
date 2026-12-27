/**
 * 私人漫游（FM）切歌跳过反馈（不自动重试以避免重复上报）
 *
 * params:
 * - id / songId 歌曲 ID
 * - time        已播放秒数
 * - alg         算法标识
 * - mode        当前 FM 模式
 * - subMode     当前 FM 场景子模式
 * - source      来源标识
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const fm_skip: NeteaseModule = (query, request) => {
  const data: Record<string, unknown> = {
    songId: String(query.songId ?? query.id ?? ""),
    time: Number(query.time ?? 0),
    alg: String(query.alg ?? "RT"),
    source: String(query.source ?? "fm"),
  };
  if (query.mode) data.mode = String(query.mode);
  if (query.submode || query.subMode) data.subMode = String(query.submode ?? query.subMode);
  return request("/api/v1/radio/skip", data, { ...createAndroidOption(query), retry: false });
};

export default fm_skip;

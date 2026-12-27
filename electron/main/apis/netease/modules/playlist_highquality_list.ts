/**
 * NCM 精品歌单分类分页列表
 *
 * params:
 * - cat      分类名，默认 "全部"
 * - limit    每页条数，默认 30
 * - lasttime / before 分页游标（上一页最后一条的 updateTime），首页传 0
 */

import { createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const playlist_highquality_list: NeteaseModule = (query, request) =>
  request(
    "/api/playlist/highquality/list",
    {
      cat: String(query.cat ?? "全部"),
      limit: Number(query.limit ?? 30),
      lasttime: Number(query.lasttime ?? query.before ?? 0),
      total: true,
    },
    createOption(query, "weapi"),
  );

export default playlist_highquality_list;

/**
 * 私人漫游（FM）动态场景列表
 *
 * params:
 * - limit            返回条数，默认 30
 * - personalizedSort 是否启用个性化排序，默认 true
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const personal_fm_modes: NeteaseModule = (query, request) =>
  request(
    "/api/private/fm/mode/scene/get",
    {
      limit: Number(query.limit ?? 30),
      personalizedSort: query.personalizedSort ?? true,
    },
    createAndroidOption(query),
  );

export default personal_fm_modes;

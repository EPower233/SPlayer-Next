/**
 * NCM 官方排行榜与全球榜列表（含官方榜前三曲目摘要）
 *
 * 响应：`{ code: 200, list: [...] }`
 */

import { createOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const toplist_detail: NeteaseModule = (query, request) =>
  request("/api/toplist/detail", {}, createOption(query, "weapi"));

export default toplist_detail;

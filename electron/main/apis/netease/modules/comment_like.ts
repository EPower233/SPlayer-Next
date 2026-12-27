/**
 * 评论点赞 / 取消点赞（禁用重试以避免状态翻转）
 *
 * params:
 * - threadId  资源线程 ID（如 R_SO_4_123456）
 * - id        可选，歌曲 ID（未传 threadId 时自动拼为 R_SO_4_{id}）
 * - commentId 评论 ID
 * - like      boolean（或 t: 1 点赞 / 0 取消）
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const comment_like: NeteaseModule = (query, request) => {
  const threadId = String(query.threadId ?? (query.id ? `R_SO_4_${query.id}` : "")).trim();
  const commentId = String(query.commentId ?? "").trim();
  const isLike = query.like !== undefined ? Boolean(query.like) : Number(query.t ?? 1) === 1;
  const path = isLike ? "/api/v1/comment/like" : "/api/v1/comment/unlike";
  return request(path, { threadId, commentId }, { ...createAndroidOption(query), retry: false });
};

export default comment_like;

/**
 * 发表 / 回复 / 删除评论（禁用重试以避免重复发表）
 *
 * params:
 * - action    "add" | "reply" | "delete"
 * - threadId  资源线程 ID（如 R_SO_4_123456）
 * - id        可选，歌曲 ID（未传 threadId 时自动拼为 R_SO_4_{id}）
 * - content   评论正文（add / reply 必填）
 * - commentId 目标评论 ID（reply / delete 必填）
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

const comment_action: NeteaseModule = (query, request) => {
  const action = String(query.action ?? "add").trim();
  const threadId = String(query.threadId ?? (query.id ? `R_SO_4_${query.id}` : "")).trim();
  const commentId = String(query.commentId ?? "").trim();
  const content = String(query.content ?? "");

  if (action === "delete") {
    return request(
      "/api/resource/comments/delete",
      { threadId, commentId },
      { ...createAndroidOption(query), retry: false },
    );
  }
  if (action === "reply") {
    return request(
      "/api/v1/resource/comments/reply",
      { threadId, commentId, content },
      { ...createAndroidOption(query), retry: false },
    );
  }
  return request(
    "/api/v1/resource/comments/add",
    { threadId, content },
    { ...createAndroidOption(query), retry: false },
  );
};

export default comment_action;

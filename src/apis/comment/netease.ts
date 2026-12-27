/**
 * NCM 评论互动操作（点赞 / 取消点赞 / 发表 / 回复 / 删除）
 */

import type { MusicCommentItem } from "@shared/types/comment";
import { netease as neteaseApi } from "@/apis/netease";

interface RawCreatedComment {
  commentId?: string | number;
  content?: string;
  time?: number;
  user?: {
    userId?: string | number;
    nickname?: string;
    avatarUrl?: string;
  };
}

const assertOk = (body: { code?: number; message?: string; msg?: string } | undefined): void => {
  const code = Number(body?.code);
  if (code !== 200) {
    throw new Error(
      body?.message || body?.msg || `操作失败（code: ${String(body?.code ?? "unknown")}）`,
    );
  }
};

/** 规范化资源线程 ID */
export const resolveSongThreadId = (songId: string, threadId?: string): string =>
  threadId?.trim() || `R_SO_4_${songId}`;

/**
 * 切换 NCM 评论点赞状态
 * @param params - 线程 ID、评论 ID 与目标点赞状态
 */
export const toggleNeteaseCommentLike = async (params: {
  threadId: string;
  commentId: string;
  like: boolean;
}): Promise<void> => {
  const body = await neteaseApi.comment_like<{ code?: number; message?: string; msg?: string }>(
    params,
  );
  assertOk(body);
};

/**
 * 发表 NCM 歌曲评论或回复指定评论
 * @param params - 线程 ID、正文与可选目标评论 ID
 * @returns 服务端返回的新评论对象（若解析成功）
 */
export const submitNeteaseComment = async (params: {
  threadId: string;
  content: string;
  replyCommentId?: string;
}): Promise<MusicCommentItem | null> => {
  const text = params.content.trim();
  if (!text) return null;
  const body = await neteaseApi.comment_action<{
    code?: number;
    message?: string;
    msg?: string;
    comment?: RawCreatedComment;
    data?: { comment?: RawCreatedComment };
  }>({
    action: params.replyCommentId ? "reply" : "add",
    threadId: params.threadId,
    content: text,
    ...(params.replyCommentId ? { commentId: params.replyCommentId } : {}),
  });
  assertOk(body);
  const created = body?.comment ?? body?.data?.comment;
  if (!created?.commentId) return null;
  return {
    id: String(created.commentId),
    threadId: params.threadId,
    userId: created.user?.userId != null ? String(created.user.userId) : undefined,
    userName: created.user?.nickname ?? "",
    avatar: created.user?.avatarUrl?.replace(/^http:\/\//i, "https://"),
    text: created.content ?? text,
    time: created.time ?? Date.now(),
    likedCount: 0,
    liked: false,
  };
};

/**
 * 删除自己发表的 NCM 评论
 * @param params - 线程 ID 与评论 ID
 */
export const deleteNeteaseComment = async (params: {
  threadId: string;
  commentId: string;
}): Promise<void> => {
  const body = await neteaseApi.comment_action<{
    code?: number;
    message?: string;
    msg?: string;
  }>({
    action: "delete",
    threadId: params.threadId,
    commentId: params.commentId,
  });
  assertOk(body);
};

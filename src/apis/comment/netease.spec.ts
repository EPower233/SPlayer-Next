import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  comment_like: vi.fn(),
  comment_action: vi.fn(),
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    comment_like: mocks.comment_like,
    comment_action: mocks.comment_action,
  },
}));

import {
  deleteNeteaseComment,
  resolveSongThreadId,
  submitNeteaseComment,
  toggleNeteaseCommentLike,
} from "./netease";

describe("NCM comment interactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("自动补全歌曲线程 ID 并处理点赞、发表、回复、删除", async () => {
    expect(resolveSongThreadId("12345")).toBe("R_SO_4_12345");
    expect(resolveSongThreadId("12345", "R_SO_4_999")).toBe("R_SO_4_999");

    mocks.comment_like.mockResolvedValueOnce({ code: 200 });
    await toggleNeteaseCommentLike({ threadId: "R_SO_4_12345", commentId: "888", like: true });
    expect(mocks.comment_like).toHaveBeenCalledWith({
      threadId: "R_SO_4_12345",
      commentId: "888",
      like: true,
    });

    mocks.comment_action.mockResolvedValueOnce({
      code: 200,
      comment: {
        commentId: 999,
        content: "好听",
        time: 1700000000000,
        user: { userId: 42, nickname: "E_Power", avatarUrl: "http://example.com/a.jpg" },
      },
    });
    const created = await submitNeteaseComment({
      threadId: "R_SO_4_12345",
      content: "  好听  ",
      replyCommentId: "888",
    });
    expect(mocks.comment_action).toHaveBeenCalledWith({
      action: "reply",
      threadId: "R_SO_4_12345",
      content: "好听",
      commentId: "888",
    });
    expect(created).toMatchObject({
      id: "999",
      userId: "42",
      userName: "E_Power",
      avatar: "https://example.com/a.jpg",
      text: "好听",
    });

    mocks.comment_action.mockResolvedValueOnce({ code: 200 });
    await deleteNeteaseComment({ threadId: "R_SO_4_12345", commentId: "999" });
    expect(mocks.comment_action).toHaveBeenLastCalledWith({
      action: "delete",
      threadId: "R_SO_4_12345",
      commentId: "999",
    });
  });

  it("非 200 状态码抛出明确错误", async () => {
    mocks.comment_like.mockResolvedValueOnce({ code: 405, message: "操作过于频繁" });
    await expect(
      toggleNeteaseCommentLike({ threadId: "R_SO_4_1", commentId: "2", like: true }),
    ).rejects.toThrow("操作过于频繁");
  });
});

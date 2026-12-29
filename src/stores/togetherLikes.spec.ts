import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, disposePinia, setActivePinia } from "pinia";
import type { Track } from "@shared/types/player";
import { useTogetherLikesStore } from "./togetherLikes";

const fetchLikes = vi.hoisted(() => vi.fn());
const media = reactive({ track: null as Track | null });
const room = reactive({ isActive: false, roomId: "", members: [] as { userId: string }[] });
const account = reactive({
  profile: { userId: 1 } as { userId: number } | null,
  likes: new Set<string>(),
  isLiked: (id: string) => account.likes.has(id),
});
vi.mock("@/stores/together", () => ({ useTogetherStore: () => room }));
vi.mock("@/stores/media", () => ({ useMediaStore: () => media }));
vi.mock("@/stores/user", () => ({ useUserStore: () => account }));
vi.mock("@/apis/user/netease", () => ({ fetchLikelist: fetchLikes }));

const song = { id: "99", source: "netease" } as Track;
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  vi.useFakeTimers();
  fetchLikes.mockReset().mockResolvedValue(["99"]);
  pinia = createPinia();
  setActivePinia(pinia);
  account.profile = { userId: 1 };
  account.likes = new Set(["99"]);
  media.track = song;
  room.isActive = true;
  room.roomId = "A";
  room.members = [{ userId: "2" }, { userId: "1" }];
});
afterEach(() => {
  disposePinia(pinia);
  vi.useRealTimers();
});

describe("一起听共同红心", () => {
  it("多个控件只查一次对方，取消喜欢即时退回，其他来源同 ID 不显示", async () => {
    const shared = useTogetherLikesStore();
    expect(useTogetherLikesStore()).toBe(shared);
    await nextTick();
    expect(fetchLikes).toHaveBeenCalledExactlyOnceWith("2");
    expect(shared.bothLike(song)).toBe(true);
    expect(shared.bothLike({ ...song, source: "local" })).toBe(false);
    account.likes.clear();
    expect(shared.bothLike(song)).toBe(false);
    account.likes.add("99");
    expect(shared.bothLike(song)).toBe(true);
    room.members.reverse();
    await nextTick();
    expect(fetchLikes).toHaveBeenCalledTimes(1);
  });

  it("离房、未登录、缺少本人或人数不符时不查询其他用户", async () => {
    room.isActive = false;
    const shared = useTogetherLikesStore();
    await nextTick();
    room.isActive = true;
    room.members = [{ userId: "1" }];
    await nextTick();
    room.members = [{ userId: "1" }, { userId: "2" }, { userId: "3" }];
    await nextTick();
    room.members.shift();
    await nextTick();
    account.profile = null;
    await nextTick();
    expect(fetchLikes).not.toHaveBeenCalled();
    expect(shared.bothLike(song)).toBe(false);
  });

  it("换房或退出登录时丢弃迟到的红心响应并停止轮询", async () => {
    const slow = Promise.withResolvers<string[]>();
    fetchLikes.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([]);
    const shared = useTogetherLikesStore();
    room.roomId = "B";
    room.members = [{ userId: "3" }, { userId: "1" }];
    await nextTick();
    slow.resolve(["99"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(shared.bothLike(song)).toBe(false);
    expect(fetchLikes).toHaveBeenLastCalledWith("3");
    account.profile = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLikes).toHaveBeenCalledTimes(2);
  });

  it("对方改变收藏或权限后自动更新，退房后立即恢复单心", async () => {
    fetchLikes
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["99"])
      .mockRejectedValueOnce(new Error("private"));
    const shared = useTogetherLikesStore();
    await nextTick();
    expect(shared.bothLike(song)).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shared.bothLike(song)).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shared.bothLike(song)).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(shared.bothLike(song)).toBe(true);
    room.isActive = false;
    expect(shared.bothLike(song)).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLikes).toHaveBeenCalledTimes(4);
  });

  it("未喜欢当前歌曲或换到本地同名曲均不轮询，点红心时立即核对好友", async () => {
    account.likes.clear();
    const shared = useTogetherLikesStore();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLikes).not.toHaveBeenCalled();
    account.likes.add("99");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchLikes).toHaveBeenCalledOnce();
    expect(shared.bothLike(song)).toBe(true);
    media.track = { ...song, source: "local" };
    expect(shared.bothLike(song)).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLikes).toHaveBeenCalledOnce();
    media.track = song;
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchLikes).toHaveBeenCalledTimes(2);
    account.likes.delete("99");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLikes).toHaveBeenCalledTimes(2);
  });

  it("连续切换两首共同收藏的歌时复用同一次慢查询，双心只显示在当前歌曲", async () => {
    const slow = Promise.withResolvers<string[]>();
    fetchLikes.mockReturnValueOnce(slow.promise);
    account.likes.add("100");
    const shared = useTogetherLikesStore();
    const next = { ...song, id: "100" };
    media.track = next;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchLikes).toHaveBeenCalledOnce();
    slow.resolve(["99", "100"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(shared.bothLike(song)).toBe(false);
    expect(shared.bothLike(next)).toBe(true);
    media.track = song;
    await vi.advanceTimersByTimeAsync(500);
    expect(shared.bothLike(song)).toBe(true);
    expect(fetchLikes).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(9_500);
    expect(fetchLikes).toHaveBeenCalledTimes(2);
  });
});

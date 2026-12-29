import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchCommunityUser, fetchRelations, searchCommunityUsers } from "./community";
import { fetchUserPlaylists } from "./netease";
import { fetchCloudPlayRanking } from "@/apis/history/netease";

const api = vi.hoisted(() => ({
  search: vi.fn(),
  user_detail: vi.fn(),
  user_playlist: vi.fn(),
  user_record: vi.fn(),
  user_followeds: vi.fn(),
  user_follows: vi.fn(),
}));
vi.mock("@/apis/netease", () => ({ netease: api }));
const profile = {
  userId: 12,
  nickname: "Alice",
  avatarUrl: "http://example.test/avatar",
  followeds: 0,
  follows: 7,
};
beforeEach(() => vi.resetAllMocks());

describe("NCM 用户搜索与主页", () => {
  it("按用户分类搜索，以原始行数推进分页并过滤重复和无效条目", async () => {
    api.search.mockResolvedValue({
      code: 200,
      result: {
        userprofiles: [profile, profile, {}, { userId: "123456789123456789", nickname: "B" }],
        userprofileCount: 24,
      },
    });
    const page = await searchCommunityUsers(" Alice ", 10, 4);
    expect(api.search).toHaveBeenCalledWith({
      keywords: "Alice",
      type: 1002,
      offset: 10,
      limit: 4,
    });
    expect(page).toMatchObject({ total: 24, hasMore: true, nextOffset: 14 });
    expect(page.items.map((x) => x.id)).toEqual(["12", "123456789123456789"]);
    expect(page.items[0]).toMatchObject({
      avatar: "https://example.test/avatar?param=300y300",
      followers: 0,
      following: 7,
    });
  });

  it("主页只展示指定用户的资料并保留公开的等级和听歌量", async () => {
    api.user_detail.mockResolvedValue({ code: 200, level: 8, listenSongs: 110, profile });
    expect(await fetchCommunityUser("12")).toMatchObject({ id: "12", level: 8, listenSongs: 110 });
    await expect(fetchCommunityUser("13")).rejects.toThrow();
    await expect(fetchCommunityUser("0")).rejects.toThrow();
    await expect(fetchRelations("../", "followers", 0)).rejects.toThrow();
    expect(api.user_detail).toHaveBeenCalledTimes(2);
    expect(api.user_followeds).not.toHaveBeenCalled();
  });

  it("粉丝、关注分别读取 followeds 和 follow，末页不重复请求", async () => {
    api.user_followeds.mockResolvedValue({ code: 200, followeds: [profile], more: true });
    api.user_follows.mockResolvedValue({ code: 200, follow: [], more: true });
    expect(await fetchRelations("9", "followers", 30)).toMatchObject({
      items: [{ id: "12" }],
      nextOffset: 31,
      hasMore: true,
    });
    expect(api.user_followeds).toHaveBeenCalledWith({ uid: "9", limit: 30, offset: 30 });
    expect(await fetchRelations("9", "following", 0)).toEqual({
      items: [],
      nextOffset: 0,
      hasMore: false,
    });
  });

  it("按主页所属用户来区分歌单创建和收藏，和访问者是否已收藏无关", async () => {
    api.user_playlist
      .mockResolvedValueOnce({
        code: 200,
        playlist: [{ id: 6, creator: { userId: 12 }, subscribed: true }],
        more: true,
      })
      .mockResolvedValueOnce({
        code: 200,
        playlist: [{ id: 7, creator: { userId: 13 }, subscribed: false }],
        more: false,
      });
    expect(await fetchUserPlaylists("12")).toMatchObject([
      { id: "6", ownerId: "12", subscribed: false },
      { id: "7", ownerId: "13", subscribed: true },
    ]);
    expect(api.user_playlist).toHaveBeenLastCalledWith({ uid: "12", offset: 1, limit: 50 });
  });

  it("周榜和总榜只读取对应曲目，不公开的内容不能当作成功", async () => {
    const song = { id: 11, name: "week", ar: [], al: {}, dt: 120000 };
    api.user_record.mockResolvedValue({
      code: 200,
      weekData: [{ song, playCount: 4 }],
      allData: [{ song: { ...song, id: 12, name: "all" }, score: 90 }],
    });
    expect(await fetchCloudPlayRanking("12", 1)).toMatchObject([
      { track: { id: "11" }, playCount: 4 },
    ]);
    expect(await fetchCloudPlayRanking("12", 0)).toMatchObject([
      { track: { id: "12" }, score: 90 },
    ]);
    expect(api.user_record).toHaveBeenLastCalledWith({ uid: "12", type: 0, limit: 100 });
    api.user_record.mockResolvedValue({ code: 403 });
    api.user_followeds.mockResolvedValue({ code: 200 });
    await expect(fetchCloudPlayRanking("12", 0)).rejects.toThrow();
    await expect(fetchRelations("12", "followers", 0)).rejects.toThrow();
  });
});

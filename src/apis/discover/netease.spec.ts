import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toplist_detail: vi.fn(),
  playlist_highquality_tags: vi.fn(),
  playlist_highquality_list: vi.fn(),
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    toplist_detail: mocks.toplist_detail,
    playlist_highquality_tags: mocks.playlist_highquality_tags,
    playlist_highquality_list: mocks.playlist_highquality_list,
  },
}));

import { fetchHighQualityPlaylists, fetchHighQualityTags, fetchTopLists } from "./netease";

describe("discover netease apis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("解析官方榜与全球榜列表", async () => {
    mocks.toplist_detail.mockResolvedValueOnce({
      list: [
        {
          id: 19723756,
          name: "飙升榜",
          coverImgUrl: "http://p1.music.126.net/a.jpg",
          updateFrequency: "每天更新",
          ToplistType: "S",
          tracks: [{ first: "晴天", second: "周杰伦" }],
        },
        {
          id: 60198,
          name: "美国Billboard榜",
          coverImgUrl: "http://p1.music.126.net/b.jpg",
          updateFrequency: "每周更新",
          tracks: [],
        },
      ],
    });

    const list = await fetchTopLists();
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      id: "19723756",
      name: "飙升榜",
      isOfficial: true,
      previewTracks: [{ first: "晴天", second: "周杰伦" }],
    });
    expect(list[1].isOfficial).toBe(false);
  });

  it("解析精品歌单标签与分页游标", async () => {
    mocks.playlist_highquality_tags.mockResolvedValueOnce({
      tags: [
        { id: 1, name: "华语" },
        { id: 2, name: "全部" },
        { id: 3, name: "欧美" },
      ],
    });
    const tags = await fetchHighQualityTags();
    expect(tags.map((t) => t.name)).toEqual(["全部", "华语", "欧美"]);

    mocks.playlist_highquality_list.mockResolvedValueOnce({
      more: true,
      lasttime: 1700000123456,
      playlists: [
        {
          id: 888,
          name: "深夜爵士精选",
          coverImgUrl: "http://p1.music.126.net/c.jpg",
          copywriter: "编辑推荐",
          trackCount: 45,
        },
      ],
    });
    const page = await fetchHighQualityPlaylists("爵士", 0, 30);
    expect(page.hasMore).toBe(true);
    expect(page.lasttime).toBe(1700000123456);
    expect(page.items[0]).toMatchObject({
      id: "888",
      title: "深夜爵士精选",
      subtitle: "编辑推荐",
      trackCount: 45,
    });
  });
});

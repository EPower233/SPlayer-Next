import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  record_recent_song: vi.fn(),
  user_record: vi.fn(),
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    record_recent_song: mocks.record_recent_song,
    user_record: mocks.user_record,
  },
}));

import { fetchCloudPlayRanking, fetchCloudRecentSongs } from "./netease";

describe("cloud history & ranking apis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("解析云端最近播放单曲和听歌排行", async () => {
    mocks.record_recent_song.mockResolvedValueOnce({
      data: {
        list: [
          {
            resourceId: "123",
            playTime: 1700000000000,
            data: {
              id: 123,
              name: "晴天",
              ar: [{ id: 1, name: "周杰伦" }],
              al: { id: 2, name: "叶惠美", picUrl: "" },
              dt: 269000,
            },
          },
        ],
      },
    });

    const recent = await fetchCloudRecentSongs();
    expect(recent).toHaveLength(1);
    expect(recent[0].id).toBe("123");

    mocks.user_record.mockResolvedValueOnce({
      weekData: [
        {
          playCount: 15,
          score: 100,
          song: {
            id: 456,
            name: "七里香",
            ar: [{ id: 1, name: "周杰伦" }],
            al: { id: 3, name: "七里香", picUrl: "" },
            dt: 299000,
          },
        },
      ],
    });
    const ranking = await fetchCloudPlayRanking(42, 1);
    expect(ranking).toHaveLength(1);
    expect(ranking[0]).toMatchObject({ playCount: 15, score: 100 });
    expect(ranking[0].track.title).toBe("七里香");
  });
});

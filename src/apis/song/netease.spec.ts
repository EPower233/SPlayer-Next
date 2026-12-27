import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  neteaseCall: vi.fn(),
}));

vi.mock("@/apis/netease", () => ({
  netease: {},
  neteaseCall: mocks.neteaseCall,
}));

import { resolveNeteaseUrl } from "./netease";

const track: Track = {
  id: "26092806",
  source: "netease",
  title: "Track",
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "2", name: "Album" },
  duration: 240_000,
};

describe("resolveNeteaseUrl high-tier quality", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("直接透传 NCM 高阶音质档位（如 jymaster / sky / jyeffect / vivid）", async () => {
    mocks.neteaseCall.mockResolvedValueOnce({
      data: [{ url: "https://example.com/master.flac", expi: 1200 }],
    });

    const result = await resolveNeteaseUrl(track, "jymaster");

    expect(mocks.neteaseCall).toHaveBeenCalledTimes(1);
    expect(mocks.neteaseCall).toHaveBeenCalledWith(
      "song_url",
      { id: "26092806", level: "jymaster" },
      { notifyAuthFailure: false },
    );
    expect(result).toMatchObject({
      available: true,
      url: "https://example.com/master.flac",
      isTrial: false,
    });
  });

  it("高阶音质缺失或仅返回试听时平滑降级到 hires", async () => {
    mocks.neteaseCall
      .mockResolvedValueOnce({
        data: [{ url: null, fee: 0 }],
      })
      .mockResolvedValueOnce({
        data: [{ url: "https://example.com/hires.flac", expi: 1200 }],
      });

    const result = await resolveNeteaseUrl(track, "sky");

    expect(mocks.neteaseCall).toHaveBeenCalledTimes(2);
    expect(mocks.neteaseCall).toHaveBeenNthCalledWith(
      1,
      "song_url",
      { id: "26092806", level: "sky" },
      { notifyAuthFailure: false },
    );
    expect(mocks.neteaseCall).toHaveBeenNthCalledWith(
      2,
      "song_url",
      { id: "26092806", level: "hires" },
      { notifyAuthFailure: false },
    );
    expect(result).toMatchObject({
      available: true,
      url: "https://example.com/hires.flac",
      isTrial: false,
    });
  });
});

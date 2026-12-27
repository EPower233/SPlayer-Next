import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  fetchPersonalFm: vi.fn(),
  submitFmSkip: vi.fn().mockResolvedValue(undefined),
  submitFmTrash: vi.fn().mockResolvedValue(undefined),
  fmOptions: { mode: "DEFAULT" as const },
}));

vi.mock("@/apis/recommend/netease", () => ({
  fetchPersonalFm: mocks.fetchPersonalFm,
  submitFmSkip: mocks.submitFmSkip,
  submitFmTrash: mocks.submitFmTrash,
}));

vi.mock("@/stores/status", () => ({
  useStatusStore: () => ({
    get fmOptions() {
      return mocks.fmOptions;
    },
    set fmOptions(v) {
      mocks.fmOptions = v;
    },
  }),
}));

import * as fm from "./fm";

const track = (id: string): Track => ({
  id,
  source: "netease",
  title: `Track ${id}`,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 200_000,
});

describe("personal FM", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fm.resetForTest();
    mocks.fmOptions = { mode: "DEFAULT" };
  });

  it("支持前进记入回退栈与上一首回退，减少推荐曲目不进入回退栈", async () => {
    mocks.fetchPersonalFm.mockResolvedValueOnce([track("1"), track("2"), track("3")]);

    expect((await fm.start())?.id).toBe("1");
    expect(fm.canGoPrev.value).toBe(false);

    expect((await fm.skipCurrent(18))?.id).toBe("2");
    expect(mocks.submitFmSkip).toHaveBeenCalledWith("1", 18, { mode: "DEFAULT" });
    expect(fm.canGoPrev.value).toBe(true);

    // 减少推荐 2，直接进到 3 且不把 2 压栈
    expect((await fm.dislikeCurrent(12))?.id).toBe("3");
    expect(mocks.submitFmTrash).toHaveBeenCalledWith("2", 12);

    // 回退应直接回到 1
    expect(fm.prev()?.id).toBe("1");
    expect(fm.canGoPrev.value).toBe(false);
  });
});

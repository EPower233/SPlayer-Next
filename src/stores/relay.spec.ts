import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  relay_songlist_submit: vi.fn().mockResolvedValue({ code: 200 }),
  relay_play_pull: vi.fn(),
  songsByIds: vi.fn(),
  playFrom: vi.fn().mockResolvedValue(undefined),
  seek: vi.fn().mockResolvedValue(undefined),
  togetherActive: false,
  isLoggedIn: true,
  track: null as Track | null,
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    relay_config_get: vi
      .fn()
      .mockResolvedValue({ code: 200, data: { enable: true, snapshotSize: 50 } }),
    relay_setting_show: vi.fn().mockResolvedValue({ code: 200, data: { groups: [] } }),
    relay_setting_update: vi.fn().mockResolvedValue({ code: 200 }),
    relay_songlist_submit: mocks.relay_songlist_submit,
    relay_play_state_submit: vi.fn().mockResolvedValue({ code: 200 }),
    relay_play_pull: mocks.relay_play_pull,
  },
}));

vi.mock("@/apis/song/netease", () => ({
  songsByIds: mocks.songsByIds,
}));

vi.mock("@/stores/user", () => ({
  useUserStore: () => ({ isLoggedIn: mocks.isLoggedIn }),
}));

vi.mock("@/stores/together", () => ({
  useTogetherStore: () => ({ isActive: mocks.togetherActive }),
}));

vi.mock("@/stores/status", () => ({
  useStatusStore: () => ({
    playIndex: 0,
    repeatMode: "list",
    shuffleMode: "off",
    fmMode: false,
    isPlaying: true,
  }),
}));

vi.mock("@/stores/media", () => ({
  useMediaStore: () => ({
    track: mocks.track,
    playbackContext: { originType: "playlist", originId: "99" },
  }),
}));

vi.mock("@/stores/queue", () => ({
  queue: { value: [] as Track[] },
}));

vi.mock("@/services/playback", () => ({
  getCurrentTime: () => 45_200,
}));

vi.mock("@/core/player", () => ({
  playFrom: mocks.playFrom,
  seek: mocks.seek,
}));

import {
  buildRelayResourceWindow,
  parseRelayDevices,
  parseRelayPullInfo,
  useRelayStore,
} from "./relay";

const makeTrack = (id: string, source: Track["source"] = "netease"): Track => ({
  id,
  source,
  title: `Track ${id}`,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 200_000,
});

describe("cross-device playback relay", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.togetherActive = false;
    mocks.isLoggedIn = true;
    mocks.track = makeTrack("1001");
  });

  it("窗口裁剪仅保留 NCM 数字 ID 曲目并遵守上限", () => {
    const tracks = [
      makeTrack("local-1", "local"),
      ...Array.from({ length: 12 }, (_, idx) => makeTrack(String(1000 + idx))),
    ];
    const window = buildRelayResourceWindow(tracks, 6, 5);
    expect(window).toHaveLength(5);
    expect(window.every((r) => r.type === "SONG" && /^\d+$/.test(r.id))).toBe(true);
  });

  it("解析设备列表与云端接力进度信息", () => {
    const devices = parseRelayDevices({
      data: {
        groups: [
          {
            name: "手机",
            devices: [{ id: "dev-1", name: "iPhone 17", osType: "iOS", enable: true }],
          },
        ],
      },
    });
    expect(devices).toEqual([
      {
        id: "dev-1",
        name: "iPhone 17",
        osType: "iOS",
        icon: undefined,
        enable: true,
        groupName: "手机",
      },
    ]);

    const pulled = parseRelayPullInfo({
      data: {
        sessionId: "sess-1",
        resources: [
          { id: "1001", type: "SONG" },
          { id: "1002", type: "SONG" },
        ],
        currentPlayState: { resourceId: "1002", resourceType: "SONG", progress: 65_000 },
      },
    });
    expect(pulled).toMatchObject({
      sessionId: "sess-1",
      resourceIds: ["1001", "1002"],
      currentResourceId: "1002",
      progressMs: 65_000,
    });
  });

  it("一起听活跃时自动暂停接力上报，空闲时正常拉取并续播至毫秒进度", async () => {
    const store = useRelayStore();
    store.autoSubmitEnabled = true;

    mocks.togetherActive = true;
    expect(await store.submitCurrentSnapshot()).toBe(false);
    expect(mocks.relay_songlist_submit).not.toHaveBeenCalled();

    mocks.togetherActive = false;
    expect(await store.submitCurrentSnapshot()).toBe(true);
    expect(mocks.relay_songlist_submit).toHaveBeenCalledTimes(1);

    mocks.relay_play_pull.mockResolvedValueOnce({
      data: {
        sessionId: "s-2",
        resources: [
          { id: "1001", type: "SONG" },
          { id: "1002", type: "SONG" },
        ],
        currentPlayState: { resourceId: "1002", resourceType: "SONG", progress: 32_500 },
      },
    });
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1001"), makeTrack("1002")]);

    const res = await store.pullAndContinue();
    expect(res).toEqual({ ok: true, trackCount: 2, currentTitle: "Track 1002" });
    expect(mocks.playFrom).toHaveBeenCalledWith(expect.any(Array), { startIndex: 1 });
    expect(mocks.seek).toHaveBeenCalledWith(32_500);
  });
});

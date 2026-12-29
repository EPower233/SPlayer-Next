import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  relay_songlist_submit: vi.fn().mockResolvedValue({ code: 200 }),
  relay_play_state_submit: vi.fn().mockResolvedValue({ code: 200 }),
  relay_play_pull: vi.fn(),
  songsByIds: vi.fn(),
  playFrom: vi.fn().mockResolvedValue(undefined),
  seek: vi.fn().mockResolvedValue(undefined),
  togetherActive: false,
  multiTogetherActive: false,
  isLoggedIn: true,
  isPlaying: true,
  autoPlay: false,
  track: null as Track | null,
}));

const userId = ref<number | null>(10001);
const multiBusy = ref(false);

vi.mock("@/apis/netease", () => ({
  netease: {
    relay_config_get: vi
      .fn()
      .mockResolvedValue({ code: 200, data: { enable: true, snapshotSize: 50 } }),
    relay_setting_show: vi.fn().mockResolvedValue({ code: 200, data: { groups: [] } }),
    relay_setting_update: vi.fn().mockResolvedValue({ code: 200 }),
    relay_songlist_submit: mocks.relay_songlist_submit,
    relay_play_state_submit: mocks.relay_play_state_submit,
    relay_play_pull: mocks.relay_play_pull,
  },
}));

vi.mock("@/apis/song/netease", () => ({
  songsByIds: mocks.songsByIds,
}));

vi.mock("@/stores/user", () => ({
  useUserStore: () => ({
    isLoggedIn: mocks.isLoggedIn && userId.value !== null,
    profile: userId.value != null ? { userId: userId.value } : null,
  }),
}));

vi.mock("@/stores/together", () => ({
  useTogetherStore: () => ({ isActive: mocks.togetherActive }),
}));

vi.mock("@/stores/multiTogether", () => ({
  useMultiTogetherStore: () => ({ isActive: mocks.multiTogetherActive, isBusy: multiBusy.value }),
}));

vi.mock("@/stores/status", () => ({
  useStatusStore: () => ({
    playIndex: 0,
    repeatMode: "list",
    shuffleMode: "off",
    fmMode: false,
    get isPlaying() {
      return mocks.isPlaying;
    },
    get state() {
      return mocks.isPlaying ? "playing" : "paused";
    },
  }),
}));

vi.mock("@/stores/settings", () => ({
  useSettingsStore: () => ({ system: { player: { autoPlay: mocks.autoPlay } } }),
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
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.togetherActive = false;
    mocks.multiTogetherActive = false;
    multiBusy.value = false;
    mocks.isLoggedIn = true;
    mocks.isPlaying = true;
    mocks.autoPlay = false;
    userId.value = 10001;
    mocks.track = makeTrack("1001");
  });

  const cloud = {
    data: {
      resources: [{ id: "1002", type: "SONG" }],
      currentPlayState: { resourceId: "1002", resourceType: "SONG", progress: 32_500 },
    },
  };

  it.each([true, false])("自动接回云端进度并遵守启动播放开关 %s，默认不上报", async (autoPlay) => {
    const store = useRelayStore();
    mocks.isPlaying = false;
    mocks.autoPlay = autoPlay;
    mocks.relay_play_pull.mockResolvedValueOnce(cloud);
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1002")]);
    mocks.playFrom.mockImplementationOnce(async (tracks: Track[]) => {
      mocks.track = tracks[0];
      mocks.isPlaying = autoPlay;
    });
    expect(store.autoContinueEnabled).toBe(true);
    expect(await store.autoContinue()).toBe(true);
    expect(mocks.playFrom).toHaveBeenCalledExactlyOnceWith(expect.any(Array), {
      startIndex: 0,
      startPosition: 32_500,
      autoPlay,
    });
    expect(mocks.relay_songlist_submit).not.toHaveBeenCalled();
    expect(mocks.relay_play_state_submit).not.toHaveBeenCalled();
  });

  it("运行中退出再登录只自动接回一次，移除监听后不再触发", async () => {
    vi.useFakeTimers();
    const store = useRelayStore();
    mocks.isPlaying = false;
    mocks.relay_play_pull.mockResolvedValueOnce(cloud);
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1002")]);
    mocks.playFrom.mockImplementationOnce(async (tracks: Track[]) => {
      mocks.track = tracks[0];
    });
    store.install();
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.relay_play_pull).not.toHaveBeenCalled();
      userId.value = null;
      await nextTick();
      userId.value = 10001;
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.relay_play_pull).toHaveBeenCalledOnce();
      expect(mocks.playFrom).toHaveBeenCalledExactlyOnceWith(expect.any(Array), {
        startIndex: 0,
        startPosition: 32_500,
        autoPlay: false,
      });
      expect(store.lastSyncedAt).not.toBeNull();
      store.dispose();
      userId.value = 20002;
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.relay_play_pull).toHaveBeenCalledOnce();
    } finally {
      store.dispose();
      store.$dispose();
    }
  });

  it("换号时先作废旧请求，再拉取新账号的进度，迟到的旧进度不覆盖新队列", async () => {
    vi.useFakeTimers();
    const store = useRelayStore();
    const pending = Promise.withResolvers<unknown>();
    mocks.isPlaying = false;
    mocks.relay_play_pull.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(cloud);
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1002")]);
    mocks.playFrom.mockImplementationOnce(async (tracks: Track[]) => {
      mocks.track = tracks[0];
    });
    store.install();
    try {
      const first = store.autoContinue();
      await vi.advanceTimersByTimeAsync(1);
      expect(store.pulling).toBe(true);
      userId.value = 20002;
      await vi.advanceTimersByTimeAsync(1);
      expect(mocks.relay_play_pull).toHaveBeenCalledTimes(2);
      expect(store.pulling).toBe(false);
      expect(store.lastSyncedAt).not.toBeNull();
      pending.resolve({ data: { resources: [{ id: "1003", type: "SONG" }] } });
      expect(await first).toBe(false);
      expect(mocks.songsByIds).toHaveBeenCalledExactlyOnceWith(["1002"]);
      expect(mocks.playFrom).toHaveBeenCalledOnce();
      expect(mocks.track?.id).toBe("1002");
    } finally {
      store.dispose();
      store.$dispose();
    }
  });

  it("用户关闭自动续播、正在播放或处于任意一起听房间时均不拉取", async () => {
    const store = useRelayStore();
    expect(await store.autoContinue()).toBe(false);
    mocks.isPlaying = false;
    store.autoContinueEnabled = false;
    expect(await store.autoContinue()).toBe(false);
    store.autoContinueEnabled = true;
    mocks.togetherActive = true;
    expect(await store.autoContinue()).toBe(false);
    mocks.togetherActive = false;
    mocks.multiTogetherActive = true;
    expect(await store.autoContinue()).toBe(false);
    expect(mocks.relay_play_pull).not.toHaveBeenCalled();
  });

  it("等待续播时手动点歌，云端响应不覆盖新歌", async () => {
    vi.useFakeTimers();
    const store = useRelayStore();
    mocks.isPlaying = false;
    const deferred = Promise.withResolvers<unknown>();
    mocks.relay_play_pull.mockReturnValueOnce(deferred.promise);
    const pending = store.autoContinue();
    await vi.advanceTimersByTimeAsync(20);
    expect(mocks.relay_play_pull).toHaveBeenCalledOnce();
    mocks.track = makeTrack("1003");
    deferred.resolve(cloud);
    expect(await pending).toBe(false);
    expect(mocks.playFrom).not.toHaveBeenCalled();
    expect(store.pulling).toBe(false);
  });

  it("自动续播超时后解除等待，迟到的结果不能再次触发加载", async () => {
    vi.useFakeTimers();
    const store = useRelayStore();
    mocks.isPlaying = false;
    const deferred = Promise.withResolvers<unknown>();
    mocks.relay_play_pull.mockReturnValueOnce(deferred.promise);
    const pending = store.autoContinue();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(await pending).toBe(false);
    expect(store.pulling).toBe(false);
    deferred.resolve(cloud);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.playFrom).not.toHaveBeenCalled();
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

    mocks.playFrom.mockImplementationOnce(
      async (tracks: Track[], { startIndex }: { startIndex: number }) => {
        mocks.track = tracks[startIndex]!;
      },
    );
    const res = await store.pullAndContinue();
    expect(res).toEqual({ ok: true, trackCount: 2, currentTitle: "Track 1002" });
    expect(mocks.playFrom).toHaveBeenCalledWith(expect.any(Array), {
      startIndex: 1,
      startPosition: 32_500,
      autoPlay: true,
    });
    expect(mocks.seek).not.toHaveBeenCalled();
  });

  it("播放器未切到目标歌曲时不把接力报告为成功", async () => {
    mocks.relay_play_pull.mockResolvedValueOnce({
      data: {
        resources: [{ id: "1002", type: "SONG" }],
        currentPlayState: { resourceId: "1002", resourceType: "SONG", progress: 32500 },
      },
    });
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1002")]);
    expect(await useRelayStore().pullAndContinue()).toMatchObject({
      ok: false,
      error: "未能加载接力歌曲",
    });
    expect(mocks.playFrom).toHaveBeenCalledOnce();
  });

  it("接力拉取中途进入一起听或切换账号时取消续播且不覆盖队列", async () => {
    const store = useRelayStore();
    const pullDeferred = Promise.withResolvers<unknown>();
    mocks.relay_play_pull.mockReturnValueOnce(pullDeferred.promise);
    mocks.songsByIds.mockResolvedValue([makeTrack("1001"), makeTrack("1002")]);

    const pending = store.pullAndContinue();
    mocks.multiTogetherActive = true;
    pullDeferred.resolve({
      data: {
        resources: [
          { id: "1001", type: "SONG" },
          { id: "1002", type: "SONG" },
        ],
        currentPlayState: { resourceId: "1002", progress: 33_000 },
      },
    });
    const res = await pending;
    expect(res.ok).toBe(false);
    expect(mocks.playFrom).not.toHaveBeenCalled();
    expect(mocks.seek).not.toHaveBeenCalled();
  });

  it("目标曲目缺失时返回错误且不将进度套用到其他歌曲", async () => {
    const store = useRelayStore();
    mocks.relay_play_pull.mockResolvedValueOnce({
      data: {
        resources: [
          { id: "1001", type: "SONG" },
          { id: "1002", type: "SONG" },
        ],
        currentPlayState: { resourceId: "1002", progress: 33_000 },
      },
    });
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1001")]);

    const res = await store.pullAndContinue();
    expect(res.ok).toBe(false);
    expect(mocks.playFrom).not.toHaveBeenCalled();
    expect(mocks.seek).not.toHaveBeenCalled();
  });

  it("服务端接力总开关关闭时阻断队列上报与进度心跳", async () => {
    const store = useRelayStore();
    store.autoSubmitEnabled = true;
    store.serverConfig = { enable: false, snapshotSize: 30, radioProgressInterval: 25 };

    expect(await store.submitCurrentSnapshot()).toBe(false);
    expect(await store.submitCurrentSnapshot(true)).toBe(false);
    await store.submitPlayStateOnly();

    expect(mocks.relay_songlist_submit).not.toHaveBeenCalled();
    expect(mocks.relay_play_state_submit).not.toHaveBeenCalled();
  });

  it("切换账号时自动清空设备缓存并重置接力会话状态", async () => {
    const store = useRelayStore();
    store.devices = [{ id: "dev-a", name: "Phone A", osType: "iOS", enable: true }];
    store.lastSyncedAt = 123456;

    userId.value = 20002;
    await nextTick();

    expect(store.devices).toEqual([]);
    expect(store.lastSyncedAt).toBeNull();
  });

  it("多人房尚在加入时取消旧接力，避免提前替换队列", async () => {
    const store = useRelayStore();
    const deferred = Promise.withResolvers<unknown>();
    mocks.relay_play_pull.mockReturnValueOnce(deferred.promise);
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("1001")]);
    const pending = store.pullAndContinue();
    multiBusy.value = true;
    deferred.resolve({
      data: {
        resources: [{ id: "1001", type: "SONG" }],
        currentPlayState: { resourceId: "1001", progress: 33000 },
      },
    });
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(mocks.playFrom).not.toHaveBeenCalled();
    expect(mocks.seek).not.toHaveBeenCalled();
  });

  it("拉取期间短暂进入又退出房间也应作废原接力", async () => {
    const store = useRelayStore();
    const deferred = Promise.withResolvers<unknown>();
    mocks.relay_play_pull.mockReturnValueOnce(deferred.promise);
    mocks.songsByIds.mockResolvedValue([makeTrack("1001")]);
    const pending = store.pullAndContinue();
    multiBusy.value = true;
    await nextTick();
    multiBusy.value = false;
    deferred.resolve({ data: { resources: [{ id: "1001", type: "SONG" }] } });
    expect((await pending).ok).toBe(false);
    expect(mocks.playFrom).not.toHaveBeenCalled();
    expect(store.pulling).toBe(false);
  });

  it("较早返回的关闭配置不会被迟到的旧配置重新打开", async () => {
    const { netease } = await import("@/apis/netease");
    const store = useRelayStore();
    const old = Promise.withResolvers<{ data: { enable: boolean } }>();
    vi.mocked(netease.relay_config_get)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ data: { enable: false } });
    const pending = store.fetchConfig();
    await store.fetchConfig();
    expect(store.serverConfig.enable).toBe(false);
    old.resolve({ data: { enable: true } });
    await pending;
    expect(store.serverConfig.enable).toBe(false);
  });
});

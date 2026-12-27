import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  fetchDailySongs: vi.fn<() => Promise<Track[]>>(),
  fetchDailyHistoryDates: vi.fn<() => Promise<string[]>>(),
  fetchDailyHistoryDetail: vi.fn<(date: string) => Promise<Track[]>>(),
}));

const user = reactive<{ isLoggedIn: boolean; profile: { userId: number } | null }>({
  isLoggedIn: true,
  profile: { userId: 101 },
});

vi.mock("@/stores/user", () => ({
  useUserStore: () => user,
}));

vi.mock("@/apis/recommend/netease", () => ({
  fetchDailySongs: mocks.fetchDailySongs,
  fetchDailyHistoryDates: mocks.fetchDailyHistoryDates,
  fetchDailyHistoryDetail: mocks.fetchDailyHistoryDetail,
}));

vi.mock("localforage", () => ({
  default: {
    createInstance: () => ({
      getItem: vi.fn().mockResolvedValue(null),
      setItem: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { useDataStore } from "./data";

const makeTrack = (id: string): Track => ({
  id,
  source: "netease",
  title: `Daily ${id}`,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 200_000,
});

describe("data store daily recommend account isolation", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    user.isLoggedIn = true;
    user.profile = { userId: 101 };
  });

  it("账号切换时清空云端历史日推缓存且旧账号在途请求不会串给新账号", async () => {
    const store = useDataStore();
    const datesA = Promise.withResolvers<string[]>();
    const datesB = Promise.withResolvers<string[]>();
    mocks.fetchDailyHistoryDates
      .mockReturnValueOnce(datesA.promise)
      .mockReturnValueOnce(datesB.promise);

    const pendingA = store.ensureCloudDailyDates();
    user.profile = { userId: 202 };
    await nextTick();

    const pendingB = store.ensureCloudDailyDates();
    datesB.resolve(["2026-12-26"]);
    expect(await pendingB).toEqual(["2026-12-26"]);

    datesA.resolve(["2026-12-20"]);
    await pendingA;
    expect(store.cloudDailyDates).toEqual(["2026-12-26"]);

    user.isLoggedIn = false;
    await nextTick();
    expect(store.cloudDailyDates).toEqual([]);
    expect(store.dailyRecommend).toEqual([]);
  });

  it("旧账号今日日推在途期间换号后应为新账号发起独立请求", async () => {
    const store = useDataStore();
    const startedA = Promise.withResolvers<void>();
    const reqA = Promise.withResolvers<Track[]>();
    const reqB = Promise.withResolvers<Track[]>();
    mocks.fetchDailySongs
      .mockImplementationOnce(() => {
        startedA.resolve();
        return reqA.promise;
      })
      .mockReturnValueOnce(reqB.promise);

    const pendingA = store.ensureDailyRecommend();
    await startedA.promise;

    user.profile = { userId: 202 };
    await nextTick();

    const pendingB = store.ensureDailyRecommend();
    reqB.resolve([makeTrack("20201")]);
    expect((await pendingB).map((tr) => tr.id)).toEqual(["20201"]);

    reqA.resolve([makeTrack("10101")]);
    await pendingA;
    expect(store.dailyRecommend.map((tr) => tr.id)).toEqual(["20201"]);
  });
});

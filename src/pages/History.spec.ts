import { flushPromises, mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";
import History from "./History.vue";

const user = reactive<{ isLoggedIn: boolean; profile: { userId: number } | null }>({
  isLoggedIn: true,
  profile: { userId: 1 },
});

const fetchCloudRecentSongsMock = vi.fn<() => Promise<Track[]>>();

vi.mock("@/stores/user", () => ({ useUserStore: () => user }));
vi.mock("@/stores/history", () => ({
  useHistoryStore: () => ({ tracks: [], load: vi.fn(), clear: vi.fn() }),
}));
vi.mock("@/apis/history/netease", () => ({
  fetchCloudRecentSongs: () => fetchCloudRecentSongsMock(),
  fetchCloudRecentPlaylists: vi.fn().mockResolvedValue([]),
  fetchCloudRecentAlbums: vi.fn().mockResolvedValue([]),
  clearCloudRecentRecords: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/utils/navigate", () => ({
  navigateToAlbum: vi.fn(),
  navigateToPlaylist: vi.fn(),
}));
vi.mock("@/core/player", () => ({ playFrom: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/list/SongList.vue", () => ({
  default: { props: ["items"], template: '<span id="songs">{{ items[0]?.title ?? "" }}</span>' },
}));

const makeTrack = (id: string, title: string): Track => ({
  id,
  source: "netease",
  title,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 200_000,
});

const mountHistory = () =>
  mount(History, {
    global: {
      plugins: [createI18n({ legacy: false, missingWarn: false, fallbackWarn: false })],
      config: { warnHandler: () => {} },
      stubs: {
        STabs: true,
        SDropdownMenu: true,
        SDialog: {
          props: ["open"],
          template: '<div v-if="open"><slot name="footer" :close="() => {}"/></div>',
        },
        SButton: {
          props: ["type"],
          template: "<button :id=\"type==='error' ? 'confirm-clear' : undefined\" />",
        },
      },
    },
  });

describe("History cloud account isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user.isLoggedIn = true;
    user.profile = { userId: 1 };
    fetchCloudRecentSongsMock.mockImplementation(async () => [
      makeTrack(String(user.profile?.userId ?? 0), `account-${user.profile?.userId ?? 0}`),
    ]);
  });

  it("退出并登录新账号后清空旧云端历史并展示新账号歌曲", async () => {
    const w = mountHistory();
    w.findComponent({ name: "STabs" }).vm.$emit("update:modelValue", "cloud");
    await flushPromises();
    expect(w.get("#songs").text()).toBe("account-1");

    user.isLoggedIn = false;
    await flushPromises();
    expect(w.find("#songs").exists()).toBe(false);

    user.profile = { userId: 2 };
    user.isLoggedIn = true;
    await flushPromises();
    expect(w.get("#songs").text()).toBe("account-2");
  });

  it("旧账号在途请求晚于换号返回时不会覆盖新账号历史", async () => {
    const req1 = Promise.withResolvers<Track[]>();
    const req2 = Promise.withResolvers<Track[]>();
    fetchCloudRecentSongsMock.mockReturnValueOnce(req1.promise).mockReturnValueOnce(req2.promise);

    const w = mountHistory();
    w.findComponent({ name: "STabs" }).vm.$emit("update:modelValue", "cloud");
    await flushPromises();

    // 直接切换到账号 2，且账号 2 请求先完成
    user.profile = { userId: 2 };
    await flushPromises();
    req2.resolve([makeTrack("2", "account-2")]);
    await flushPromises();
    expect(w.get("#songs").text()).toBe("account-2");

    // 账号 1 的迟到响应必须被忽略
    req1.resolve([makeTrack("1", "account-1")]);
    await flushPromises();
    expect(w.get("#songs").text()).toBe("account-2");
  });

  it("云端清空请求成功后，迟到的刷新结果不能恢复旧历史", async () => {
    const w = mountHistory();
    w.findComponent({ name: "STabs" }).vm.$emit("update:modelValue", "cloud");
    await flushPromises();
    expect(w.get("#songs").text()).toBe("account-1");
    const delayed = Promise.withResolvers<Track[]>();
    fetchCloudRecentSongsMock.mockReturnValueOnce(delayed.promise);
    const menu = w.findComponent({ name: "SDropdownMenu" });
    menu.vm.$emit("select", "refresh");
    await flushPromises();
    menu.vm.$emit("select", "clear");
    await flushPromises();
    await w.get("#confirm-clear").trigger("click");
    await flushPromises();
    expect(w.find("#songs").exists()).toBe(false);
    delayed.resolve([makeTrack("1", "stale")]);
    await flushPromises();
    expect(w.find("#songs").exists()).toBe(false);
    w.unmount();
  });

  it("云端清空确认不可沿用到下一个账号", async () => {
    const w = mountHistory();
    w.findComponent({ name: "STabs" }).vm.$emit("update:modelValue", "cloud");
    await flushPromises();
    w.findComponent({ name: "SDropdownMenu" }).vm.$emit("select", "clear");
    await flushPromises();
    expect(w.find("#confirm-clear").exists()).toBe(true);
    user.profile = { userId: 2 };
    await flushPromises();
    expect(w.find("#confirm-clear").exists()).toBe(false);
    w.unmount();
  });
});

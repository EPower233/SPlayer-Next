import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import UserProfile from "./UserProfile.vue";
import CommunityUserList from "@/components/list/CommunityUserList.vue";
import type { CommunityUser } from "@/apis/user/community";

const route = reactive({
  params: { uid: "21" },
  query: { tab: "followers" } as Record<string, string>,
});
const viewer = reactive({ profile: { userId: 1 } });
const api = vi.hoisted(() => ({
  detail: vi.fn(),
  people: vi.fn(),
  playlists: vi.fn(),
  ranking: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("vue-router", () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: api.replace }),
}));
vi.mock("@/stores/user", () => ({ useUserStore: () => viewer }));
vi.mock("@/apis/user/community", async (load) => ({
  ...(await load<typeof import("@/apis/user/community")>()),
  fetchCommunityUser: api.detail,
  fetchRelations: api.people,
}));
vi.mock("@/apis/user/netease", () => ({ fetchUserPlaylists: api.playlists }));
vi.mock("@/apis/history/netease", () => ({ fetchCloudPlayRanking: api.ranking }));
vi.mock("@/core/player", () => ({ playFrom: vi.fn() }));
vi.mock("@/utils/navigate", () => ({ navigateToPlaylist: vi.fn() }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  route.params.uid = "21";
  route.query = { tab: "followers" };
  viewer.profile.userId = 1;
  api.detail.mockImplementation(async (id: string) => ({ id, nickname: "用户" + id }));
  api.people.mockResolvedValue({ items: [{ id: "100" }], nextOffset: 1, hasMore: false });
});

/** 使用真实页面和路由变化，替换与请求无关的视觉控件 */
const mountPage = () =>
  shallowMount(UserProfile, {
    global: {
      plugins: [
        createI18n({ legacy: false, locale: "zh-CN", missingWarn: false, fallbackWarn: false }),
      ],
      stubs: {
        SButton: true,
        SImg: true,
        STabs: true,
        SLoading: true,
        CoverList: { name: "CoverList", props: ["items"], template: "<div />" },
        SVirtualList: { name: "SVirtualList", props: ["items"], template: "<div />" },
        IconLucideUserRound: true,
        IconLucideRefreshCw: true,
        IconLucideCopy: true,
        IconLucidePlay: true,
      },
    },
  });

it("快速换主页后，旧用户的资料和粉丝不能覆盖新用户", async () => {
  const detail = Promise.withResolvers<CommunityUser>();
  const fans = Promise.withResolvers<unknown>();
  api.detail.mockReturnValueOnce(detail.promise);
  api.people.mockReturnValueOnce(fans.promise);
  const page = mountPage();
  route.params.uid = "22";
  await flushPromises();
  detail.resolve({ id: "21", nickname: "用户21", signature: "" });
  fans.resolve({ items: [{ id: "50" }], nextOffset: 1, hasMore: false });
  await flushPromises();
  expect(page.get("h1").text()).toBe("用户22");
  expect(page.getComponent(CommunityUserList).props("items")).toEqual([{ id: "100" }]);
});

it("粉丝翻页按原始偏移去重，切换账号时重查首屏，私密结果不沿用旧数据", async () => {
  api.people
    .mockResolvedValueOnce({ items: [{ id: "2" }], nextOffset: 3, hasMore: true })
    .mockResolvedValueOnce({ items: [{ id: "2" }, { id: "4" }], nextOffset: 5, hasMore: false })
    .mockRejectedValueOnce(new Error("private"));
  const page = mountPage();
  await flushPromises();
  page.getComponent(CommunityUserList).vm.$emit("reachBottom");
  await flushPromises();
  expect(api.people).toHaveBeenLastCalledWith("21", "followers", 3);
  expect(page.getComponent(CommunityUserList).props("items")).toEqual([{ id: "2" }, { id: "4" }]);
  viewer.profile.userId = 2;
  await flushPromises();
  expect(api.people).toHaveBeenLastCalledWith("21", "followers", 0);
  expect(page.findComponent(CommunityUserList).exists()).toBe(false);
  expect(page.text()).toContain("community.inaccessible");
});

it("粉丝下一页失败时保留列表，重试仍使用原始偏移", async () => {
  api.people
    .mockResolvedValueOnce({ items: [{ id: "9" }], nextOffset: 3, hasMore: true })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ items: [{ id: "8" }], nextOffset: 4, hasMore: false });
  const page = mountPage();
  await flushPromises();
  const list = page.getComponent(CommunityUserList);
  list.vm.$emit("reachBottom");
  await flushPromises();
  expect(list.props()).toMatchObject({ moreFailed: true, items: [{ id: "9" }], hasMore: true });
  list.vm.$emit("reachBottom");
  await flushPromises();
  expect(api.people.mock.calls.map((args) => args[2])).toEqual([0, 3, 3]);
  expect(list.props()).toMatchObject({
    moreFailed: false,
    items: [{ id: "9" }, { id: "8" }],
    hasMore: false,
  });
});

it("从歌单返回主页保留收藏分类，切换分类无需重新请求歌单", async () => {
  route.query = { tab: "playlists", list: "saved" };
  api.playlists.mockResolvedValue([
    { id: "1", name: "自己创建", subscribed: false },
    { id: "2", name: "他人创建", subscribed: true },
  ]);
  const page = mountPage();
  await flushPromises();
  expect(page.getComponent({ name: "CoverList" }).props("items")).toMatchObject([{ id: "2" }]);
  page.findAllComponents({ name: "STabs" })[1].vm.$emit("update:modelValue", "created");
  expect(api.replace).toHaveBeenCalledWith({ query: { tab: "playlists", list: "created" } });
  route.query.list = "created";
  await flushPromises();
  expect(page.getComponent({ name: "CoverList" }).props("items")).toMatchObject([{ id: "1" }]);
  expect(api.playlists).toHaveBeenCalledOnce();
});

it("选择总榜后忽略迟到的周榜，刷新仍读取总榜", async () => {
  const week = Promise.withResolvers<unknown>();
  route.query = { tab: "ranking" };
  api.ranking.mockReturnValueOnce(week.promise).mockResolvedValue([{ track: { id: "22" } }]);
  const page = mountPage();
  route.query.period = "all";
  await flushPromises();
  week.resolve([{ track: { id: "11" } }]);
  await flushPromises();
  expect(page.getComponent({ name: "SVirtualList" }).props("items")).toEqual([
    { track: { id: "22" } },
  ]);
  page.getComponent({ name: "SButton" }).vm.$emit("click");
  await flushPromises();
  expect(api.ranking.mock.calls.map((args) => args[1])).toEqual([1, 0, 0]);
});

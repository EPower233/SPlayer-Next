import { mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import SVirtualList from "./SVirtualList.vue";

vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useElementSize: () => ({ height: ref(500) }),
}));

afterEach(() => {
  vi.useRealTimers();
});

it("滚到长列表底部，经过搜索无结果再命中一首时渲染首行", async () => {
  vi.useFakeTimers();
  const list = mount(SVirtualList, {
    props: {
      items: Array.from({ length: 1200 }, (_, i) => String(i)),
      itemHeight: 80,
      itemFixed: true,
    },
    slots: { empty: "没有结果", default: ({ item }) => String(item) },
  });
  const scroller = list.get(".overflow-y-auto");
  scroller.element.scrollTop = 95_500;
  await scroller.trigger("scroll");
  await vi.advanceTimersByTimeAsync(24);
  expect(list.find('[data-index="1199"]').exists()).toBe(true);
  await list.setProps({ items: [] });
  expect(list.text()).toContain("没有结果");
  await list.setProps({ items: ["命中的歌"] });
  expect(list.get(".overflow-y-auto").element.scrollTop).toBe(0);
  expect(list.text()).toContain("命中的歌");
  list.unmount();
});

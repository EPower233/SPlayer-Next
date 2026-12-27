import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

vi.mock("localforage", () => ({
  default: {
    createInstance: () => ({
      getItem: vi.fn().mockResolvedValue(null),
      setItem: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import {
  clearQueue,
  clearQueueSnapshots,
  queue,
  queueSnapshots,
  restoreQueueSnapshot,
  setQueue,
} from "./queue";

const track = (id: string): Track => ({
  id,
  source: "netease",
  title: `Song ${id}`,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 180_000,
});

describe("queue snapshot undo", () => {
  beforeEach(() => {
    clearQueue();
    clearQueueSnapshots();
  });

  it("覆盖或清空非空队列前自动保存快照，支持一键恢复且上限 20 份", () => {
    setQueue([track("a"), track("b")]);
    expect(queueSnapshots.value).toHaveLength(0);

    // 覆盖队列会留存旧队列快照
    setQueue([track("c")]);
    expect(queueSnapshots.value).toHaveLength(1);
    expect(queueSnapshots.value[0].trackCount).toBe(2);
    expect(queueSnapshots.value[0].firstTrackTitle).toBe("Song a");

    // 相同队列重复 setQueue 不产生冗余快照
    setQueue([track("c")]);
    expect(queueSnapshots.value).toHaveLength(1);

    // 一键恢复快照
    const snapId = queueSnapshots.value[0].id;
    const restored = restoreQueueSnapshot(snapId);
    expect(restored?.map((item) => item.track.id)).toEqual(["a", "b"]);
    expect(queue.value.map((t) => t.id)).toEqual(["a", "b"]);
    // 恢复时原 ["c"] 也被留存为新快照，可再次撤销
    expect(queueSnapshots.value[0].entries.map((item) => item.track.id)).toEqual(["c"]);

    // 超过 20 次覆盖时按上限裁剪
    for (let i = 0; i < 25; i++) {
      setQueue([track(`batch-${i}`)]);
    }
    expect(queueSnapshots.value).toHaveLength(20);
  });
});

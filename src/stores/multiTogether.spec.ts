import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Track } from "@shared/types/player";
import {
  buildFollowTogetherShareLink,
  buildMultiTogetherShareLink,
  parseAnyTogetherInvite,
  parseTogetherInvite,
} from "@shared/types/together";

const userId = ref(10001);

const mocks = vi.hoisted(() => ({
  together_multi_create: vi.fn(),
  together_multi_landing: vi.fn().mockResolvedValue({ code: 200 }),
  together_multi_ack: vi.fn(),
  together_multi_heartbeat: vi.fn(),
  together_multi_song_operate: vi.fn().mockResolvedValue({ code: 200 }),
  together_multi_exit: vi.fn().mockResolvedValue({ code: 200 }),
  together_multi_users: vi.fn().mockResolvedValue({ code: 200, data: { users: [] } }),
  together_multi_msg_history: vi.fn().mockResolvedValue({ code: 200, data: { msgs: [] } }),
  together_multi_chat_send: vi.fn().mockResolvedValue({ code: 200 }),
  follow_listen_create: vi.fn(),
  follow_listen_join: vi.fn(),
  follow_listen_heartbeat: vi.fn(),
  follow_listen_rcmd_song: vi.fn().mockResolvedValue({ code: 200 }),
  follow_listen_exit: vi.fn().mockResolvedValue({ code: 200 }),
  songsByIds: vi.fn(),
  playNow: vi.fn().mockResolvedValue(undefined),
  seek: vi.fn().mockResolvedValue(undefined),
  pause: vi.fn().mockResolvedValue(undefined),
  play: vi.fn().mockResolvedValue(undefined),
  mediaTrack: null as Track | null,
  currentPos: 0,
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    together_multi_create: mocks.together_multi_create,
    together_multi_landing: mocks.together_multi_landing,
    together_multi_ack: mocks.together_multi_ack,
    together_multi_heartbeat: mocks.together_multi_heartbeat,
    together_multi_song_operate: mocks.together_multi_song_operate,
    together_multi_exit: mocks.together_multi_exit,
    together_multi_users: mocks.together_multi_users,
    together_multi_msg_history: mocks.together_multi_msg_history,
    together_multi_chat_send: mocks.together_multi_chat_send,
    follow_listen_create: mocks.follow_listen_create,
    follow_listen_join: mocks.follow_listen_join,
    follow_listen_heartbeat: mocks.follow_listen_heartbeat,
    follow_listen_rcmd_song: mocks.follow_listen_rcmd_song,
    follow_listen_exit: mocks.follow_listen_exit,
  },
}));

vi.mock("@/apis/song/netease", () => ({
  songsByIds: mocks.songsByIds,
}));

vi.mock("@/stores/user", () => ({
  useUserStore: () => ({
    isLoggedIn: true,
    profile: { userId: userId.value, nickname: "E_Power", avatarUrl: "" },
  }),
}));

vi.mock("@/stores/together", () => ({
  useTogetherStore: () => ({ isActive: false, isBusy: false }),
}));

vi.mock("@/stores/status", () => ({
  useStatusStore: () => ({ isPlaying: true }),
}));

vi.mock("@/stores/media", () => ({
  useMediaStore: () => ({
    get track() {
      return mocks.mediaTrack;
    },
  }),
}));

vi.mock("@/stores/queue", () => ({
  queue: { value: [] as Track[] },
}));

vi.mock("@/services/playback", () => ({
  getCurrentTime: () => mocks.currentPos,
}));

vi.mock("@/core/player", () => ({
  playNow: mocks.playNow,
  seek: mocks.seek,
  pause: mocks.pause,
  play: mocks.play,
}));

vi.mock("@/composables/useToast", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { useMultiTogetherStore } from "./multiTogether";

const makeTrack = (id: string): Track => ({
  id,
  source: "netease",
  title: `Track ${id}`,
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "1", name: "Album" },
  duration: 210_000,
});

describe("multi-user & follow listen together", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    userId.value = 10001;
    mocks.mediaTrack = makeTrack("26092806");
    mocks.currentPos = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("统一链接解析区分双人、多人（multishare）与跟听（isFLT），不破坏双人严格校验", () => {
    const multiUrl = buildMultiTogetherShareLink("multi_99", "20002", "10");
    expect(parseTogetherInvite(multiUrl)).toBeNull();
    expect(parseAnyTogetherInvite(multiUrl)).toEqual({
      kind: "multi",
      roomId: "multi_99",
      inviterId: "20002",
      songId: "10",
    });

    const followUrl = buildFollowTogetherShareLink("flt_88", "20002");
    expect(parseTogetherInvite(followUrl)).toBeNull();
    expect(parseAnyTogetherInvite(followUrl)).toEqual({
      kind: "follow",
      roomId: "flt_88",
      inviterId: "20002",
      songId: undefined,
    });

    const nativeMulti =
      "orpheus://open?url1=" +
      encodeURIComponent("orpheus://nm/multiListenTogether/joinRoom?roomId=m_77&inviterId=30003");
    expect(parseAnyTogetherInvite(nativeMulti)).toMatchObject({
      kind: "multi",
      roomId: "m_77",
      inviterId: "30003",
    });
  });

  it("加入多人房后按服务端时钟自动切歌对齐进度，支持点歌台操作、本地暂停隔离与房间聊天", async () => {
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat.mockResolvedValue({
      code: 200,
      data: {
        roomPlaySongInfo: {
          playSong: {
            songId: 123456,
            bizId: 1,
            songInfo: { id: 123456, name: "夜曲", ar: [{ name: "周杰伦" }], dt: 226_000 },
          },
          nextSongs: [
            {
              songId: 654321,
              bizId: 2,
              songInfo: { id: 654321, name: "晴天", ar: [{ name: "周杰伦" }], dt: 269_000 },
            },
          ],
          playedTime: 42_000,
          songDuration: 226_000,
          heartBeatDuration: 5,
        },
      },
    });
    mocks.songsByIds.mockResolvedValue([makeTrack("123456")]);

    const ok = await store.joinMultiRoom("multi_room_1", "20002");
    expect(ok).toBe(true);
    expect(store.isActive).toBe(true);
    expect(store.mode).toBe("multi");
    expect(store.currentSong?.songId).toBe("123456");
    expect(store.nextSongs).toHaveLength(1);
    expect(mocks.playNow).toHaveBeenCalledTimes(1);
    expect(mocks.seek).toHaveBeenCalledWith(42_000);

    // 顶歌操作
    expect(await store.operateMultiSong("654321", 2, 2)).toBe(true);
    expect(mocks.together_multi_song_operate).toHaveBeenCalledWith({
      roomId: "multi_room_1",
      songId: "654321",
      bizId: 2,
      operate: 2,
    });

    // 发送房间文字消息
    expect(await store.sendChatMessage("这首前奏绝了")).toBe(true);
    expect(mocks.together_multi_chat_send).toHaveBeenCalledWith({
      roomId: "multi_room_1",
      content: "这首前奏绝了",
      type: 0,
    });
    expect(store.chatMessages.at(-1)?.content).toBe("这首前奏绝了");

    // 本地暂停不影响远端，恢复时追齐进度
    mocks.mediaTrack = makeTrack("123456");
    mocks.currentPos = 10_000;
    await store.toggleLocalFollowPause();
    expect(store.localMutedFollow).toBe(true);
    expect(mocks.pause).toHaveBeenCalledTimes(1);
    await store.toggleLocalFollowPause();
    expect(store.localMutedFollow).toBe(false);
    expect(mocks.seek).toHaveBeenLastCalledWith(42_000);

    await store.leaveRoom();
    expect(store.isActive).toBe(false);
    expect(mocks.together_multi_exit).toHaveBeenCalledWith({
      roomId: "multi_room_1",
      exitType: "NORMAL_END",
    });
  });

  it("支持创建/加入跟听房（isFLT）并向房主推歌", async () => {
    const store = useMultiTogetherStore();
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200 });
    mocks.follow_listen_heartbeat.mockResolvedValueOnce({
      code: 200,
      data: { songId: "999999", progress: 15_000, members: [{ userId: 20002, nickname: "房主" }] },
    });
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("999999")]);

    const joined = await store.joinFollowRoom("flt_room_1", "20002");
    expect(joined).toBe(true);
    expect(store.mode).toBe("follow");
    expect(store.members).toHaveLength(1);
    expect(await store.recommendSongToFollowRoom("26092806")).toBe(true);
    expect(mocks.follow_listen_rcmd_song).toHaveBeenCalledWith({
      roomId: "flt_room_1",
      songId: "26092806",
    });

    await store.leaveRoom();
    expect(mocks.follow_listen_exit).toHaveBeenCalledWith({
      roomId: "flt_room_1",
      exitType: "NORMAL_END",
    });
  });

  it("退房后旧的曲目查询延迟返回不应触发播放", async () => {
    const store = useMultiTogetherStore();
    const song = Promise.withResolvers<Track[]>();
    const started = Promise.withResolvers<void>();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat.mockResolvedValueOnce({
      code: 200,
      data: {
        playSong: { songId: 1234, songInfo: { id: 1234, name: "test" } },
        playedTime: 8000,
      },
    });
    mocks.songsByIds.mockImplementationOnce(() => {
      started.resolve();
      return song.promise;
    });

    const joining = store.joinMultiRoom("room-stale-song");
    await started.promise;
    await store.leaveRoom();
    song.resolve([makeTrack("1234")]);
    await joining;

    expect(store.state).toBe("idle");
    expect(mocks.playNow).not.toHaveBeenCalled();
  });

  it("切换账号后立即清理原房间会话并停止后续心跳", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat.mockResolvedValue({ code: 200, data: { heartBeatDuration: 3 } });

    await store.joinMultiRoom("room-acct-a");
    expect(store.isActive).toBe(true);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(1);

    userId.value = 98765;
    await nextTick();
    await vi.advanceTimersByTimeAsync(4000);

    expect(store.isActive).toBe(false);
    expect(store.roomId).toBe("");
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(1);
  });

  it("多人房与跟听房运行中收到 488 异常均自动结束房间并停止重试", async () => {
    vi.useFakeTimers();
    const { NeteaseApiError } =
      await vi.importActual<typeof import("@/apis/netease")>("@/apis/netease");

    // 多人房 488
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat
      .mockResolvedValueOnce({ code: 200, data: { heartBeatDuration: 3 } })
      .mockRejectedValueOnce(new NeteaseApiError("ended", 488, { code: 488 }));

    await store.joinMultiRoom("room-multi-488");
    await vi.advanceTimersByTimeAsync(4000);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(2);
    expect(store.isActive).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(2);

    // 跟听房 488
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200 });
    mocks.follow_listen_heartbeat
      .mockResolvedValueOnce({ code: 200, data: {} })
      .mockRejectedValueOnce(new NeteaseApiError("ended", 488, { code: 488 }));

    await store.joinFollowRoom("room-follow-488");
    expect(store.isActive).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(2);
    expect(store.isActive).toBe(false);
  });

  it("旧房间请求失败与旧离房收尾均不会清空新加入的房间", async () => {
    const store = useMultiTogetherStore();
    const hbA = Promise.withResolvers<unknown>();
    const hbAStarted = Promise.withResolvers<void>();
    const exitA = Promise.withResolvers<unknown>();

    mocks.together_multi_ack.mockResolvedValue({ code: 200 });
    mocks.together_multi_heartbeat
      .mockImplementationOnce(() => {
        hbAStarted.resolve();
        return hbA.promise;
      })
      .mockResolvedValue({ code: 200, data: { heartBeatDuration: 5 } });
    mocks.together_multi_exit.mockImplementationOnce(() => exitA.promise);

    const joinA = store.joinMultiRoom("room-a");
    await hbAStarted.promise;

    const leavingA = store.leaveRoom();
    const joinedB = await store.joinMultiRoom("room-b");
    expect(joinedB).toBe(true);
    expect(store.roomId).toBe("room-b");

    hbA.reject(new Error("timeout"));
    exitA.resolve({ code: 200 });
    await Promise.all([joinA, leavingA]);

    expect(store.roomId).toBe("room-b");
    expect(store.isActive).toBe(true);
    await store.leaveRoom();
  });

  it("点歌或切歌后，旧的定时心跳不能把播放切回上一首", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const oldBeat = Promise.withResolvers<unknown>();
    const beat = (songId: number) => ({
      code: 200,
      data: {
        playSong: { songId, songInfo: { id: songId, name: String(songId) } },
        heartBeatDuration: 3,
      },
    });
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat
      .mockResolvedValueOnce({ code: 200, data: { heartBeatDuration: 3 } })
      .mockReturnValueOnce(oldBeat.promise)
      .mockResolvedValueOnce(beat(222));
    mocks.songsByIds.mockImplementation(async ([id]: string[]) => [makeTrack(id)]);
    await store.joinMultiRoom("room-order");
    await vi.advanceTimersByTimeAsync(3100);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(2);
    await store.operateMultiSong("111", 4);
    expect(store.currentSong?.songId).toBe("222");
    oldBeat.resolve(beat(111));
    await vi.advanceTimersByTimeAsync(1);
    expect(store.currentSong?.songId).toBe("222");
    expect(mocks.playNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3100);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(4);
    await store.leaveRoom();
  });

  it("同房新心跳已切换歌曲时，之前未完成的取歌不能再播放", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const oldSong = Promise.withResolvers<Track[]>();
    const beat = (songId: number) => ({
      code: 200,
      data: {
        playSong: { songId, songInfo: { id: songId, name: String(songId) } },
        heartBeatDuration: 3,
      },
    });
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200 });
    mocks.together_multi_heartbeat
      .mockResolvedValueOnce({ code: 200, data: { heartBeatDuration: 3 } })
      .mockResolvedValueOnce(beat(111))
      .mockResolvedValueOnce(beat(222));
    mocks.songsByIds.mockReturnValueOnce(oldSong.promise).mockResolvedValueOnce([makeTrack("222")]);
    await store.joinMultiRoom("room-order-songs");
    await vi.advanceTimersByTimeAsync(3100);
    expect(mocks.songsByIds).toHaveBeenCalledTimes(1);
    await store.operateMultiSong("111", 4);
    oldSong.resolve([makeTrack("111")]);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.playNow).toHaveBeenCalledTimes(1);
    expect(mocks.playNow).toHaveBeenCalledWith(expect.objectContaining({ id: "222" }));
    await store.leaveRoom();
  });
});

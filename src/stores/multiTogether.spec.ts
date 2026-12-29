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
  together_multi_status: vi.fn().mockResolvedValue({ code: 200, data: {} }),
  together_multi_msg_history: vi.fn().mockResolvedValue({ code: 200, data: { msgs: [] } }),
  together_multi_chat_send: vi.fn().mockResolvedValue({ code: 200 }),
  together_multi_invite: vi.fn().mockResolvedValue({ code: 200 }),
  follow_listen_create: vi.fn(),
  follow_listen_join: vi.fn(),
  follow_listen_status: vi.fn(),
  follow_listen_heartbeat: vi.fn(),
  follow_listen_rcmd_song: vi.fn().mockResolvedValue({ code: 200 }),
  follow_listen_exit: vi.fn().mockResolvedValue({ code: 200 }),
  songsByIds: vi.fn(),
  playNow: vi.fn().mockResolvedValue(undefined),
  seek: vi.fn().mockResolvedValue(undefined),
  pause: vi.fn().mockResolvedValue(undefined),
  play: vi.fn().mockResolvedValue(undefined),
  mediaTrack: null as Track | null,
  queue: [] as Track[],
  currentPos: 0,
  isPlaying: true,
}));

vi.mock("@/apis/netease", () => ({
  netease: {
    together_multi_create: mocks.together_multi_create,
    together_multi_landing: mocks.together_multi_landing,
    together_multi_ack: mocks.together_multi_ack,
    together_multi_heartbeat: mocks.together_multi_heartbeat,
    together_multi_song_operate: mocks.together_multi_song_operate,
    together_multi_exit: mocks.together_multi_exit,
    together_multi_status: mocks.together_multi_status,
    together_multi_msg_history: mocks.together_multi_msg_history,
    together_multi_chat_send: mocks.together_multi_chat_send,
    together_multi_invite: mocks.together_multi_invite,
    follow_listen_create: mocks.follow_listen_create,
    follow_listen_join: mocks.follow_listen_join,
    follow_listen_status: mocks.follow_listen_status,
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
  useStatusStore: () => ({ isPlaying: mocks.isPlaying }),
}));

vi.mock("@/stores/media", () => ({
  useMediaStore: () => ({
    get track() {
      return mocks.mediaTrack;
    },
  }),
}));

vi.mock("@/stores/queue", () => ({
  queue: { value: mocks.queue },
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
    mocks.together_multi_heartbeat.mockReset();
    mocks.together_multi_ack.mockReset();
    mocks.follow_listen_join.mockReset();
    mocks.follow_listen_status
      .mockReset()
      .mockResolvedValue({ code: 200, data: { roomInfo: null } });
    mocks.follow_listen_heartbeat.mockReset();
    mocks.follow_listen_create.mockReset();
    userId.value = 10001;
    mocks.mediaTrack = makeTrack("26092806");
    mocks.queue.length = 0;
    mocks.currentPos = 0;
    mocks.isPlaying = true;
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

  it.each([{ roomId: "room_1" }, { multiRoomInfoDTO: { roomId: "room_1" } }])(
    "创建多人房读取 multiLtRoomSnapshot 内的房号 %o",
    async (snapshot) => {
      const store = useMultiTogetherStore();
      mocks.together_multi_create.mockResolvedValueOnce({
        code: 200,
        message: "",
        data: { success: true, multiLtRoomSnapshot: snapshot },
      });
      mocks.together_multi_heartbeat.mockResolvedValueOnce({ code: 200, data: {} });
      expect(await store.createMultiRoom()).toBe(true);
      expect(store.roomId).toBe("room_1");
      expect(mocks.together_multi_heartbeat).toHaveBeenCalledWith({ roomId: "room_1" });
      expect(mocks.together_multi_create).toHaveBeenCalledTimes(1);
      await store.leaveRoom();
    },
  );

  it("独立发起好友房时从起播曲目开始提交至多五首歌，使用当前毫秒进度", async () => {
    const store = useMultiTogetherStore();
    mocks.mediaTrack = makeTrack("2");
    mocks.currentPos = 1250;
    mocks.queue.push(...["1", "2", "3", "4", "5", "6", "7"].map(makeTrack));
    mocks.together_multi_create.mockResolvedValueOnce({ code: 200, data: { roomId: "room_2" } });
    mocks.together_multi_heartbeat.mockResolvedValueOnce({ code: 200, data: {} });
    expect(await store.createMultiRoom()).toBe(true);
    expect(mocks.together_multi_create).toHaveBeenCalledWith({
      type: 1,
      from: "LISTEN_TOGETHER",
      songId: "2",
      playedTime: 1250,
      nextSongIds: ["2", "3", "4", "5", "6"],
    });
    await store.leaveRoom();
  });

  it("多人房读取在线成员和聊天首屏，按 uid 去重且不展示非文字消息", async () => {
    const store = useMultiTogetherStore();
    mocks.together_multi_create.mockResolvedValueOnce({ code: 200, data: { roomId: "group" } });
    mocks.together_multi_heartbeat.mockResolvedValueOnce({ code: 200, data: {} });
    mocks.together_multi_status.mockResolvedValueOnce({
      code: 200,
      data: {
        multiLtRoomSnapshot: {
          roomId: "group",
          multiLtRoomUserAgg: {
            onlineUserInfos: [
              { uid: 10001, nickname: "Host", avatar: "http://example.org/user" },
              { uid: 10001, nickname: "Dup" },
              { uid: 10002, nickname: "Guest" },
            ],
          },
        },
      },
    });
    mocks.together_multi_msg_history.mockResolvedValueOnce({
      code: 200,
      data: {
        records: [
          {
            sendUid: 10002,
            nickname: "Guest",
            imChatRoomMsgBody: { text: "Hello" },
            sendTime: 10,
            serverExt: { msgId: 42 },
          },
          { sendUid: 10001, imChatRoomMsgBody: {}, msg: { type: "activity" } },
        ],
      },
    });
    await store.createMultiRoom();
    expect(store.members.map((x) => x.userId)).toEqual(["10001", "10002"]);
    expect(store.members[0].avatarUrl).toBe("https://example.org/user");
    expect(store.chatMessages).toHaveLength(1);
    expect(store.chatMessages[0]).toMatchObject({
      id: "42",
      userId: "10002",
      content: "Hello",
      time: 10,
    });
    await store.leaveRoom();
  });

  it("异房快照和聊天历史失败不能覆盖建房时已解析的成员", async () => {
    const store = useMultiTogetherStore();
    mocks.together_multi_create.mockResolvedValueOnce({
      code: 200,
      data: {
        multiLtRoomSnapshot: {
          roomId: "mine",
          multiLtRoomUserAgg: { onlineUserInfos: [{ uid: 1 }] },
        },
      },
    });
    mocks.together_multi_heartbeat.mockResolvedValueOnce({ code: 200, data: {} });
    mocks.together_multi_status.mockResolvedValueOnce({
      code: 200,
      data: {
        multiLtRoomSnapshot: {
          roomId: "other",
          multiLtRoomUserAgg: { onlineUserInfos: [{ uid: 2 }] },
        },
      },
    });
    mocks.together_multi_msg_history.mockRejectedValueOnce(new Error("timeout"));
    expect(await store.createMultiRoom()).toBe(true);
    expect(store.members.map((x) => x.userId)).toEqual(["1"]);
    await store.leaveRoom();
  });

  it("多人建房拒绝时保留业务错误，不接管已有房间或启动心跳", async () => {
    const store = useMultiTogetherStore();
    mocks.together_multi_create.mockResolvedValueOnce({
      code: 200,
      message: "",
      data: {
        success: false,
        failedMessage: "请先退出当前房间",
        existRoomId: "previous",
        multiLtRoomSnapshot: { roomId: "previous" },
      },
    });
    expect(await store.createMultiRoom()).toBe(false);
    expect(store.lastError).toBe("请先退出当前房间");
    expect(store.roomId).toBe("");
    expect(mocks.together_multi_heartbeat).not.toHaveBeenCalled();
    expect(mocks.together_multi_exit).not.toHaveBeenCalled();
  });

  it("跟听建房只上传 NCM 曲库队列，保留当前曲目和播放顺序", async () => {
    const store = useMultiTogetherStore();
    mocks.queue.push(
      makeTrack("71"),
      { ...makeTrack("72"), cloud: true },
      makeTrack("26092806"),
      makeTrack("bad"),
      makeTrack("73"),
    );
    mocks.follow_listen_create.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "follow_1" } },
    });
    expect(await store.createFollowRoom()).toBe(true);
    expect(mocks.follow_listen_create).toHaveBeenCalledWith({
      roomTitle: "一起听歌",
      roomType: "NORMAL",
      songId: "26092806",
      songIds: ["71", "26092806", "73"],
    });
    expect(store.roomId).toBe("follow_1");
    await store.leaveRoom();
  });

  it("跟听创建被过滤或缺少房号时必须给出非空提示", async () => {
    const store = useMultiTogetherStore();
    mocks.follow_listen_create
      .mockResolvedValueOnce({
        code: 200,
        message: "",
        data: {
          hintType: "MESSAGE_FILTER",
          bizFilterMessage: "暂时无法创建",
          roomInfo: { roomId: "old" },
        },
      })
      .mockResolvedValueOnce({ code: 200, message: "", data: { roomInfo: null } });
    expect(await store.createFollowRoom()).toBe(false);
    expect(store.lastError).toBe("暂时无法创建");
    expect(await store.createFollowRoom()).toBe(false);
    expect(store.lastError).toContain("跟听");
    expect(store.state).toBe("idle");
    expect(mocks.follow_listen_heartbeat).not.toHaveBeenCalled();
  });

  it("首次心跳超时保留已创建的房间，只重试心跳，不重复创建", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.together_multi_create.mockResolvedValueOnce({ code: 200, data: { roomId: "room_1" } });
    mocks.together_multi_heartbeat
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ code: 200, data: {} });
    expect(await store.createMultiRoom()).toBe(true);
    expect(store.isActive).toBe(true);
    expect(await store.createMultiRoom()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledTimes(2);
    expect(mocks.together_multi_create).toHaveBeenCalledTimes(1);
    await store.leaveRoom();
  });

  it("拒绝入房或返回非目标房间时，不启动任何心跳", async () => {
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({
      code: 200,
      data: { success: false, existRoomId: "old" },
    });
    mocks.follow_listen_join.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "other" } },
    });
    expect(await store.joinMultiRoom("new")).toBe(false);
    expect(store.lastError).toContain("其他房间");
    expect(await store.joinFollowRoom("new")).toBe(false);
    expect(store.state).toBe("idle");
    expect(mocks.together_multi_heartbeat).not.toHaveBeenCalled();
    expect(mocks.follow_listen_heartbeat).not.toHaveBeenCalled();
  });

  it("跟听建房的异常响应保留业务原因，切换账号后清空", async () => {
    const store = useMultiTogetherStore();
    mocks.follow_listen_create.mockRejectedValueOnce({
      status: 400,
      body: {
        code: 400,
        message: "",
        data: { errorMsg: { isFailure: true, message: "暂无权限" } },
      },
    });
    expect(await store.createFollowRoom()).toBe(false);
    expect(store.lastError).toBe("暂无权限");
    userId.value++;
    await nextTick();
    expect(store.lastError).toBe("");
  });

  it("无可用歌曲时不发送跟听创建请求", async () => {
    const store = useMultiTogetherStore();
    mocks.mediaTrack = null;
    expect(await store.createFollowRoom()).toBe(false);
    expect(mocks.follow_listen_create).not.toHaveBeenCalled();
  });

  it("加入多人房后按服务端时钟自动切歌对齐进度，支持点歌台操作、本地暂停隔离与房间聊天", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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
    await vi.advanceTimersByTimeAsync(1_000);
    await store.toggleLocalFollowPause();
    expect(store.localMutedFollow).toBe(false);
    expect(mocks.seek).toHaveBeenLastCalledWith(43_000);

    await store.leaveRoom();
    expect(store.isActive).toBe(false);
    expect(mocks.together_multi_exit).toHaveBeenCalledWith({
      roomId: "multi_room_1",
      exitType: "NORMAL_END",
    });
  });

  it("跟听房主心跳与退出沿用建房返回的参与标识，再建房不会复用旧标识", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.follow_listen_create
      .mockResolvedValueOnce({
        code: 200,
        data: { roomInfo: { roomId: "host_a" }, roomPrivilege: { relatedUniqueId: "session-a" } },
      })
      .mockResolvedValueOnce({ code: 200, data: { roomInfo: { roomId: "host_b" } } });
    mocks.follow_listen_heartbeat.mockResolvedValue({ code: 200, data: {} });
    expect(await store.createFollowRoom()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledWith({
      roomId: "host_a",
      bizUniqueId: "session-a",
      songId: "26092806",
      progress: 0,
      playing: true,
    });
    await store.leaveRoom();
    expect(mocks.follow_listen_exit).toHaveBeenCalledWith({
      roomId: "host_a",
      uniqueId: "session-a",
    });
    expect(await store.createFollowRoom()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.follow_listen_heartbeat).toHaveBeenLastCalledWith(
      expect.objectContaining({ roomId: "host_b", bizUniqueId: undefined }),
    );
    await store.leaveRoom();
  });

  it("支持加入跟听房（isFLT）并向房主推歌", async () => {
    const store = useMultiTogetherStore();
    mocks.follow_listen_join.mockResolvedValueOnce({
      code: 200,
      data: {
        roomInfo: { roomId: "flt_room_1" },
        roomPrivilege: { relatedUniqueId: 123456 },
      },
    });
    mocks.follow_listen_heartbeat.mockResolvedValueOnce({
      code: 200,
      data: { songId: "999999", progress: 15_000, members: [{ userId: 20002, nickname: "房主" }] },
    });
    mocks.songsByIds.mockResolvedValueOnce([makeTrack("999999")]);

    const joined = await store.joinFollowRoom("flt_room_1", "20002");
    expect(joined).toBe(true);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledWith({
      roomId: "flt_room_1",
      bizUniqueId: "123456",
    });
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
      uniqueId: "123456",
    });
  });

  it("房主暂停后不会被自己的过期心跳重新播放或拉回旧曲", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.follow_listen_create.mockResolvedValueOnce({ code: 200, data: { roomId: "host" } });
    mocks.follow_listen_heartbeat.mockResolvedValue({
      code: 200,
      data: { songId: "55", progress: 18_000, playing: true },
    });
    mocks.songsByIds.mockResolvedValue([makeTrack("55")]);
    mocks.isPlaying = false;
    expect(await store.createFollowRoom()).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledWith(
      expect.objectContaining({ playing: false, songId: "26092806" }),
    );
    expect(mocks.playNow).not.toHaveBeenCalled();
    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.seek).not.toHaveBeenCalled();
    await store.leaveRoom();
  });

  it("听众进入暂停中的跟听房不抢播，恢复后对齐，后续暂停和继续各执行一次", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const data = { songId: "55", progress: 18_000, playing: false };
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200, data: { roomId: "guest" } });
    mocks.follow_listen_heartbeat.mockResolvedValue({ code: 200, data });
    mocks.songsByIds.mockResolvedValue([makeTrack("55")]);
    expect(await store.joinFollowRoom("guest")).toBe(true);
    expect(store.currentSong?.songId).toBe("55");
    expect(mocks.pause).toHaveBeenCalledOnce();
    expect(mocks.playNow).not.toHaveBeenCalled();
    mocks.isPlaying = false;
    await store.toggleLocalFollowPause();
    await store.toggleLocalFollowPause();
    expect(mocks.playNow).not.toHaveBeenCalled();
    data.playing = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.playNow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "55" }));
    expect(mocks.seek).toHaveBeenCalledWith(18_000);
    mocks.mediaTrack = makeTrack("55");
    mocks.isPlaying = true;
    mocks.pause.mockClear();
    mocks.currentPos = 26_500;
    data.progress = 22_000;
    data.playing = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.seek).toHaveBeenLastCalledWith(22_000);
    mocks.isPlaying = false;
    mocks.currentPos = 22_000;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.pause).toHaveBeenCalledOnce();
    data.playing = true;
    data.progress = 23_000;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.seek).toHaveBeenLastCalledWith(23_000);
    expect(mocks.play).toHaveBeenCalledOnce();
    expect(mocks.playNow).toHaveBeenCalledOnce();
    await store.leaveRoom();
  });

  it("听众主动暂停同步时不会被房主恢复播放，手动恢复追到新歌", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const data = { songId: "55", progress: 18_000, playing: true };
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200, data: { roomId: "guest" } });
    mocks.follow_listen_heartbeat.mockResolvedValue({ code: 200, data });
    mocks.songsByIds.mockImplementation(async ([id]: string[]) => [makeTrack(id)]);
    expect(await store.joinFollowRoom("guest")).toBe(true);
    expect(mocks.songsByIds).toHaveBeenCalledOnce();
    mocks.mediaTrack = makeTrack("55");
    await store.toggleLocalFollowPause();
    mocks.isPlaying = false;
    data.playing = false;
    await vi.advanceTimersByTimeAsync(5_000);
    data.songId = "66";
    data.playing = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.playNow).toHaveBeenCalledOnce();
    expect(mocks.play).not.toHaveBeenCalled();
    expect(store.currentSong?.songId).toBe("66");
    await vi.advanceTimersByTimeAsync(2_500);
    await store.toggleLocalFollowPause();
    expect(mocks.playNow).toHaveBeenLastCalledWith(expect.objectContaining({ id: "66" }));
    expect(mocks.seek).toHaveBeenLastCalledWith(20_500);
    await store.leaveRoom();
  });

  it("暂停心跳缺少进度时不会把听众拖回开头，听众主动暂停时不受房主拖动影响", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.currentPos = 36_500;
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200, data: { roomId: "guest" } });
    mocks.follow_listen_heartbeat
      .mockResolvedValueOnce({ code: 200, data: { songId: "26092806", playing: false } })
      .mockResolvedValue({
        code: 200,
        data: { songId: "26092806", playing: false, progress: 12_000 },
      });
    expect(await store.joinFollowRoom("guest")).toBe(true);
    expect(mocks.pause).toHaveBeenCalledOnce();
    expect(mocks.seek).not.toHaveBeenCalled();
    await store.toggleLocalFollowPause();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.seek).not.toHaveBeenCalled();
    expect(mocks.play).not.toHaveBeenCalled();
    await store.leaveRoom();
  });

  it("聊天、点歌、邀请和推荐被明确拒绝时不报成功或显示假消息", async () => {
    const store = useMultiTogetherStore();
    const denied = { code: 200, data: { success: false, failedMessage: "操作受限" } };
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
    mocks.together_multi_heartbeat.mockResolvedValue({ code: 200, data: {} });
    expect(await store.joinMultiRoom("multi")).toBe(true);
    mocks.together_multi_chat_send.mockResolvedValueOnce(denied);
    mocks.together_multi_song_operate.mockResolvedValueOnce(denied);
    mocks.together_multi_invite.mockResolvedValueOnce(denied);
    expect(await store.sendChatMessage("被拒绝")).toBe(false);
    expect(store.chatMessages).toHaveLength(0);
    expect(await store.operateMultiSong("55", 1)).toBe(false);
    expect(mocks.together_multi_heartbeat).toHaveBeenCalledOnce();
    expect(await store.inviteFriends(["20002"])).toBe(false);
    expect(await store.sendChatMessage("重试")).toBe(true);
    expect(store.chatMessages).toHaveLength(1);
    await store.leaveRoom();
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200, data: { roomId: "guest" } });
    mocks.follow_listen_heartbeat.mockResolvedValueOnce({ code: 200, data: {} });
    mocks.follow_listen_rcmd_song.mockResolvedValueOnce(denied);
    expect(await store.joinFollowRoom("guest")).toBe(true);
    expect(await store.recommendSongToFollowRoom("55")).toBe(false);
    expect(store.operating).toBe(false);
    await store.leaveRoom();
  });

  it("退房后旧的曲目查询延迟返回不应触发播放", async () => {
    const store = useMultiTogetherStore();
    const song = Promise.withResolvers<Track[]>();
    const started = Promise.withResolvers<void>();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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

  it("多人房收到 488、跟听房收到 488 后确认空房均停止心跳", async () => {
    vi.useFakeTimers();
    const { NeteaseApiError } =
      await vi.importActual<typeof import("@/apis/netease")>("@/apis/netease");

    // 多人房 488
    const store = useMultiTogetherStore();
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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
    mocks.follow_listen_join.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "room-follow-488" } },
    });
    mocks.follow_listen_heartbeat
      .mockResolvedValueOnce({ code: 200, data: {} })
      .mockRejectedValueOnce(new NeteaseApiError("ended", 488, { code: 488 }));

    await store.joinFollowRoom("room-follow-488");
    expect(store.isActive).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(2);
    expect(mocks.follow_listen_status).toHaveBeenCalledTimes(1);
    expect(store.isActive).toBe(false);
  });

  it("跟听首轮 488 后仅在仍属同一房间时更新参与标识，退出也使用新标识", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const roomInfo = { roomId: "a" };
    mocks.follow_listen_join.mockResolvedValueOnce({ code: 200, data: { roomInfo } });
    mocks.follow_listen_heartbeat
      .mockRejectedValueOnce({ status: 488 })
      .mockResolvedValueOnce({ code: 200, data: {} });
    mocks.follow_listen_status.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo, roomPrivilege: { relatedUniqueId: 707 } },
    });
    expect(await store.joinFollowRoom("a")).toBe(true);
    await vi.advanceTimersByTimeAsync(5100);
    expect(mocks.follow_listen_heartbeat).toHaveBeenLastCalledWith(
      expect.objectContaining({ roomId: "a", bizUniqueId: "707" }),
    );
    await store.leaveRoom();
    expect(mocks.follow_listen_exit).toHaveBeenCalledWith({ roomId: "a", uniqueId: "707" });
    expect(mocks.follow_listen_join).toHaveBeenCalledTimes(1);
  });

  it("跟听心跳 488 且身份未变时保留退出入口，不能无限重试或重复建房", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const data = { roomInfo: { roomId: "host" }, roomPrivilege: { relatedUniqueId: "unchanged" } };
    mocks.follow_listen_create.mockResolvedValueOnce({ code: 200, data });
    mocks.follow_listen_heartbeat.mockResolvedValueOnce({ code: 488 });
    mocks.follow_listen_status.mockResolvedValueOnce({ code: 200, data });
    expect(await store.createFollowRoom()).toBe(true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(store.isActive).toBe(true);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(1);
    expect(await store.createMultiRoom()).toBe(false);
    await store.leaveRoom();
    expect(mocks.follow_listen_exit).toHaveBeenCalledWith({
      roomId: "host",
      uniqueId: "unchanged",
    });
  });

  it("跟听心跳和状态探测临时断网不会触发退房，恢复后可继续心跳", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.follow_listen_create.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "net" } },
    });
    mocks.follow_listen_heartbeat
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce({ code: 488 })
      .mockResolvedValueOnce({ code: 200, data: {} });
    mocks.follow_listen_status.mockRejectedValueOnce(new Error("offline"));
    await store.createFollowRoom();
    await vi.advanceTimersByTimeAsync(15200);
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(3);
    expect(store.roomId).toBe("net");
    expect(mocks.follow_listen_exit).not.toHaveBeenCalled();
    await store.leaveRoom();
  });

  it("跟听状态指向另一间房时只结束旧会话，不能接管或退出新房", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    mocks.follow_listen_join.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "old" } },
    });
    mocks.follow_listen_heartbeat.mockResolvedValueOnce({ code: 488 });
    mocks.follow_listen_status.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "new" } },
    });
    expect(await store.joinFollowRoom("old")).toBe(false);
    await vi.advanceTimersByTimeAsync(15000);
    expect(store.state).toBe("idle");
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(1);
    expect(mocks.follow_listen_exit).not.toHaveBeenCalled();
  });

  it("换号后忽略延迟返回的跟听状态，不能重启心跳或复用原标识", async () => {
    vi.useFakeTimers();
    const store = useMultiTogetherStore();
    const late = Promise.withResolvers<unknown>();
    mocks.follow_listen_create.mockResolvedValueOnce({
      code: 200,
      data: { roomInfo: { roomId: "a" } },
    });
    mocks.follow_listen_heartbeat.mockRejectedValueOnce({ code: 488 });
    mocks.follow_listen_status.mockReturnValueOnce(late.promise);
    await store.createFollowRoom();
    await vi.advanceTimersByTimeAsync(5100);
    expect(mocks.follow_listen_status).toHaveBeenCalledTimes(1);
    userId.value++;
    await nextTick();
    late.resolve({
      code: 200,
      data: { roomInfo: { roomId: "a" }, roomPrivilege: { relatedUniqueId: "late" } },
    });
    await vi.advanceTimersByTimeAsync(20000);
    expect(store.roomId).toBe("");
    expect(mocks.follow_listen_heartbeat).toHaveBeenCalledTimes(1);
    expect(mocks.follow_listen_exit).not.toHaveBeenCalled();
  });

  it("旧房间请求失败与旧离房收尾均不会清空新加入的房间", async () => {
    const store = useMultiTogetherStore();
    const hbA = Promise.withResolvers<unknown>();
    const hbAStarted = Promise.withResolvers<void>();
    const exitA = Promise.withResolvers<unknown>();

    mocks.together_multi_ack.mockResolvedValue({ code: 200, data: { success: true } });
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
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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
    mocks.together_multi_ack.mockResolvedValueOnce({ code: 200, data: { success: true } });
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

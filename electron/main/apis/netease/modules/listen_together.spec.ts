import { describe, expect, it, vi } from "vitest";
import { API_DOMAIN, OS_MAP } from "../core/config";
import { reviveFollowId } from "../core/response";
import type { RequestFn } from "../core/types";
import { follow_listen_create, follow_listen_exit, follow_listen_heartbeat } from "./follow_listen";
import { together_multi_msg_history } from "./listen_together_multi";
import {
  TOGETHER_MODULE_NAMES,
  togetherModules,
  together_device_notice,
  together_end,
  together_end_check,
  together_heartbeat,
  together_invitation_accept,
  together_list_report,
  together_play_report,
  together_playlist_get,
  together_privilege_get,
  together_reconnect_info,
  together_room_check,
  together_room_create,
  together_status,
  together_sync_notice,
} from "./listen_together";
import { buildTogetherShareLink, parseTogetherInvite } from "@shared/types/together";

const makeRequestMock = () =>
  vi.fn<RequestFn>().mockResolvedValue({ status: 200, body: { code: 200 }, cookie: [] });

describe("NCM 多人及跟听房间请求", () => {
  it("聊天首屏发送 direction 和分页 JSON", async () => {
    const request = makeRequestMock();
    await together_multi_msg_history({ roomId: "test", limit: 30 }, request);
    expect(request).toHaveBeenCalledWith(
      "/api/listen/together/multi/match/msg/history",
      {
        roomId: "test",
        direction: 0,
        page: '{"size":30}',
      },
      expect.anything(),
    );
  });
  it("保留原始长整型参与标识，仅转换跟听字段", () => {
    const result = JSON.parse(
      '{"code":200,"data":{"roomPrivilege":{"relatedUniqueId":9007199254740993}}}',
      reviveFollowId,
    );
    expect(result.data.roomPrivilege.relatedUniqueId).toBe("9007199254740993");
    expect(result.code).toBe(200);
    expect(reviveFollowId("relatedUniqueId", "0001")).toBe("0001");
    expect(reviveFollowId("relatedUniqueId", Number.MAX_SAFE_INTEGER + 1)).toBeUndefined();
  });
  it("心跳与退出使用同一参与标识，心跳 JSON 保留零进度和暂停状态", async () => {
    const request = makeRequestMock();
    await follow_listen_heartbeat(
      { roomId: "room", bizUniqueId: "session", songId: "52", progress: 0, playing: false },
      request,
    );
    expect(request).toHaveBeenCalledWith(
      "/api/follow/listen/room/heartbeat",
      {
        roomId: "room",
        bizUniqueId: "session",
        checkJson: JSON.stringify({ songId: "52", progress: "0", playing: false }),
      },
      expect.anything(),
    );
    await follow_listen_exit({ roomId: "room", uniqueId: "session" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/follow/listen/room/exit",
      {
        roomId: "room",
        uniqueId: "session",
        listenSongNums: 0,
      },
      expect.objectContaining({ retry: false }),
    );
  });

  it("使用初始播放列表 JSON 和数字歌曲 ID，不自动重试创建请求", async () => {
    const request = makeRequestMock();
    await follow_listen_create({ songId: "22", songIds: ["11", "bad", "22"] }, request);
    expect(request).toHaveBeenCalledWith(
      "/api/follow/listen/create/room",
      {
        roomTitle: "一起听歌",
        roomType: "NORMAL",
        initPlaylist: JSON.stringify({
          mode: "ORDER_LOOP",
          playingSongId: 22,
          originSongIds: [11, 22],
          playSongIds: [11, 22],
          playlistId: 0,
        }),
      },
      expect.objectContaining({ retry: false }),
    );
  });

  it("超长列表中保留起播曲目及前后曲目，当前歌曲不在队列中时补入", async () => {
    const request = makeRequestMock();
    const songIds = Array.from({ length: 2100 }, (_, i) => String(i + 1));
    await follow_listen_create({ songId: "1501", songIds }, request);
    await follow_listen_create({ songId: "3000", songIds }, request);
    const lists = request.mock.calls.map(([, data]) => JSON.parse(String(data?.initPlaylist)));
    expect(lists[0].playSongIds).toHaveLength(1000);
    expect(lists[0].playSongIds[500]).toBe(1501);
    expect(lists[1].playSongIds[0]).toBe(3000);
    expect(lists[1].originSongIds).toEqual(lists[1].playSongIds);
    await expect(follow_listen_create({ songId: "0" }, request)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("listen_together NCM eapi modules", () => {
  it("导出全部 15 个一起听接口模块", () => {
    expect(TOGETHER_MODULE_NAMES).toHaveLength(15);
    for (const name of TOGETHER_MODULE_NAMES) {
      expect(typeof togetherModules[name]).toBe("function");
    }
  });

  it("统一使用 Android EAPI 选项与 interface.music.163.com 域名", async () => {
    const request = makeRequestMock();
    await together_room_create({ cookie: { MUSIC_U: "u-token" } }, request);

    expect(request).toHaveBeenCalledWith(
      "/api/listen/together/room/create",
      { inviteUid: "", refer: "songplay_more" },
      expect.objectContaining({
        crypto: "eapi",
        domain: API_DOMAIN,
        retry: false,
        cookie: expect.objectContaining({
          MUSIC_U: "u-token",
          ...OS_MAP.android,
        }),
      }),
    );
  });

  it("验证房间端点路径、载荷序列化与写入 retry: false 策略", async () => {
    const request = makeRequestMock();

    await together_room_check({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/room/check",
      { roomId: "room-1" },
      expect.not.objectContaining({ retry: false }),
    );

    await together_invitation_accept({ roomId: "room-1", inviterId: "42" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/play/invitation/accept",
      { roomId: "room-1", inviterId: "42", refer: "inbox_invite" },
      expect.objectContaining({ retry: false }),
    );

    await together_status({}, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/status/get",
      {},
      expect.objectContaining({ domain: API_DOMAIN, crypto: "eapi" }),
    );

    await together_end_check({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/end/check",
      { roomId: "room-1" },
      expect.not.objectContaining({ retry: false }),
    );

    await together_end({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/end/v2",
      {
        roomId: "room-1",
        shareInfo: "null",
        needRecord: "false",
        scene: "",
        exitType: "NORMAL_END",
        exitReason: "null",
      },
      expect.objectContaining({ retry: false }),
    );

    await together_privilege_get({ otherUserId: "42", songIds: ["20", "30"] }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/privilege/get",
      { otherUserId: "42", songIds: '["20","30"]' },
      expect.objectContaining({ retry: false, signal: expect.any(AbortSignal) }),
    );

    await together_heartbeat(
      {
        roomId: "room-1",
        songId: "123",
        playStatus: "PLAY",
        progress: 4500,
        playlistVersion: [{ userId: 42, version: 1 }],
      },
      request,
    );
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/heartbeat",
      {
        roomId: "room-1",
        songId: "123",
        playStatus: "PLAY",
        progress: "4500",
        playlistVersion: '[{"userId":42,"version":1}]',
      },
      expect.objectContaining({ domain: API_DOMAIN }),
    );

    await together_play_report(
      {
        roomId: "room-1",
        commandInfo: { commandType: "GOTO", targetSongId: "99", progress: 0 },
      },
      request,
    );
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/play/command/report",
      {
        roomId: "room-1",
        commandInfo: '{"commandType":"GOTO","targetSongId":"99","progress":0}',
      },
      expect.objectContaining({ retry: false }),
    );

    await together_playlist_get({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/sync/playlist/get",
      { roomId: "room-1" },
      expect.not.objectContaining({ retry: false }),
    );

    await together_playlist_get(
      { roomId: "room-1", playlistParam: { displayList: ["1", "2"] } },
      request,
    );
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/sync/playlist/get",
      { roomId: "room-1", playlistParam: '{"displayList":["1","2"]}' },
      expect.not.objectContaining({ retry: false }),
    );

    await together_list_report(
      { roomId: "room-1", playlistParam: { commandType: "REPLACE" }, clientSeq: 3 },
      request,
    );
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/sync/list/command/report",
      {
        roomId: "room-1",
        playlistParam: '{"commandType":"REPLACE"}',
        clientSeq: "3",
      },
      expect.objectContaining({ retry: false }),
    );

    await together_reconnect_info({}, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/restore/reconnect/info",
      {},
      expect.not.objectContaining({ retry: false }),
    );

    await together_device_notice({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/device/reconnect/notice",
      { roomId: "room-1" },
      expect.objectContaining({ retry: false }),
    );

    await together_sync_notice({ roomId: "room-1" }, request);
    expect(request).toHaveBeenLastCalledWith(
      "/api/listen/together/sync/notice",
      { roomId: "room-1" },
      expect.objectContaining({ retry: false }),
    );
  });

  it("解析官方双人分享文案并拒绝多人/跟听链接", () => {
    const text =
      "来和我一起听歌吧～ https://st.music.163.com/listen-together/share/index.html?roomId=abc_123&inviterId=456789&songId=111。 (@网易云音乐)";
    expect(parseTogetherInvite(text)).toEqual({ roomId: "abc_123", inviterId: "456789" });

    expect(
      parseTogetherInvite(
        "https://st.music.163.com/listen-together/multishare/index.html?roomId=abc_123&inviterUid=456789&isFLT=false",
      ),
    ).toBeNull();

    expect(
      parseTogetherInvite(
        "https://st.music.163.com/listen-together/share/index.html?roomId=abc_123&inviterId=456789&isFLT=true",
      ),
    ).toBeNull();

    expect(buildTogetherShareLink("abc_123", "456789", "999")).toBe(
      "https://st.music.163.com/listen-together/share/index.html?roomId=abc_123&inviterId=456789&songId=999",
    );
  });
});

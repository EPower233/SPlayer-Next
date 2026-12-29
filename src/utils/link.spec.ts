import { describe, expect, it } from "vitest";
import { parseMusicLink, parseUserLink } from "./link";

describe("NCM 用户主页快捷入口", () => {
  it.each([
    "UID 123",
    "uid:123",
    "UID：123",
    "https://music.163.com/#/user/home?id=123&userid=55",
    "music.163.com/user/home?id=123",
    "朋友分享的主页 https://y.music.163.com/m/user/home?userid=66&id=123",
  ])("从 %s 取得主页所属用户", (link) => {
    expect(parseUserLink(link)).toBe("123");
    expect(parseMusicLink(link)).toBeNull();
  });

  it.each([
    "123",
    "uid:0",
    "uid:123 abc",
    "https://music.163.com/song?id=123&userid=77",
    "https://music.163.com/user/home?userid=77",
    "https://notmusic.163.com/user/home?id=123",
  ])("不将 %s 误认成主页", (link) => {
    expect(parseUserLink(link)).toBeNull();
  });
});

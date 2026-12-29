import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  isPackaged: true,
  exePath: "",
  defaultUserData: "",
  currentUserData: "",
  sessionData: "",
}));

vi.mock("electron", () => ({
  app: {
    get isPackaged() {
      return state.isPackaged;
    },
    getPath: (name: string) => {
      if (name === "exe") return state.exePath;
      if (name === "userData") return state.currentUserData;
      return state.defaultUserData;
    },
    setPath: (name: string, value: string) => {
      if (name === "userData") state.currentUserData = value;
      if (name === "sessionData") state.sessionData = value;
    },
  },
}));

describe("便携模式路径解析", () => {
  let tempRoot: string;
  const originalPlatform = process.platform;

  beforeEach(() => {
    vi.resetModules();
    delete process.env.SPLAYER_NCM_PORTABLE;
    tempRoot = mkdtempSync(path.join(tmpdir(), "splayer-portable-"));
    state.isPackaged = true;
    state.exePath = path.join(tempRoot, "SPlayer NCM.exe");
    state.defaultUserData = path.join(tempRoot, "AppData");
    state.currentUserData = state.defaultUserData;
    state.sessionData = state.defaultUserData;
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    delete process.env.SPLAYER_NCM_PORTABLE;
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it("无哨兵时不启用便携模式也不在 exe 同级创建 UserData", async () => {
    const mod = await import("./paths");
    expect(mod.isPortableMode).toBe(false);
    expect(process.env.SPLAYER_NCM_PORTABLE).toBeUndefined();
    expect(state.currentUserData).toBe(state.defaultUserData);
    expect(existsSync(path.join(tempRoot, "UserData-NCM"))).toBe(false);
  });

  it("安装版忽略同目录下的原版便携数据", async () => {
    mkdirSync(path.join(tempRoot, "UserData"));
    const mod = await import("./paths");
    expect(mod.isPortableMode).toBe(false);
    expect(state.currentUserData).toBe(state.defaultUserData);
    expect(state.sessionData).toBe(state.defaultUserData);
  });

  it("存在 .portable 时使用自己的配置和浏览器存储目录", async () => {
    writeFileSync(path.join(tempRoot, ".portable"), "");
    mkdirSync(path.join(tempRoot, "UserData"));
    const mod = await import("./paths");
    const expected = path.join(tempRoot, "UserData-NCM");
    expect(mod.isPortableMode).toBe(true);
    expect(process.env.SPLAYER_NCM_PORTABLE).toBe("1");
    expect(state.sessionData).toBe(expected);
    expect(state.currentUserData).toBe(expected);
    expect(mod.dataRoot).toBe(path.join(expected, "app-data"));
    expect(existsSync(expected)).toBe(true);
  });

  it("存在 UserData-NCM 目录时自动启用便携模式", async () => {
    const expected = path.join(tempRoot, "UserData-NCM");
    mkdirSync(expected);
    const mod = await import("./paths");
    expect(mod.isPortableMode).toBe(true);
    expect(process.env.SPLAYER_NCM_PORTABLE).toBe("1");
    expect(state.currentUserData).toBe(expected);
  });

  it("未打包环境即使有哨兵也不启用便携模式", async () => {
    state.isPackaged = false;
    writeFileSync(path.join(tempRoot, ".portable"), "");
    const mod = await import("./paths");
    expect(mod.isPortableMode).toBe(false);
    expect(state.currentUserData).toBe(state.defaultUserData);
  });
});

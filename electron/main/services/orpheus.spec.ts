import { beforeEach, describe, expect, it, vi } from "vitest";
import { initOrpheusRegistration, setOrpheusProtocolRegistered } from "./orpheus";

const mocks = vi.hoisted(() => ({
  enabled: false,
  isDefault: vi.fn(),
  register: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("electron", () => ({
  app: {
    isDefaultProtocolClient: mocks.isDefault,
    setAsDefaultProtocolClient: mocks.register,
    removeAsDefaultProtocolClient: mocks.remove,
  },
}));
vi.mock("@main/store", () => ({ store: { get: () => mocks.enabled } }));
vi.mock("@main/window", () => ({ getMainWindow: () => null }));
vi.mock("@main/utils/logger", () => ({ coreLog: { info: vi.fn() } }));

describe("与其他客户端并存时的 orpheus 链接", () => {
  beforeEach(() => {
    mocks.enabled = false;
    mocks.isDefault.mockReturnValue(false);
  });

  it("默认启动和关闭开关都不影响其他播放器", () => {
    initOrpheusRegistration();
    setOrpheusProtocolRegistered(false);
    expect(mocks.register).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("主动开启后可注册，只能注销自己仍在处理的链接", () => {
    mocks.enabled = true;
    initOrpheusRegistration();
    expect(mocks.register).toHaveBeenCalledExactlyOnceWith("orpheus");
    mocks.isDefault.mockReturnValueOnce(true);
    setOrpheusProtocolRegistered(false);
    setOrpheusProtocolRegistered(false);
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith("orpheus");
  });
});

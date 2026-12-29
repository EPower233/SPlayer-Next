// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_ID, PRODUCT_NAME, PROJECT_URL, RELEASE_REPO } from "@shared/constants/product";
import { SUPPORTED_AUDIO_EXTENSIONS } from "@shared/utils/audioFile";
import { defaultSystemConfig } from "@shared/defaults/settings";
import config from "../../electron-builder.config";
import pkg from "../../package.json" with { type: "json" };

describe("SPlayer NCM 独立安装", () => {
  it("系统标识、数据目录名、应用显示名和安装程序一致", () => {
    expect(pkg.name).toBe("splayer-ncm");
    expect(pkg.productName).toBe("SPlayer NCM");
    expect(PRODUCT_NAME).toBe(pkg.productName);
    expect(pkg.desktopName).toBe(APP_ID);
    expect(APP_ID).not.toBe("top.imsyy.splayer-next");
    expect(config.appId).toBe(APP_ID);
    expect(config.productName).toBe(PRODUCT_NAME);
    expect(config.win?.executableName).toBe(PRODUCT_NAME);
    expect(config.mac?.executableName).toBe(PRODUCT_NAME);
    expect(config.linux?.executableName).toBe(pkg.name);
    expect(config.nsis?.shortcutName).toBe(PRODUCT_NAME);
    expect(config.nsis?.uninstallDisplayName).toBe(PRODUCT_NAME);
    // 不指定上游的卸载标识，打包器按新版 appId 生成 GUID
    expect(config.nsis?.guid).toBeUndefined();
  });

  it("打包发布源与客户端更新源一致", () => {
    expect(pkg.repository.url).toBe(PROJECT_URL);
    expect(config.publish).toMatchObject({ provider: "github", ...RELEASE_REPO });
    for (const target of [
      config.win,
      config.nsis,
      config.mac,
      config.dmg,
      config.linux,
      config.appImage,
    ]) {
      const artifact = target?.artifactName?.replace("${name}", pkg.name);
      expect(artifact).toMatch(/^splayer-ncm-/i);
    }
  });

  it("保留打开音频的能力，安装时不接管已有默认播放器", () => {
    expect(defaultSystemConfig.system.registerOrpheusProtocol).toBe(false);
    expect(config.fileAssociations).toBeUndefined();
    expect(config.win?.fileAssociations).toBeUndefined();
    const script = readFileSync("build/installer/open-with.nsh", "utf8");
    const types = Array.from(
      script.matchAll(/!insertmacro \$\{ACTION\} (\w+)/g),
      (m) => "." + m[1],
    );
    expect(new Set(types)).toEqual(SUPPORTED_AUDIO_EXTENSIONS);
    expect(config.mac?.fileAssociations).toHaveLength(types.length);
    expect(config.linux?.fileAssociations).toHaveLength(types.length);
  });
});

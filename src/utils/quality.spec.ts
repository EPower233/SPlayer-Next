import { describe, expect, it } from "vitest";
import {
  QUALITY_LABELS,
  getQualityLabel,
  getQualityLevel,
  isNeteaseExtendedQuality,
  toBaseQualityLevel,
} from "./quality";

describe("quality utils", () => {
  it("识别 NCM 高阶扩展音质并平滑映射到通用五档", () => {
    for (const level of ["jyeffect", "sky", "jymaster", "vivid"] as const) {
      expect(isNeteaseExtendedQuality(level)).toBe(true);
      expect(toBaseQualityLevel(level)).toBe("hi-res");
      expect(QUALITY_LABELS[level]).toBeTruthy();
    }
    expect(isNeteaseExtendedQuality("hi-res")).toBe(false);
    expect(toBaseQualityLevel("lossless")).toBe("lossless");
    expect(toBaseQualityLevel("hq")).toBe("hq");
  });

  it("根据音频解码参数判定基础音质档位", () => {
    expect(
      getQualityLevel({
        codec: "flac",
        sampleRate: 192000,
        bitsPerSample: 24,
        bitRate: 5000000,
        channels: 2,
      }),
    ).toBe("hi-res");
    expect(
      getQualityLevel({
        codec: "flac",
        sampleRate: 44100,
        bitsPerSample: 16,
        bitRate: 900000,
        channels: 2,
      }),
    ).toBe("lossless");
    expect(
      getQualityLabel({
        codec: "mp3",
        sampleRate: 44100,
        bitsPerSample: 16,
        bitRate: 320000,
        channels: 2,
      }),
    ).toBe("HQ");
  });
});

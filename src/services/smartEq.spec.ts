import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  neteaseCall: vi.fn(),
  setEqualizerBands: vi.fn().mockResolvedValue(undefined),
  setPreampGain: vi.fn().mockResolvedValue(undefined),
  setEqualizerEnabled: vi.fn().mockResolvedValue(undefined),
  equalizer: {
    enabled: true,
    smartEnabled: true,
    preset: "flat" as const,
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
}));

vi.mock("@/apis/netease", () => ({
  neteaseCall: mocks.neteaseCall,
}));

vi.mock("@/stores/settings", () => ({
  useSettingsStore: () => ({
    system: {
      player: {
        equalizer: mocks.equalizer,
      },
    },
  }),
}));

vi.mock("localforage", () => ({
  default: {
    createInstance: () => ({
      getItem: vi.fn().mockResolvedValue(null),
      setItem: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import {
  EQ_PRESETS,
  applyEffectiveEqualizer,
  clearTrackEqualizerOverride,
  extractGenreTagsFromSongWiki,
  matchEqPreset,
  resetSmartEqForTest,
  resolvePresetFromGenreText,
  resolvePresetFromSoundKey,
  saveTrackEqualizerOverride,
  smartEqState,
} from "./smartEq";

const makeTrack = (overrides: Partial<Track> = {}): Track => ({
  id: "123456",
  source: "netease",
  title: "Test Track",
  artists: [{ id: "1", name: "Artist" }],
  album: { id: "2", name: "Album" },
  duration: 210_000,
  ...overrides,
});

describe("smartEq", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSmartEqForTest();
    mocks.equalizer.enabled = true;
    mocks.equalizer.smartEnabled = true;
    mocks.equalizer.preset = "flat";
    mocks.equalizer.bands = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    mocks.equalizer.preamp = 0;
    Object.defineProperty(globalThis, "window", {
      value: {
        api: {
          player: {
            setEqualizerBands: mocks.setEqualizerBands,
            setPreampGain: mocks.setPreampGain,
            setEqualizerEnabled: mocks.setEqualizerEnabled,
          },
        },
      },
      configurable: true,
    });
  });

  it("内置 24 套官方曲线均为 10 段且在合法 dB 范围内", () => {
    expect(Object.keys(EQ_PRESETS).length).toBeGreaterThanOrEqual(24);
    for (const [preset, bands] of Object.entries(EQ_PRESETS)) {
      expect(bands, preset).toHaveLength(10);
      for (const gain of bands) {
        expect(gain).toBeGreaterThanOrEqual(-15);
        expect(gain).toBeLessThanOrEqual(15);
      }
      expect(matchEqPreset(bands)).toBe(preset);
    }
  });

  it("能正确识别 soundKey、曲风文本和音乐百科风格标签", () => {
    expect(resolvePresetFromSoundKey("acg")).toBe("acg");
    expect(resolvePresetFromSoundKey("heavy-metal")).toBe("heavy_metal");
    expect(resolvePresetFromSoundKey("0")).toBeNull();
    expect(resolvePresetFromGenreText("华语流行")).toBe("pop");
    expect(resolvePresetFromGenreText("古风戏腔")).toBe("chinese");
    expect(resolvePresetFromGenreText("Post-Rock")).toBe("rock");
    expect(
      extractGenreTagsFromSongWiki({
        data: {
          blocks: [
            {
              creatives: [
                {
                  uiElement: {
                    mainTitle: { title: "曲风" },
                    textLinks: [{ text: "流行" }, { text: "ACG" }],
                  },
                  resources: [{ uiElement: { mainTitle: { title: "摇滚" } } }],
                },
              ],
            },
          ],
        },
      }),
    ).toEqual(["流行", "ACG", "摇滚"]);
  });

  it("智能模式优先匹配 NCM soundKey，未识别时回退音乐百科曲风", async () => {
    mocks.neteaseCall.mockImplementation(async (name: string) => {
      if (name === "smart_sound_get") return { code: 200, data: { soundKey: "0" } };
      if (name === "song_wiki_info") {
        return {
          code: 200,
          data: {
            blocks: [
              {
                creatives: [
                  {
                    uiElement: {
                      mainTitle: { title: "曲风" },
                      textLinks: [{ text: "重金属" }],
                    },
                  },
                ],
              },
            ],
          },
        };
      }
      return { code: 200 };
    });

    await applyEffectiveEqualizer(makeTrack({ id: "9988" }));

    expect(smartEqState.mode).toBe("smart");
    expect(smartEqState.preset).toBe("heavy_metal");
    expect(smartEqState.source).toBe("wiki-genre");
    expect(mocks.setEqualizerBands).toHaveBeenCalledWith([...EQ_PRESETS.heavy_metal]);
    expect(mocks.setEqualizerEnabled).toHaveBeenCalledWith(true);
  });

  it("单曲专属 EQ 记忆优先级高于智能匹配，清除后自动恢复智能 EQ", async () => {
    mocks.neteaseCall.mockResolvedValue({ code: 200, data: { soundKey: "jazz" } });
    const track = makeTrack({ id: "777" });

    await applyEffectiveEqualizer(track);
    expect(smartEqState.mode).toBe("smart");
    expect(smartEqState.preset).toBe("jazz");

    const customBands = [3, 2, 1, 0, 0, 0, 1, 2, 3, 4];
    await saveTrackEqualizerOverride(track, "custom", customBands, 2);
    expect(smartEqState.mode).toBe("track-override");
    expect(smartEqState.hasTrackOverride).toBe(true);
    expect(smartEqState.bands).toEqual(customBands);
    expect(mocks.setPreampGain).toHaveBeenLastCalledWith(2);

    await clearTrackEqualizerOverride(track);
    expect(smartEqState.hasTrackOverride).toBe(false);
    expect(smartEqState.mode).toBe("smart");
    expect(smartEqState.preset).toBe("jazz");
  });

  it("本地曲目可通过 genre 字段自动匹配智能 EQ", async () => {
    const localTrack = makeTrack({
      id: "local-1",
      source: "local",
      genre: "Classical Piano",
    });

    await applyEffectiveEqualizer(localTrack);

    expect(mocks.neteaseCall).not.toHaveBeenCalled();
    expect(smartEqState.mode).toBe("smart");
    expect(smartEqState.preset).toBe("classical");
    expect(smartEqState.source).toBe("track-genre");
  });
});

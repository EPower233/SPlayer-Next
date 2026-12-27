/**
 * 智能动态均衡器服务
 *
 * 基于 NCM 官方 22 套 10 段 EQ 曲线（31/62/125/250/500/1k/2k/4k/8k/16k Hz），
 * 按当前播放曲目自动匹配风格 EQ，并支持单曲独立 EQ 记忆
 */

import localforage from "localforage";
import type { Track } from "@shared/types/player";
import type { EqualizerPreset } from "@shared/types/settings";
import { neteaseCall } from "@/apis/netease";
import { useSettingsStore } from "@/stores/settings";

/** 不含 custom 的全部内置预设 */
export type BuiltinEqualizerPreset = Exclude<EqualizerPreset, "custom">;

/** 官方 22 套 10 段 EQ 曲线（含默认平直与兼容人声预设） */
export const EQ_PRESETS: Record<BuiltinEqualizerPreset, readonly number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  pop: [-1.5, -1, 0, 1.79, 4, 3.79, 1.79, 0.5, -1, 1],
  rock: [4.5, 3.09, 3.4, 1.2, 0, -1, 0, 1.5, 2.79, 4.5],
  classical: [4.5, 4, 3, 2.29, -1, -1.2, 0, 1.79, 3, 4.5],
  electronic: [5, 6.09, 5.2, 0, -1.6, 1.5, 0, 1, 4.57, 3.77],
  acg: [4, 6.19, 3.5, -0.5, -0.8, 2, 5.19, 1, 1.5, 4],
  ballad: [0, 3, 0, -0.8, 1.5, 4.8, 5.8, 3.2, 0.5, 2],
  chinese: [4, 2, 2, -0.5, -1, 3.5, 4.5, 1, 1, 3],
  hiphop: [5.6, 5.09, 4, 0.5, -2, 1.2, 3.79, 0.5, 3.5, 4],
  jazz: [3.2, 3, 1.5, 2.4, -1.5, -1, 0, 1.6, 2, 4.5],
  blues: [2, 6, 4.5, 0, -2.2, -1.5, 2, 2.5, 1.79, 3],
  country: [0, 2.2, 3, 0.6, 0, 2.29, 3.09, 1, -0.19, -0.3],
  dance: [4, 5.8, 7, 0, 1.5, 3, 4.59, 4, 3.2, 0],
  downtempo: [2, 0, 0.6, 0, -0.8, 0, 0, 0, -1, 1],
  heavy_metal: [-2.5, 5.29, 4.49, -2, -2.09, -1.6, 2.09, 3, 1.11, 4],
  live: [5.59, 5, 6, 0, -1, 0, 3.09, 4.5, 6, 5],
  soft: [0.5, 0.3, 0, 0, 0, 0, -0.5, -2.08, -2.79, 0],
  vocal: [-2, -1, -1, 1, 3, 3, 2, 1, 0, -1],
  mid: [-2, -3, -3.5, 0, 1.29, 4.5, 3.2, 2, -1.5, -2],
  bass: [6, 4.5, 6.2, 2.09, 0, 0, 0, 0, 0, 0],
  strong_bass: [6, 5.5, 8.3, 2.07, 0, 0, 0, 0, 0, 0],
  soft_bass: [3.5, 2.2, 1, 0.6, 0, 0, 0, -2, -2.5, -2],
  soft_treble: [-3, -1.88, 0, 0, 0, 0, -0.5, -1.28, 3.2, 2],
  bass_treble: [6, 5, 6.2, 1.5, 0, 0, 1, 3.2, 4, 0],
};

/** 均衡器预设展示顺序 */
export const EQ_PRESET_ORDER: readonly EqualizerPreset[] = [
  "flat",
  "pop",
  "rock",
  "acg",
  "ballad",
  "chinese",
  "electronic",
  "hiphop",
  "jazz",
  "blues",
  "classical",
  "country",
  "dance",
  "downtempo",
  "heavy_metal",
  "live",
  "soft",
  "vocal",
  "mid",
  "bass",
  "strong_bass",
  "soft_bass",
  "soft_treble",
  "bass_treble",
  "custom",
];

/** 单曲 EQ 覆盖配置 */
export interface TrackEqOverride {
  preset: EqualizerPreset;
  bands: number[];
  preamp: number;
  updatedAt: number;
}

/** 智能 EQ 匹配来源 */
export type SmartEqSource =
  "track-override" | "ncm-smart" | "wiki-genre" | "track-genre" | "manual" | null;

/** 当前运行时生效的均衡器状态 */
export interface SmartEqRuntimeState {
  trackKey: string | null;
  mode: "manual" | "smart" | "track-override";
  preset: EqualizerPreset;
  bands: number[];
  preamp: number;
  source: SmartEqSource;
  matchedTag: string;
  hasTrackOverride: boolean;
  loading: boolean;
}

interface SmartSoundCacheEntry {
  soundKey: string;
  preset: BuiltinEqualizerPreset | null;
  matchedTag: string;
  source: "ncm-smart" | "wiki-genre" | null;
  cachedAt: number;
}

/** NCM 智能音效缓存有效期（3 天，与 Android SmartAEUtils 一致） */
const SMART_CACHE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
/** 缓存最大条数（与 Android SmartAEUtils 一致） */
const SMART_CACHE_MAX_ENTRIES = 1000;

const db = localforage.createInstance({ name: "splayer", storeName: "smartEq" });
const CACHE_KEY = "smartSoundCache";
const OVERRIDES_KEY = "trackEqOverrides";

/** 预设曲线匹配误差阈值 */
const MATCH_EPSILON = 0.05;

/**
 * 匹配最接近的内置预设
 * @param bands - 10 频段增益数组
 * @returns 命中的预设标识，未命中时返回 custom
 */
export const matchEqPreset = (bands: readonly number[]): EqualizerPreset => {
  for (const [name, preset] of Object.entries(EQ_PRESETS)) {
    if (
      preset.length === bands.length &&
      preset.every((v, i) => Math.abs(v - (bands[i] ?? 0)) < MATCH_EPSILON)
    ) {
      return name as EqualizerPreset;
    }
  }
  return "custom";
};

/** 风格关键词 → 官方 EQ 预设映射规则（越具体越靠前） */
const GENRE_RULES: ReadonlyArray<{ preset: BuiltinEqualizerPreset; patterns: readonly RegExp[] }> =
  [
    {
      preset: "heavy_metal",
      patterns: [/heavy\s*metal|metalcore|death\s*metal|thrash|重金属|金属乐|金属/i],
    },
    {
      preset: "acg",
      patterns: [/\bacg\b|anime|vocaloid|二次元|动漫|番剧|日系动|游戏原声|game\s*ost/i],
    },
    {
      preset: "chinese",
      patterns: [/古风|国风|中国风|戏腔|民乐|guofeng|chinese\s*traditional/i],
    },
    {
      preset: "hiphop",
      patterns: [/hip[\s-]*hop|rap|trap|drill|boom\s*bap|说唱|嘻哈/i],
    },
    {
      preset: "electronic",
      patterns: [/electronic|edm|synthwave|future\s*bass|dubstep|trance|techno|house|电音|电子/i],
    },
    {
      preset: "dance",
      patterns: [/\bdance\b|disco|eurodance|club|舞曲|蹦迪/i],
    },
    {
      preset: "downtempo",
      patterns: [/downtempo|lo[\s-]*fi|chillhop|trip[\s-]*hop|ambient|弛放|氛围|蒸汽波/i],
    },
    {
      preset: "live",
      patterns: [/\blive\b|concert|unplugged|现场|演唱会/i],
    },
    {
      preset: "rock",
      patterns: [/rock|punk|grunge|post-rock|indie\s*rock|britpop|摇滚|朋克|后摇|英伦/i],
    },
    {
      preset: "jazz",
      patterns: [/jazz|bossa\s*nova|swing|fusion|爵士/i],
    },
    {
      preset: "blues",
      patterns: [/blues|r&b|rnb|soul|布鲁斯|蓝调|节奏布鲁斯|灵魂乐/i],
    },
    {
      preset: "classical",
      patterns: [/classical|orchestra|symphony|piano|violin|cello|古典|交响|钢琴|弦乐|室内乐/i],
    },
    {
      preset: "country",
      patterns: [/country|bluegrass|americana|乡村/i],
    },
    {
      preset: "ballad",
      patterns: [/ballad|folk|acoustic|singer-songwriter|民谣|抒情|原声吉他/i],
    },
    {
      preset: "soft",
      patterns: [/soft|easy\s*listening|new\s*age|light\s*music|纯音乐|轻音乐|助眠|治愈|舒缓/i],
    },
    {
      preset: "pop",
      patterns: [/\bpop\b|c-pop|j-pop|k-pop|mandopop|cantopop|流行|华语流行|欧美流行/i],
    },
  ];

/**
 * 将 NCM 智能音效 soundKey 映射到官方 EQ 预设
 * @param soundKey - `usertool/smart/sound/get` 返回的 soundKey
 * @returns 匹配的预设，无法识别时返回 null
 */
export const resolvePresetFromSoundKey = (soundKey: string): BuiltinEqualizerPreset | null => {
  const normalized = soundKey
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!normalized || normalized === "0" || normalized === "default" || normalized === "none") {
    return null;
  }
  if (normalized in EQ_PRESETS && normalized !== "flat") {
    return normalized as BuiltinEqualizerPreset;
  }
  return resolvePresetFromGenreText(normalized);
};

/**
 * 将曲风 / 标签文本映射到官方 EQ 预设
 * @param text - 曲风标签文本（支持中英文）
 * @returns 匹配的预设，未命中时返回 null
 */
export const resolvePresetFromGenreText = (text: string): BuiltinEqualizerPreset | null => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  for (const rule of GENRE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(trimmed))) {
      return rule.preset;
    }
  }
  return null;
};

/**
 * 从 `song_wiki_info` 响应中提取曲风标签文本列表
 * @param body - `song_wiki_info` 返回的响应体
 * @returns 提取出的曲风 / 风格标签数组
 */
export const extractGenreTagsFromSongWiki = (body: unknown): string[] => {
  const tags: string[] = [];
  const seen = new Set<string>();
  const pushTag = (value: unknown): void => {
    if (typeof value !== "string") return;
    const text = value.trim();
    if (!text || text.length > 40 || seen.has(text)) return;
    seen.add(text);
    tags.push(text);
  };

  const blocks = (body as { data?: { blocks?: unknown[] } })?.data?.blocks;
  if (!Array.isArray(blocks)) return tags;

  for (const block of blocks) {
    if (!block || typeof block !== "object") continue;
    const b = block as {
      code?: string;
      creatives?: Array<{
        creativeType?: string;
        uiElement?: { mainTitle?: { title?: string }; textLinks?: Array<{ text?: string }> };
        resources?: Array<{
          uiElement?: { mainTitle?: { title?: string }; subTitle?: { title?: string } };
        }>;
      }>;
    };
    const creatives = Array.isArray(b.creatives) ? b.creatives : [];
    for (const creative of creatives) {
      const title = creative.uiElement?.mainTitle?.title ?? "";
      const creativeType = creative.creativeType ?? "";
      const isStyleCreative =
        /style|genre|曲风|流派|风格/i.test(title) || /style|genre/i.test(creativeType);
      if (!isStyleCreative) continue;
      if (Array.isArray(creative.uiElement?.textLinks)) {
        for (const link of creative.uiElement.textLinks) pushTag(link?.text);
      }
      if (Array.isArray(creative.resources)) {
        for (const res of creative.resources) {
          pushTag(res.uiElement?.mainTitle?.title);
        }
      }
    }
  }
  return tags;
};

/** 生成单曲唯一键 */
export const getTrackEqKey = (track: Track): string => `${track.source}:${track.id}`;

/** 响应式运行时状态（供 EqualizerDialog 等 UI 实时读取） */
export const smartEqState = reactive<SmartEqRuntimeState>({
  trackKey: null,
  mode: "manual",
  preset: "flat",
  bands: [...EQ_PRESETS.flat],
  preamp: 0,
  source: null,
  matchedTag: "",
  hasTrackOverride: false,
  loading: false,
});

const smartCache = new Map<string, SmartSoundCacheEntry>();
const trackOverrides = new Map<string, TrackEqOverride>();
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let applyToken = 0;

const persistSmartCache = (): void => {
  // 维持 LRU 上限（最多 1000 条）
  while (smartCache.size > SMART_CACHE_MAX_ENTRIES) {
    const oldestKey = smartCache.keys().next().value;
    if (oldestKey === undefined) break;
    smartCache.delete(oldestKey);
  }
  db.setItem(CACHE_KEY, Array.from(smartCache.entries())).catch(console.error);
};

const persistTrackOverrides = (): void => {
  db.setItem(OVERRIDES_KEY, Array.from(trackOverrides.entries())).catch(console.error);
};

/** 从持久化存储加载单曲 EQ 记忆与智能音效缓存 */
export const hydrateSmartEq = async (): Promise<void> => {
  if (hydrated) return;
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const [cachedEntries, overrideEntries] = await Promise.all([
        db.getItem<Array<[string, SmartSoundCacheEntry]>>(CACHE_KEY),
        db.getItem<Array<[string, TrackEqOverride]>>(OVERRIDES_KEY),
      ]);
      const now = Date.now();
      if (Array.isArray(cachedEntries)) {
        for (const [key, entry] of cachedEntries) {
          if (entry && now - entry.cachedAt <= SMART_CACHE_TTL_MS) {
            smartCache.set(key, entry);
          }
        }
      }
      if (Array.isArray(overrideEntries)) {
        for (const [key, entry] of overrideEntries) {
          if (entry && Array.isArray(entry.bands) && entry.bands.length === 10) {
            trackOverrides.set(key, entry);
          }
        }
      }
    } catch (err) {
      console.warn("[smartEq] 恢复持久化缓存失败:", err);
    } finally {
      hydrated = true;
      hydratePromise = null;
    }
  })();
  return hydratePromise;
};

/** 仅用于 NCM 单曲的云端智能音效与曲风解析 */
const resolveNeteaseSmartPreset = async (
  songId: string,
): Promise<{
  preset: BuiltinEqualizerPreset | null;
  matchedTag: string;
  source: "ncm-smart" | "wiki-genre" | null;
}> => {
  const now = Date.now();
  const cached = smartCache.get(songId);
  if (cached && now - cached.cachedAt <= SMART_CACHE_TTL_MS) {
    return {
      preset: cached.preset,
      matchedTag: cached.matchedTag,
      source: cached.source,
    };
  }

  let soundKey = "0";
  let preset: BuiltinEqualizerPreset | null = null;
  let matchedTag = "";
  let source: "ncm-smart" | "wiki-genre" | null = null;

  try {
    const res = await neteaseCall<{ code?: number; data?: { soundKey?: unknown } }>(
      "smart_sound_get",
      { songId },
      { notifyAuthFailure: false },
    );
    if (res?.code === 200 && typeof res.data?.soundKey === "string") {
      soundKey = res.data.soundKey.trim() || "0";
      const fromKey = resolvePresetFromSoundKey(soundKey);
      if (fromKey) {
        preset = fromKey;
        matchedTag = soundKey;
        source = "ncm-smart";
      }
    }
  } catch {
    // 忽略单个智能音效查询失败，继续回退音乐百科
  }

  if (!preset) {
    try {
      const wiki = await neteaseCall(
        "song_wiki_info",
        { id: songId },
        { notifyAuthFailure: false },
      );
      const tags = extractGenreTagsFromSongWiki(wiki);
      for (const tag of tags) {
        const matched = resolvePresetFromGenreText(tag);
        if (matched) {
          preset = matched;
          matchedTag = tag;
          source = "wiki-genre";
          break;
        }
      }
    } catch {
      // 百科获取失败时保持默认回退
    }
  }

  smartCache.set(songId, { soundKey, preset, matchedTag, source, cachedAt: now });
  persistSmartCache();
  return { preset, matchedTag, source };
};

const pushToEngine = async (enabled: boolean, bands: readonly number[], preamp: number) => {
  await window.api.player.setEqualizerBands([...bands]);
  await window.api.player.setPreampGain(preamp);
  await window.api.player.setEqualizerEnabled(enabled);
};

/**
 * 按当前设置与当前曲目计算并应用实际生效的 EQ
 * 优先级：单曲自定义记忆 > 智能动态匹配 > 全局手动预设
 * @param track - 当前播放歌曲
 */
export const applyEffectiveEqualizer = async (track: Track | null): Promise<void> => {
  const token = ++applyToken;
  await hydrateSmartEq();
  if (token !== applyToken) return;

  const eq = useSettingsStore().system.player.equalizer;
  const trackKey = track ? getTrackEqKey(track) : null;
  const override = trackKey ? trackOverrides.get(trackKey) : undefined;

  smartEqState.trackKey = trackKey;
  smartEqState.hasTrackOverride = Boolean(override);

  if (!eq.enabled) {
    smartEqState.mode = "manual";
    smartEqState.preset = eq.preset;
    smartEqState.bands = [...eq.bands];
    smartEqState.preamp = eq.preamp;
    smartEqState.source = "manual";
    smartEqState.matchedTag = "";
    smartEqState.loading = false;
    await pushToEngine(false, eq.bands, eq.preamp);
    return;
  }

  // 1. 单曲独立 EQ 记忆最高优先级
  if (override) {
    smartEqState.mode = "track-override";
    smartEqState.preset = override.preset;
    smartEqState.bands = [...override.bands];
    smartEqState.preamp = override.preamp;
    smartEqState.source = "track-override";
    smartEqState.matchedTag = "";
    smartEqState.loading = false;
    await pushToEngine(true, override.bands, override.preamp);
    return;
  }

  // 2. 智能动态 EQ
  if (eq.smartEnabled && track) {
    smartEqState.loading = true;
    let resolvedPreset: BuiltinEqualizerPreset | null = null;
    let matchedTag = "";
    let source: SmartEqSource = null;

    if (track.source === "netease" && /^\d+$/.test(track.id)) {
      const ncm = await resolveNeteaseSmartPreset(track.id);
      if (token !== applyToken) return;
      resolvedPreset = ncm.preset;
      matchedTag = ncm.matchedTag;
      source = ncm.source;
    }

    if (!resolvedPreset && track.genre) {
      const fromLocal = resolvePresetFromGenreText(track.genre);
      if (fromLocal) {
        resolvedPreset = fromLocal;
        matchedTag = track.genre;
        source = "track-genre";
      }
    }

    smartEqState.loading = false;
    if (resolvedPreset) {
      const bands = [...EQ_PRESETS[resolvedPreset]];
      smartEqState.mode = "smart";
      smartEqState.preset = resolvedPreset;
      smartEqState.bands = bands;
      smartEqState.preamp = eq.preamp;
      smartEqState.source = source;
      smartEqState.matchedTag = matchedTag;
      await pushToEngine(true, bands, eq.preamp);
      return;
    }
  }

  // 3. 回退到全局手动预设
  smartEqState.mode = "manual";
  smartEqState.preset = eq.preset;
  smartEqState.bands = [...eq.bands];
  smartEqState.preamp = eq.preamp;
  smartEqState.source = "manual";
  smartEqState.matchedTag = "";
  smartEqState.loading = false;
  await pushToEngine(true, eq.bands, eq.preamp);
};

/**
 * 保存指定歌曲的独立 EQ 记忆并立即生效
 * @param track - 目标歌曲
 * @param preset - 预设名称
 * @param bands - 10 段增益
 * @param preamp - 前级增益
 */
export const saveTrackEqualizerOverride = async (
  track: Track,
  preset: EqualizerPreset,
  bands: readonly number[],
  preamp: number,
): Promise<void> => {
  await hydrateSmartEq();
  const key = getTrackEqKey(track);
  trackOverrides.set(key, {
    preset,
    bands: [...bands],
    preamp,
    updatedAt: Date.now(),
  });
  persistTrackOverrides();
  await applyEffectiveEqualizer(track);
};

/**
 * 清除指定歌曲的独立 EQ 记忆，并恢复智能或全局 EQ
 * @param track - 目标歌曲
 */
export const clearTrackEqualizerOverride = async (track: Track): Promise<void> => {
  await hydrateSmartEq();
  const key = getTrackEqKey(track);
  trackOverrides.delete(key);
  persistTrackOverrides();
  await applyEffectiveEqualizer(track);
};

/** 判断歌曲是否存在单曲独立 EQ 记忆 */
export const hasTrackEqualizerOverride = (track: Track | null): boolean =>
  Boolean(track && trackOverrides.has(getTrackEqKey(track)));

/** 测试辅助：清空内存状态与缓存 */
export const resetSmartEqForTest = (): void => {
  applyToken++;
  smartCache.clear();
  trackOverrides.clear();
  hydrated = true;
  hydratePromise = null;
  smartEqState.trackKey = null;
  smartEqState.mode = "manual";
  smartEqState.preset = "flat";
  smartEqState.bands = [...EQ_PRESETS.flat];
  smartEqState.preamp = 0;
  smartEqState.source = null;
  smartEqState.matchedTag = "";
  smartEqState.hasTrackOverride = false;
  smartEqState.loading = false;
};

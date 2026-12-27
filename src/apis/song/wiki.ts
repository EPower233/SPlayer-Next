/**
 * NCM 单曲音乐百科与相似推荐解析服务
 */

import type { Track } from "@shared/types/player";
import type { NeteaseSong } from "@shared/types/platform/netease";
import type { CoverItem } from "@/types/artist";
import { netease as neteaseApi } from "@/apis/netease";
import { songsToTracks, withPicSize } from "@/utils/format/netease";

/** 音乐百科回忆坐标条目 */
export interface SongWikiMemoryItem {
  title: string;
  subtitle: string;
}

/** 音乐百科基础信息词条 */
export interface SongWikiFactItem {
  label: string;
  value: string;
}

/** 解析后的单曲音乐百科摘要 */
export interface SongWikiSummary {
  genres: string[];
  languages: string[];
  bpm: string | null;
  releaseInfo: string | null;
  awards: string[];
  memories: SongWikiMemoryItem[];
  extraFacts: SongWikiFactItem[];
}

/** 单曲百科与相似推荐汇总 */
export interface SongWikiBundle {
  wiki: SongWikiSummary;
  similarSongs: Track[];
  similarPlaylists: CoverItem[];
}

interface RawWikiBlock {
  code?: string;
  uiElement?: {
    mainTitle?: { title?: string };
  };
  creatives?: Array<{
    creativeType?: string;
    uiElement?: {
      mainTitle?: { title?: string };
      subTitle?: { title?: string };
      textLinks?: Array<{ text?: string }>;
    };
    resources?: Array<{
      uiElement?: {
        mainTitle?: { title?: string };
        subTitle?: { title?: string };
        labelTexts?: string[];
      };
    }>;
  }>;
}

const pushUnique = (list: string[], value: unknown): void => {
  if (typeof value !== "string") return;
  const text = value.trim();
  if (!text || list.includes(text)) return;
  list.push(text);
};

/**
 * 解析 NCM `song_wiki_info` 接口响应为结构化音乐百科
 * @param body - `song_wiki_info` 原始响应
 */
export const parseSongWikiInfo = (body: unknown): SongWikiSummary => {
  const summary: SongWikiSummary = {
    genres: [],
    languages: [],
    bpm: null,
    releaseInfo: null,
    awards: [],
    memories: [],
    extraFacts: [],
  };

  const blocks = (body as { data?: { blocks?: RawWikiBlock[] } })?.data?.blocks;
  if (!Array.isArray(blocks)) return summary;

  for (const block of blocks) {
    if (!block || typeof block !== "object") continue;
    const blockCode = String(block.code ?? "");
    const creatives = Array.isArray(block.creatives) ? block.creatives : [];

    for (const creative of creatives) {
      const title = String(creative.uiElement?.mainTitle?.title ?? "").trim();
      const subtitle = String(creative.uiElement?.subTitle?.title ?? "").trim();
      const creativeType = String(creative.creativeType ?? "");
      const linkTexts = (creative.uiElement?.textLinks ?? [])
        .map((link) => String(link?.text ?? "").trim())
        .filter(Boolean);
      const resourceTitles = (creative.resources ?? [])
        .map((res) => String(res.uiElement?.mainTitle?.title ?? "").trim())
        .filter(Boolean);
      const combinedValues = [...linkTexts, ...resourceTitles];
      if (subtitle && combinedValues.length === 0) combinedValues.push(subtitle);

      if (/memory|回忆/i.test(blockCode) || /memory|回忆|初次|累计/i.test(creativeType + title)) {
        for (const res of creative.resources ?? []) {
          const mTitle = String(res.uiElement?.mainTitle?.title ?? "").trim();
          const mSub = String(res.uiElement?.subTitle?.title ?? "").trim();
          if (mTitle) summary.memories.push({ title: mTitle, subtitle: mSub });
        }
        if (title && subtitle && (creative.resources?.length ?? 0) === 0) {
          summary.memories.push({ title, subtitle });
        }
        continue;
      }

      if (/曲风|流派|风格|style|genre/i.test(title) || /style|genre/i.test(creativeType)) {
        for (const v of combinedValues) pushUnique(summary.genres, v);
        continue;
      }
      if (/语种|语言|language/i.test(title) || /language/i.test(creativeType)) {
        for (const v of combinedValues) pushUnique(summary.languages, v);
        continue;
      }
      if (/\bbpm\b|节拍|速度/i.test(title) || /\bbpm\b/i.test(creativeType)) {
        if (!summary.bpm && combinedValues[0]) summary.bpm = combinedValues[0];
        continue;
      }
      if (/发行|年代|时间|release/i.test(title)) {
        if (!summary.releaseInfo && combinedValues[0]) summary.releaseInfo = combinedValues[0];
        continue;
      }
      if (/荣誉|奖项|成就|榜单|award|honor/i.test(title + blockCode)) {
        for (const v of combinedValues) pushUnique(summary.awards, v);
        continue;
      }
      if (title && combinedValues.length > 0) {
        const value = combinedValues.join(" / ");
        if (!summary.extraFacts.some((f) => f.label === title && f.value === value)) {
          summary.extraFacts.push({ label: title, value });
        }
      }
    }
  }

  return summary;
};

interface RawSimiPlaylist {
  id: number | string;
  name: string;
  coverImgUrl?: string;
  picUrl?: string;
  creator?: { nickname?: string };
  trackCount?: number;
}

/**
 * 并行拉取指定 NCM 单曲的音乐百科、相似单曲与相似歌单
 * 单个接口失败时优雅降级，保留其余可用区块
 * @param songId - NCM 歌曲 ID
 */
export const fetchSongWikiBundle = async (songId: string): Promise<SongWikiBundle> => {
  const [wikiRes, simiSongsRes, simiPlaylistsRes] = await Promise.allSettled([
    neteaseApi.song_wiki_info({ id: songId }),
    neteaseApi.song_simi_songs<{ songs?: NeteaseSong[] }>({ id: songId, limit: 20 }),
    neteaseApi.song_simi_playlist<{ playlists?: RawSimiPlaylist[] }>({ id: songId, limit: 12 }),
  ]);

  const wiki =
    wikiRes.status === "fulfilled" ? parseSongWikiInfo(wikiRes.value) : parseSongWikiInfo(null);

  let similarSongs: Track[] =
    simiSongsRes.status === "fulfilled" ? songsToTracks(simiSongsRes.value?.songs) : [];

  // 若旧版 simiSong 返回为空，回退到内置的 song_simi_get 推荐位接口
  if (similarSongs.length === 0) {
    try {
      const alt = await neteaseApi.song_simi_get<{
        data?: { resources?: Array<{ resourceExtInfo?: { song?: NeteaseSong } }> };
      }>({ id: songId });
      const rawSongs = (alt?.data?.resources ?? [])
        .map((r) => r.resourceExtInfo?.song)
        .filter((s): s is NeteaseSong => Boolean(s));
      if (rawSongs.length > 0) similarSongs = songsToTracks(rawSongs);
    } catch {
      // 忽略兜底异常
    }
  }

  const similarPlaylists: CoverItem[] =
    simiPlaylistsRes.status === "fulfilled"
      ? (simiPlaylistsRes.value?.playlists ?? []).map((p) => ({
          id: String(p.id),
          title: p.name,
          cover: withPicSize(p.coverImgUrl ?? p.picUrl),
          subtitle: p.creator?.nickname ?? "",
          trackCount: p.trackCount ?? 0,
        }))
      : [];

  return { wiki, similarSongs, similarPlaylists };
};

/**
 * NCM 发现音乐接口（官方排行榜 + 精品歌单）
 */

import type { CoverItem } from "@/types/artist";
import { netease as neteaseApi } from "@/apis/netease";
import { withPicSize } from "@/utils/format/netease";

/** 排行榜前三曲目摘要 */
export interface TopListPreviewTrack {
  first: string;
  second: string;
}

/** 排行榜卡片数据 */
export interface TopListItem {
  id: string;
  name: string;
  cover: string;
  updateFrequency: string;
  description: string;
  playCount: number;
  previewTracks: TopListPreviewTrack[];
  /** 是否为官方特色榜（带前三曲目摘要） */
  isOfficial: boolean;
}

/** 精品歌单分类标签 */
export interface HighQualityTag {
  id: number;
  name: string;
}

/** 精品歌单分页结果 */
export interface HighQualityPage {
  items: CoverItem[];
  lasttime: number;
  hasMore: boolean;
}

interface RawTopList {
  id: number | string;
  name: string;
  coverImgUrl?: string;
  updateFrequency?: string;
  description?: string;
  playCount?: number;
  ToplistType?: string;
  tracks?: Array<{ first?: string; second?: string }>;
}

interface RawHighQualityPlaylist {
  id: number | string;
  name: string;
  coverImgUrl?: string;
  copywriter?: string;
  creator?: { nickname?: string };
  trackCount?: number;
  updateTime?: number;
}

/** 获取全部官方榜与精选全球榜 */
export const fetchTopLists = async (): Promise<TopListItem[]> => {
  const body = await neteaseApi.toplist_detail<{ list?: RawTopList[] }>();
  return (body?.list ?? []).map((item) => {
    const previewTracks = (item.tracks ?? [])
      .filter((tr) => tr?.first)
      .slice(0, 3)
      .map((tr) => ({ first: String(tr.first ?? ""), second: String(tr.second ?? "") }));
    return {
      id: String(item.id),
      name: item.name,
      cover: withPicSize(item.coverImgUrl) ?? "",
      updateFrequency: item.updateFrequency ?? "",
      description: item.description ?? "",
      playCount: item.playCount ?? 0,
      previewTracks,
      isOfficial: Boolean(item.ToplistType) || previewTracks.length > 0,
    };
  });
};

/** 获取精品歌单标签列表 */
export const fetchHighQualityTags = async (): Promise<HighQualityTag[]> => {
  const body = await neteaseApi.playlist_highquality_tags<{
    tags?: Array<{ id?: number; name?: string }>;
  }>();
  const seen = new Set<string>(["全部"]);
  const tags: HighQualityTag[] = [{ id: 0, name: "全部" }];
  for (const tag of body?.tags ?? []) {
    const name = String(tag?.name ?? "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    tags.push({ id: Number(tag?.id ?? tags.length), name });
  }
  return tags;
};

/**
 * 分页获取指定分类的精品歌单
 * @param cat - 分类名（默认 "全部"）
 * @param lasttime - 游标时间戳，首页传 0
 * @param limit - 每页条数
 */
export const fetchHighQualityPlaylists = async (
  cat = "全部",
  lasttime = 0,
  limit = 30,
): Promise<HighQualityPage> => {
  const body = await neteaseApi.playlist_highquality_list<{
    playlists?: RawHighQualityPlaylist[];
    lasttime?: number;
    more?: boolean;
  }>({ cat, lasttime, limit });

  const playlists = body?.playlists ?? [];
  const items: CoverItem[] = playlists.map((pl) => ({
    id: String(pl.id),
    title: pl.name,
    cover: withPicSize(pl.coverImgUrl),
    subtitle: pl.copywriter || pl.creator?.nickname || "",
    trackCount: pl.trackCount ?? 0,
  }));

  const nextCursor =
    typeof body?.lasttime === "number"
      ? body.lasttime
      : (playlists[playlists.length - 1]?.updateTime ?? 0);

  return {
    items,
    lasttime: nextCursor,
    hasMore: Boolean(body?.more) && playlists.length > 0,
  };
};

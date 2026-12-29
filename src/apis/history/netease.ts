/**
 * NCM 云端最近播放记录与听歌排行接口
 */

import type { Track } from "@shared/types/player";
import type { NeteaseSong } from "@shared/types/platform/netease";
import type { CoverItem } from "@/types/artist";
import { netease as neteaseApi } from "@/apis/netease";
import { ensureOk, songsToTracks, withPicSize } from "@/utils/format/netease";

/** 云端听歌排行单条 */
export interface CloudRankingItem {
  playCount: number;
  score: number;
  track: Track;
}

interface RawRecentItem<T> {
  resourceId?: string;
  playTime?: number;
  data?: T;
}

interface RawRecentAlbum {
  id: number | string;
  name: string;
  picUrl?: string;
  artists?: Array<{ name?: string }>;
  size?: number;
}

interface RawRecentPlaylist {
  id: number | string;
  name: string;
  coverImgUrl?: string;
  creator?: { nickname?: string };
  trackCount?: number;
}

/** 获取云端最近播放单曲列表 */
export const fetchCloudRecentSongs = async (limit = 100): Promise<Track[]> => {
  const body = await neteaseApi.record_recent_song<{
    data?: { list?: Array<RawRecentItem<NeteaseSong>> };
  }>({ limit });
  const rawSongs = (body?.data?.list ?? [])
    .map((item) => item?.data)
    .filter((song): song is NeteaseSong => Boolean(song?.id));
  return songsToTracks(rawSongs);
};

/** 获取云端最近播放专辑列表 */
export const fetchCloudRecentAlbums = async (limit = 50): Promise<CoverItem[]> => {
  const body = await neteaseApi.record_recent_album<{
    data?: { list?: Array<RawRecentItem<RawRecentAlbum>> };
  }>({ limit });
  return (body?.data?.list ?? [])
    .map((item) => item?.data)
    .filter((album): album is RawRecentAlbum => Boolean(album?.id))
    .map((album) => ({
      id: String(album.id),
      title: album.name,
      cover: withPicSize(album.picUrl),
      subtitle: (album.artists ?? [])
        .map((a) => a.name)
        .filter(Boolean)
        .join(" / "),
      trackCount: album.size ?? 0,
    }));
};

/** 获取云端最近播放歌单列表 */
export const fetchCloudRecentPlaylists = async (limit = 50): Promise<CoverItem[]> => {
  const body = await neteaseApi.record_recent_playlist<{
    data?: { list?: Array<RawRecentItem<RawRecentPlaylist>> };
  }>({ limit });
  return (body?.data?.list ?? [])
    .map((item) => item?.data)
    .filter((pl): pl is RawRecentPlaylist => Boolean(pl?.id))
    .map((pl) => ({
      id: String(pl.id),
      title: pl.name,
      cover: withPicSize(pl.coverImgUrl),
      subtitle: pl.creator?.nickname ?? "",
      trackCount: pl.trackCount ?? 0,
    }));
};

/** 清空指定类型的云端最近播放记录 */
export const clearCloudRecentRecords = async (
  resourceType: "SONG" | "ALBUM" | "PLAYLIST" = "SONG",
): Promise<void> => {
  await neteaseApi.record_recent_clear({ resourceType });
};

/**
 * 获取 NCM 云端听歌排行
 * @param uid - 用户 ID
 * @param type - 1 为最近一周，0 为所有时间
 */
export const fetchCloudPlayRanking = async (
  uid: number | string,
  type: 0 | 1,
): Promise<CloudRankingItem[]> => {
  const body = await neteaseApi.user_record<{
    code?: number;
    weekData?: Array<{ playCount?: number; score?: number; song?: NeteaseSong }>;
    allData?: Array<{ playCount?: number; score?: number; song?: NeteaseSong }>;
  }>({ uid, type, limit: 100 });
  if (body?.code != null) ensureOk(body);
  const rawList = (type === 1 ? body?.weekData : body?.allData) ?? [];
  const songs = rawList
    .map((row) => row?.song)
    .filter((song): song is NeteaseSong => Boolean(song?.id));
  const tracks = songsToTracks(songs);
  const byId = new Map(tracks.map((track) => [track.id, track]));

  const out: CloudRankingItem[] = [];
  for (const row of rawList) {
    if (!row?.song?.id) continue;
    const track = byId.get(String(row.song.id));
    if (!track) continue;
    out.push({
      playCount: Number(row.playCount ?? 0),
      score: Math.max(0, Math.min(100, Number(row.score ?? 0))),
      track,
    });
  }
  return out;
};

import type { Track } from "@shared/types/player";
import type { CoverItem } from "@/types/artist";
import type { NeteaseSong } from "@shared/types/platform/netease";
import { netease as neteaseApi } from "@/apis/netease";
import { songsToTracks, withPicSize } from "@/utils/format/netease";
import type { SearchResult } from "./index";

interface NeteaseAlbum {
  id: number;
  name: string;
  picUrl: string;
  artists: { id: number; name: string }[];
  size: number;
}
interface NeteaseArtist {
  id: number;
  name: string;
  picUrl?: string;
  img1v1Url?: string;
  albumSize?: number;
}
interface NeteasePlaylist {
  id: number;
  name: string;
  coverImgUrl: string;
  creator?: { nickname: string };
  trackCount: number;
}

interface NeteaseLyricSong extends NeteaseSong {
  lyrics?: string[];
}

/** 歌词搜索单条结果 */
export interface LyricSearchItem {
  track: Track;
  /** 命中的歌词片段（已去除原始 HTML 高亮标签） */
  matchedLyrics: string[];
}

interface CloudSearchBody {
  result?: {
    songs?: NeteaseLyricSong[];
    albums?: NeteaseAlbum[];
    artists?: NeteaseArtist[];
    playlists?: NeteasePlaylist[];
    songCount?: number;
    albumCount?: number;
    artistCount?: number;
    playlistCount?: number;
  };
}

/** cloudsearch type 编码 */
const TYPE = { songs: 1, albums: 10, artists: 100, playlists: 1000, lyrics: 1006 } as const;

const call = (
  type: keyof typeof TYPE,
  keyword: string,
  offset: number,
  limit: number,
): Promise<CloudSearchBody> =>
  neteaseApi.cloudsearch({
    keywords: keyword,
    type: TYPE[type],
    offset,
    limit,
  });

const albumToCover = (album: NeteaseAlbum): CoverItem => ({
  id: String(album.id),
  title: album.name,
  cover: withPicSize(album.picUrl),
  subtitle: (album.artists ?? []).map((artist) => artist.name).join(" / "),
  trackCount: album.size ?? 0,
});

const artistToCover = (artist: NeteaseArtist): CoverItem => ({
  id: String(artist.id),
  title: artist.name,
  cover: withPicSize(artist.img1v1Url ?? artist.picUrl),
  subtitle: "",
  trackCount: artist.albumSize ?? 0,
});

const playlistToCover = (playlist: NeteasePlaylist): CoverItem => ({
  id: String(playlist.id),
  title: playlist.name,
  cover: withPicSize(playlist.coverImgUrl),
  subtitle: playlist.creator?.nickname ?? "",
  trackCount: playlist.trackCount ?? 0,
});

export const songs = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<Track>> => {
  const body = await call("songs", keyword, offset, limit);
  const items = songsToTracks(body?.result?.songs);
  const total = body?.result?.songCount ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
};

export const albums = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<CoverItem>> => {
  const body = await call("albums", keyword, offset, limit);
  const items = (body?.result?.albums ?? []).map(albumToCover);
  const total = body?.result?.albumCount ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
};

export const artists = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<CoverItem>> => {
  const body = await call("artists", keyword, offset, limit);
  const items = (body?.result?.artists ?? []).map(artistToCover);
  const total = body?.result?.artistCount ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
};

export const playlists = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<CoverItem>> => {
  const body = await call("playlists", keyword, offset, limit);
  const items = (body?.result?.playlists ?? []).map(playlistToCover);
  const total = body?.result?.playlistCount ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
};

/** 清理接口返回的歌词片段中的 HTML 标签与多余空白 */
export const cleanLyricSnippets = (rawLyrics?: string[]): string[] => {
  if (!Array.isArray(rawLyrics)) return [];
  const lines: string[] = [];
  for (const chunk of rawLyrics) {
    if (typeof chunk !== "string") continue;
    const stripped = chunk.replace(/<\/?b>/gi, "").replace(/<[^>]+>/g, "");
    for (const line of stripped.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed && !lines.includes(trimmed)) {
        lines.push(trimmed);
      }
      if (lines.length >= 4) return lines;
    }
  }
  return lines;
};

/** 歌词搜歌（NCM cloudsearch type=1006） */
export const lyrics = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<LyricSearchItem>> => {
  const body = await call("lyrics", keyword, offset, limit);
  const rawSongs = body?.result?.songs ?? [];
  const tracks = songsToTracks(rawSongs);
  const items: LyricSearchItem[] = tracks.map((track, idx) => ({
    track,
    matchedLyrics: cleanLyricSnippets(rawSongs[idx]?.lyrics),
  }));
  const total = body?.result?.songCount ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
};

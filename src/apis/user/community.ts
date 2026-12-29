import { netease } from "@/apis/netease";
import { ensureOk, withPicSize } from "@/utils/format/netease";
import { validUserId } from "@/utils/link";
import type { SearchResult } from "@/apis/search";

/** 搜索、主页与关注关系共用的公开资料。用户编号全程按字符串传递。 */
export interface CommunityUser {
  id: string;
  nickname: string;
  avatar?: string;
  signature: string;
  followers?: number;
  following?: number;
  listenSongs?: number;
  level?: number;
}

interface RawUser {
  userId?: string | number;
  nickname?: string;
  avatarUrl?: string;
  signature?: string;
  followeds?: number;
  follows?: number;
}

export type Relation = "followers" | "following";

/** 保留明确返回的零值，未公开的计数不显示。 */
const count = (n?: number): number | undefined =>
  n != null && Number.isSafeInteger(n) && n >= 0 ? n : undefined;

/** 规范化公开资料，丢弃无效条目。 */
const toUser = (raw?: RawUser): CommunityUser | null => {
  if (!raw || !validUserId(raw.userId)) return null;
  return {
    id: String(raw.userId),
    nickname: raw.nickname?.trim() || String(raw.userId),
    avatar: withPicSize(raw.avatarUrl?.replace(/^http:/i, "https:")),
    signature: raw.signature?.trim() ?? "",
    followers: count(raw.followeds),
    following: count(raw.follows),
  };
};

/** 页内去重；偏移量由服务端原始条目数决定。 */
const uniqueUsers = (rows: RawUser[]): CommunityUser[] => {
  const users = new Map<string, CommunityUser>();
  for (const row of rows) {
    const user = toUser(row);
    if (user) users.set(user.id, user);
  }
  return [...users.values()];
};

/** NCM 用户搜索，使用用户分类 1002。 */
export const searchCommunityUsers = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<CommunityUser> & { nextOffset: number }> => {
  const body = ensureOk(
    await netease.search<{
      code: number;
      result?: { userprofiles?: RawUser[]; userprofileCount?: number; hasMore?: boolean };
    }>({ keywords: keyword.trim(), type: 1002, offset, limit }),
  );
  const rows = body.result?.userprofiles ?? [];
  const items = uniqueUsers(rows);
  const nextOffset = offset + rows.length;
  const total = count(body.result?.userprofileCount);
  return {
    items,
    nextOffset,
    total: total ?? nextOffset,
    hasMore:
      items.length > 0 &&
      (body.result?.hasMore ?? (total == null ? rows.length >= limit : nextOffset < total)),
  };
};

/** 读取指定用户详情，不覆盖本机的登录资料。 */
export const fetchCommunityUser = async (uid: string): Promise<CommunityUser> => {
  if (!validUserId(uid)) throw new Error("Invalid NCM user");
  const result = ensureOk(
    await netease.user_detail<{
      code: number;
      profile?: RawUser;
      level?: number;
      listenSongs?: number;
    }>({ uid }),
  );
  const user = toUser(result.profile);
  if (!user || user.id !== uid) throw new Error("Invalid NCM profile");
  return { ...user, level: count(result.level), listenSongs: count(result.listenSongs) };
};

/** 分页查询粉丝或关注，两个接口返回的列表字段不同。 */
export const fetchRelations = async (uid: string, kind: Relation, offset: number, limit = 30) => {
  if (!validUserId(uid)) throw new Error("Invalid NCM user");
  const method = kind === "followers" ? "user_followeds" : "user_follows";
  const body = ensureOk(
    await netease[method]<{
      code: number;
      followeds?: RawUser[];
      follow?: RawUser[];
      more?: boolean;
      size?: number;
    }>({ uid, limit, offset }),
  );
  const rows = kind === "followers" ? body.followeds : body.follow;
  if (!Array.isArray(rows)) throw new Error("NCM user list unavailable");
  const items = uniqueUsers(rows);
  const nextOffset = offset + rows.length;
  const hasMore =
    items.length > 0 &&
    (body.more ?? (body.size != null ? nextOffset < body.size : rows.length >= limit));
  return { items, hasMore, nextOffset };
};

import type { Track } from "@shared/types/player";
import { validUserId } from "@/utils/link";
import { fetchLikelist } from "@/apis/user/netease";
import { useMediaStore } from "@/stores/media";
import { useTogetherStore } from "@/stores/together";
import { useUserStore } from "@/stores/user";

const REFRESH_MS = 10_000;
const RETRY_MS = 30_000;

/** 双人房内的播放栏和全屏控件共用一份临时红心列表，离房即丢弃 */
export const useTogetherLikesStore = defineStore("togetherLikes", () => {
  const room = useTogetherStore();
  const user = useUserStore();
  const media = useMediaStore();
  const peerLikes = shallowRef<ReadonlySet<string>>(new Set());
  const likedSong = computed(() => {
    const track = media.track;
    return track?.source === "netease" && user.isLiked(track.id) ? track.id : "";
  });
  const selfId = computed(() => String(user.profile?.userId ?? ""));
  const peerId = computed(() => {
    if (!room.isActive || !room.roomId || !validUserId(selfId.value) || room.members.length !== 2)
      return "";
    if (!room.members.some((member) => member.userId === selfId.value)) return "";
    const uid = room.members.find((member) => member.userId !== selfId.value)?.userId;
    return uid && validUserId(uid) ? uid : "";
  });

  watch(
    [peerId, selfId, () => room.roomId],
    ([uid], _, onCleanup) => {
      peerLikes.value = new Set();
      if (!uid) return;
      let disposed = false;
      let pending = false;
      let nextRefresh = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** 仅在当前歌曲可能显示双心时刷新，快速切歌复用整份名单和在途请求 */
      const refresh = async (): Promise<void> => {
        clearTimeout(timer);
        if (disposed || pending || !likedSong.value) return;
        const wait = nextRefresh - Date.now();
        if (wait > 0) {
          timer = setTimeout(refresh, wait);
          return;
        }
        pending = true;
        try {
          const ids = await fetchLikelist(uid);
          if (disposed) return;
          peerLikes.value = new Set(ids);
          nextRefresh = Date.now() + REFRESH_MS;
        } catch {
          if (disposed) return;
          peerLikes.value = new Set();
          nextRefresh = Date.now() + RETRY_MS;
        } finally {
          pending = false;
        }
        if (likedSong.value) timer = setTimeout(refresh, nextRefresh - Date.now());
      };
      const stop = watch(likedSong, refresh, { immediate: true });
      onCleanup(() => {
        disposed = true;
        stop();
        clearTimeout(timer);
      });
    },
    { immediate: true },
  );

  /** 仅在当前账号和同房好友都喜欢这首 NCM 歌曲时显示双心 */
  const bothLike = (track?: Track | null): boolean =>
    track?.source === "netease" &&
    !!peerId.value &&
    !!likedSong.value &&
    likedSong.value === track.id &&
    peerLikes.value.has(track.id);

  return { bothLike };
});

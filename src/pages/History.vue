<script setup lang="ts">
defineOptions({ name: "History" });

import type { PlaybackContext, Track } from "@shared/types/player";
import type { CoverItem } from "@/types/artist";
import type { DropdownMenuItem } from "@/components/ui/SDropdownMenu.vue";
import {
  clearCloudRecentRecords,
  fetchCloudRecentAlbums,
  fetchCloudRecentPlaylists,
  fetchCloudRecentSongs,
} from "@/apis/history/netease";
import { useHistoryStore } from "@/stores/history";
import { useUserStore } from "@/stores/user";
import { navigateToAlbum, navigateToPlaylist } from "@/utils/navigate";
import SongList from "@/components/list/SongList.vue";
import * as player from "@/core/player";
import { toast } from "@/composables/useToast";
import IconLucideTrash2 from "~icons/lucide/trash-2";
import IconLucideRefreshCw from "~icons/lucide/refresh-cw";

const { t } = useI18n();
const history = useHistoryStore();
const user = useUserStore();

type HistoryScope = "local" | "cloud";
type CloudRecordType = "songs" | "playlists" | "albums";

const activeScope = ref<HistoryScope>("local");
const cloudType = ref<CloudRecordType>("songs");

const scopeTabs = computed(() => [
  { key: "local", label: t("history.tabs.local") },
  { key: "cloud", label: t("history.tabs.cloud") },
]);

const cloudSubTabs = computed(() => [
  { key: "songs", label: t("history.cloudTabs.songs") },
  { key: "playlists", label: t("history.cloudTabs.playlists") },
  { key: "albums", label: t("history.cloudTabs.albums") },
]);

/** 云端最近播放数据 */
const cloudSongs = shallowRef<Track[]>([]);
const cloudPlaylists = shallowRef<CoverItem[]>([]);
const cloudAlbums = shallowRef<CoverItem[]>([]);
const pendingCloud = reactive(new Set<CloudRecordType>());
const cloudLoading = computed(() => pendingCloud.has(cloudType.value));
const cloudLoaded = reactive<Record<CloudRecordType, boolean>>({
  songs: false,
  playlists: false,
  albums: false,
});

/** 当前云端历史归属账号标识（未登录为 null，用于跨账号严格隔离） */
const currentCloudAccountKey = computed<string | null>(() =>
  user.isLoggedIn ? String(user.profile?.userId ?? "__logged_in__") : null,
);
let cloudAccountEpoch = 0;
const cloudReqTokens: Record<CloudRecordType, number> = {
  songs: 0,
  playlists: 0,
  albums: 0,
};

/** 退出登录或切换账号时清空云端最近播放缓存并使在途请求失效 */
const resetCloudRecords = (): void => {
  cloudAccountEpoch++;
  cloudSongs.value = [];
  cloudPlaylists.value = [];
  cloudAlbums.value = [];
  cloudLoaded.songs = false;
  cloudLoaded.playlists = false;
  cloudLoaded.albums = false;
  pendingCloud.clear();
};

const loadCloudRecords = async (type: CloudRecordType = cloudType.value, force = false) => {
  const accountKey = currentCloudAccountKey.value;
  if (accountKey === null) return;
  if (!force && cloudLoaded[type]) return;
  const epoch = cloudAccountEpoch;
  const token = ++cloudReqTokens[type];
  pendingCloud.add(type);
  try {
    if (type === "songs") {
      const songs = await fetchCloudRecentSongs(100);
      if (
        epoch !== cloudAccountEpoch ||
        token !== cloudReqTokens[type] ||
        currentCloudAccountKey.value !== accountKey
      ) {
        return;
      }
      cloudSongs.value = songs;
    } else if (type === "playlists") {
      const playlists = await fetchCloudRecentPlaylists(50);
      if (
        epoch !== cloudAccountEpoch ||
        token !== cloudReqTokens[type] ||
        currentCloudAccountKey.value !== accountKey
      ) {
        return;
      }
      cloudPlaylists.value = playlists;
    } else {
      const albums = await fetchCloudRecentAlbums(50);
      if (
        epoch !== cloudAccountEpoch ||
        token !== cloudReqTokens[type] ||
        currentCloudAccountKey.value !== accountKey
      ) {
        return;
      }
      cloudAlbums.value = albums;
    }
    cloudLoaded[type] = true;
  } catch (err) {
    if (
      epoch !== cloudAccountEpoch ||
      token !== cloudReqTokens[type] ||
      currentCloudAccountKey.value !== accountKey
    ) {
      return;
    }
    toast.error(err instanceof Error ? err.message : String(err));
  } finally {
    if (epoch === cloudAccountEpoch && token === cloudReqTokens[type]) {
      pendingCloud.delete(type);
    }
  }
};

watch(
  () => [activeScope.value, cloudType.value, currentCloudAccountKey.value] as const,
  ([scope, type, accountKey], prev) => {
    const prevAccountKey = prev?.[2] ?? null;
    if (accountKey !== prevAccountKey) {
      resetCloudRecords();
    }
    if (scope === "cloud" && accountKey !== null) {
      void loadCloudRecords(type, false);
    }
  },
);

const playbackContext = computed<PlaybackContext>(() => ({
  originId: activeScope.value === "cloud" ? "cloud-history" : "history",
  originType: "page",
  originName: t("history.title"),
}));

const searchQuery = ref("");

const activeSongs = computed(() =>
  activeScope.value === "local" ? history.tracks : cloudSongs.value,
);

const activeCount = computed(() => {
  if (activeScope.value === "local") return history.tracks.length;
  if (cloudType.value === "songs") return cloudSongs.value.length;
  if (cloudType.value === "playlists") return cloudPlaylists.value.length;
  return cloudAlbums.value.length;
});

const handlePlayAll = (): void => {
  if (activeSongs.value.length === 0) return;
  player.playFrom(activeSongs.value, { context: playbackContext.value });
};

const clearConfirmOpen = ref(false);

/** 清空操作仅对打开确认框时的账号和分类有效 */
watch(
  [currentCloudAccountKey, activeScope, cloudType],
  () => {
    clearConfirmOpen.value = false;
  },
  { flush: "sync" },
);

/** 更多菜单 */
const moreMenuItems = computed<DropdownMenuItem[]>(() => [
  ...(activeScope.value === "cloud"
    ? [{ key: "refresh", label: t("common.refresh"), icon: markRaw(IconLucideRefreshCw) }]
    : []),
  {
    key: "clear",
    label: t("history.clear"),
    icon: markRaw(IconLucideTrash2),
  },
]);

const handleMoreMenu = (key: string): void => {
  if (key === "refresh") void loadCloudRecords(cloudType.value, true);
  else if (key === "clear") clearConfirmOpen.value = true;
};

const handleClear = async (): Promise<void> => {
  if (!clearConfirmOpen.value) return;
  clearConfirmOpen.value = false;
  if (activeScope.value === "local") {
    history.clear();
    return;
  }
  const targetType = cloudType.value;
  const epoch = cloudAccountEpoch;
  const accountKey = currentCloudAccountKey.value;
  if (accountKey === null) return;
  const typeMap = {
    songs: "SONG",
    playlists: "PLAYLIST",
    albums: "ALBUM",
  } as const;
  try {
    await clearCloudRecentRecords(typeMap[targetType]);
    if (epoch !== cloudAccountEpoch || currentCloudAccountKey.value !== accountKey) return;
    // 作废清空完成前发出的刷新请求，防止旧记录回填
    cloudReqTokens[targetType]++;
    pendingCloud.delete(targetType);
    cloudLoaded[targetType] = true;
    if (targetType === "songs") cloudSongs.value = [];
    else if (targetType === "playlists") cloudPlaylists.value = [];
    else cloudAlbums.value = [];
    toast.success(t("history.cloudCleared"));
  } catch (err) {
    if (epoch !== cloudAccountEpoch || currentCloudAccountKey.value !== accountKey) return;
    toast.error(err instanceof Error ? err.message : String(err));
  }
};

onMounted(() => {
  history.load();
});
</script>

<template>
  <div class="flex flex-col h-full">
    <!-- 顶栏 -->
    <div class="shrink-0 px-5 pb-2">
      <div class="flex items-center justify-between gap-4 mt-2 mb-3">
        <div class="flex items-baseline gap-4">
          <h1 class="text-3xl font-bold text-on-surface text-balance">{{ t("history.title") }}</h1>
          <span
            v-if="activeCount > 0"
            class="text-sm text-on-surface-variant/50 flex items-center gap-1"
          >
            <IconLucideMusic class="size-3.5" />
            {{ t("common.totalSongs", { count: activeCount }) }}
          </span>
        </div>
        <div class="w-48 shrink-0">
          <STabs v-model="activeScope" :tabs="scopeTabs" type="segment" round />
        </div>
      </div>

      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <SButton
            v-if="activeScope === 'local' || cloudType === 'songs'"
            type="primary"
            variant="secondary"
            round
            :disabled="activeSongs.length === 0"
            @click="handlePlayAll"
          >
            <template #icon>
              <IconLucidePlay />
            </template>
            {{ t("common.playAll") }}
          </SButton>
          <STabs
            v-if="activeScope === 'cloud' && user.isLoggedIn"
            v-model="cloudType"
            :tabs="cloudSubTabs"
            type="bar"
            size="small"
          />
          <SDropdownMenu :items="moreMenuItems" align="start" @select="handleMoreMenu">
            <template #trigger>
              <SButton
                variant="secondary"
                circle
                :disabled="activeScope === 'local' ? activeCount === 0 : !user.isLoggedIn"
              >
                <template #icon>
                  <IconLucideEllipsis />
                </template>
              </SButton>
            </template>
          </SDropdownMenu>
        </div>
        <div
          v-if="activeScope === 'local' || cloudType === 'songs'"
          class="flex items-center gap-3"
        >
          <SInput
            v-model="searchQuery"
            :placeholder="t('common.search')"
            clearable
            round
            class="w-40 focus-within:w-56"
            data-search-input
          >
            <template #prefix>
              <IconLucideSearch class="size-4 text-on-surface-variant/40 shrink-0" />
            </template>
          </SInput>
        </div>
      </div>
    </div>

    <!-- 内容区 -->
    <Transition name="fade" mode="out-in" :duration="150">
      <div
        v-if="activeScope === 'cloud' && !user.isLoggedIn"
        key="cloud-login"
        class="flex-1 flex items-center justify-center"
      >
        <div class="text-center text-on-surface-variant/50">
          <IconLucideCloud class="size-12 mx-auto mb-3 opacity-30" />
          <div class="text-sm">{{ t("history.cloudNeedLogin") }}</div>
        </div>
      </div>

      <div
        v-else-if="activeScope === 'cloud' && cloudLoading && activeCount === 0"
        key="cloud-loading"
        class="flex-1 flex items-center justify-center"
      >
        <SLoading class="text-4xl text-primary/70" />
      </div>

      <div
        v-else-if="
          activeScope === 'cloud' && cloudType === 'playlists' && cloudPlaylists.length > 0
        "
        key="cloud-playlists"
        class="flex-1 min-h-0"
      >
        <CoverList
          :items="cloudPlaylists"
          :padding-x="20"
          :padding-top="8"
          :padding-bottom="20"
          @click="(item) => navigateToPlaylist(item.id, { source: 'netease', name: item.title })"
        />
      </div>

      <div
        v-else-if="activeScope === 'cloud' && cloudType === 'albums' && cloudAlbums.length > 0"
        key="cloud-albums"
        class="flex-1 min-h-0"
      >
        <CoverList
          :items="cloudAlbums"
          :padding-x="20"
          :padding-top="8"
          :padding-bottom="20"
          @click="(item) => navigateToAlbum(item.title, { source: 'netease', albumId: item.id })"
        />
      </div>

      <div
        v-else-if="(activeScope === 'local' || cloudType === 'songs') && activeSongs.length > 0"
        :key="`${activeScope}-songs`"
        class="flex-1 min-h-0"
      >
        <SongList
          :items="activeSongs"
          :search-query="searchQuery"
          :playback-context="playbackContext"
          :show-size="false"
          :sort-key="activeScope === 'local' ? 'history' : undefined"
          :enable-sort="activeScope === 'local'"
        />
      </div>

      <div v-else key="empty" class="flex-1 flex items-center justify-center">
        <div class="text-center text-on-surface-variant/50">
          <IconLucideHistory class="size-12 mx-auto mb-3 opacity-30" />
          <div class="text-sm">{{ t("history.empty") }}</div>
        </div>
      </div>
    </Transition>

    <!-- 清空确认 -->
    <SDialog v-model:open="clearConfirmOpen" :title="t('history.clearConfirmTitle')">
      {{
        activeScope === "cloud"
          ? t("history.cloudClearConfirmContent")
          : t("history.clearConfirmContent")
      }}
      <template #footer="{ close }">
        <SButton variant="secondary" @click="close">
          {{ t("common.cancel") }}
        </SButton>
        <SButton type="error" variant="secondary" @click="handleClear">
          {{ t("common.confirm") }}
        </SButton>
      </template>
    </SDialog>
  </div>
</template>

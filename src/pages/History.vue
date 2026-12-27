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
const cloudLoading = ref(false);
const cloudLoaded = reactive<Record<CloudRecordType, boolean>>({
  songs: false,
  playlists: false,
  albums: false,
});

const loadCloudRecords = async (type: CloudRecordType = cloudType.value, force = false) => {
  if (!user.isLoggedIn) return;
  if (!force && cloudLoaded[type]) return;
  cloudLoading.value = true;
  try {
    if (type === "songs") {
      cloudSongs.value = await fetchCloudRecentSongs(100);
    } else if (type === "playlists") {
      cloudPlaylists.value = await fetchCloudRecentPlaylists(50);
    } else {
      cloudAlbums.value = await fetchCloudRecentAlbums(50);
    }
    cloudLoaded[type] = true;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : String(err));
  } finally {
    cloudLoading.value = false;
  }
};

watch(
  () => [activeScope.value, cloudType.value, user.isLoggedIn] as const,
  ([scope, type, loggedIn]) => {
    if (scope === "cloud" && loggedIn) {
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
  clearConfirmOpen.value = false;
  if (activeScope.value === "local") {
    history.clear();
    return;
  }
  const typeMap = {
    songs: "SONG",
    playlists: "PLAYLIST",
    albums: "ALBUM",
  } as const;
  try {
    await clearCloudRecentRecords(typeMap[cloudType.value]);
    if (cloudType.value === "songs") cloudSongs.value = [];
    else if (cloudType.value === "playlists") cloudPlaylists.value = [];
    else cloudAlbums.value = [];
    toast.success(t("history.cloudCleared"));
  } catch (err) {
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

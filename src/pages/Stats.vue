<script setup lang="ts">
defineOptions({ name: "Stats" });

import type {
  DailyPlayStats,
  HourlyPlayStats,
  LibraryStats,
  TopAlbum,
  TopArtist,
  TopTrack,
} from "@shared/types/stats";
import { fetchCloudPlayRanking, type CloudRankingItem } from "@/apis/history/netease";
import { useFloatingPlayerBar } from "@/composables/useFloatingPlayerBar";
import { useUserStore } from "@/stores/user";
import * as player from "@/core/player";

const { t } = useI18n();
const { isFloatingBar } = useFloatingPlayerBar();
const user = useUserStore();

const libraryStats = ref<LibraryStats | null>(null);
const daily = ref<DailyPlayStats[]>([]);
const hourly = ref<HourlyPlayStats[]>([]);
const topSongs = shallowRef<TopTrack[]>([]);
const topAlbums = shallowRef<TopAlbum[]>([]);
const topArtists = shallowRef<TopArtist[]>([]);
const loading = ref(true);

/** NCM 云端听歌排行状态 */
const rankingPeriod = ref<"week" | "all">("week");
const rankingTabs = computed(() => [
  { key: "week", label: t("stats.cloudRanking.week") },
  { key: "all", label: t("stats.cloudRanking.all") },
]);
const cloudRanking = shallowRef<CloudRankingItem[]>([]);
const rankingLoading = ref(false);
const rankingError = ref("");
let rankingToken = 0;
let lastRankingUid: number | null = null;

const loadCloudRanking = async (): Promise<void> => {
  const token = ++rankingToken;
  const uid = user.isLoggedIn ? (user.profile?.userId ?? null) : null;
  const period = rankingPeriod.value;
  if (uid === null) {
    lastRankingUid = null;
    cloudRanking.value = [];
    rankingError.value = "";
    rankingLoading.value = false;
    return;
  }
  if (uid !== lastRankingUid) {
    lastRankingUid = uid;
    cloudRanking.value = [];
  }
  rankingLoading.value = true;
  rankingError.value = "";
  try {
    const list = await fetchCloudPlayRanking(uid, period === "week" ? 1 : 0);
    if (token !== rankingToken || !user.isLoggedIn || user.profile?.userId !== uid) return;
    cloudRanking.value = list;
  } catch (err) {
    if (token !== rankingToken || !user.isLoggedIn || user.profile?.userId !== uid) return;
    rankingError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (token === rankingToken) {
      rankingLoading.value = false;
    }
  }
};

watch(
  () => [user.isLoggedIn, user.profile?.userId, rankingPeriod.value],
  () => {
    void loadCloudRanking();
  },
  { immediate: true },
);

const playAllCloudRanking = (): void => {
  const tracks = cloudRanking.value.map((item) => item.track);
  if (tracks.length > 0) void player.playFrom(tracks);
};

onMounted(async () => {
  try {
    const [library, history, hourlyHistory, songs, albums, artists] = await Promise.all([
      window.api.stats.getLibraryStats(),
      window.api.stats.getPlayHistoryDaily(90),
      window.api.stats.getPlayHistoryHourly(),
      window.api.stats.getTopTracks(10),
      window.api.stats.getTopAlbums(10),
      window.api.stats.getTopArtists(10),
    ]);
    libraryStats.value = library;
    daily.value = history;
    hourly.value = hourlyHistory;
    topSongs.value = songs;
    topAlbums.value = albums;
    topArtists.value = artists;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="min-h-full">
    <div
      class="mx-auto flex max-w-[1400px] flex-col gap-5 px-5 pt-2"
      :class="isFloatingBar ? 'pb-28' : 'pb-10'"
    >
      <!-- 曲库概览 -->
      <StatsOverview :stats="libraryStats" />
      <!-- 聆听足迹、播放时段与音质构成 -->
      <StatsHeatmap :daily="daily" :hourly="hourly" :stats="libraryStats" :loading="loading" />
      <!-- 最常听榜单 -->
      <StatsTopList
        :songs="topSongs"
        :albums="topAlbums"
        :artists="topArtists"
        :loading="loading"
      />
      <!-- NCM 云端听歌排行 -->
      <SCard v-if="user.isLoggedIn" radius="xl" class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="m-0 text-base font-semibold text-on-surface">
              {{ t("stats.cloudRanking.title") }}
            </h2>
            <p class="m-0 mt-0.5 text-xs text-on-surface-variant">
              {{ t("stats.cloudRanking.subtitle") }}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <div class="w-40">
              <STabs v-model="rankingPeriod" :tabs="rankingTabs" type="segment" round />
            </div>
            <SButton
              size="small"
              variant="secondary"
              round
              :disabled="!cloudRanking.length"
              @click="playAllCloudRanking"
            >
              <template #icon><IconLucidePlay /></template>
              {{ t("common.playAll") }}
            </SButton>
            <SButton
              variant="ghost"
              circle
              size="small"
              :loading="rankingLoading"
              @click="loadCloudRanking"
            >
              <template #icon><IconLucideRefreshCw /></template>
            </SButton>
          </div>
        </div>

        <div v-if="rankingLoading && !cloudRanking.length" class="py-10 text-center">
          <SLoading class="mx-auto text-3xl text-primary/70" />
        </div>
        <div v-else-if="rankingError" class="py-8 text-center text-xs text-on-surface-variant">
          {{ rankingError }}
        </div>
        <div
          v-else-if="!cloudRanking.length"
          class="py-8 text-center text-xs text-on-surface-variant/60"
        >
          {{ t("stats.cloudRanking.empty") }}
        </div>
        <div v-else class="grid grid-cols-1 gap-1.5 md:grid-cols-2">
          <div
            v-for="(item, idx) in cloudRanking.slice(0, 30)"
            :key="item.track.id"
            class="relative flex items-center gap-3 overflow-hidden rounded-lg px-3 py-2 cursor-pointer transition-colors hover:bg-on-surface/6"
            @click="player.playNow(item.track)"
          >
            <div
              class="pointer-events-none absolute inset-y-0 left-0 bg-primary/8"
              :style="{ width: `${item.score}%` }"
            />
            <span
              class="relative w-6 shrink-0 text-center text-xs font-semibold tabular-nums"
              :class="idx < 3 ? 'text-primary' : 'text-on-surface-variant/60'"
            >
              {{ idx + 1 }}
            </span>
            <SImg :src="item.track.cover" class="relative size-9 shrink-0 rounded" />
            <div class="relative min-w-0 flex-1">
              <div class="truncate text-sm font-medium text-on-surface">{{ item.track.title }}</div>
              <div class="truncate text-xs text-on-surface-variant">
                {{ item.track.artists.map((a) => a.name).join(" / ") }}
              </div>
            </div>
            <span
              v-if="item.playCount > 0"
              class="relative shrink-0 text-xs tabular-nums text-on-surface-variant"
            >
              {{ t("stats.plays", { count: item.playCount }) }}
            </span>
          </div>
        </div>
      </SCard>
    </div>
  </div>
</template>

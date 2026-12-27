<script setup lang="ts">
defineOptions({ name: "Discover" });

import type { CoverItem } from "@/types/artist";
import {
  fetchHighQualityPlaylists,
  fetchHighQualityTags,
  fetchTopLists,
  type HighQualityTag,
  type TopListItem,
} from "@/apis/discover/netease";
import { useFloatingPlayerBar } from "@/composables/useFloatingPlayerBar";
import { navigateToPlaylist } from "@/utils/navigate";

const { t } = useI18n();
const { isFloatingBar } = useFloatingPlayerBar();

type DiscoverTab = "charts" | "highquality";

const activeTab = ref<DiscoverTab>("charts");
const tabs = computed(() => [
  { key: "charts", label: t("discover.tabs.charts") },
  { key: "highquality", label: t("discover.tabs.highquality") },
]);

/** 排行榜状态 */
const topLists = shallowRef<TopListItem[]>([]);
const chartsLoading = ref(false);
const chartsLoaded = ref(false);
const chartsError = ref("");

const officialCharts = computed(() => topLists.value.filter((item) => item.isOfficial));
const globalCharts = computed<CoverItem[]>(() =>
  topLists.value
    .filter((item) => !item.isOfficial)
    .map((item) => ({
      id: item.id,
      title: item.name,
      cover: item.cover,
      subtitle: item.updateFrequency,
      trackCount: 0,
    })),
);

const loadCharts = async (): Promise<void> => {
  if (chartsLoading.value) return;
  chartsLoading.value = true;
  chartsError.value = "";
  try {
    topLists.value = await fetchTopLists();
    chartsLoaded.value = true;
  } catch (err) {
    chartsError.value = err instanceof Error ? err.message : String(err);
  } finally {
    chartsLoading.value = false;
  }
};

/** 精品歌单状态 */
const hqTags = shallowRef<HighQualityTag[]>([{ id: 0, name: "全部" }]);
const selectedCat = ref("全部");
const hqItems = shallowRef<CoverItem[]>([]);
const hqLastTime = ref(0);
const hqHasMore = ref(false);
const hqLoading = ref(false);
const hqLoadingMore = ref(false);
const hqLoaded = ref(false);
const hqError = ref("");
let hqToken = 0;

const loadHqTags = async (): Promise<void> => {
  try {
    const list = await fetchHighQualityTags();
    if (list.length > 0) hqTags.value = list;
  } catch {
    // 分类标签失败时保持默认「全部」
  }
};

const loadHighQuality = async (append = false): Promise<void> => {
  if (append) {
    if (hqLoading.value || hqLoadingMore.value || !hqHasMore.value) return;
    hqLoadingMore.value = true;
  } else {
    hqToken++;
    hqLoading.value = true;
    hqError.value = "";
  }
  const token = hqToken;
  const cursor = append ? hqLastTime.value : 0;
  try {
    const page = await fetchHighQualityPlaylists(selectedCat.value, cursor, 30);
    if (token !== hqToken) return;
    if (append) {
      const seen = new Set(hqItems.value.map((item) => item.id));
      hqItems.value = [...hqItems.value, ...page.items.filter((item) => !seen.has(item.id))];
    } else {
      hqItems.value = page.items;
    }
    hqLastTime.value = page.lasttime;
    hqHasMore.value = page.hasMore;
    hqLoaded.value = true;
  } catch (err) {
    if (token !== hqToken) return;
    if (!append) hqError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (token === hqToken) {
      hqLoading.value = false;
      hqLoadingMore.value = false;
    }
  }
};

const selectCategory = (name: string): void => {
  if (selectedCat.value === name) return;
  selectedCat.value = name;
  void loadHighQuality(false);
};

const openPlaylist = (id: string, name: string): void => {
  navigateToPlaylist(id, { source: "netease", name });
};

watch(
  activeTab,
  (tab) => {
    if (tab === "charts" && !chartsLoaded.value) void loadCharts();
    if (tab === "highquality" && !hqLoaded.value) {
      void loadHqTags();
      void loadHighQuality(false);
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- 顶栏 -->
    <div class="shrink-0 px-5 pt-2 pb-2">
      <div class="mb-3 flex items-baseline justify-between gap-4">
        <h1 class="text-3xl font-bold text-on-surface text-balance">{{ t("discover.title") }}</h1>
      </div>
      <STabs v-model="activeTab" :tabs="tabs" />
    </div>

    <!-- 排行榜 -->
    <div
      v-if="activeTab === 'charts'"
      class="min-h-0 flex-1 overflow-y-auto px-5 pt-2"
      :class="isFloatingBar ? 'pb-28' : 'pb-10'"
    >
      <div v-if="chartsLoading && !chartsLoaded" class="flex h-64 items-center justify-center">
        <SLoading class="text-4xl text-primary/70" />
      </div>
      <div v-else-if="chartsError" class="flex h-64 flex-col items-center justify-center gap-3">
        <div class="text-sm text-on-surface-variant">{{ chartsError }}</div>
        <SButton variant="secondary" size="small" @click="loadCharts">
          {{ t("common.retry") }}
        </SButton>
      </div>
      <div v-else class="flex flex-col gap-6">
        <!-- 官方特色榜 -->
        <section v-if="officialCharts.length" class="flex flex-col gap-3">
          <h2 class="m-0 text-lg font-semibold text-on-surface">
            {{ t("discover.officialCharts") }}
          </h2>
          <div class="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <SCard
              v-for="chart in officialCharts"
              :key="chart.id"
              radius="xl"
              size="small"
              hoverable
              class="flex items-center gap-4"
              @click="openPlaylist(chart.id, chart.name)"
            >
              <div class="relative size-26 shrink-0 overflow-hidden rounded-xl">
                <SImg :src="chart.cover" :alt="chart.name" class="size-full" />
                <span
                  v-if="chart.updateFrequency"
                  class="absolute bottom-1.5 left-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-xs"
                >
                  {{ chart.updateFrequency }}
                </span>
              </div>
              <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                <div class="truncate text-base font-semibold text-on-surface">{{ chart.name }}</div>
                <ol v-if="chart.previewTracks.length" class="m-0 flex flex-col gap-1 p-0 list-none">
                  <li
                    v-for="(tr, idx) in chart.previewTracks"
                    :key="idx"
                    class="flex items-baseline gap-2 text-xs text-on-surface-variant"
                  >
                    <span class="shrink-0 font-semibold tabular-nums text-primary/80">
                      {{ idx + 1 }}
                    </span>
                    <span class="truncate text-on-surface">{{ tr.first }}</span>
                    <span v-if="tr.second" class="shrink-0 truncate text-on-surface-variant/65">
                      - {{ tr.second }}
                    </span>
                  </li>
                </ol>
                <p
                  v-else-if="chart.description"
                  class="m-0 line-clamp-2 text-xs text-on-surface-variant"
                >
                  {{ chart.description }}
                </p>
              </div>
            </SCard>
          </div>
        </section>

        <!-- 全球与风格榜 -->
        <section v-if="globalCharts.length" class="flex flex-col gap-3">
          <h2 class="m-0 text-lg font-semibold text-on-surface">
            {{ t("discover.globalCharts") }}
          </h2>
          <CoverList
            :items="globalCharts"
            :virtual="false"
            :gap="16"
            @click="(item) => openPlaylist(item.id, item.title)"
          />
        </section>
      </div>
    </div>

    <!-- 精品歌单 -->
    <div v-else class="flex min-h-0 flex-1 flex-col">
      <!-- 分类标签栏 -->
      <div class="flex shrink-0 flex-wrap gap-1.5 px-5 py-2">
        <STag
          v-for="tag in hqTags"
          :key="tag.name"
          round
          size="small"
          :type="selectedCat === tag.name ? 'primary' : 'default'"
          :variant="selectedCat === tag.name ? 'filled' : 'soft'"
          class="cursor-pointer"
          @click="selectCategory(tag.name)"
        >
          {{ tag.name === "全部" ? t("discover.allCategories") : tag.name }}
        </STag>
      </div>

      <div v-if="hqLoading && !hqItems.length" class="flex flex-1 items-center justify-center">
        <SLoading class="text-4xl text-primary/70" />
      </div>
      <div
        v-else-if="hqError && !hqItems.length"
        class="flex flex-1 flex-col items-center justify-center gap-3"
      >
        <div class="text-sm text-on-surface-variant">{{ hqError }}</div>
        <SButton variant="secondary" size="small" @click="loadHighQuality(false)">
          {{ t("common.retry") }}
        </SButton>
      </div>
      <div v-else class="min-h-0 flex-1">
        <CoverList
          :items="hqItems"
          :padding-x="20"
          :padding-top="8"
          :padding-bottom="24"
          :has-more="hqHasMore"
          :loading-more="hqLoadingMore"
          @click="(item) => openPlaylist(item.id, item.title)"
          @reach-bottom="loadHighQuality(true)"
        />
      </div>
    </div>
  </div>
</template>

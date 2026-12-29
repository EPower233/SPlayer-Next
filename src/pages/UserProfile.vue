<script setup lang="ts">
import type { CoverItem } from "@/types/artist";
import { fetchCommunityUser, fetchRelations, type CommunityUser } from "@/apis/user/community";
import { fetchUserPlaylists, type NeteaseUserPlaylist } from "@/apis/user/netease";
import { fetchCloudPlayRanking, type CloudRankingItem } from "@/apis/history/netease";
import { useUserStore } from "@/stores/user";
import { navigateToPlaylist } from "@/utils/navigate";
import { validUserId } from "@/utils/link";
import { useCopyText } from "@/composables/useCopyText";
import CommunityUserList from "@/components/list/CommunityUserList.vue";
import * as player from "@/core/player";

const route = useRoute();
const router = useRouter();
const user = useUserStore();
const { t } = useI18n();
const { copy } = useCopyText();
const uid = computed(() => String(route.params.uid ?? ""));
const viewer = computed(() => user.profile?.userId);
const tabKeys = ["playlists", "ranking", "followers", "following"] as const;
type Section = (typeof tabKeys)[number];
const tab = computed<Section>(() => tabKeys.find((key) => key === route.query.tab) ?? "playlists");
const tabs = computed(() => tabKeys.map((key) => ({ key, label: t(`community.${key}`) })));
const period = computed(() => (route.query.period === "all" ? "all" : "week"));
const profile = shallowRef<CommunityUser | null>(null);
const profileFailed = ref(false);
const loading = ref(false);
const failed = ref(false);
const loadingMore = ref(false);
const moreFailed = ref(false);
const people = shallowRef<CommunityUser[]>([]);
const ranking = shallowRef<CloudRankingItem[]>([]);
const playlists = shallowRef<NeteaseUserPlaylist[]>([]);
const hasMore = ref(false);
let offset = 0;
let generation = 0;
const reload = ref(0);

const listKind = computed(() => {
  const selected = route.query.list;
  if (selected === "saved" || selected === "created") return selected;
  return playlists.value.length && playlists.value.every((item) => item.subscribed)
    ? "saved"
    : "created";
});

const visiblePlaylists = computed<CoverItem[]>(() =>
  playlists.value
    .filter((item) => Boolean(item.subscribed) === (listKind.value === "saved"))
    .map((item) => ({
      id: item.id,
      title: item.name,
      cover: item.cover,
      subtitle: item.owner,
      trackCount: item.trackCount ?? 0,
    })),
);
const empty = computed(() =>
  tab.value === "playlists"
    ? !visiblePlaylists.value.length
    : tab.value === "ranking"
      ? !ranking.value.length
      : !people.value.length,
);

/** 记录页签和筛选项，从歌单或另一位用户返回时恢复原来的分类 */
const selectSection = (key: "tab" | "period" | "list", value: string): void => {
  if (route.query[key] !== value) void router.replace({ query: { ...route.query, [key]: value } });
};

watch(
  [uid, viewer, reload],
  async ([id], _, onCleanup) => {
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    profile.value = null;
    profileFailed.value = false;
    if (!validUserId(id)) {
      profileFailed.value = true;
      return;
    }
    try {
      const result = await fetchCommunityUser(id);
      if (!stale) profile.value = result;
    } catch {
      if (!stale) profileFailed.value = true;
    }
  },
  { immediate: true },
);

/** 关系页由原始返回数量推进游标，服务端重复返回上一页时停止请求。 */
const loadPeople = async (): Promise<void> => {
  const kind = tab.value;
  if ((kind !== "followers" && kind !== "following") || !hasMore.value || loadingMore.value) return;
  const token = generation;
  loadingMore.value = true;
  moreFailed.value = false;
  try {
    const page = await fetchRelations(uid.value, kind, offset);
    if (token !== generation) return;
    const ids = new Set(people.value.map((item) => item.id));
    const added = page.items.filter((item) => !ids.has(item.id));
    people.value = [...people.value, ...added];
    hasMore.value = page.hasMore && added.length > 0;
    offset = page.nextOffset;
  } catch {
    if (token !== generation) return;
    if (offset === 0) failed.value = true;
    else moreFailed.value = true;
  } finally {
    if (token === generation) loadingMore.value = false;
  }
};

watch(
  [uid, viewer, tab, period, reload],
  async ([id, , section, range], _, onCleanup) => {
    const token = ++generation;
    onCleanup(() => {
      generation++;
    });
    people.value = [];
    ranking.value = [];
    playlists.value = [];
    loadingMore.value = false;
    moreFailed.value = false;
    offset = 0;
    hasMore.value = false;
    failed.value = !validUserId(id);
    loading.value = false;
    if (failed.value) return;
    loading.value = true;
    try {
      if (section === "ranking") {
        const rows = await fetchCloudPlayRanking(id, range === "week" ? 1 : 0);
        if (token === generation) ranking.value = rows;
      } else if (section === "playlists") {
        const rows = await fetchUserPlaylists(id);
        if (token === generation) playlists.value = rows;
      } else {
        hasMore.value = true;
        await loadPeople();
      }
    } catch {
      if (token === generation) failed.value = true;
    } finally {
      if (token === generation) loading.value = false;
    }
  },
  { immediate: true },
);

/** 按榜单顺序从所选歌曲开始播放，沿用播放器的房间权限和音源检查。 */
const playRanking = (startIndex: number): void => {
  if (ranking.value[startIndex])
    void player.playFrom(
      ranking.value.map((item) => item.track),
      { startIndex },
    );
};
</script>

<template>
  <div class="flex h-full flex-col">
    <header class="shrink-0 px-5 pt-3 pb-2">
      <div class="relative flex items-center gap-4 mb-3 rounded-2xl bg-on-surface/4 p-4">
        <SImg
          v-if="profile?.avatar"
          :src="profile.avatar"
          alt=""
          class="size-20 rounded-full shrink-0"
        />
        <span
          v-else
          class="flex items-center justify-center size-20 shrink-0 rounded-full bg-primary/10 text-primary"
        >
          <IconLucideUserRound class="size-8" />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <h1 class="truncate text-xl font-bold text-on-surface" :title="profile?.nickname">
              {{
                profile?.nickname ||
                (profileFailed ? t("community.unavailable") : t("community.profile"))
              }}
            </h1>
            <span
              v-if="profile?.level != null"
              class="rounded-md bg-primary/10 text-primary px-1.5 py-0.5 text-xs tabular-nums"
            >
              Lv.{{ profile.level }}
            </span>
            <button
              v-if="profile"
              type="button"
              class="inline-flex items-center shrink-0 gap-1 border-0 bg-transparent p-0 cursor-pointer text-xs text-on-surface-variant hover:text-primary tabular-nums"
              :title="t('community.copyUid')"
              :aria-label="t('community.copyUid')"
              @click="copy(profile.id)"
            >
              UID {{ profile.id }}
              <IconLucideCopy class="size-3" />
            </button>
          </div>
          <p
            v-if="profile?.signature"
            class="mt-1 truncate text-xs text-on-surface-variant"
            :title="profile.signature"
          >
            {{ profile.signature }}
          </p>
          <div
            v-if="profile"
            class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant tabular-nums"
          >
            <button
              v-if="profile.followers != null"
              type="button"
              class="cursor-pointer border-0 p-0 bg-transparent hover:text-primary"
              @click="selectSection('tab', 'followers')"
            >
              {{ t("community.fanCount", { count: profile.followers }) }}
            </button>
            <button
              v-if="profile.following != null"
              type="button"
              class="cursor-pointer border-0 p-0 bg-transparent hover:text-primary"
              @click="selectSection('tab', 'following')"
            >
              {{ t("community.followCount", { count: profile.following }) }}
            </button>
            <span v-if="profile.listenSongs != null">
              {{ t("community.listenCount", { count: profile.listenSongs }) }}
            </span>
          </div>
        </div>
        <SButton
          variant="ghost"
          circle
          :title="t('community.refresh')"
          :aria-label="t('community.refresh')"
          @click="reload++"
        >
          <template #icon><IconLucideRefreshCw /></template>
        </SButton>
      </div>
      <STabs :model-value="tab" :tabs="tabs" @update:model-value="selectSection('tab', $event)" />
      <div
        v-if="tab === 'ranking' || tab === 'playlists'"
        class="mt-2 flex gap-3 items-center justify-between"
      >
        <div class="w-56 max-w-full">
          <STabs
            v-if="tab === 'ranking'"
            :model-value="period"
            type="segment"
            round
            :tabs="[
              { key: 'week', label: t('stats.cloudRanking.week') },
              { key: 'all', label: t('stats.cloudRanking.all') },
            ]"
            @update:model-value="selectSection('period', $event)"
          />
          <STabs
            v-else
            :model-value="listKind"
            type="segment"
            round
            :tabs="[
              { key: 'created', label: t('community.created') },
              { key: 'saved', label: t('community.saved') },
            ]"
            @update:model-value="selectSection('list', $event)"
          />
        </div>
        <SButton
          v-if="tab === 'ranking' && ranking.length"
          size="small"
          variant="secondary"
          @click="playRanking(0)"
        >
          <template #icon><IconLucidePlay /></template>
          {{ t("common.playAll") }}
        </SButton>
      </div>
    </header>
    <div v-if="loading" class="flex flex-1 items-center justify-center">
      <SLoading class="text-3xl text-primary" />
    </div>
    <div
      v-else-if="failed || empty"
      class="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-on-surface-variant"
    >
      {{ t(failed ? "community.inaccessible" : "community.empty") }}
      <SButton v-if="failed" size="small" variant="secondary" @click="reload++">
        {{ t("common.retry") }}
      </SButton>
    </div>
    <div v-else :key="tab" class="flex-1 min-h-0">
      <CoverList
        v-if="tab === 'playlists'"
        :key="listKind"
        :items="visiblePlaylists"
        :padding-x="20"
        :padding-top="8"
        :padding-bottom="20"
        @click="(item) => navigateToPlaylist(item.id, { source: 'netease', name: item.title })"
      />
      <SVirtualList
        v-else-if="tab === 'ranking'"
        :items="ranking"
        :item-height="64"
        item-fixed
        :get-item-key="(item) => item.track.id"
        :padding-bottom="24"
      >
        <template #default="{ item, index }">
          <div class="h-16 px-5 py-1">
            <button
              type="button"
              class="relative overflow-hidden flex w-full h-full border-0 bg-transparent items-center gap-3 px-3 rounded-xl cursor-pointer text-left text-on-surface hover:bg-on-surface/6"
              @click="playRanking(index)"
            >
              <span
                class="absolute inset-y-0 left-0 rounded-lg bg-primary/6"
                :style="{ width: item.score + '%' }"
              ></span>
              <span
                class="relative w-6 shrink-0 text-center text-xs font-semibold tabular-nums"
                :class="index < 3 ? 'text-primary' : 'text-on-surface-variant'"
              >
                {{ index + 1 }}
              </span>
              <SImg :src="item.track.cover" alt="" class="relative size-10 rounded-lg shrink-0" />
              <span class="relative flex-1 min-w-0">
                <span class="block truncate text-sm font-medium">{{ item.track.title }}</span>
                <span class="block truncate text-xs text-on-surface-variant">
                  {{ item.track.artists.map((a) => a.name).join(" / ") }}
                </span>
              </span>
              <span
                v-if="item.playCount > 0"
                class="relative text-xs text-on-surface-variant tabular-nums"
              >
                {{ t("stats.plays", { count: item.playCount }) }}
              </span>
              <IconLucidePlay class="relative size-4 shrink-0" />
            </button>
          </div>
        </template>
      </SVirtualList>
      <CommunityUserList
        v-else
        :items="people"
        :has-more="hasMore"
        :more-failed="moreFailed"
        :loading-more="loadingMore"
        @reach-bottom="loadPeople"
      />
    </div>
  </div>
</template>

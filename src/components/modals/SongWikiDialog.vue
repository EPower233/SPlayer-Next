<script setup lang="ts">
import type { Track } from "@shared/types/player";
import { fetchSongWikiBundle, type SongWikiBundle } from "@/apis/song/wiki";
import { useStatusStore } from "@/stores/status";
import { navigateToPlaylist } from "@/utils/navigate";
import { setPlayerExpanded } from "@/services/playerTransition";
import * as player from "@/core/player";
import { toast } from "@/composables/useToast";

const { t } = useI18n();
const status = useStatusStore();

const loading = ref(false);
const error = ref("");
const bundle = shallowRef<SongWikiBundle | null>(null);
let fetchToken = 0;

const track = computed(() => status.songWikiTrack);

const hasWikiSection = computed(() => {
  const wiki = bundle.value?.wiki;
  if (!wiki) return false;
  return Boolean(
    wiki.genres.length ||
    wiki.languages.length ||
    wiki.bpm ||
    wiki.releaseInfo ||
    wiki.awards.length ||
    wiki.memories.length ||
    wiki.extraFacts.length,
  );
});

const loadData = async (): Promise<void> => {
  const current = track.value;
  if (!current || current.source !== "netease") {
    bundle.value = null;
    return;
  }
  const token = ++fetchToken;
  loading.value = true;
  error.value = "";
  try {
    const result = await fetchSongWikiBundle(current.id);
    if (token !== fetchToken) return;
    bundle.value = result;
  } catch (err) {
    if (token !== fetchToken) return;
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (token === fetchToken) loading.value = false;
  }
};

watch(
  () => [status.songWikiOpen, status.songWikiTrack?.id],
  ([open]) => {
    if (!open) {
      fetchToken++;
      return;
    }
    void loadData();
  },
  { immediate: true },
);

const formatArtists = (item: Track): string =>
  item.artists.map((artist) => artist.name).join(" / ") || t("playlist.unknownArtist");

const playSimilarSong = (item: Track): void => {
  void player.playNow(item);
};

const queueSimilarSong = (item: Track): void => {
  if (player.insertToQueue(item) >= 0) {
    toast.success(t("songList.toast.addedToNext"));
  }
};

const openSimilarPlaylist = (id: string, name: string): void => {
  status.songWikiOpen = false;
  setPlayerExpanded(false);
  navigateToPlaylist(id, { source: "netease", name });
};
</script>

<template>
  <SDialog
    v-model:open="status.songWikiOpen"
    :title="t('songWiki.title')"
    width="min(720px, 90vw)"
    height="min(640px, 82vh)"
    destroy-on-close
  >
    <div v-if="track" class="flex h-full min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-2">
      <!-- 曲目头部 -->
      <div class="flex items-center gap-3.5 rounded-xl bg-on-surface/4 p-3">
        <SImg :src="track.cover" class="size-14 shrink-0 rounded-lg" />
        <div class="min-w-0 flex-1">
          <div class="truncate text-base font-semibold text-on-surface">{{ track.title }}</div>
          <div class="mt-0.5 truncate text-xs text-on-surface-variant">
            {{ formatArtists(track) }}
            <template v-if="track.album?.name">· {{ track.album.name }}</template>
          </div>
        </div>
      </div>

      <div v-if="loading" class="flex flex-1 items-center justify-center py-12">
        <div class="text-center text-on-surface-variant/60">
          <SLoading class="mx-auto mb-3 block text-4xl text-primary/70" />
          <div class="text-sm">{{ t("common.loading") }}</div>
        </div>
      </div>

      <div v-else-if="error" class="flex flex-1 flex-col items-center justify-center gap-3 py-12">
        <div class="text-sm text-on-surface-variant">{{ error }}</div>
        <SButton variant="secondary" size="small" @click="loadData">
          {{ t("common.retry") }}
        </SButton>
      </div>

      <template v-else-if="bundle">
        <!-- 音乐百科 -->
        <section v-if="hasWikiSection" class="flex flex-col gap-2.5">
          <h3 class="m-0 text-sm font-semibold text-on-surface">{{ t("songWiki.wikiSection") }}</h3>
          <div class="flex flex-wrap gap-2">
            <STag
              v-for="genre in bundle.wiki.genres"
              :key="`g-${genre}`"
              type="primary"
              variant="soft"
              round
            >
              {{ genre }}
            </STag>
            <STag v-for="lang in bundle.wiki.languages" :key="`l-${lang}`" variant="soft" round>
              {{ lang }}
            </STag>
            <STag v-if="bundle.wiki.bpm" variant="soft" round>BPM {{ bundle.wiki.bpm }}</STag>
            <STag v-if="bundle.wiki.releaseInfo" variant="soft" round>
              {{ bundle.wiki.releaseInfo }}
            </STag>
          </div>

          <div v-if="bundle.wiki.memories.length" class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div
              v-for="(mem, idx) in bundle.wiki.memories"
              :key="idx"
              class="rounded-lg bg-primary/8 px-3 py-2"
            >
              <div class="text-xs font-medium text-primary">{{ mem.title }}</div>
              <div v-if="mem.subtitle" class="mt-0.5 text-xs text-on-surface-variant">
                {{ mem.subtitle }}
              </div>
            </div>
          </div>

          <div
            v-if="bundle.wiki.awards.length"
            class="flex flex-wrap gap-1.5 text-xs text-on-surface-variant"
          >
            <STag v-for="award in bundle.wiki.awards" :key="award" size="small" variant="soft">
              {{ award }}
            </STag>
          </div>

          <div
            v-if="bundle.wiki.extraFacts.length"
            class="grid grid-cols-1 gap-1.5 rounded-lg bg-on-surface/4 p-3 text-xs sm:grid-cols-2"
          >
            <div
              v-for="fact in bundle.wiki.extraFacts"
              :key="`${fact.label}-${fact.value}`"
              class="flex items-baseline gap-2 min-w-0"
            >
              <span class="shrink-0 text-on-surface-variant">{{ fact.label }}</span>
              <span class="truncate text-on-surface">{{ fact.value }}</span>
            </div>
          </div>
        </section>

        <!-- 相似单曲 -->
        <section v-if="bundle.similarSongs.length" class="flex flex-col gap-2">
          <h3 class="m-0 text-sm font-semibold text-on-surface">
            {{ t("songWiki.similarSongs") }}
          </h3>
          <div class="flex flex-col gap-1">
            <div
              v-for="simi in bundle.similarSongs"
              :key="simi.id"
              class="group flex items-center gap-3 rounded-lg px-2.5 py-2 cursor-pointer transition-colors hover:bg-on-surface/6"
              @click="playSimilarSong(simi)"
            >
              <SImg :src="simi.cover" class="size-10 shrink-0 rounded-md" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-sm font-medium text-on-surface">{{ simi.title }}</div>
                <div class="truncate text-xs text-on-surface-variant">
                  {{ formatArtists(simi) }}
                </div>
              </div>
              <SButton
                variant="ghost"
                circle
                size="small"
                class="opacity-0 group-hover:opacity-100"
                :title="t('songList.context.playNext')"
                @click.stop="queueSimilarSong(simi)"
              >
                <template #icon><IconLucideListEnd /></template>
              </SButton>
            </div>
          </div>
        </section>

        <!-- 包含这首歌的相似歌单 -->
        <section v-if="bundle.similarPlaylists.length" class="flex flex-col gap-2">
          <h3 class="m-0 text-sm font-semibold text-on-surface">
            {{ t("songWiki.similarPlaylists") }}
          </h3>
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div
              v-for="pl in bundle.similarPlaylists"
              :key="pl.id"
              class="flex items-center gap-2.5 rounded-lg bg-on-surface/4 p-2 cursor-pointer transition-colors hover:bg-on-surface/8"
              @click="openSimilarPlaylist(pl.id, pl.title)"
            >
              <SImg :src="pl.cover" class="size-12 shrink-0 rounded-md" />
              <div class="min-w-0 flex-1">
                <div class="line-clamp-2 text-xs font-medium text-on-surface leading-snug">
                  {{ pl.title }}
                </div>
                <div v-if="pl.subtitle" class="mt-0.5 truncate text-[11px] text-on-surface-variant">
                  {{ pl.subtitle }}
                </div>
              </div>
            </div>
          </div>
        </section>

        <div
          v-if="!hasWikiSection && !bundle.similarSongs.length && !bundle.similarPlaylists.length"
          class="flex flex-1 items-center justify-center py-12 text-sm text-on-surface-variant/60"
        >
          {{ t("songWiki.empty") }}
        </div>
      </template>
    </div>
  </SDialog>
</template>

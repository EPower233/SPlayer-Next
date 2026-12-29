<script setup lang="ts">
import type { Track } from "@shared/types/player";
import { useTogetherLikesStore } from "@/stores/togetherLikes";

defineProps<{ track?: Track | null; star?: boolean }>();
const shared = useTogetherLikesStore();
const { t } = useI18n();
</script>

<template>
  <svg
    v-if="shared.bothLike(track)"
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    :aria-label="t('community.bothLiked')"
  >
    <title>{{ t("community.bothLiked") }}</title>
    <path
      d="M8.2 22C6.2 20.6.4 16.4.4 12a4.4 4.4 0 0 1 7.8-2.8A4.4 4.4 0 0 1 16 12c0 4.4-5.8 8.6-7.8 10Z"
    />
    <path
      d="M10.2 6.2A3.7 3.7 0 0 1 17 4a3.7 3.7 0 0 1 6.7 2.2c0 3.3-3.8 6.7-6.6 8.7a8.2 8.2 0 0 0 .6-2.9A6.1 6.1 0 0 0 10.2 6.2Z"
    />
  </svg>
  <IconSpAmStarFilled v-else-if="star" />
  <IconMaterialSymbolsFavoriteRounded v-else />
</template>

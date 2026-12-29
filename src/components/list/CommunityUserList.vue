<script setup lang="ts">
import type { CommunityUser } from "@/apis/user/community";

defineProps<{
  items: CommunityUser[];
  loadingMore: boolean;
  hasMore: boolean;
  moreFailed?: boolean;
}>();
const emit = defineEmits<{ reachBottom: [] }>();
const { t } = useI18n();
</script>

<template>
  <SVirtualList
    :items="items"
    :item-height="76"
    item-fixed
    :padding-top="6"
    :padding-bottom="24"
    :get-item-key="(item) => item.id"
    @reach-bottom="hasMore && !loadingMore && !moreFailed && emit('reachBottom')"
  >
    <template #default="{ item }">
      <div class="h-[76px] px-4 py-1">
        <RouterLink
          :to="{ name: 'user-profile', params: { uid: item.id } }"
          class="flex h-full items-center gap-3.5 rounded-xl px-3 text-on-surface no-underline transition-colors hover:bg-on-surface/5 focus-visible:bg-on-surface/5"
        >
          <SImg
            v-if="item.avatar"
            :src="item.avatar"
            alt=""
            class="size-12 rounded-full shrink-0"
          />
          <span
            v-else
            class="flex items-center justify-center rounded-full size-12 shrink-0 font-semibold bg-primary/10 text-primary"
          >
            {{ item.nickname.slice(0, 1) }}
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex gap-2 items-baseline">
              <span class="truncate font-medium text-sm">{{ item.nickname }}</span>
              <span class="shrink-0 text-xs text-on-surface-variant/70 tabular-nums">
                UID {{ item.id }}
              </span>
            </div>
            <div v-if="item.signature" class="truncate mt-1 text-xs text-on-surface-variant">
              {{ item.signature }}
            </div>
          </div>
          <span
            v-if="item.followers != null"
            class="shrink-0 text-xs tabular-nums text-on-surface-variant"
          >
            {{ t("community.fanCount", { count: item.followers }) }}
          </span>
          <IconLucideChevronRight class="size-4 text-on-surface-variant/60" />
        </RouterLink>
      </div>
    </template>
    <template #footer>
      <div v-if="hasMore" class="flex justify-center py-2">
        <SButton
          size="small"
          variant="secondary"
          :loading="loadingMore"
          @click="!loadingMore && emit('reachBottom')"
        >
          {{ t(moreFailed ? "common.retry" : "community.loadMore") }}
        </SButton>
      </div>
    </template>
  </SVirtualList>
</template>

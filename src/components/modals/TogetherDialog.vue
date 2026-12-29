<script setup lang="ts">
/**
 * NCM 一起听管理对话框
 */

import {
  buildTogetherShareLink,
  extractTogetherShortCode,
  isTogetherEligibleTrack,
  parseAnyTogetherInvite,
} from "@shared/types/together";
import { useTogetherStore } from "@/stores/together";
import { useMultiTogetherStore } from "@/stores/multiTogether";
import { usePrivateMessageStore } from "@/stores/privateMessage";
import { useUserStore } from "@/stores/user";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { toast } from "@/composables/useToast";

const props = defineProps<{
  /** 是否打开对话框 */
  open: boolean;
}>();

const emit = defineEmits<{
  /** 更新打开状态 */
  "update:open": [value: boolean];
}>();

const { t } = useI18n();
const router = useRouter();
const together = useTogetherStore();
const multiTogether = useMultiTogetherStore();
const dm = usePrivateMessageStore();
const user = useUserStore();
const status = useStatusStore();
const media = useMediaStore();
const settings = useSettingsStore();

const inviteInput = ref("");
const invitePickerOpen = ref(false);
const chatInput = ref("");
const chatComposing = ref(false);
const parsedInvite = computed(() => parseAnyTogetherInvite(inviteInput.value));
const anyBusy = computed(() => together.isBusy || multiTogether.isBusy);
const anyActive = computed(() => together.isActive || multiTogether.isActive);
const canPushCurrentSong = computed(() =>
  Boolean(media.track && isTogetherEligibleTrack(media.track)),
);
const shortCode = computed(() =>
  parsedInvite.value ? null : extractTogetherShortCode(inviteInput.value),
);
const resolving = ref(false);
const resolveFailed = ref(false);
watch(inviteInput, () => {
  resolveFailed.value = false;
});

/** 短链须由用户主动展开，先显示目标房间，再沿用普通邀请流程 */
const onResolveInvite = async (): Promise<void> => {
  const code = shortCode.value;
  if (!code || resolving.value) return;
  resolving.value = true;
  resolveFailed.value = false;
  try {
    const result = await window.api.apis.resolveTogetherInvite(code);
    if (!props.open || code !== shortCode.value) return;
    if (result) inviteInput.value = buildTogetherShareLink(result.roomId, result.inviterId);
    else resolveFailed.value = true;
  } catch {
    if (code === shortCode.value) resolveFailed.value = true;
  } finally {
    resolving.value = false;
  }
};
const myUserId = computed(() => (user.profile?.userId ? String(user.profile.userId) : ""));
const recentContacts = computed(() => dm.conversations.slice(0, 8));
const createDisabledHint = computed(() => {
  if (status.fmMode) return t("together.exitFmToCreate");
  const { total, cloudCount, nonNcmCount } = together.queueSummary;
  if (total === 0) return t("together.needNcmTrack");
  if (cloudCount > 0 && nonNcmCount === 0) return t("together.onlyCloudInQueue");
  if (nonNcmCount > 0 && cloudCount === 0) return t("together.onlyNonNcmInQueue");
  return t("together.onlyUnsupportedInQueue");
});

watch(
  () => props.open,
  (open) => {
    multiTogether.lastError = "";
    if (open) {
      void together.probeExistingRoom();
    } else {
      inviteInput.value = "";
      invitePickerOpen.value = false;
    }
  },
);

/** 接回双人房前清除其他模式的错误 */
const onResumeExisting = async (): Promise<void> => {
  multiTogether.lastError = "";
  await together.resumeExistingRoom();
};

/** 创建双人房前清除其他模式的错误 */
const onCreate = async (): Promise<void> => {
  multiTogether.lastError = "";
  await together.createRoom();
};

const onCreateMulti = async (): Promise<void> => {
  await multiTogether.createMultiRoom(1);
};

const onCreateFollow = async (): Promise<void> => {
  await multiTogether.createFollowRoom();
};

/** 按解析出的邀请类型加入对应房间 */
const onJoin = async (): Promise<void> => {
  const invite = parsedInvite.value;
  if (!invite) return;
  let ok = false;
  if (invite.kind === "double") {
    multiTogether.lastError = "";
    ok = await together.joinFromText(inviteInput.value);
  } else if (invite.kind === "multi") {
    ok = await multiTogether.joinMultiRoom(invite.roomId, invite.inviterId);
  } else if (invite.kind === "follow") {
    ok = await multiTogether.joinFollowRoom(invite.roomId, invite.inviterId);
  }
  if (ok) inviteInput.value = "";
};

const onPasteJoin = async (): Promise<void> => {
  try {
    const text = await navigator.clipboard.readText();
    if (text.trim()) {
      inviteInput.value = text.trim();
      const invite = parseAnyTogetherInvite(text);
      if (invite) {
        await onJoin();
      }
    }
  } catch {
    // 剪贴板不可读时让用户手动粘贴
  }
};

const onCopyLink = async (): Promise<void> => {
  if (multiTogether.isActive && multiTogether.shareLink) {
    try {
      await navigator.clipboard.writeText(multiTogether.shareLink);
      toast.success(t("common.copied"));
    } catch {
      toast.error(t("common.copyFailed"));
    }
    return;
  }
  await together.copyShareLink();
};

const onLeave = async (): Promise<void> => {
  if (multiTogether.isActive) {
    await multiTogether.leaveRoom();
    return;
  }
  await together.leaveRoom();
};

const onPushCurrentToMulti = async (): Promise<void> => {
  if (!media.track || !isTogetherEligibleTrack(media.track)) return;
  if (multiTogether.mode === "follow") {
    await multiTogether.recommendSongToFollowRoom(media.track.id);
    return;
  }
  const ok = await multiTogether.operateMultiSong(media.track.id, 1);
  if (ok) toast.success(t("together.multi.songPushed"));
};

const onSendRoomChat = async (): Promise<void> => {
  const text = chatInput.value.trim();
  if (!text) return;
  const ok = await multiTogether.sendChatMessage(text);
  if (ok) chatInput.value = "";
};

const onChatKeydown = (e: KeyboardEvent): void => {
  if (e.key !== "Enter" || e.shiftKey || chatComposing.value || e.isComposing) return;
  e.preventDefault();
  void onSendRoomChat();
};

const onOpenMessages = (): void => {
  emit("update:open", false);
  void router.push("/messages");
};

const onToggleInvitePicker = async (): Promise<void> => {
  invitePickerOpen.value = !invitePickerOpen.value;
  if (invitePickerOpen.value && dm.conversations.length === 0) {
    await dm.loadConversations(true);
  }
};

const onInviteContact = async (peerId: string): Promise<void> => {
  if (multiTogether.isActive && multiTogether.mode === "multi") {
    await multiTogether.inviteFriends([peerId]);
    return;
  }
  if (!together.roomId) return;
  await dm.sendTogetherInvite(together.roomId, peerId);
};
</script>

<template>
  <SDialog
    :open="open"
    :title="t('together.title')"
    width="460px"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-3">
      <!-- 未登录提示 -->
      <SAlert v-if="!user.isLoggedIn" type="warning">
        {{ t("together.loginRequired") }}
      </SAlert>

      <!-- 连接中 / 退出中 -->
      <SCard v-else-if="anyBusy" class="p-4">
        <div class="flex items-center justify-center gap-2 py-4 text-sm text-on-surface-variant">
          <SLoading size="small" />
          <span>
            {{
              together.state === "leaving" || multiTogether.state === "leaving"
                ? t("together.leaving")
                : together.resuming
                  ? t("together.resuming")
                  : t("together.connecting")
            }}
          </span>
        </div>
      </SCard>

      <!-- 多人房 / 跟听房进行中 -->
      <template v-else-if="multiTogether.isActive">
        <SCard class="p-3.5 flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <IconLucideUsers class="w-4 h-4 text-primary shrink-0" />
              <span class="text-sm font-medium text-on-surface truncate">
                {{
                  multiTogether.mode === "follow"
                    ? t("together.follow.inRoom")
                    : t("together.multi.inRoom")
                }}
              </span>
            </div>
            <STag type="primary" size="small">
              {{
                multiTogether.mode === "follow"
                  ? t("together.follow.badge")
                  : t("together.multi.badge")
              }}
            </STag>
          </div>

          <!-- 当前房间曲目与点歌控制 -->
          <div
            v-if="multiTogether.currentSong"
            class="flex items-center gap-2.5 rounded-xl bg-on-surface/5 p-2.5"
          >
            <SImg
              v-if="multiTogether.currentSong.cover"
              :src="multiTogether.currentSong.cover"
              class="size-10 shrink-0 rounded-lg"
            />
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-medium text-on-surface">
                {{ multiTogether.currentSong.title }}
              </div>
              <div class="truncate text-xs text-on-surface-variant">
                {{ multiTogether.currentSong.artists }}
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <SButton
                size="small"
                variant="secondary"
                @click="multiTogether.toggleLocalFollowPause"
              >
                {{
                  multiTogether.localMutedFollow
                    ? t("together.multi.resumeSync")
                    : t("together.multi.pauseLocal")
                }}
              </SButton>
              <SButton
                v-if="multiTogether.mode === 'multi'"
                size="small"
                variant="ghost"
                circle
                :disabled="multiTogether.operating"
                :title="t('together.multi.skipSong')"
                @click="
                  multiTogether.operateMultiSong(
                    multiTogether.currentSong.songId,
                    4,
                    multiTogether.currentSong.bizId,
                  )
                "
              >
                <template #icon><IconLucideSkipForward /></template>
              </SButton>
            </div>
          </div>

          <!-- 成员头像条 -->
          <div v-if="multiTogether.members.length" class="flex flex-wrap gap-1.5">
            <RouterLink
              v-for="member in multiTogether.members"
              :key="member.userId"
              :to="{ name: 'user-profile', params: { uid: member.userId } }"
              :title="t('community.viewProfile')"
              class="no-underline text-on-surface hover:bg-on-surface/12 flex items-center gap-1.5 rounded-full bg-on-surface/6 px-2 py-1 text-xs"
              @click="emit('update:open', false)"
            >
              <SImg
                v-if="member.avatarUrl"
                :src="member.avatarUrl"
                class="size-4 rounded-full shrink-0"
              />
              <span class="max-w-24 truncate">{{ member.nickname || member.userId }}</span>
            </RouterLink>
          </div>

          <!-- 待播点歌台（多人房） -->
          <div v-if="multiTogether.mode === 'multi'" class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs text-on-surface-variant">
                {{ t("together.multi.queueTitle", { count: multiTogether.nextSongs.length }) }}
              </span>
              <SButton
                v-if="canPushCurrentSong"
                size="small"
                variant="tertiary"
                :disabled="multiTogether.operating"
                @click="onPushCurrentToMulti"
              >
                {{ t("together.multi.pushCurrent") }}
              </SButton>
            </div>
            <div
              v-if="multiTogether.nextSongs.length"
              class="flex max-h-32 flex-col gap-1 overflow-y-auto"
            >
              <div
                v-for="entry in multiTogether.nextSongs"
                :key="`${entry.songId}-${entry.bizId}`"
                class="flex items-center justify-between gap-2 rounded-lg bg-on-surface/4 px-2.5 py-1.5 text-xs"
              >
                <div class="min-w-0 flex-1 truncate">
                  <span class="font-medium text-on-surface">{{ entry.title }}</span>
                  <span v-if="entry.artists" class="text-on-surface-variant">
                    · {{ entry.artists }}
                  </span>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <SButton
                    size="tiny"
                    variant="ghost"
                    :disabled="multiTogether.operating"
                    @click="multiTogether.operateMultiSong(entry.songId, 2, entry.bizId)"
                  >
                    {{ t("together.multi.topSong") }}
                  </SButton>
                  <SButton
                    size="tiny"
                    variant="ghost"
                    circle
                    :disabled="multiTogether.operating"
                    @click="multiTogether.operateMultiSong(entry.songId, 7, entry.bizId)"
                  >
                    <template #icon><IconLucideX /></template>
                  </SButton>
                </div>
              </div>
            </div>
          </div>

          <!-- 跟听模式推荐歌曲 -->
          <div v-else-if="canPushCurrentSong" class="flex justify-end">
            <SButton
              size="small"
              variant="secondary"
              :disabled="multiTogether.operating"
              @click="onPushCurrentToMulti"
            >
              {{ t("together.follow.recommendCurrent") }}
            </SButton>
          </div>

          <!-- 分享链接 -->
          <div v-if="multiTogether.shareLink" class="flex items-center gap-2 pt-0.5">
            <SInput :model-value="multiTogether.shareLink" readonly class="flex-1" />
            <SButton variant="secondary" @click="onCopyLink">
              <template #icon><IconLucideCopy /></template>
              {{ t("together.copyLink") }}
            </SButton>
          </div>

          <!-- 私信邀请好友（多人房） -->
          <div v-if="multiTogether.mode === 'multi'" class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between">
              <SButton variant="tertiary" size="small" @click="onToggleInvitePicker">
                <template #icon><IconLucideMail /></template>
                {{ t("together.inviteViaDm") }}
              </SButton>
              <SButton variant="ghost" size="small" @click="onOpenMessages">
                {{ t("together.openMessages") }}
              </SButton>
            </div>
            <div
              v-if="invitePickerOpen"
              class="flex flex-wrap gap-1.5 p-2 rounded-xl border border-solid border-outline-variant/15 bg-on-surface/5"
            >
              <SButton
                v-for="contact in recentContacts"
                :key="contact.userId"
                size="small"
                variant="secondary"
                @click="onInviteContact(contact.userId)"
              >
                {{ contact.nickname || contact.userId }}
              </SButton>
            </div>
          </div>

          <!-- 轻量房间文字聊天（多人房） -->
          <div v-if="multiTogether.mode === 'multi'" class="flex flex-col gap-2 pt-1">
            <div
              v-if="multiTogether.chatMessages.length"
              class="flex max-h-28 flex-col gap-1 overflow-y-auto rounded-lg bg-on-surface/4 p-2 text-xs"
            >
              <div v-for="msg in multiTogether.chatMessages.slice(-20)" :key="msg.id">
                <span class="font-medium text-primary">{{ msg.nickname }}：</span>
                <span class="text-on-surface">{{ msg.content }}</span>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <input
                v-model="chatInput"
                type="text"
                maxlength="120"
                class="min-w-0 flex-1 rounded-full border border-solid border-on-surface/15 bg-surface-container-low/60 px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                :placeholder="t('together.multi.chatPlaceholder')"
                :disabled="multiTogether.sendingChat"
                @compositionstart="chatComposing = true"
                @compositionend="chatComposing = false"
                @keydown="onChatKeydown"
              />
              <SButton
                size="small"
                type="primary"
                round
                :loading="multiTogether.sendingChat"
                :disabled="!chatInput.trim()"
                @click="onSendRoomChat"
              >
                {{ t("messages.send") }}
              </SButton>
            </div>
          </div>
        </SCard>
      </template>

      <!-- 房间进行中 -->
      <template v-else-if="together.isActive">
        <SCard class="p-3.5 flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <IconLucideUsers class="w-4 h-4 text-primary shrink-0" />
              <span class="text-sm font-medium text-on-surface truncate">
                {{ t("together.inRoom") }}
              </span>
            </div>
            <STag :type="together.connected ? 'success' : 'warning'" size="small">
              {{
                !together.connected
                  ? t("together.reconnecting")
                  : together.realtime
                    ? t("together.realtime")
                    : t("together.polling")
              }}
            </STag>
          </div>

          <div
            v-if="together.access.state !== 'solo'"
            class="text-xs text-on-surface-variant leading-relaxed"
          >
            <template v-if="together.access.state === 'ready'">
              {{
                t("together.commonAccess", {
                  blocked: together.access.unavailable,
                  trials: together.access.trials,
                })
              }}
              <span v-if="together.access.trials && !settings.player.allowTrialPlay">
                {{ t("together.trialsOff") }}
              </span>
            </template>
            <template v-else>
              {{
                t(
                  together.access.state === "checking"
                    ? "together.checkingAccess"
                    : "together.accessUnknown",
                )
              }}
            </template>
          </div>

          <!-- 房间成员 -->
          <div class="flex flex-col gap-2">
            <div class="text-xs text-on-surface-variant">
              {{ t("together.members", { count: together.members.length }) }}
            </div>
            <div class="flex flex-wrap gap-2">
              <RouterLink
                v-for="member in together.members"
                :key="member.userId"
                :to="{ name: 'user-profile', params: { uid: member.userId } }"
                :title="t('community.viewProfile')"
                class="no-underline text-on-surface hover:bg-on-surface/12 flex items-center gap-2 px-2.5 py-1.5 rounded-full border border-solid border-outline-variant/20 bg-on-surface/6"
                @click="emit('update:open', false)"
              >
                <SImg
                  v-if="member.avatarUrl"
                  :src="member.avatarUrl"
                  :alt="member.nickname || member.userId"
                  class="w-6 h-6 rounded-full shrink-0"
                />
                <div
                  v-else
                  class="w-6 h-6 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-medium shrink-0"
                >
                  {{ (member.nickname || member.userId).slice(0, 1) }}
                </div>
                <span class="text-xs text-on-surface max-w-32 truncate">
                  {{ member.nickname || member.userId }}
                </span>
                <STag v-if="member.userId === together.creatorId" size="small" type="primary">
                  {{ t("together.host") }}
                </STag>
                <STag v-else-if="member.userId === myUserId" size="small">
                  {{ t("together.me") }}
                </STag>
              </RouterLink>
              <div
                v-if="together.members.length < 2"
                class="flex items-center px-2.5 py-1.5 text-xs text-on-surface-variant"
              >
                {{ t("together.waitingFriend") }}
              </div>
            </div>
          </div>

          <!-- 分享链接 -->
          <div v-if="together.shareLink" class="flex flex-col gap-1.5 pt-1">
            <div class="text-xs text-on-surface-variant">{{ t("together.inviteLink") }}</div>
            <div class="flex items-center gap-2">
              <SInput :model-value="together.shareLink" readonly class="flex-1" />
              <SButton variant="secondary" @click="onCopyLink">
                <template #icon><IconLucideCopy /></template>
                {{ t("together.copyLink") }}
              </SButton>
            </div>
          </div>

          <!-- 私信邀请好友 -->
          <div class="flex flex-col gap-2 pt-1">
            <div class="flex items-center justify-between">
              <SButton variant="tertiary" size="small" @click="onToggleInvitePicker">
                <template #icon><IconLucideMail /></template>
                {{ t("together.inviteViaDm") }}
              </SButton>
              <SButton variant="ghost" size="small" @click="onOpenMessages">
                {{ t("together.openMessages") }}
              </SButton>
            </div>
            <div
              v-if="invitePickerOpen"
              class="flex flex-wrap gap-1.5 p-2 rounded-xl border border-solid border-outline-variant/15 bg-on-surface/5"
            >
              <span
                v-if="dm.conversationsLoading"
                class="text-xs text-on-surface-variant px-1 py-0.5"
              >
                {{ t("messages.loading") }}
              </span>
              <span
                v-else-if="recentContacts.length === 0"
                class="text-xs text-on-surface-variant px-1 py-0.5"
              >
                {{ t("messages.emptyConversations") }}
              </span>
              <SButton
                v-for="contact in recentContacts"
                :key="contact.userId"
                size="small"
                variant="secondary"
                :disabled="dm.sending"
                @click="onInviteContact(contact.userId)"
              >
                {{ contact.nickname || contact.userId }}
              </SButton>
            </div>
          </div>
        </SCard>

        <div class="text-xs text-on-surface-variant px-1">
          {{ t("together.activeHint") }}
        </div>
        <div class="flex items-center justify-between gap-3 px-1">
          <span class="text-xs text-on-surface-variant">{{ t("together.detachHint") }}</span>
          <SButton variant="secondary" size="small" class="shrink-0" @click="together.detachRoom">
            {{ t("together.detachAction") }}
          </SButton>
        </div>
      </template>

      <!-- 空闲状态：创建或加入 -->
      <template v-else>
        <div v-if="multiTogether.lastError" role="alert" class="text-sm text-error break-words">
          {{ multiTogether.lastError }}
        </div>
        <!-- 检测到账号在其它端已有未结束房间 -->
        <SCard v-if="together.existingRoom" variant="primary" class="p-3.5 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-medium text-primary">
              {{ t("together.existingTitle") }}
            </div>
            <STag type="primary" size="small">
              {{ t("together.members", { count: together.existingRoom.members.length }) }}
            </STag>
          </div>
          <div class="text-xs text-on-surface-variant leading-relaxed">
            {{ t("together.existingDesc") }}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <STag v-for="m in together.existingRoom.members" :key="m.userId" size="small">
              {{ m.nickname || m.userId }}
            </STag>
          </div>
          <div class="flex justify-end pt-0.5">
            <SButton type="primary" @click="onResumeExisting">
              <template #icon><IconLucideUsers /></template>
              {{ t("together.resumeAction") }}
            </SButton>
          </div>
        </SCard>

        <SCard class="p-3.5 flex flex-col gap-2.5">
          <div class="text-sm font-medium text-on-surface">{{ t("together.createTitle") }}</div>
          <div class="text-xs text-on-surface-variant leading-relaxed">
            {{ t("together.createDesc") }}
          </div>
          <div v-if="!together.canCreate" class="text-xs text-amber-500">
            {{ createDisabledHint }}
          </div>
          <div
            v-else-if="together.queueSummary.ineligibleCount > 0"
            class="text-xs text-amber-500 leading-relaxed"
          >
            {{
              t("together.mixedQueueNotice", {
                eligible: together.queueSummary.eligibleCount,
                skipped: together.queueSummary.ineligibleCount,
              })
            }}
          </div>
          <div class="flex flex-wrap justify-end gap-2 pt-0.5">
            <SButton
              variant="secondary"
              size="small"
              :disabled="!together.canCreate"
              @click="onCreateFollow"
            >
              {{ t("together.follow.createAction") }}
            </SButton>
            <SButton
              variant="secondary"
              size="small"
              :disabled="!together.canCreate"
              @click="onCreateMulti"
            >
              {{ t("together.multi.createAction") }}
            </SButton>
            <SButton type="primary" :disabled="!together.canCreate" @click="onCreate">
              <template #icon><IconLucideUsers /></template>
              {{ t("together.createAction") }}
            </SButton>
          </div>
        </SCard>

        <SCard class="p-3.5 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-medium text-on-surface">{{ t("together.joinTitle") }}</div>
            <SButton variant="ghost" size="small" @click="onOpenMessages">
              <template #icon><IconLucideMail /></template>
              {{ t("together.fromMessages") }}
            </SButton>
          </div>
          <SInput
            v-model="inviteInput"
            type="textarea"
            :rows="3"
            clearable
            :placeholder="t('together.joinPlaceholder')"
          />
          <div
            v-if="inviteInput.trim()"
            class="text-xs"
            :class="
              parsedInvite || (shortCode && !resolveFailed) ? 'text-primary' : 'text-amber-500'
            "
          >
            {{
              parsedInvite
                ? t("together.parsedRoom", { roomId: parsedInvite.roomId })
                : shortCode
                  ? t(resolveFailed ? "together.resolveFailed" : "together.shortInvite")
                  : t("together.invalidLink")
            }}
          </div>
          <div class="flex items-center justify-end gap-2 pt-0.5">
            <SButton variant="tertiary" @click="onPasteJoin">
              <template #icon><IconLucideLink /></template>
              {{ t("together.pasteFromClipboard") }}
            </SButton>
            <SButton v-if="shortCode" type="primary" :disabled="resolving" @click="onResolveInvite">
              {{ t(resolving ? "together.resolvingInvite" : "together.resolveInvite") }}
            </SButton>
            <SButton v-else type="primary" :disabled="!parsedInvite" @click="onJoin">
              {{ t("together.joinAction") }}
            </SButton>
          </div>
        </SCard>
      </template>
    </div>

    <template #footer="{ close }">
      <SButton
        v-if="anyActive"
        type="error"
        variant="tertiary"
        :disabled="anyBusy"
        @click="onLeave"
      >
        <template #icon><IconLucideLogOut /></template>
        {{ t("together.leaveAction") }}
      </SButton>
      <SButton variant="secondary" @click="close">{{ t("common.close") }}</SButton>
    </template>
  </SDialog>
</template>

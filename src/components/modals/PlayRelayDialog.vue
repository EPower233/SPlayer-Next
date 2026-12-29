<script setup lang="ts">
import { useRelayStore } from "@/stores/relay";
import { useTogetherStore } from "@/stores/together";
import { useMultiTogetherStore } from "@/stores/multiTogether";
import { useUserStore } from "@/stores/user";
import { toast } from "@/composables/useToast";

const { t } = useI18n();
const relay = useRelayStore();
const together = useTogetherStore();
const multiTogether = useMultiTogetherStore();
const user = useUserStore();

const togetherOccupied = computed(
  () => together.isActive || together.isBusy || multiTogether.isActive || multiTogether.isBusy,
);

watch(
  () => relay.dialogOpen,
  (open) => {
    if (!open || !user.isLoggedIn) return;
    void relay.fetchConfig();
    void relay.refreshDevices();
  },
);

const handlePull = async (deviceId?: string): Promise<void> => {
  const res = await relay.pullAndContinue(deviceId);
  if (res.ok) {
    toast.success(
      t("relay.pullSuccess", {
        title: res.currentTitle,
        count: res.trackCount,
      }),
    );
    relay.dialogOpen = false;
  } else {
    toast.warning(res.error);
  }
};

const handlePushNow = async (): Promise<void> => {
  const ok = await relay.submitCurrentSnapshot(true);
  if (ok) toast.success(t("relay.pushSuccess"));
  else toast.warning(t("relay.pushFailed"));
};

const handleToggleDevice = async (deviceId: string, enable: boolean): Promise<void> => {
  const ok = await relay.setDeviceRelayEnabled(deviceId, enable);
  if (!ok) toast.error(relay.lastError || t("relay.actionFailed"));
};

const lastSyncLabel = computed(() => {
  if (!relay.lastSyncedAt) return "";
  return new Date(relay.lastSyncedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
});
</script>

<template>
  <SDialog v-model:open="relay.dialogOpen" :title="t('relay.title')" width="500px" destroy-on-close>
    <div v-if="!user.isLoggedIn" class="py-10 text-center text-sm text-on-surface-variant/60">
      {{ t("relay.needLogin") }}
    </div>

    <div v-else class="flex flex-col gap-4">
      <!-- 一起听冲突提示 -->
      <div
        v-if="togetherOccupied"
        class="rounded-lg bg-amber-500/12 px-3 py-2 text-xs text-amber-600 dark:text-amber-400"
      >
        {{ t("relay.pausedDuringTogether") }}
      </div>

      <SCard size="small" class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm font-medium text-on-surface">{{ t("relay.autoContinueTitle") }}</div>
          <div class="mt-0.5 text-xs text-on-surface-variant">
            {{ t("relay.autoContinueDesc") }}
          </div>
        </div>
        <SSwitch v-model="relay.autoContinueEnabled" :aria-label="t('relay.autoContinueTitle')" />
      </SCard>

      <!-- 自动上报开关 -->
      <SCard size="small" class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm font-medium text-on-surface">{{ t("relay.autoSubmitTitle") }}</div>
          <div class="mt-0.5 text-xs text-on-surface-variant">
            {{ t("relay.autoSubmitDesc") }}
          </div>
          <div v-if="lastSyncLabel" class="mt-1 text-[11px] text-primary">
            {{ t("relay.lastSynced", { time: lastSyncLabel }) }}
          </div>
        </div>
        <SSwitch v-model="relay.autoSubmitEnabled" :aria-label="t('relay.autoSubmitTitle')" />
      </SCard>

      <!-- 快速操作 -->
      <div class="flex flex-wrap items-center gap-2">
        <SButton
          type="primary"
          round
          :loading="relay.pulling"
          :disabled="togetherOccupied"
          @click="handlePull()"
        >
          <template #icon><IconLucideCloudDownload /></template>
          {{ t("relay.pullNow") }}
        </SButton>
        <SButton
          variant="secondary"
          round
          :loading="relay.submitting"
          :disabled="togetherOccupied"
          @click="handlePushNow"
        >
          <template #icon><IconLucideCloudUpload /></template>
          {{ t("relay.pushNow") }}
        </SButton>
        <div class="flex-1" />
        <SButton
          variant="ghost"
          circle
          size="small"
          :loading="relay.loadingDevices"
          @click="relay.refreshDevices()"
        >
          <template #icon><IconLucideRefreshCw /></template>
        </SButton>
      </div>

      <!-- 多端设备列表 -->
      <div class="flex flex-col gap-2">
        <div class="text-xs font-medium text-on-surface-variant">
          {{ t("relay.devicesTitle") }}
        </div>
        <div v-if="relay.loadingDevices && !relay.devices.length" class="py-6 text-center">
          <SLoading class="mx-auto text-2xl text-primary/70" />
        </div>
        <div
          v-else-if="!relay.devices.length"
          class="rounded-lg border border-dashed border-on-surface/12 py-6 text-center text-xs text-on-surface-variant/60"
        >
          {{ t("relay.noDevices") }}
        </div>
        <div v-else class="flex max-h-60 flex-col gap-2 overflow-y-auto pr-0.5">
          <div
            v-for="device in relay.devices"
            :key="device.id"
            class="flex items-center justify-between gap-3 rounded-lg border border-solid border-on-surface/10 px-3 py-2.5"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-medium text-on-surface">{{ device.name }}</div>
              <div class="text-xs text-on-surface-variant">
                {{ device.osType || device.groupName || device.id }}
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <SButton
                size="small"
                variant="secondary"
                :loading="relay.pulling"
                :disabled="togetherOccupied"
                @click="handlePull(device.id)"
              >
                {{ t("relay.continueFromDevice") }}
              </SButton>
              <SSwitch
                :model-value="device.enable"
                @update:model-value="handleToggleDevice(device.id, $event)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </SDialog>
</template>

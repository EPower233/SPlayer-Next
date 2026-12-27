<script setup lang="ts">
import type { EqualizerPreset, EqualizerSettings } from "@shared/types/settings";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import {
  EQ_PRESETS,
  EQ_PRESET_ORDER,
  applyEffectiveEqualizer,
  clearTrackEqualizerOverride,
  matchEqPreset,
  saveTrackEqualizerOverride,
  smartEqState,
  type BuiltinEqualizerPreset,
} from "@/services/smartEq";

defineProps<{ open: boolean }>();

const emit = defineEmits<{ "update:open": [value: boolean] }>();

const { t } = useI18n();
const settings = useSettingsStore();
const media = useMediaStore();

const presetOptions = computed(() =>
  EQ_PRESET_ORDER.map((key) => ({
    value: key,
    label: t(`equalizer.preset.${key}`),
  })),
);

const FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const FREQ_LABELS = FREQUENCIES.map((f) => (f >= 1000 ? `${f / 1000}k` : `${f}`));

const BAND_MIN = -15;
const BAND_MAX = 15;
const PREAMP_MIN = -12;
const PREAMP_MAX = 12;

const pendingEqualizer = shallowRef<EqualizerSettings>();
const equalizer = computed(() => pendingEqualizer.value ?? settings.system.player.equalizer);
const bandPreview = reactive<Partial<Record<number, number>>>({});
const preampPreview = ref<number>();

const currentTrack = computed(() => media.track);
const isUsingRuntimeCurve = computed(
  () =>
    equalizer.value.enabled &&
    (smartEqState.mode === "smart" || smartEqState.mode === "track-override"),
);

const displayBands = computed(() =>
  isUsingRuntimeCurve.value ? smartEqState.bands : equalizer.value.bands,
);
const displayPreamp = computed(() =>
  isUsingRuntimeCurve.value ? smartEqState.preamp : equalizer.value.preamp,
);
const localBands = computed(() =>
  displayBands.value.map((gain, index) => bandPreview[index] ?? gain),
);
const localPreamp = computed(() => preampPreview.value ?? displayPreamp.value);

const enabled = computed({
  get: () => equalizer.value.enabled,
  set: (value: boolean) => void saveEqualizer({ enabled: value }),
});

const smartEnabled = computed({
  get: () => Boolean(equalizer.value.smartEnabled),
  set: (value: boolean) =>
    void saveEqualizer({ smartEnabled: value, ...(value ? { enabled: true } : {}) }),
});

const currentPreset = computed<EqualizerPreset>(() =>
  isUsingRuntimeCurve.value ? smartEqState.preset : equalizer.value.preset,
);

const statusSummary = computed(() => {
  if (!enabled.value) return "";
  if (smartEqState.loading) return t("equalizer.smart.matching");
  if (smartEqState.mode === "track-override") return t("equalizer.smart.trackOverrideActive");
  if (smartEqState.mode === "smart") {
    const presetLabel = t(`equalizer.preset.${smartEqState.preset}`);
    const sourceKey =
      smartEqState.source === "ncm-smart"
        ? "equalizer.smart.sourceNcm"
        : smartEqState.source === "wiki-genre"
          ? "equalizer.smart.sourceWiki"
          : "equalizer.smart.sourceLocal";
    return t("equalizer.smart.matchedSummary", {
      preset: presetLabel,
      source: t(sourceKey),
    });
  }
  if (smartEnabled.value) return t("equalizer.smart.fallbackManual");
  return "";
});

/**
 * 将频段、预设和前级作为一份配置保存，等待期间保留最新选择
 * @param changes - 此次编辑的均衡器字段
 */
const saveEqualizer = async (changes: Partial<EqualizerSettings>): Promise<void> => {
  const next: EqualizerSettings = {
    ...equalizer.value,
    ...changes,
    bands: [...(changes.bands ?? equalizer.value.bands)],
  };
  pendingEqualizer.value = next;
  try {
    await settings.setSystem("player.equalizer", next);
    await applyEffectiveEqualizer(currentTrack.value);
  } finally {
    if (pendingEqualizer.value === next) pendingEqualizer.value = undefined;
  }
};

/**
 * 切换预设并同时应用它的频段
 * 智能模式或单曲记忆生效时，选预设直接作为当前曲目的专属 EQ
 * @param key - 选择的预设
 */
const applyPreset = (key: EqualizerPreset): void => {
  if (!enabled.value) return;
  const bands =
    key === "custom" ? [...localBands.value] : [...EQ_PRESETS[key as BuiltinEqualizerPreset]];
  if (currentTrack.value && (smartEnabled.value || smartEqState.hasTrackOverride)) {
    void saveTrackEqualizerOverride(currentTrack.value, key, bands, localPreamp.value);
    return;
  }
  void saveEqualizer(key === "custom" ? { preset: key } : { preset: key, bands });
};

/**
 * 保存松手时的频段值，其他仍在拖动的频段留作预览
 * @param index - 频段索引
 * @param value - 松手时的增益
 */
const onBandCommit = (index: number, value: number): void => {
  const bands = [...displayBands.value];
  bands[index] = value;
  const preset = matchEqPreset(bands);
  if (currentTrack.value && (smartEnabled.value || smartEqState.hasTrackOverride)) {
    void saveTrackEqualizerOverride(currentTrack.value, preset, bands, localPreamp.value);
  } else {
    void saveEqualizer({ bands, preset });
  }
  delete bandPreview[index];
};

/**
 * 保存松手时的前级增益
 * @param value - 松手时的前级增益
 */
const onPreampCommit = (value: number): void => {
  if (currentTrack.value && (smartEnabled.value || smartEqState.hasTrackOverride)) {
    void saveTrackEqualizerOverride(
      currentTrack.value,
      currentPreset.value,
      displayBands.value,
      value,
    );
  } else {
    void saveEqualizer({ preamp: value });
  }
  preampPreview.value = undefined;
};

const formatDb = (value: number): string => {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}dB`;
};

/** 记住当前歌曲专属 EQ */
const handleSaveTrackEq = (): void => {
  if (!enabled.value || !currentTrack.value) return;
  void saveTrackEqualizerOverride(
    currentTrack.value,
    currentPreset.value,
    localBands.value,
    localPreamp.value,
  );
};

/** 清除当前歌曲专属 EQ，恢复智能或全局预设 */
const handleClearTrackEq = (): void => {
  if (!currentTrack.value) return;
  void clearTrackEqualizerOverride(currentTrack.value);
};

/** 同时恢复频段和前级的默认值 */
const handleReset = (): void => {
  if (!enabled.value) return;
  if (currentTrack.value && smartEqState.hasTrackOverride) {
    void clearTrackEqualizerOverride(currentTrack.value);
    return;
  }
  void saveEqualizer({ preset: "flat", bands: [...EQ_PRESETS.flat], preamp: 0 });
};
</script>

<template>
  <SDialog
    :open="open"
    :title="t('equalizer.title')"
    width="580px"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <span class="text-sm text-on-surface-variant">
          {{ t("equalizer.preset.label") }}
        </span>
        <div class="w-42">
          <SSelect
            :model-value="currentPreset"
            :options="presetOptions"
            :disabled="!enabled"
            @update:model-value="applyPreset($event as EqualizerPreset)"
          />
        </div>
        <div class="flex items-center gap-2 ml-1">
          <span class="text-sm text-on-surface-variant">
            {{ t("equalizer.smart.label") }}
          </span>
          <SSwitch :model-value="smartEnabled" @update:model-value="smartEnabled = $event" />
        </div>
        <div class="flex-1" />
        <SSwitch :model-value="enabled" @update:model-value="enabled = $event" />
      </div>

      <div
        v-if="enabled && (statusSummary || currentTrack)"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low/70 px-3 py-2 text-xs text-on-surface-variant"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="truncate">
            {{ statusSummary || t("equalizer.smart.tip") }}
          </span>
        </div>
        <div v-if="currentTrack" class="flex items-center gap-1.5 shrink-0">
          <SButton
            v-if="smartEqState.hasTrackOverride"
            size="small"
            variant="secondary"
            @click="handleClearTrackEq"
          >
            {{ t("equalizer.smart.clearTrack") }}
          </SButton>
          <SButton v-else size="small" variant="secondary" @click="handleSaveTrackEq">
            {{ t("equalizer.smart.rememberTrack") }}
          </SButton>
        </div>
      </div>

      <SCard
        class="flex items-stretch gap-1 transition-opacity"
        :class="enabled ? '' : 'opacity-50 pointer-events-none'"
      >
        <div class="flex-1 flex flex-col items-center gap-2 min-w-0">
          <div class="text-xs text-on-surface-variant/70 tabular-nums h-4">
            {{ formatDb(localPreamp) }}
          </div>
          <div class="h-40 w-full flex justify-center">
            <SSlider
              :model-value="localPreamp"
              :min="PREAMP_MIN"
              :max="PREAMP_MAX"
              :step="0.5"
              :show-popover="false"
              vertical
              center-fill
              :thumb-size="16"
              :track-height="5"
              @change="preampPreview = $event"
              @update:model-value="onPreampCommit"
            >
              <template #popover="{ value }">{{ formatDb(value) }}</template>
            </SSlider>
          </div>
          <div class="text-xs text-on-surface-variant whitespace-nowrap">
            {{ t("equalizer.preamp") }}
          </div>
        </div>
        <SDivider vertical class="!h-auto self-stretch mx-1.5" />
        <div
          v-for="(label, index) in FREQ_LABELS"
          :key="label"
          class="flex-1 flex flex-col items-center gap-2 min-w-0"
        >
          <div class="text-xs text-on-surface-variant/70 tabular-nums h-4">
            {{ formatDb(localBands[index]) }}
          </div>
          <div class="h-40 w-full flex justify-center">
            <SSlider
              :model-value="localBands[index]"
              :min="BAND_MIN"
              :max="BAND_MAX"
              :step="0.5"
              :show-popover="false"
              vertical
              center-fill
              :thumb-size="16"
              :track-height="5"
              @change="bandPreview[index] = $event"
              @update:model-value="onBandCommit(index, $event)"
            >
              <template #popover="{ value }">{{ formatDb(value) }}</template>
            </SSlider>
          </div>
          <div class="text-xs text-on-surface-variant tabular-nums">{{ label }}</div>
        </div>
      </SCard>
    </div>

    <template #footer="{ close }">
      <SButton variant="secondary" :disabled="!enabled" @click="handleReset">
        {{ t("common.reset") }}
      </SButton>
      <SButton type="primary" @click="close">{{ t("common.close") }}</SButton>
    </template>
  </SDialog>
</template>

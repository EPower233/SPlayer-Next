/**
 * NCM 跨端播放接力协议（PlayContinue / relay/*）
 * 对齐 Android 9.6.48 `v6/m.java` 接口定义，写接口禁用自动重试
 */

import { createAndroidOption } from "../core/option";
import type { NeteaseModule } from "../core/types";

export const RELAY_MODULE_NAMES = [
  "relay_config_get",
  "relay_setting_show",
  "relay_setting_update",
  "relay_songlist_submit",
  "relay_play_state_submit",
  "relay_play_pull",
] as const;

const relay_config_get: NeteaseModule = (query, request) =>
  request("/api/relay/config/get", {}, createAndroidOption(query));

const relay_setting_show: NeteaseModule = (query, request) =>
  request(
    "/api/relay/setting/show",
    {
      all: query.all ?? true,
      settingKey: String(query.settingKey ?? "RELAY_SWITCH"),
    },
    createAndroidOption(query),
  );

const relay_setting_update: NeteaseModule = (query, request) =>
  request(
    "/api/relay/setting/update",
    {
      targetDeviceId: String(query.targetDeviceId ?? ""),
      enable: Boolean(query.enable),
      settingKey: String(query.settingKey ?? "RELAY_SWITCH"),
    },
    { ...createAndroidOption(query), retry: false },
  );

const relay_songlist_submit: NeteaseModule = (query, request) => {
  const payload =
    typeof query.songListSubmitReq === "string"
      ? query.songListSubmitReq
      : JSON.stringify(query.songListSubmitReq ?? {});
  return request(
    "/api/relay/songlist/submit",
    { songListSubmitReq: payload },
    { ...createAndroidOption(query), retry: false },
  );
};

const relay_play_state_submit: NeteaseModule = (query, request) => {
  const payload =
    typeof query.playStateSubmitReq === "string"
      ? query.playStateSubmitReq
      : JSON.stringify(query.playStateSubmitReq ?? {});
  return request(
    "/api/relay/play/state/submit",
    { playStateSubmitReq: payload },
    { ...createAndroidOption(query), retry: false },
  );
};

const relay_play_pull: NeteaseModule = (query, request) => {
  const data: Record<string, unknown> = {};
  if (query.targetDeviceId) data.targetDeviceId = String(query.targetDeviceId);
  if (query.sessionId) data.sessionId = String(query.sessionId);
  if (query.resourceId) data.resourceId = String(query.resourceId);
  if (query.resourceType) data.resourceType = String(query.resourceType);
  return request("/api/relay/play/pull", data, createAndroidOption(query));
};

export const relayModules: Record<(typeof RELAY_MODULE_NAMES)[number], NeteaseModule> = {
  relay_config_get,
  relay_setting_show,
  relay_setting_update,
  relay_songlist_submit,
  relay_play_state_submit,
  relay_play_pull,
};

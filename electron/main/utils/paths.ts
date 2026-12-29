import { app } from "electron";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { PORTABLE_DATA_DIR } from "@shared/constants/product";
import type { AutoMixComponentId } from "@shared/types/automix";

/**
 * 解析并初始化便携模式
 *
 * 仅在 Windows 打包版识别 .portable 和本版本的便携目录。
 * 原版的 UserData 不参与探测，避免两套配置、登录态和曲库混用
 * @returns 是否处于便携模式
 */
const resolvePortableMode = (): boolean => {
  if (!app.isPackaged || process.platform !== "win32") return false;
  const exeDir = path.dirname(app.getPath("exe"));
  const sentinelPath = path.join(exeDir, ".portable");
  const portableUserData = path.join(exeDir, PORTABLE_DATA_DIR);
  if (!existsSync(sentinelPath) && !existsSync(portableUserData)) return false;
  if (!existsSync(portableUserData)) mkdirSync(portableUserData, { recursive: true });
  app.setPath("userData", portableUserData);
  app.setPath("sessionData", portableUserData);
  process.env.SPLAYER_NCM_PORTABLE = "1";
  return true;
};

/** 当前是否以便携模式运行 */
export const isPortableMode = resolvePortableMode();

/**
 * 统一数据根目录
 *
 * 所有应用自定义数据（配置 / 数据库 / 缓存 / 日志 / 插件）集中存放于此，
 * 与 Chromium 自建的 Cache/ GPUCache/ 等隔开，便于备份与后续便携版整体迁移。
 * 仅需改这一处即可整体改变数据落点（如便携版指向 exe 同级目录）。
 */
export const dataRoot = path.join(app.getPath("userData"), "app-data");

/** 配置目录：settings.json / streaming.json / lastfm.json */
export const configDir = path.join(dataRoot, "config");

/** 数据库目录：library.db */
export const databaseDir = path.join(dataRoot, "database");

/** 默认缓存根目录：covers / artists / backgrounds / songs */
export const defaultCacheDir = path.join(dataRoot, "cache");

/** 日志根目录：应用日志 + native/ */
export const logsDir = path.join(dataRoot, "logs");

/** 插件根目录：scripts / data / logs */
export const pluginsDir = path.join(dataRoot, "plugins");

/** 用户手动下载的模型和独立推理运行时 */
export const modelsDir = path.join(dataRoot, "models");

/** 人声调节独立下载的双轨模型 */
export const vocalModelDir = path.join(modelsDir, "vocal-balance", "mdx9482-v1");

/** AutoMix 各组件独立的安装目录，升级某组件只改它的目录，其余组件已安装的文件继续有效 */
export const automixDirs: Record<AutoMixComponentId, string> = {
  beat: path.join(modelsDir, "automix-v2", "beat"),
  demucs: path.join(modelsDir, "automix-v2", "demucs"),
  runtime: path.join(modelsDir, "automix-v2", "runtime"),
};

/** 有界分离窗口缓存，首次分析时回收上一会话 */
export const automixCacheDir = path.join(defaultCacheDir, "automix");

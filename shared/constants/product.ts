/** 与 SPlayer-Next 并存时，系统注册、便携数据和发布源均使用独立标识 */
export const APP_ID = "io.github.epower233.splayerncm";
export const PRODUCT_NAME = "SPlayer NCM";
export const PORTABLE_DATA_DIR = "UserData-NCM";
export const RELEASE_REPO = { owner: "EPower233", repo: "SPlayer-Next" } as const;
export const PROJECT_URL = `https://github.com/${RELEASE_REPO.owner}/${RELEASE_REPO.repo}`;

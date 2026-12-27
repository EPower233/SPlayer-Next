/** 响应统一结构 */
export interface RequestResponse {
  status: number;
  body: Record<string, unknown>;
  cookie: string[];
}

/** 还原跟听参与标识的十进制原文，避免大整数在 JSON 解析后丢失精度 */
export const reviveFollowId = (
  key: string,
  value: unknown,
  context?: { source?: string },
): unknown => {
  if (key !== "relatedUniqueId" || typeof value !== "number") return value;
  if (context?.source && /^\d+$/.test(context.source)) return context.source;
  return Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
};

/** 非 200 响应抛出的错误 */
export class NeteaseRequestError extends Error {
  readonly response: RequestResponse;

  /**
   * 保留服务端业务结果，供调用方识别失败原因
   * @param response - 未成功的请求响应
   */
  constructor(response: RequestResponse) {
    const body = response.body as { code?: number | string; msg?: string; message?: string };
    const code = body?.code ?? response.status;
    const msg = body?.msg ?? body?.message ?? "";
    super(msg ? `netease ${code}: ${msg}` : `netease ${code}`);
    this.name = "NeteaseRequestError";
    this.response = response;
  }
}

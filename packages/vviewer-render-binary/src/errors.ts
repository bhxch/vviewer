/**
 * binary 域错误码单源（design 2026-11-28 L1-L9 M21/M40/§5.1，plan Task 5）：
 * render-binary 包主线程 throw 链的码清单 + 运行时收窄守卫 + 三行构造器（形态照
 * vviewer-core tree/errors.ts 先例，per-package 自持码清单，不建跨包错误基建包）。
 * 本文件只产码与码身份——**不持显示文案**：各码的用户文案 = 双端 catalogs
 * `errors.binary.*` 键值（apps/web src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、
 * vscode src/i18n/catalogs/{zh-CN,en}.ts），zh 值与被替换的原中文串逐字节等价
 * （frontend-conventions §3.2）；包保持零 i18n 依赖，译文经 core
 * dispatch/errors.ts 的 setCodedErrorText 注入缝求值。
 *
 * worker 面（M40 枚举结论，判据链记 docs/e2e/binary-hex-archive.md 备注 + 任务报告）：
 * binary.worker.ts 两处协议违约断言（单发任务类型穷尽守卫 / search-chunk 错位回灌）
 * 经 rg 消费链判定**不进 DOM 错误面**（前者分支生产不可达且 message 被 structReady
 * catch 吞为固定兜底串；后者错误帧在 client.ts:96-102 被 onDone 无 error 收尾丢弃）
 * ——按 M21 剔除原则英文缺省，不入本清单。
 *
 * HexSourceRangeError 收编（Task 3 RemoteComputeError 先例）：类保留 + 构造体内补挂
 * code/params；`binary.range-less-response` 为**结构身份码不上键**（message 消费面
 * 是 adoptFull 全量切换内部控制流，同 dispatch.read-failed / compute.remote-failed
 * 裁决——上键无消费面，键面虚胖）。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/** binary 域码清单（主线程 2 处中文 throw + HexSourceRangeError 结构身份码）。 */
export const BINARY_ERROR_CODES = [
  // renderHex 调用违约断言（hex.ts；消费链：hexRenderer.render reject → dispatcher
  // generic → 错误卡——错误卡面可达，zh 值与原串逐字节等价备缝求值）
  'binary.render-ctx-size-unknown',
  // client dispose 时在途请求的拒绝错误（client.ts；消费链 parseStruct reject，
  // 生产面由 structReady catch 吞为固定兜底串——Error 对象路径挂码零风险）
  'binary.client-disposed',
  // HexSourceRangeError 结构身份码（不上键：adoptFull 内部消费，见文件头注记）
  'binary.range-less-response'
] as const;

export type BinaryErrorCode = (typeof BINARY_ERROR_CODES)[number];

export function isBinaryError(
  e: unknown
): e is Error & { code: BinaryErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, BINARY_ERROR_CODES);
}

/** binary 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function binaryError(
  code: BinaryErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: BinaryErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: BinaryErrorCode; params?: ErrorParams };
}

// ---------- 内部实现 ----------

/** 有码 Error 构造内核（tree/errors.ts 同款三行模板 + cause 透传；message 兜底 = code）。 */
function codedError(code: string, params: ErrorParams | undefined, cause: unknown): Error {
  const e = cause !== undefined ? new Error(code, { cause }) : new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: ErrorParams }).params = params;
  return e;
}

/** 码身份判定内核（tree/errors.ts 同款：Error 实例 + code 为域清单成员）。 */
function isCodedErrorOf(e: unknown, codes: readonly string[]): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return e instanceof Error && typeof code === 'string' && (codes as readonly string[]).includes(code);
}

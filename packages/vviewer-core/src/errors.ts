/**
 * compute / search / dispatch / registry 四域错误码单源（design 2026-11-28 L1-L9
 * M21/M22，plan Task 3）：码清单 + 运行时收窄守卫 + 三行构造器（形态照 tree/errors.ts
 * 先例，per-package 自持码清单，不建跨包错误基建包）。本文件只产码与码身份——**不持
 * 显示文案**：各码的用户文案 = 双端 catalogs `errors.<domain>.<code>` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）；core 保持零 i18n
 * 依赖，译文经 dispatch/errors.ts 的 setCodedErrorText 注入缝求值（M22）。
 *
 * 域面裁决（M21）：
 * - compute/search 码的 throw 进 router 折叠面（runRouted errorText 只保 message），
 *   现行消费面（renderCode RemoteComputeError 卡、GlobalSearchPanel status）不经
 *   errorMessageOf——目录键先落（码→文案映射单源），消费面升级时零目录改动。
 * - `dispatch.read-failed`（DispatchReadError）与 `compute.remote-failed`
 *   （RemoteComputeError）**不上键**：二者的 message 承载底层具体错误（读失败卡须
 *   显示底层码的译文而非泛化串），若上键则缝求值会擦除 detail——码仅作结构身份，
 *   键缺回落 message（errorMessageOf 既有语义，行为零回归）。
 * - registry 域为启动期断言（M21 剔除面）：`registry.duplicate-extension` 附码作
 *   结构身份，不上键、不进 catalogs（加载期崩 app 属开发期错误，不经 DOM 错误面）。
 */

import type { ErrorParams } from './tree/errors';

// ---------- compute 域（compute/remote.ts decode + RemoteComputeError）----------

export const COMPUTE_ERROR_CODES = [
  'compute.response-not-object',
  'compute.captures-missing',
  'compute.intervals-missing',
  'compute.interval-malformed',
  'compute.capture-index-out-of-range',
  'compute.remote-failed'
] as const;

export type ComputeErrorCode = (typeof COMPUTE_ERROR_CODES)[number];

export function isComputeError(e: unknown): e is Error & { code: ComputeErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, COMPUTE_ERROR_CODES);
}

/** compute 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function computeError(
  code: ComputeErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: ComputeErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: ComputeErrorCode; params?: ErrorParams };
}

// ---------- search 域（compute/search.ts grep 链）----------

export const SEARCH_ERROR_CODES = [
  'search.invalid-regex',
  'search.http-failed',
  'search.no-stream'
] as const;

export type SearchErrorCode = (typeof SEARCH_ERROR_CODES)[number];

export function isSearchError(e: unknown): e is Error & { code: SearchErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, SEARCH_ERROR_CODES);
}

/** search 有码错误构造器（形态同 computeError）。 */
export function searchError(
  code: SearchErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: SearchErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: SearchErrorCode; params?: ErrorParams };
}

// ---------- dispatch 域（dispatcher.ts 选路/调用方违约 + DispatchReadError）----------

export const DISPATCH_ERROR_CODES = [
  'dispatch.unsupported-type',
  'dispatch.unsupported-ext',
  'dispatch.buffer-or-read-required',
  'dispatch.read-failed'
] as const;

export type DispatchErrorCode = (typeof DISPATCH_ERROR_CODES)[number];

export function isDispatchError(e: unknown): e is Error & { code: DispatchErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, DISPATCH_ERROR_CODES);
}

/** dispatch 有码错误构造器（形态同 computeError）。 */
export function dispatchError(
  code: DispatchErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: DispatchErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: DispatchErrorCode; params?: ErrorParams };
}

// ---------- registry 域（registry/registry.ts install 冲突；启动期断言，M21 剔除面）----------

export const REGISTRY_ERROR_CODES = ['registry.duplicate-extension'] as const;

export type RegistryErrorCode = (typeof REGISTRY_ERROR_CODES)[number];

export function isRegistryError(e: unknown): e is Error & { code: RegistryErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, REGISTRY_ERROR_CODES);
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

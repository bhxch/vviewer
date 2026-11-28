/**
 * foreign 域错误码单源（design 2026-11-28 L1-L9 M21/§5.1，plan Task 5）：
 * render-foreign 包（bridge）1 处中文 throw 的码清单 + 运行时收窄守卫 + 三行构造器
 * （形态照 vviewer-core tree/errors.ts 先例，per-package 自持码清单，不建跨包错误
 * 基建包）。本文件只产码与码身份——**不持显示文案**：各码的用户文案 = 双端
 * catalogs `errors.foreign.*` 键值（apps/web src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、
 * vscode src/i18n/catalogs/{zh-CN,en}.ts），zh 值与被替换的原中文串逐字节等价
 * （frontend-conventions §3.2）；包保持零 i18n 依赖，译文经 core
 * dispatch/errors.ts 的 setCodedErrorText 注入缝求值（render throw → dispatcher
 * 错误卡）。
 *
 * TypeError 身份保留：bridge.ts 的参数校验 throw 保持 TypeError 实例（bridge.test
 * instanceof 锚 + 调用违约语义），码/params 以字段补挂（HexSourceRangeError 收编
 * 同款「保留类 + 补挂」形态）。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/** foreign 域码清单（1 处中文 throw / 1 码）。 */
export const FOREIGN_ERROR_CODES = [
  // foreign render 参数校验违约（bridge.ts wrapFileViewerRenderer render 入口守卫）
  'foreign.render-args-incomplete'
] as const;

export type ForeignErrorCode = (typeof FOREIGN_ERROR_CODES)[number];

export function isForeignError(
  e: unknown
): e is Error & { code: ForeignErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, FOREIGN_ERROR_CODES);
}

/** foreign 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function foreignError(
  code: ForeignErrorCode,
  params?: ErrorParams
): Error & { code: ForeignErrorCode; params?: ErrorParams } {
  return codedError(code, params) as Error & { code: ForeignErrorCode; params?: ErrorParams };
}

// ---------- 内部实现 ----------

/** 有码 Error 构造内核（tree/errors.ts 同款三行模板；message 兜底 = code）。 */
function codedError(code: string, params: ErrorParams | undefined): Error {
  const e = new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: ErrorParams }).params = params;
  return e;
}

/** 码身份判定内核（tree/errors.ts 同款：Error 实例 + code 为域清单成员）。 */
function isCodedErrorOf(e: unknown, codes: readonly string[]): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return e instanceof Error && typeof code === 'string' && (codes as readonly string[]).includes(code);
}

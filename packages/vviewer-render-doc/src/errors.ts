/**
 * doc 域错误码单源（design 2026-11-28 L1-L9 M21/§5.1，plan Task 5；doc.pdf-encrypted
 * 为 2026-12-23 残余收口批 Task 16 B-17 补——pdf 加密面上行）：
 * render-doc 包（pdf/pptx/ooxml）throw/错误面重写点的码清单 + 运行时收窄守卫 + 三行
 * 构造器（形态照 vviewer-core tree/errors.ts 先例，per-package 自持码清单，不建
 * 跨包错误基建包）。本文件只产码与码身份——**不持显示文案**：各码的用户文案 =
 * 双端 catalogs `errors.doc.*` 键值（apps/web src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、
 * vscode src/i18n/catalogs/{zh-CN,en}.ts），zh 值与被替换的原中文串逐字节等价
 * （frontend-conventions §3.2）；包保持零 i18n 依赖，译文经 core
 * dispatch/errors.ts 的 setCodedErrorText 注入缝求值（渲染器 throw → dispatcher
 * 错误卡 / M1 读失败重抛路径，双面均经 errorMessageOf）。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/** doc 域码清单（3 处中文 throw + pdf 加密面 / 4 码）。 */
export const DOC_ERROR_CODES = [
  // pdf M1 读失败门的 nullish 兜底（pdf.ts onReadFailure 非 Error 载荷防御分支；
  // 重抛路径须携码保真——见 pdf.ts catch 的有码直抛分支）
  'doc.pdf-read-window-failed',
  // pptx 幻灯片部件缺失（pptx.ts render 早失败）
  'doc.pptx-invalid',
  // docx OOXML（ZIP）签名早失败（ooxml.ts assertZipSignature——签名改码参传入，
  // 原 {kind} 插值面单一调用方（docx），中文主题词不作 params 防 en 泄汉字）
  'doc.docx-not-ooxml',
  // pdf 口令保护文件（pdf.ts catch：loadingTask 无 onPassword 回调 → pdfjs
  // PasswordException——原样重抛以裸英文「No password given」上错误卡。改挂码上行；
  // 口令输入为非目标（残余收口 spec §6.2 B-17 处置），错误卡明示不支持输入密码）
  'doc.pdf-encrypted'
] as const;

export type DocErrorCode = (typeof DOC_ERROR_CODES)[number];

export function isDocError(e: unknown): e is Error & { code: DocErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, DOC_ERROR_CODES);
}

/** doc 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function docError(
  code: DocErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: DocErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: DocErrorCode; params?: ErrorParams };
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

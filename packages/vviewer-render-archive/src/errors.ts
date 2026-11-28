/**
 * archive 域错误码单源（design 2026-11-28 L1-L9 M21/§5.1，plan Task 5）：
 * render-archive 包（zipStore/libarchiveStore）主线程 throw 链的码清单 + 运行时
 * 收窄守卫 + 三行构造器（形态照 vviewer-core tree/errors.ts 先例，per-package
 * 自持码清单，不建跨包错误基建包）。本文件只产码与码身份——**不持显示文案**：
 * 各码的用户文案 = 双端 catalogs `errors.archive.*` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）；包保持零 i18n
 * 依赖，译文经 core dispatch/errors.ts 的 setCodedErrorText 注入缝求值。
 *
 * worker 面（M40 枚举结论，见 docs/e2e/binary-hex-archive.md 备注）：本包无我方
 * 代码在 worker 执行面 throw——libarchive.js（第三方）在其 worker 内抛英文 message，
 * 结构化克隆上行后由主线程 normalizeLibarchiveError（libarchiveStore.ts）统一转写
 * 挂码，worker 通道无需 code/params 扩帧。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/**
 * archive 域码清单（主线程 22 处中文 throw / 17 码）：zip 中心目录自解析（BUG-12）、
 * 输入上限、深度链、条目读取与 libarchive 归一转换（加密/已关闭/格式/超时）。
 * 同语义校验共码（entry-encrypted/path-not-found 等三处两处复用）；zip/归档两
 * oversize 文案主题词不同（'zip'/'归档'）分两码——中文主题词不作 params（en 面
 * 泄汉字），en 直译逐键独立。
 */
export const ARCHIVE_ERROR_CODES = [
  // 加密条目拦截（zipStore normalizeZipError + 混合包 read、libarchiveStore normalize）
  'archive.entry-encrypted',
  // zip 中心目录自解析（parseZipCentralDirectory；产出被 createEncryptedZipStore
  // catch 换回 jszip 原错误——内部控制流码，键值与原串逐字节等价备缝求值）
  'archive.zip-central-directory-missing',
  'archive.zip64-encrypted-unsupported',
  'archive.zip-central-directory-corrupt',
  // 输入大小上限（两 store 各自文案：'zip 超过' / '归档超过'——主题词不同分两码）
  'archive.zip-oversize',
  'archive.archive-oversize',
  // 条目读取面（zipStore/libarchiveStore read 共语义共码）
  'archive.dir-entry-unreadable',
  'archive.nesting-depth-exceeded',
  'archive.path-not-found',
  // libarchive 归一转换（normalizeLibarchiveError）
  'archive.store-closed',
  'archive.format-unrecognized',
  'archive.format-unrecognized-or-empty',
  // libarchive 全包拒绝与超时面（withTimeout 超时由错误工厂构造，非 message 拼串）
  'archive.whole-encrypted',
  'archive.open-timeout',
  'archive.encrypt-check-timeout',
  'archive.list-timeout',
  'archive.extract-timeout'
] as const;

export type ArchiveErrorCode = (typeof ARCHIVE_ERROR_CODES)[number];

export function isArchiveError(
  e: unknown
): e is Error & { code: ArchiveErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, ARCHIVE_ERROR_CODES);
}

/** archive 有码错误构造器（message 兜底 = code；cause 透传保留底层失败链）。 */
export function archiveError(
  code: ArchiveErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: ArchiveErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: ArchiveErrorCode; params?: ErrorParams };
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

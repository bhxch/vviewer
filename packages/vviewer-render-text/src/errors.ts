/**
 * text 域错误码单源（design 2026-11-28 L1-L9 M23/§5.1，plan Task 4）：render-text
 * 包 22 处中文 throw 的码清单 + 运行时收窄守卫 + 三行构造器（形态照
 * vviewer-core tree/errors.ts 先例，per-package 自持码清单，不建跨包错误基建包）。
 * 本文件只产码与码身份——**不持显示文案**：各码的用户文案 = 双端 catalogs
 * `errors.text.*` 键值（apps/web src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、
 * vscode src/i18n/catalogs/{zh-CN,en}.ts），zh 值与被替换的原中文串逐字节等价
 * （frontend-conventions §3.2）；包保持零 i18n 依赖，译文经 core
 * dispatch/errors.ts 的 setCodedErrorText 注入缝求值（mountsSync.ts / assemble.ts
 * 双端注入装配行已随 L6 阶段一在位）。
 *
 * 上屏缝保留（M23）：setDegradedCardTitle/DetailText（code/index.ts:242,273）与
 * setDiagramFailureCard 族 / setDiagramOversizeCard 族（diagramFile.ts:200,214,229 等）
 * 六条直接上屏句式缝不在本批范围（e2e b-diagram-file.spec.ts 中文锚依赖）——
 * setter 与码双通道仅对本清单 15 码封闭，不新增漂移面。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/** text 域码清单（22 处 throw + kroki/official 回退文案 2 码 / 17 码：同语义校验共码，前缀差异经 {label} params） */
export const TEXT_ERROR_CODES = [
  // 块流构造与坐标校验（blockStream.ts / textWindow.ts；{label} = 'blockStream' | 'textWindow'）
  'text.block-size-invalid',
  'text.max-blocks-invalid',
  // 块流取数面（blockStream.ts）
  'text.block-out-of-range',
  'text.block-not-ready',
  'text.block-short-read',
  'text.block-index-invalid',
  'text.block-beyond-end',
  'text.block-past-eof',
  // 行索引构造校验（codeIndexStream.ts / jsonl/indexStream.ts——两模块校验语义不同
  // [code 档接受 Infinity、jsonl 档不接受]，分码不并档）
  'text.code-max-line-bytes-invalid',
  'text.jsonl-max-line-bytes-invalid',
  // 行索引外来 state 断言（{label} = 'advanceCodeIndex' | 'finishCodeIndex' |
  // 'advanceJsonlIndex' | 'finishJsonlIndex'）
  'text.index-state-invalid',
  // 图表文件渲染链（diagramFile.ts；:392/:402 为降级链内部控制流、:413 经 math 档
  // rethrow 上 showSourceFallback 面、:654 为装配期 fail-fast）
  'text.diagram-server-no-svg',
  'text.diagram-kroki-no-svg',
  'text.diagram-empty-result',
  'text.diagram-type-unknown',
  // kroki img error 回退终态文案（diagramFile.ts mountKroki fallToSource——closure
  // Task 12 扩展 A，T4 漏网补码：face 直达 .vv-error-detail，经 errorMessageOf 缝
  // 求值 zh 目录值 errors.text.kroki-*；officialTried 两跳形态为独立码）
  'text.kroki-failed',
  'text.kroki-official-failed'
] as const;

export type TextErrorCode = (typeof TEXT_ERROR_CODES)[number];

export function isTextError(e: unknown): e is Error & { code: TextErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, TEXT_ERROR_CODES);
}

/** text 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function textError(
  code: TextErrorCode,
  params?: ErrorParams
): Error & { code: TextErrorCode; params?: ErrorParams } {
  return codedError(code, params) as Error & { code: TextErrorCode; params?: ErrorParams };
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

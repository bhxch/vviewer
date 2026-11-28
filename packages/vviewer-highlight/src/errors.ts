/**
 * highlight 域错误码单源（design 2026-11-28 L1-L9 M21/M40/§5.1，plan Task 6）：
 * per-package 自持码清单（形态照 tree/errors.ts 先例，不建跨包错误基建包）。
 * 本文件只产码与码身份——**不持显示文案**。
 *
 * 本域现状只有一枚结构身份码：HighlightCanceledError（client.ts）收编补挂
 * `highlight.canceled`（T3 RemoteComputeError / T5 HexSourceRangeError 先例：
 * 类与 instanceof 消费保留，code 字段对齐新形态）。**不上键**（双端 catalogs 无
 * `errors.highlight.canceled`）：取消错误在全部消费点被身份识别后静默丢弃
 * （render-text renderCode/renderCodeWindowed 以 name==='HighlightCanceled' 判定
 * tab 切换静默；markdown-highlight-worker fence 桥 instanceof 重抛交管线静默跳块；
 * computeRouter 折叠面经 encodeCanceled/isCanceledMessage 重建后同路静默）——
 * message 永不进 DOM，上键即虚胖。
 *
 * M21/M40 枚举结论（判据链钉 docs/e2e/code-highlight-degrade.md §7 与
 * task-6-report.md）：client.ts 8 处 reject、core-parse.ts:220 配置断言、
 * queries.ts:75,145 循环继承——消费链全部终于 console 留痕 + hljs 兜底/静默空，
 * 不进 DOM 错误面，按 M21 剔除改英文缺省不上键；worker.ts:39,119 错误帧维持
 * string 形态**不扩帧**（worker 执行面无进 DOM 对象，扩帧无消费方）。
 */

/** highlight 域码清单（1 码：HighlightCanceledError 结构身份，不上键）。 */
export const HIGHLIGHT_ERROR_CODES = ['highlight.canceled'] as const;

export type HighlightErrorCode = (typeof HIGHLIGHT_ERROR_CODES)[number];

/** highlight 域码身份判定（Error 实例 + code 为域清单成员）。 */
export function isHighlightErrorCode(v: unknown): v is HighlightErrorCode {
  return typeof v === 'string' && (HIGHLIGHT_ERROR_CODES as readonly string[]).includes(v);
}

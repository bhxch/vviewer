// code/uiTexts.ts — L1 族③（closure Task 11）：code 视图 UI 文案 setter 缝
// （renderCode 全量路径 + renderCodeWindowed 窗口路径共用一份键集——两文件的同名
// 文案逐字同文，单缝即可，不再 per-文件拆分）。包内保持零 i18n 依赖；形态照 doc
// 包 uiTexts.ts 先例（closure Task 10，与 hex 单缝同构）：包内**英文缺省** +
// `setCodeUiTexts(partial getter 对象 | null)` 单缝 + 稳定访问函数 codeUiText；
// apps/web 与 apps/vscode 两端各注入各自目录值（catalogs `text.code.*` 键域，
// 双端对称）。getter 为读取时刻求值纪律（hexUiTexts 同款）。
//
// 范围：超限提示条三条（plain/lazy/流式上限——BUG-20 一次性提示条 face）、搜索
// 后台扫描进度条两条骨架 + 命中后缀（spec §4.3「扫描中 N%…」face）、错误卡 meta
// name 兜底词（ext 缺省时 showErrorCard 的 meta 行「.ext」回落词）。**不含**降级卡
// 族文案（code/index.ts 既有缝）与 console.debug 日志串（非 DOM 面）。
import { makeUiTexts, type UiTextGetter } from '../uiTexts';

/** code 视图 UI 文案键（7 键：超限提示条 3 + 扫描进度条 3 + 错误卡 meta 兜底 1）。 */
export type CodeUiKey =
  | 'plainNotice'
  | 'lazyNotice'
  | 'streamLimitNotice'
  | 'scanPercent'
  | 'scanKb'
  | 'scanHitsSuffix'
  | 'errorMetaName';

/** 文案 getter：params 仅供带占位符骨架键（包内对无占位符键恒不传）。 */
export type CodeUiTextGetter = UiTextGetter;

/** 缺省英文文案表（包独立消费缺省；`{占位符}` 骨架经 codeUiText 内 interpolate 求值）。 */
const CODE_UI_TEXTS_DEFAULT: Record<CodeUiKey, CodeUiTextGetter> = {
  // —— 超限提示条（BUG-20 模式：plain 与 lazy 各一条一次性提示）——
  plainNotice: () => 'File exceeds {mb}MB, shown as plain text with virtual scrolling (no syntax highlighting)',
  lazyNotice: () =>
    'File exceeds {mb}MB, lazy highlighting for the visible region (parsed incrementally while scrolling; coloring follows shortly)',
  // 流式上限提示条（spec §4.3 防线换代：非失败态，停机解释面；jsonl STREAM_LIMIT
  // 建议同口径）
  streamLimitNotice: () =>
    'File exceeds {mb}MB, streaming render limit reached (index stopped advancing); consider opening as hex',
  // —— 搜索后台扫描进度条（spec §4.3：size 已知百分比形态 / size 未知 KB 形态 +
  // 命中数后缀）——
  scanPercent: () => 'Scanning {percent}%',
  scanKb: () => 'Scanning · {kb} KB scanned',
  scanHitsSuffix: () => ' ({hits} hits)',
  // —— 错误卡 meta name 兜底（ext 缺省时 showErrorCard meta 行的回落词）——
  errorMetaName: () => 'Code'
};

const codeUi = makeUiTexts<CodeUiKey>(CODE_UI_TEXTS_DEFAULT);

/**
 * 当前生效文案（缺省表与注入表按键取用后统一过 interpolate）。供包内赋值点与
 * 单测直读。
 */
export const codeUiText = codeUi.text;

/**
 * 注入 code 视图 UI 文案 getter 表（宿主装配时调用；传 null 解绑回缺省英文）。
 * Partial 语义：只覆盖所列键，未列键回落缺省——供 locale 子集与测试选择性注入。
 */
export const setCodeUiTexts = codeUi.set;

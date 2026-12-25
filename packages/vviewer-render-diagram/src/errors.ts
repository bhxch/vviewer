/**
 * diagram 域错误码单源（design 2026-11-28 L1-L9 M21/§5.1，plan Task 5）：
 * render-diagram 包（diagramEngines/cdnEngines）4 处中文 throw 的码清单 + 运行时
 * 收窄守卫 + 三行构造器（形态照 vviewer-core tree/errors.ts 先例，per-package
 * 自持码清单，不建跨包错误基建包）。本文件只产码与码身份——**不持显示文案**：
 * 各码的用户文案 = 双端 catalogs `errors.diagram.*` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）；译文经 core
 * dispatch/errors.ts 的 setCodedErrorText 注入缝求值——md 围栏域消费点
 * （vviewer-markdown pipeline 的图内失败卡）经 setMarkdownDiagramErrorText 缝
 * 注入 errorMessageOf 后同样走该目录（markdown 包不依赖 core，缝以结构类型注入，
 * 缺省回落 raw message 行为零变化）。
 *
 * 上行面备注（M21 勘察）：mermaid/vega/wavedrom 三码在 md 围栏域被 kroki 回退链
 * 吸收（registry krokiType 在场 → appendKrokiImg，失败卡为固定文案）——throw 属
 * 降级链内部控制流，照 Task 4 diagram-server-no-svg 先例码化 + 上键（公共面不可
 * 观测但文件域 diagramFile reasonText 缝可达）；math 无 krokiType，katex 加载失败
 * 直上图内失败卡（pipeline reasonText 消费点）。
 *
 * 本包不依赖 @bhxch/vviewer-core（依赖方向不反转）——ErrorParams 以同形结构类型
 * 本地自持（Record<string, string | number>，string/number only 纪律同款）。
 * offline-engine-unavailable 携带 `{engine}` 参数；其余码无插值，message 兜底 = code
 * （无码路径降级可见，不静默）。
 */

/** 错误参数（与 core tree/errors.ts ErrorParams 同形；本包零 core 依赖故本地自持）。 */
type ErrorParams = Record<string, string | number>;

/** diagram 域码清单（5 码：两本地引擎加载失败 + 两 CDN 渲染守卫 + 离线引擎无本地映射）。 */
export const DIAGRAM_ERROR_CODES = [
  // 本地引擎加载失败（diagramEngines.ts：动态 import 失败 catch(() => null) 后守卫）
  'diagram.mermaid-load-failed',
  'diagram.katex-load-failed',
  // CDN 直链引擎产物守卫（cdnEngines.ts：渲染产物缺 svg）
  'diagram.vega-render-failed',
  'diagram.wavedrom-render-failed',
  // 离线变体缺少该引擎的本地映射（如 bytefield-svg：无本地资产，不回落 CDN）
  'diagram.offline-engine-unavailable'
] as const;

export type DiagramErrorCode = (typeof DIAGRAM_ERROR_CODES)[number];

export function isDiagramError(
  e: unknown
): e is Error & { code: DiagramErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, DIAGRAM_ERROR_CODES);
}

/** diagram 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function diagramError(
  code: DiagramErrorCode,
  params?: ErrorParams
): Error & { code: DiagramErrorCode; params?: ErrorParams } {
  return codedError(code, params) as Error & { code: DiagramErrorCode; params?: ErrorParams };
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

/**
 * md 域错误码单源（design 2026-11-28 L1-L9 M21/§5.1，plan Task 6）：vviewer-markdown
 * 包 pipeline.ts 6 处中文 throw + krokiErrorText/officialErrorText 错误卡缺省文案函数
 * 码化的码清单 + 运行时收窄守卫 + 三行构造器（形态照 tree/errors.ts 先例，per-package
 * 自持码清单，不建跨包错误基建包）。本文件只产码与码身份——**不持显示文案**：
 * 各码的用户文案 = 双端 catalogs `errors.md.*` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）。
 *
 * 上行面备注（M21 勘察）：server/kroki-server 六码在 md 围栏域被降级链吸收
 * （renderServerDiagram throw → server 分支 catch 改写 mode 重走 local/kroki；
 * renderKrokiViaServer throw → appendKrokiImg catch 回落 client img 直发）——throw 属
 * 降级链内部控制流，照 Task 5 diagram-server-no-svg 先例码化 + 上键（域对齐
 * render-text 双生码 text.diagram-server-no-svg/text.diagram-kroki-no-svg，其中两串
 * 与双生逐字节同文）；kroki/official 三码经 resolveUiTexts 缺省文案函数产码后交
 * markdownDiagramErrorText 缝（Task 5 设缝，双端装配注入 core errorMessageOf）按
 * `errors.md.*` 求值——错误卡 face 直达，宿主未注入缝时回落 raw message=code。
 *
 * highlightDefault.ts 三处 grammar 资产校验 throw **不在本清单**（M21 剔除）：
 * 消费链终于 createEngine catch → console.warn → 围栏降级 hljs，不进 DOM 错误面
 * 且无缝可达，已改英文缺省（判据链钉 docs/e2e/code-highlight-degrade.md §7）。
 *
 * 本包不依赖 @bhxch/vviewer-core（依赖方向不反转）——ErrorParams 以同形结构类型
 * 本地自持（Record<string, string | number>，string/number only 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

/** 错误参数（与 core tree/errors.ts ErrorParams 同形；本包零 core 依赖故本地自持）。 */
type ErrorParams = Record<string, string | number>;

/** md 域码清单（6 处降级链 throw / 3 枚错误卡文案码 / 9 码）。 */
export const MD_ERROR_CODES = [
  // 服务端图表渲染（pipeline.ts renderServerDiagram：降级链内部控制流）
  'md.server-not-connected',
  'md.server-http-failed',
  'md.server-no-svg',
  // kroki 服务端代发（pipeline.ts renderKrokiViaServer：降级链内部控制流）
  'md.kroki-server-not-connected',
  'md.kroki-server-http-failed',
  'md.kroki-server-no-svg',
  // kroki / official 错误卡文案（pipeline.ts resolveUiTexts 缺省文案函数产码，
  // 经 markdownDiagramErrorText 缝求值——错误卡 face 直达）
  'md.kroki-failed',
  'md.kroki-official-failed',
  'md.official-failed'
] as const;

export type MdErrorCode = (typeof MD_ERROR_CODES)[number];

export function isMdError(
  e: unknown
): e is Error & { code: MdErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, MD_ERROR_CODES);
}

/** md 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function mdError(
  code: MdErrorCode,
  params?: ErrorParams
): Error & { code: MdErrorCode; params?: ErrorParams } {
  return codedError(code, params) as Error & { code: MdErrorCode; params?: ErrorParams };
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

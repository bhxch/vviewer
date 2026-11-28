import type { Detection, FileSource, RenderedInstance, Renderer } from '../types';

/** 错误卡片动作按钮（BUG-14）：label 为按钮文案，onClick 在点击时执行 */
export interface ErrorCardAction {
  label: string;
  onClick(): void;
}

export interface ErrorCardOptions {
  /** 卡片底部动作按钮（重试/降级等）；缺省无按钮（兼容既有调用） */
  actions?: ErrorCardAction[];
}

// ---------- 错误卡文案族注入缝（i18n：包内保持零 i18n 依赖） ----------
//
// 形态照 dispatch/errors.ts 的 setRenderFailedText 与 tree/directS3.ts 的七条缝：
// 包内**英文缺省** + `setXxxText(getter | null)` setter 缝 + 稳定访问函数；
// apps/web 与 apps/vscode **两端各注入各自目录值**（包内英文只是独立消费方的缺省，
// 对齐 frontend-conventions §5 边界⑥）。zh 目录值与被替换的中文字面量**逐字节等价**
// （§3.2）→ zh locale 渲染输出零变化，既有 e2e 中文锚不翻。
//
// 范围（spec M1）：本族只收**错误卡内**的文案（标题 / meta 行片段 / 动作钮文案）。
// **不含**渲染器注册 label（errorRenderer.label '错误'——进「打开方式」下拉与状态栏，
// 非错误卡内文案）→ 该 label 归「渲染器 label 族」，已键化（L1 族①扩展 B：app 侧
// rendererLabels.ts BUILTIN_LABEL_KEYS 第 10 键 viewer.renderer.error，包内字面量
// 保留为缺省）。

const ERROR_CARD_TITLE_DEFAULT = (): string => 'Unable to preview this file';
let errorCardTitleTextImpl: () => string = ERROR_CARD_TITLE_DEFAULT;

/** 错误卡标题文案（注入缝消费面同上）。 */
export function errorCardTitleText(): string {
  return errorCardTitleTextImpl();
}

/** 注入错误卡标题文案 getter（apps/web 与 apps/vscode 装配点消费；传 null 恢复缺省）。 */
export function setErrorCardTitleText(getter: (() => string) | null): void {
  errorCardTitleTextImpl = getter ?? ERROR_CARD_TITLE_DEFAULT;
}

const ERROR_CARD_META_NO_EXT_DEFAULT = (): string => 'no extension';
let errorCardMetaNoExtTextImpl: () => string = ERROR_CARD_META_NO_EXT_DEFAULT;

/** 错误卡 meta 行的「无扩展名」片段。 */
export function errorCardMetaNoExtText(): string {
  return errorCardMetaNoExtTextImpl();
}

/** 注入错误卡 meta 行「无扩展名」片段 getter（传 null 恢复缺省）。 */
export function setErrorCardMetaNoExtText(getter: (() => string) | null): void {
  errorCardMetaNoExtTextImpl = getter ?? ERROR_CARD_META_NO_EXT_DEFAULT;
}

const ERROR_CARD_META_EXT_DEFAULT = (ext: string): string => `extension ".${ext}"`;
let errorCardMetaExtTextImpl: (ext: string) => string = ERROR_CARD_META_EXT_DEFAULT;

/** 错误卡 meta 行的「扩展名 ".x"」片段（ext 传扩展名本体，不含点）。 */
export function errorCardMetaExtText(ext: string): string {
  return errorCardMetaExtTextImpl(ext);
}

/** 注入错误卡 meta 行「扩展名」片段 getter（传 null 恢复缺省）。 */
export function setErrorCardMetaExtText(getter: ((ext: string) => string) | null): void {
  errorCardMetaExtTextImpl = getter ?? ERROR_CARD_META_EXT_DEFAULT;
}

const ERROR_CARD_META_BINARY_DEFAULT = (): string => '· detected as binary';
let errorCardMetaBinaryTextImpl: () => string = ERROR_CARD_META_BINARY_DEFAULT;

/** 错误卡 meta 行的「· 检测为二进制」片段（非二进制文件该片段不出现）。 */
export function errorCardMetaBinaryText(): string {
  return errorCardMetaBinaryTextImpl();
}

/** 注入错误卡 meta 行「二进制」片段 getter（传 null 恢复缺省）。 */
export function setErrorCardMetaBinaryText(getter: (() => string) | null): void {
  errorCardMetaBinaryTextImpl = getter ?? ERROR_CARD_META_BINARY_DEFAULT;
}

const ERROR_CARD_RETRY_DEFAULT = (): string => 'Retry';
let errorCardRetryTextImpl: () => string = ERROR_CARD_RETRY_DEFAULT;

/** 错误卡动作钮「重试」文案。 */
export function errorCardRetryText(): string {
  return errorCardRetryTextImpl();
}

/** 注入错误卡动作钮「重试」文案 getter（传 null 恢复缺省）。 */
export function setErrorCardRetryText(getter: (() => string) | null): void {
  errorCardRetryTextImpl = getter ?? ERROR_CARD_RETRY_DEFAULT;
}

const ERROR_CARD_OPEN_AS_DEFAULT = (label: string): string => `Open as ${label}`;
let errorCardOpenAsTextImpl: (label: string) => string = ERROR_CARD_OPEN_AS_DEFAULT;

/**
 * 错误卡动作钮「以 <渲染器 label> 打开」文案（label 传渲染器注册 label——**该 label
 * 属渲染器 label 族**，本族只 i18n 化句式不 i18n 化 label 本体；label 本体的键化在
 * app 装配侧 rendererLabels.ts 完成——注册面包装 getter 派生，传入值即目录值）。
 */
export function errorCardOpenAsText(label: string): string {
  return errorCardOpenAsTextImpl(label);
}

/** 注入错误卡动作钮「以 X 打开」文案 getter（传 null 恢复缺省）。 */
export function setErrorCardOpenAsText(getter: ((label: string) => string) | null): void {
  errorCardOpenAsTextImpl = getter ?? ERROR_CARD_OPEN_AS_DEFAULT;
}

const ERROR_CARD_OPEN_AS_PLAIN_TEXT_DEFAULT = (): string => 'Open as plain text';
let errorCardOpenAsPlainTextImpl: () => string = ERROR_CARD_OPEN_AS_PLAIN_TEXT_DEFAULT;

/** 错误卡动作钮「以纯文本打开」文案。 */
export function errorCardOpenAsPlainText(): string {
  return errorCardOpenAsPlainTextImpl();
}

/** 注入错误卡动作钮「以纯文本打开」文案 getter（传 null 恢复缺省）。 */
export function setErrorCardOpenAsPlainText(getter: (() => string) | null): void {
  errorCardOpenAsPlainTextImpl = getter ?? ERROR_CARD_OPEN_AS_PLAIN_TEXT_DEFAULT;
}

const ERROR_CARD_OPEN_AS_HEX_DEFAULT = (): string => 'Open as hex';
let errorCardOpenAsHexTextImpl: () => string = ERROR_CARD_OPEN_AS_HEX_DEFAULT;

/** 错误卡动作钮「以 hex 打开」文案。 */
export function errorCardOpenAsHexText(): string {
  return errorCardOpenAsHexTextImpl();
}

/** 注入错误卡动作钮「以 hex 打开」文案 getter（传 null 恢复缺省）。 */
export function setErrorCardOpenAsHexText(getter: (() => string) | null): void {
  errorCardOpenAsHexTextImpl = getter ?? ERROR_CARD_OPEN_AS_HEX_DEFAULT;
}

function buildErrorCard(actions?: ErrorCardAction[]): HTMLDivElement {
  const card = document.createElement('div');
  card.className = 'vv-error-card';
  // 标题走注入缝（文案经 textContent 落盘，不进 innerHTML 模板）
  card.innerHTML = `
    <div class="vv-error-title"></div>
    <div class="vv-error-detail"></div>
    <div class="vv-error-meta"></div>`;
  (card.querySelector('.vv-error-title') as HTMLElement).textContent = errorCardTitleText();
  if (actions && actions.length > 0) {
    // 样式内联：app.css 归属其他修复包，卡片按钮需开箱可见；类名保留语义钩子供 e2e/样式接管
    const box = document.createElement('div');
    box.className = 'vv-error-actions';
    box.style.cssText = 'display:flex;gap:.5rem;margin-top:.25rem;flex-wrap:wrap;';
    for (const action of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vv-error-action';
      btn.style.cssText = 'cursor:pointer;padding:.15rem .75rem;';
      btn.textContent = action.label;
      btn.onclick = () => action.onClick();
      box.append(btn);
    }
    card.append(box);
  }
  return card;
}

/** 供 dispatcher 在选路失败或 render 失败时复用，展示原因并返回可销毁实例 */
export function showErrorCard(
  target: HTMLElement,
  message: string,
  source: { name: string },
  opts?: ErrorCardOptions
): RenderedInstance {
  const card = buildErrorCard(opts?.actions);
  (card.querySelector('.vv-error-detail') as HTMLElement).textContent = message;
  (card.querySelector('.vv-error-meta') as HTMLElement).textContent = source.name;
  target.replaceChildren(card);
  return { destroy() { card.remove(); } };
}

/**
 * hex 降级渲染器注册点（BUG-14「降级查看」）：av 渲染器运行期错误卡片需要把
 * 原始字节交给 hex 渲染器兜底，但 render-media 不依赖 render-binary（避免包间
 * 耦合）。createDispatcher 装配时从 registry 取 'hex' 注入，av 渲染器经 getter 消费。
 */
let hexFallback: Renderer | null = null;

/** 由 createDispatcher 注册（registry 中 id 为 'hex' 的渲染器）；传 null 清除 */
export function setHexFallbackRenderer(r: Renderer | null): void {
  hexFallback = r;
}

/** av 等渲染器错误卡片的「降级查看」兜底；未注册返回 null（按钮不出现） */
export function getHexFallbackRenderer(): Renderer | null {
  return hexFallback;
}

export const errorRenderer: Renderer = {
  id: 'error',
  // label 包内中文缺省（L1 族①第 10 键登记）：app 侧经 rendererLabels.ts 目录键化派生
  // 显示（zh 值逐字节等价，viewer.renderer.error），包独立消费保留本缺省；L2 门禁行级
  // 豁免 Task 15 落。
  // eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
  label: '错误',
  extensions: [],
  async render(buffer: Uint8Array, target: HTMLElement, source: FileSource, det: Detection): Promise<RenderedInstance> {
    const card = buildErrorCard();
    // meta 行三片段（无扩展名 / 扩展名 ".x" / 二进制标记）各走注入缝，**行内排版
    // （分隔符与片段顺序）归本包**——目录值只提供词句，zh 目录值与被替换的中文
    // 字面量逐字节等价 → zh locale 渲染输出零变化。
    (card.querySelector('.vv-error-meta') as HTMLElement).textContent =
      `${source.name} · ${det.ext === '' ? errorCardMetaNoExtText() : errorCardMetaExtText(det.ext)} ${det.binary ? errorCardMetaBinaryText() : ''}`;
    target.replaceChildren(card);
    return { destroy() { card.remove(); } };
  }
};

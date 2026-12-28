// assemble.ts — webview 装配层（spec H T3）。
//
// 本模块是 `apps/web/src/lib/viewer.ts`（web 端装配单点）的**无 app 依赖重写**：
// 零 `$app`/`import.meta.env`/IndexedDB/i18n 目录依赖——扩展无服务端、无应用壳、无
// 本地存储；一切外部输入经入参注入。
//
// 注册表（与 web 端同序；Task 9 补齐 diagramFile/Office/archive，foreign 20 组由
// Task 10 插在 diagramFile 之后、code 之前）：
// diagramFile 29 型 → foreign 20 组 → code → markdown → html → image → av → pdf →
// docx → xlsx → pptx → hex → archive → jsonl → generated 兜底。
//
// **注入缝逐一接线**（计划 T3 缝表 + i18n 错误卡族增量；缝只注入一次，重复注入即语义漂移）：
// ①~⑦ markdown 组合包（7）｜⑧ sanitize 包｜⑨ core 包（错误卡空文案 1 + 错误卡族文案 8）｜⑨⁺ core 有码错误译文缝 1（T2）｜⑨'' render-text 包（错误卡族文案 5）｜⑨''' markdown 包（错误卡族文案 2）｜⑨'''⁺ markdown 图内错误卡求值缝 1（L6 Task 5）｜⑨'''' render-media 包（错误卡族文案 4）｜⑩⑪ 两个渲染包的 worker URL 缝｜⑫ hex 面板 UI 文案（T9）｜⑬ pdf 面板 UI 文案（T10）｜⑭⑮ code 视图 + jsonl 卡 UI 文案与切钮稳定标识派生（T11）｜⑯⑰ 灯箱 aria / 外域拦截 title（T11）｜⑱ markdown 管线 UI 文案（T12）。
// 返回值里的 `seams` 暴露本层注入的函数，供单测逐条断言（getter 形态比对）。
import {
  createDispatcher,
  setCodedErrorText,
  setRenderFailedText,
  setErrorCardMetaBinaryText,
  setErrorCardMetaExtText,
  setErrorCardMetaNoExtText,
  setErrorCardOpenAsHexText,
  setErrorCardOpenAsPlainText,
  setErrorCardOpenAsText,
  setErrorCardRetryText,
  setErrorCardTitleText,
  errorMessageOf,
  showErrorCard,
  type Dispatcher,
  type FileSource,
  type Registry,
  type RenderedInstance,
  type TreeStore
} from '@bhxch/vviewer-core';
import { fenceToHtml } from '@bhxch/vviewer-render-text/markdown/markdownRenderer';
import { setDegradedCardTitleText, setDegradedCardDetailText, setCodeUiTexts, type DegradedViewMode } from '@bhxch/vviewer-render-text';
import {
  setDiagramFailureCardTitleText,
  setDiagramOversizeCardTitleText,
  setDiagramOversizeCardDetailText,
  setDiagramViewToggleLabel
} from '@bhxch/vviewer-render-text/diagramFile';
import { setHtmlFrameTitle, setHtmlViewToggleLabel } from '@bhxch/vviewer-render-text/html';
import { setJsonlUiTexts } from '@bhxch/vviewer-render-text/jsonl';
import {
  renderMarkdownBody,
  setDiagramOptions,
  setHighlightFence,
  setMarkdownBackend,
  setMarkdownImageResolver,
  setMarkdownDegradedCardTitleText,
  setMarkdownDegradedCardDetailText,
  setMarkdownDiagramErrorText,
  setMarkdownUiTexts,
  setRelativeLinkOpener,
  setRelativeLinkResolver,
  setResolveRemoteBase,
  DEFAULT_KROKI_HOST,
  type DiagramRenderOptions,
  type MarkdownBackend,
  type MarkdownImageResolver,
  type RelativeLinkOpener,
  type RelativeLinkResolver,
  type ResolveRemoteBase
} from '@bhxch/vviewer-markdown';
import { setBlockedExternalImageTitle, setExternalImagePolicyProvider } from '@bhxch/vviewer-sanitize';
import { setLightboxUiTexts } from '@bhxch/vviewer-lightbox';
import { isMediaErrorCode } from '@bhxch/vviewer-render-media/errors';
import {
  setHlsFatalText,
  setMediaPlaybackFailedText,
  setMpegtsFatalText,
  setStreamLoaderFailedNoticeText
} from '@bhxch/vviewer-render-media/av';
import { preferModernBuild, setPdfUiTexts, setPdfWorkerUrlProvider } from '@bhxch/vviewer-render-doc';
import { setXlsxUiTexts } from '@bhxch/vviewer-render-doc/xlsx';
import { setPptxUiTexts } from '@bhxch/vviewer-render-doc/pptx';
import { setHexUiTexts, setHexWorkerUrlProvider } from '@bhxch/vviewer-render-binary';
import { configureLibarchive } from '@bhxch/vviewer-render-archive/libarchiveStore';
import {
  ARCHIVE_OPEN_EVENT,
  releaseArchiveStore,
  type ArchiveOpenDetail
} from '@bhxch/vviewer-render-archive';
import {
  FOREIGN_NESTED_DEPTH_LIMIT,
  markForeignNestedDepth,
  type NestedDispatch
} from '@bhxch/vviewer-render-foreign';
import { allowRemoteOf, resolveDiagramMode, resolveDiagramRenderer } from './diagramGate';
import { currentBuildVariant, type VscodeVariant } from '../buildVariant';
import { resolveOfflineEngines } from '../offlineEngines';
import { createVscodeRegistry, type DiagramFileRemoteCall } from './renderers';
import { NESTED_ATTACHMENT_STORE, type ForeignEnsureAssetsFn } from './foreignRenderers';
import type { ForeignAssetPackage } from './foreignAssets';
import type { AssetUris, WebviewSettings } from '../host/protocol';
import type { MessageKey, MessageParams } from '../i18n/core';

/** 装配入参（一切外部输入经此注入——装配层自身零框架依赖） */
export interface AssembleDeps {
  /** 当前设置（归一后） */
  settings: WebviewSettings;
  /** 资产 URI（worker URL 等） */
  assets: AssetUris;
  /** 活动主题（决定 mermaid 主题与动态令牌） */
  themeKind: 'dark' | 'light';
  /** 相对图片 → blob URL（spec §7 ②） */
  resolveImage: MarkdownImageResolver;
  /** 相对链接解析（spec §7 ①） */
  resolveLink: RelativeLinkResolver;
  /** 相对链接打开 */
  openLink: RelativeLinkOpener;
  /** 文案取值（错误面走目录） */
  text: (key: MessageKey, params?: MessageParams) => string;
  /**
   * diagramFile server 档 remoteCall（Task 9 注入面）。扩展无服务端——缺省不注入，
   * server 档回落既有 local/kroki/source 链；单测/未来宿主可显式注入。
   */
  diagramFileRemoteCall?: DiagramFileRemoteCall;
  /**
   * 嵌套附件另存通道（Task 10）：host save-attachment 往返（main 注入 HostBridge）。
   * 缺省不注入 → 无渲染器/超深度附件静默跳过（单测/无宿主形态）。
   */
  saveAttachment?: (name: string, data: Uint8Array) => void | Promise<unknown>;
  /**
   * archive 条目预览宿主（缺省查 `.vv-shell__main` 再回落 document.body）。条目点击
   * 派发 vv-open-entry 后预览追加于此（保留包内树可见）。
   */
  archiveEntryTarget?: HTMLElement | (() => HTMLElement | null);
  /**
   * online foreign 资产按需 ensure（Task 12；离线/测试缺省不注入 → 缺包走错误卡，
   * 绝不回落 CDN）
   */
  foreignEnsureAssets?: ForeignEnsureAssetsFn;
  /** foreign 包 ensure 成功回调（回填 assets.foreignAssetBases） */
  foreignAssetsReady?: (pkg: ForeignAssetPackage, base: string) => void;
  /** 构建变体（缺省 currentBuildVariant：offline → CDN 引擎族走本地资产 + 闸关可渲染） */
  variant?: VscodeVariant;
}

/** 本层注入的缝（供单测逐条断言——getter 形态比对） */
export interface InjectedSeams {
  highlightFence: typeof fenceToHtml;
  markdownBackend: MarkdownBackend;
  resolveRemoteBase: ResolveRemoteBase;
  markdownImageResolver: MarkdownImageResolver;
  relativeLinkResolver: RelativeLinkResolver;
  relativeLinkOpener: RelativeLinkOpener;
  diagramOptions: () => DiagramRenderOptions;
  externalImagePolicyProvider: () => { policy: WebviewSettings['externalImages']; allowlist: string[] };
  renderFailedText: () => string;
  /** 错误卡族文案（core 错误卡标题 / meta 行片段 / 动作钮；选路失败 detail 的两条
   * seam 已废除——该面改挂 dispatch 域码经 ⑨⁺ 有码缝求值） */
  errorCardTitleText: () => string;
  errorCardMetaNoExtText: () => string;
  errorCardMetaExtText: (ext: string) => string;
  errorCardMetaBinaryText: () => string;
  errorCardRetryText: () => string;
  errorCardOpenAsText: (label: string) => string;
  errorCardOpenAsPlainText: () => string;
  errorCardOpenAsHexText: () => string;
  /** 错误卡族 · render-text 域（降级卡标题 / detail、图表失败卡与降级卡标题 / detail） */
  degradedCardTitleText: () => string;
  degradedCardDetailText: (size: number, mode: DegradedViewMode) => string;
  diagramFailureCardTitleText: () => string;
  diagramOversizeCardTitleText: () => string;
  diagramOversizeCardDetailText: (size: number) => string;
  /** 错误卡族 · markdown 域（超大输入降级为纯文本视图的提示卡标题 / detail） */
  markdownDegradedCardTitleText: () => string;
  markdownDegradedCardDetailText: (size: number) => string;
  /** 错误卡族 · render-media 域（媒体播放失败 detail 句式 / 本地 m3u8 不可播放；
   *  L6 Task 6：{message} 槽承载 media 域码或运行期非码 message，getter 缝内分流求值） */
  mediaPlaybackFailedText: (message: string) => string;
  pdfWorkerUrlProvider: () => string;
  hexWorkerUrlProvider: () => string;
}

/** 装配产物 */
export interface Assembled {
  registry: Registry;
  dispatcher: Dispatcher;
  seams: InjectedSeams;
  /** 嵌套附件分派（foreign 桥接/装配共用；可测） */
  nestedDispatch: NestedDispatch;
  /** 销毁 archive 条目预览与嵌套附件实例并释放已接管归档 store；保留事件监听（重渲前用） */
  resetArchiveEntry(): void;
  /** 移除 archive 事件监听并释放全部嵌套资源（装配重装/卸载用；幂等） */
  dispose(): void;
}

/**
 * 图表渲染选项（**逐语言外联闸**——spec H T5；Task 13 离线引擎本地化）。
 *
 * - `modeOf` 经 `diagramGate.resolveDiagramMode`：**闸关**（默认）时离线引擎族
 *   （mermaid/graphviz/nomnoml/math/svgbob）+（offline 变体）7 个本地化 CDN 引擎给
 *   'local'，其余（17 个 kroki-only 类型 + bytefield + 未知语言）一律 'source'
 *   （源码块，零外联）；闸开时与 web 端同语义。
 * - `offlineEngines`：offline 变体传 AssetUris.offlineEngineUrls（7 引擎本地模块
 *   asWebviewUri URL；空/缺键不回落 CDN → 抛 offline-engine-unavailable 走既有回退）；
 *   online 变体 undefined（既有 CDN 直链，受 allowRemoteServices 门控）。
 * - `rendererOf` 恒 undefined——默认 viz-js 本地引擎；hpcc 若经 renderer 选中则走
 *   offlineEngines 的 hpcc 本地模块（online 走既有 CDN）。
 * - `allowRemote` 经 `allowRemoteOf`：闸关 → false（包内降级链不经 kroki）。
 */
export function diagramOptionsOf(deps: AssembleDeps): DiagramRenderOptions {
  const variant = deps.variant ?? currentBuildVariant();
  const gate = {
    diagramMode: deps.settings.diagramMode,
    allowRemoteServices: deps.settings.allowRemoteServices,
    offline: variant === 'offline'
  };
  const offlineEngines = resolveOfflineEngines(variant, deps.assets.offlineEngineUrls);
  return {
    krokiHost: DEFAULT_KROKI_HOST,
    mermaidTheme: deps.themeKind === 'dark' ? 'dark' : 'default',
    modeOf: (lang: string) => resolveDiagramMode(lang, gate),
    rendererOf: (lang: string) => resolveDiagramRenderer(lang, gate),
    allowRemote: allowRemoteOf(gate),
    ...(offlineEngines !== undefined ? { offlineEngines } : {})
  };
}

/** 由文件名取小写扩展名（嵌套附件分派用）。 */
function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

/**
 * 装配 webview 渲染层（注册表 + 注入缝 + dispatcher）。
 *
 * 每个实例独立注册 archive 事件监听、dispose 时摘除（不设模块级 latest id——避免多实例
 * 场景下旧实例被静默禁用；main.ts 重装前显式 dispose 旧装配）。
 */
export function assembleViewer(deps: AssembleDeps): Assembled {
  let disposed = false;
  // 嵌套附件另存：注入 host 通道；失败不向上抛（不打断 foreign 渲染）
  const saveAttachment = async (name: string, data: Uint8Array): Promise<void> => {
    if (!deps.saveAttachment) return;
    try {
      await deps.saveAttachment(name, data);
    } catch (err: unknown) {
      console.warn('[vviewer] save attachment failed', err);
    }
  };

  // 渲染器安装序单源（webview/renderers.ts）——与 selector 生成脚本共用（认领面与
  // selector 同源，评审 important ③）。diagramFile remoteCall 由装配入参注入（缺省
  // 不注入 → server 档回落既有链）。
  let nestedDispatchImpl: NestedDispatch | null = null;
  const nestedDispatch: NestedDispatch = (data, name, target, signal, depth) => {
    if (!nestedDispatchImpl) return Promise.resolve();
    return nestedDispatchImpl(data, name, target, signal, depth);
  };
  const registry = createVscodeRegistry({
    diagramFileRemoteCall: deps.diagramFileRemoteCall,
    foreignNestedDispatch: nestedDispatch,
    foreignAssetsBase: deps.assets.foreignAssetsBase,
    foreignAssetBases: deps.assets.foreignAssetBases,
    foreignEnsureAssets: deps.foreignEnsureAssets,
    foreignAssetsReady: deps.foreignAssetsReady,
    foreignSaveAttachment: saveAttachment,
    foreignText: deps.text
  });

  // libarchive worker 注入（archive 渲染器 tar/7z/rar 等路径）：asWebviewUri 绝对 URL；
  // worker 内以 import.meta.url 相对定位同目录 libarchive.wasm（assets/libarchive/）。
  // 每次装配重设（幂等）——设置/主题变更重装不丢 worker 路径。
  configureLibarchive({ workerUrl: deps.assets.libarchiveWorkerUrl });

  // ① 围栏高亮桥（唯一注入点=T3；T4 只做 client 适配与 attach，不重复注入）
  setHighlightFence(fenceToHtml);

  // ② markdown 正文引擎恒本地（扩展无服务端——compute/watch/mounts 全不适用）
  const markdownBackend: MarkdownBackend = async ({ text }) => ({
    html: renderMarkdownBody(text),
    where: 'local'
  });
  setMarkdownBackend(markdownBackend);

  // ③ 远程计算来源恒 null（扩展无远程 store）
  const resolveRemoteBase: ResolveRemoteBase = () => null;
  setResolveRemoteBase(resolveRemoteBase);

  // ④⑤⑥ 相对图片 / 相对链接（spec §7 ①②）
  setMarkdownImageResolver(deps.resolveImage);
  setRelativeLinkResolver(deps.resolveLink);
  setRelativeLinkOpener(deps.openLink);

  // ⑦ 图表渲染选项（T3 粗粒度版；逐语言外联闸在 T5 落）
  // 记忆化：同一次装配内返回同一份对象（设置变更时 host 侧重新装配，不在装配内改）
  let cachedDiagramOptions: DiagramRenderOptions | null = null;
  const diagramOptions = (): DiagramRenderOptions =>
    (cachedDiagramOptions ??= diagramOptionsOf(deps));
  setDiagramOptions(diagramOptions);

  // ⑧ 外链图片三档 + 白名单（spec D §3.1）
  const externalImagePolicyProvider = () => ({
    policy: deps.settings.externalImages,
    allowlist: deps.settings.externalImageAllowlist
  });
  setExternalImagePolicyProvider(externalImagePolicyProvider);

  // ⑨ 错误卡空文案兜底（包内缺省英文；扩展恒注入目录值）
  const renderFailedText = () => deps.text('errors.render.failed');
  setRenderFailedText(renderFailedText);

  // ⑨⁺ 有码错误译文求值缝（design 2026-11-28 T2/M22）：tree 族错误码上行后（码单源
  // core tree/errors.ts），core errorMessageOf（错误卡 / DispatchReadError）经本缝取
  // 当下 locale 目录值——键 `errors.<code>` 派生（扩展 catalogs errors 域，与 apps/web
  // 同键）。未知 key 回落 key 本身（translate 既有契约：可发现，不静默）。
  setCodedErrorText((code, params) => deps.text(`errors.${code}` as MessageKey, params));

  // ⑨' 错误卡族文案（core 错误卡标题 / meta 行片段 / 动作钮）：包内英文缺省 + 注入缝，
  // 扩展恒注入本目录值（两端各自目录——apps/web 与扩展不共用）。选路失败 detail 的
  // 两条 seam 已废除（design 2026-11-28 Task 3/M23：产出只喂 throw）——该面改挂
  // dispatch 域码经上方 ⑨⁺ setCodedErrorText 有码缝求值（deps.text 同一通道）。
  const errorCardTitleText = () => deps.text('errors.card.title');
  const errorCardMetaNoExtText = () => deps.text('errors.card.metaNoExt');
  const errorCardMetaExtText = (ext: string) => deps.text('errors.card.metaExt', { ext });
  const errorCardMetaBinaryText = () => deps.text('errors.card.metaBinary');
  const errorCardRetryText = () => deps.text('errors.card.retry');
  const errorCardOpenAsText = (label: string) => deps.text('errors.card.openAs', { label });
  const errorCardOpenAsPlainText = () => deps.text('errors.card.openAsPlainText');
  const errorCardOpenAsHexText = () => deps.text('errors.card.openAsHex');
  setErrorCardTitleText(errorCardTitleText);
  setErrorCardMetaNoExtText(errorCardMetaNoExtText);
  setErrorCardMetaExtText(errorCardMetaExtText);
  setErrorCardMetaBinaryText(errorCardMetaBinaryText);
  setErrorCardRetryText(errorCardRetryText);
  setErrorCardOpenAsText(errorCardOpenAsText);
  setErrorCardOpenAsPlainText(errorCardOpenAsPlainText);
  setErrorCardOpenAsHexText(errorCardOpenAsHexText);

  // ⑨'' 错误卡族 · render-text 域（超大输入降级卡标题 / detail、图表失败卡标题、
  // 图表降级卡标题 / detail）：包内英文缺省 + 注入缝，扩展恒注入本目录值（两端各自
  // 目录——apps/web 与扩展不共用）。降级视图标签（{mode}）：包内只传**稳定标识**
  // （'source' / 'plainText'），显示词经本目录键（errors.card.view*）按 locale 派生
  // ——包内传中文标签会让 en locale 的降级卡成为中英混排句。图表失败原因 message
  // 仍属包内错误 message 族，遗留 L1，本族只 i18n 化句式。
  const degradedCardTitleText = () => deps.text('errors.card.degradedTitle');
  const degradedCardDetailText = (size: number, mode: DegradedViewMode) =>
    deps.text('errors.card.degradedDetail', {
      size,
      mode: deps.text(mode === 'plainText' ? 'errors.card.viewPlainText' : 'errors.card.viewSource')
    });
  const diagramFailureCardTitleText = () => deps.text('errors.card.diagramFailedTitle');
  const diagramOversizeCardTitleText = () => deps.text('errors.card.diagramOversizeTitle');
  const diagramOversizeCardDetailText = (size: number) =>
    deps.text('errors.card.diagramOversizeDetail', { size });
  setDegradedCardTitleText(degradedCardTitleText);
  setDegradedCardDetailText(degradedCardDetailText);
  setDiagramFailureCardTitleText(diagramFailureCardTitleText);
  setDiagramOversizeCardTitleText(diagramOversizeCardTitleText);
  setDiagramOversizeCardDetailText(diagramOversizeCardDetailText);

  // ⑨''' 错误卡族 · markdown 域（超大输入降级为纯文本视图的提示卡标题 / detail）：
  // 包内英文缺省 + 注入缝，扩展恒注入本目录值（两端各自目录——apps/web 与扩展不共用）。
  // 降级视图标签（本包恒为「纯文本视图」）属包内显示标签族，遗留 L1，本族只 i18n 化句式。
  const markdownDegradedCardTitleText = () => deps.text('errors.card.mdDegradedTitle');
  const markdownDegradedCardDetailText = (size: number) =>
    deps.text('errors.card.mdDegradedDetail', { size });
  setMarkdownDegradedCardTitleText(markdownDegradedCardTitleText);
  setMarkdownDegradedCardDetailText(markdownDegradedCardDetailText);

  // ⑨'''⁺ markdown 图内错误卡失败原因求值缝（design 2026-11-28 L6 Task 5）：图表引擎
  // 错误码化后（render-diagram errors.diagram.*），pipeline 消费点经本缝求值——注入
  // core errorMessageOf（code → catalogs errors.diagram.* 译文，上方 ⑨⁺
  // setCodedErrorText 有码缝同一 deps.text 通道），缺省回落 raw message。缝归属：
  // markdown 与 render-text 并列包，缝不共用（T4 reasonText 先例）。
  setMarkdownDiagramErrorText(errorMessageOf);

  // ⑨'''' 错误卡族 · render-media 域（媒体播放失败 detail 句式；本地 m3u8 不可播放）：
  // 包内英文缺省 + 注入缝，扩展恒注入本目录值（两端各自目录——apps/web 与扩展不共用）。
  // L6 Task 6（design 2026-11-28 M21 族⑤）：{message} 槽改载 media 域码（videoErrorMessage
  // 五档映射的 media.err-*）——缝签名不变、产出语义变：isMediaErrorCode 分流，码形态
  // 缝内求值 `errors.<code>` 目录译文（errors.media.*，上方 ⑨⁺ setCodedErrorText 有码
  // 缝同一 deps.text 通道）再进句式；非码 message（HLS/mpegts fatal 句式已族③缝化）原样
  // 进句式（行为零变化）。image 双 seam（setImageDecodeFailedText/setSvgParseFailedText）
  // 随 M23 废除：解码/SVG 失败改挂 media.decode-failed/svg-parse-failed 经 errorMessageOf
  // 求值，装配行与 errors.card.mediaDecodeFailed/svgParseFailed 旧键同步清除。
  const mediaPlaybackFailedText = (message: string) =>
    deps.text('errors.card.mediaPlaybackFailed', {
      message: isMediaErrorCode(message) ? deps.text(`errors.${message}` as MessageKey) : message
    });
  setMediaPlaybackFailedText(mediaPlaybackFailedText);

  // ArtPlayer notice / fatal 句式（L1 族③，closure Task 11，av 域 + T6 carry）：
  // ArtPlayer notice 的「流播放器加载失败：」与 HLS/mpegts 运行期 fatal 两句 {message}
  // 槽文案此前是包内中文字面量——现改为「包内英文缺省 + 注入缝」，扩展恒注入本目录
  // 值（zh 值与被替换的字面量逐字节等价 → zh 渲染输出零变化）。T6 遗留接线：notice
  // 的 {message} 槽承载 media 域码（media.mse-unsupported 守卫 throw）——isMediaErrorCode
  // 分流缝内求值 `errors.<code>` 目录译文再进句式（上方 mediaPlaybackFailed 同一通道）；
  // 非码 message 原样进句式。本地 m3u8 不可播放的静态缝（setLocalHlsUnsupportedText）
  // 随 T6 评审裁定 M23 废除（唯一消费是 render throw）：throw 点改挂
  // media.local-hls-unsupported 有码错误，译文经 errorMessageOf →
  // errors.media.local-hls-unsupported（zh 与被废除缝的注入值逐字节等价）——不再装配。
  const streamLoaderFailedNotice = (message: string) =>
    deps.text('av.notice.loaderFailed', {
      message: isMediaErrorCode(message) ? deps.text(`errors.${message}` as MessageKey) : message
    });
  setStreamLoaderFailedNoticeText(streamLoaderFailedNotice);
  setHlsFatalText((details) =>
    details === null ? deps.text('av.fatal.hlsUnknown') : deps.text('av.fatal.hls', { details })
  );
  setMpegtsFatalText((errorType) => deps.text('av.fatal.mpegts', { errorType }));

  // ⑩ pdfjs worker URL（双分支按能力选支——选支在 webview 侧：worker 与主模块同构建）
  const pdfWorkerUrlProvider = () =>
    preferModernBuild() ? deps.assets.pdfWorkerModernUrl : deps.assets.pdfWorkerLegacyUrl;
  setPdfWorkerUrlProvider(pdfWorkerUrlProvider);

  // ⑪ hex 解析 worker URL（不注入即 404 异步失败 → 渲染挂死）
  const hexWorkerUrlProvider = () => deps.assets.binaryWorkerUrl;
  setHexWorkerUrlProvider(hexWorkerUrlProvider);

  // ⑫ hex 面板 UI 文案（L1 族③，closure Task 9，hex 域）：hex 渲染面板的工具条
  // placeholder/aria-label/按钮与搜索/跳转状态行、结构树状态行此前是包内中文字面量
  // ——现改为「包内英文缺省 + setHexUiTexts 单缝」（22 键聚一份 HexUiTexts 记录，
  // getter 读取时刻求值），扩展恒注入本目录值（两端各自目录——apps/web 与扩展不
  // 共用；zh 值与被替换的字面量逐字节等价 → zh 渲染输出零变化）。带占位符骨架键
  // 经 deps.text params 槽传参。缝归属：render-binary 与 core / render-text /
  // markdown / render-media 是并列包，各有各的 setter，缝不共用。
  setHexUiTexts({
    gotoPlaceholder: () => deps.text('hex.toolbar.gotoPlaceholder'),
    gotoAria: () => deps.text('hex.toolbar.gotoAria'),
    searchPlaceholder: () => deps.text('hex.toolbar.searchPlaceholder'),
    searchAria: () => deps.text('hex.toolbar.searchAria'),
    caseToggleAria: () => deps.text('hex.toolbar.caseToggleAria'),
    prevHitAria: () => deps.text('hex.toolbar.prevHitAria'),
    nextHitAria: () => deps.text('hex.toolbar.nextHitAria'),
    cancel: () => deps.text('hex.toolbar.cancel'),
    windowReadFailed: () => deps.text('hex.toolbar.windowReadFailed'),
    jumpedToEnd: () => deps.text('hex.status.jumpedToEnd'),
    noHits: () => deps.text('hex.status.noHits'),
    hitIndexed: (params) => deps.text('hex.status.hitIndexed', params),
    hitTotal: (params) => deps.text('hex.status.hitTotal', params),
    truncatedSuffix: () => deps.text('hex.status.truncatedSuffix'),
    searchReadFailed: () => deps.text('hex.status.searchReadFailed'),
    evenDigitsRequired: () => deps.text('hex.status.evenDigitsRequired'),
    cancelled: () => deps.text('hex.status.cancelled'),
    structSummary: () => deps.text('hex.struct.summary'),
    structTruncatedSuffix: () => deps.text('hex.struct.truncatedSuffix'),
    rootStatus: (params) => deps.text('hex.struct.rootStatus', params),
    unknownBinary: (params) => deps.text('hex.struct.unknownBinary', params),
    parseFailed: (params) => deps.text('hex.struct.parseFailed', params)
  });

  // ⑬ pdf 面板 UI 文案（L1 族③，closure Task 10，doc 域）：pdf 页码指示/工具条
  // aria/title 此前是包内中文字面量——现改为「包内英文缺省 + setPdfUiTexts 单缝」
  // （getter 读取时刻求值），扩展恒注入本目录值（zh 值与被替换的字面量逐字节等价
  // → zh 渲染输出零变化）。带占位符骨架键 pageIndicator 经 deps.text params 槽传参。
  // 缝归属：render-doc 与 render-binary 是并列包，各有各的 setter，缝不共用。
  // Task 9 补齐 Office 三件套后，doc 域 xlsx/pptx 两缝随装配接线（键与 apps/web doc
  // 域同表两端镜像）。
  setPdfUiTexts({
    pageIndicator: (params) => deps.text('doc.pdf.pageIndicator', params),
    zoomOut: () => deps.text('doc.pdf.zoomOut'),
    zoomIn: () => deps.text('doc.pdf.zoomIn'),
    fitAria: () => deps.text('doc.pdf.fitAria'),
    fitTitle: () => deps.text('doc.pdf.fitTitle')
  });
  setXlsxUiTexts({
    emptySheet: () => deps.text('doc.xlsx.emptySheet'),
    rowsTruncated: (params) => deps.text('doc.xlsx.rowsTruncated', params),
    colsTruncated: (params) => deps.text('doc.xlsx.colsTruncated', params),
    notePrefix: () => deps.text('doc.xlsx.notePrefix')
  });
  setPptxUiTexts({
    notice: () => deps.text('doc.pptx.notice'),
    pageHeading: (params) => deps.text('doc.pptx.pageHeading', params),
    emptyPage: () => deps.text('doc.pptx.emptyPage')
  });

  // ⑭ code 视图 + jsonl 卡 UI 文案（L1 族③，closure Task 11，text 域）：code 视图
  // 超限提示条三条 / 搜索扫描进度条 / 错误卡 meta 兜底词与 jsonl 卡状态条 / 卡片
  // 徽标 / 展开钮此前是包内中文字面量——现改为「包内英文缺省 + setCodeUiTexts /
  // setJsonlUiTexts 单缝」（getter 读取时刻求值），扩展恒注入本目录值（zh 值与被
  // 替换的字面量逐字节等价 → zh 渲染输出零变化）。带占位符骨架键经 deps.text
  // params 槽传参。缝归属：render-text 与 render-binary / render-doc 是并列包，缝
  // 不共用；code 缝经包根 '.' 转出口，jsonl 缝在子路径。
  setCodeUiTexts({
    plainNotice: (params) => deps.text('text.code.plainNotice', params),
    lazyNotice: (params) => deps.text('text.code.lazyNotice', params),
    streamLimitNotice: (params) => deps.text('text.code.streamLimitNotice', params),
    scanPercent: (params) => deps.text('text.code.scanPercent', params),
    scanKb: (params) => deps.text('text.code.scanKb', params),
    scanHitsSuffix: (params) => deps.text('text.code.scanHitsSuffix', params),
    errorMetaName: () => deps.text('text.code.errorMetaName')
  });
  setJsonlUiTexts({
    streamLimitSuffix: () => deps.text('text.jsonl.streamLimitSuffix'),
    statusTitle: () => deps.text('text.jsonl.statusTitle'),
    failedBadge: (params) => deps.text('text.jsonl.failedBadge', params),
    badgeParseFailed: () => deps.text('text.jsonl.badgeParseFailed'),
    badgeLineTruncated: () => deps.text('text.jsonl.badgeLineTruncated'),
    badgeLineOversize: () => deps.text('text.jsonl.badgeLineOversize'),
    capNotice: (params) => deps.text('text.jsonl.capNotice', params),
    expandAll: () => deps.text('text.jsonl.expandAll'),
    totalLines: (params) => deps.text('text.jsonl.totalLines', params),
    loadedLines: (params) => deps.text('text.jsonl.loadedLines', params)
  });

  // ⑮ 「渲染/源码」切钮显示词派生（L1 族③，closure Task 11，稳定标识范式）：html.ts
  // 与 diagramFile.ts 的切钮缝只产出 'render' | 'source' 稳定标识（DegradedViewMode
  // 先例——包内传中文标签会让 en locale 的切钮成为中英混排），显示词由本块经目录键
  // （text.view.render / text.view.source，两缝共用同表）按 locale 派生。html 沙箱
  // iframe title（「{name} 渲染预览」）同面处理。
  setHtmlViewToggleLabel((id) => deps.text(id === 'render' ? 'text.view.render' : 'text.view.source'));
  setDiagramViewToggleLabel((id) => deps.text(id === 'render' ? 'text.view.render' : 'text.view.source'));
  setHtmlFrameTitle((name) => deps.text('text.html.frameTitle', { name }));

  // ⑯ 灯箱控制钮 aria（L1 族③，closure Task 11，lightbox 域）：markdown 灯箱六钮
  // aria-label 此前是包内中文字面量——现改为「包内英文缺省 + setLightboxUiTexts
  // 单缝」（getter 读取时刻求值），扩展恒注入本目录值（zh 值与被替换的字面量逐字节
  // 等价 → zh 渲染输出零变化）。缝归属：vviewer-lightbox 与各渲染包是并列包，缝不
  // 共用；扩展侧对 vviewer-lightbox 有直接依赖，直引注入（web 侧经 markdown 组合包
  // 转出口）。
  setLightboxUiTexts({
    prevAria: () => deps.text('lightbox.aria.prev'),
    nextAria: () => deps.text('lightbox.aria.next'),
    zoomOutAria: () => deps.text('lightbox.aria.zoomOut'),
    zoomInAria: () => deps.text('lightbox.aria.zoomIn'),
    resetAria: () => deps.text('lightbox.aria.reset'),
    closeAria: () => deps.text('lightbox.aria.close')
  });

  // ⑰ 外域拦截 img title（L1 族③，closure Task 11，sanitize 域）：BUG-17/BUG-40
  // 拦截面的 title 域名提示句式此前是包内中文字面量——现改为「包内英文缺省 +
  // setBlockedExternalImageTitle 单缝」（getter 读取时刻求值），扩展恒注入本目录
  // 值（zh 值与被替换的字面量逐字节等价 → zh 渲染输出零变化）。缝归属：
  // vviewer-sanitize 与各渲染包是并列包，缝不共用（⑧ 档位 provider 缝同包既有先例）。
  setBlockedExternalImageTitle((host) => deps.text('sanitize.img.blockedTitle', { host }));

  // ⑱ markdown 管线 UI 文案（L1 族④，closure Task 12，md 域）：复制徽标四词/图源
  // 切换钮两词/enrich 外域媒体 title 与 wikilink 降级 title/懒加载占位按钮三词与
  // aria/导出 TOC 标题此前是包内中文缺省（DEFAULT_UI_TEXTS 等）——现改为「包内英文
  // 缺省 + setMarkdownUiTexts 单缝」（getter 读取时刻求值，enrich/export 管线外消费
  // 点经 markdownUiText 同通道），扩展恒注入本目录值（zh 值与被替换的字面量逐字节
  // 等价 → zh 渲染输出零变化）。带占位符骨架键（externalMediaTitle/lazyLoadAria）
  // 经 deps.text params 槽传参。缝归属：markdown 与 render-text / render-media 是
  // 并列包，缝不共用；管线期 ctx.ui 仍为实例级覆盖（本缝 < ctx.ui）。
  setMarkdownUiTexts(() => ({
    copyTitle: deps.text('md.ui.copyTitle'),
    copyLabel: deps.text('md.ui.copyLabel'),
    copiedLabel: deps.text('md.ui.copiedLabel'),
    copyFailedLabel: deps.text('md.ui.copyFailedLabel'),
    diagramLabel: deps.text('md.ui.diagramLabel'),
    sourceLabel: deps.text('md.ui.sourceLabel'),
    externalMediaTitle: (params) => deps.text('md.ui.externalMediaTitle', params),
    wikilinkUnsupportedTitle: deps.text('md.ui.wikilinkUnsupportedTitle'),
    lazyVideo: deps.text('md.ui.lazyVideo'),
    lazyAudio: deps.text('md.ui.lazyAudio'),
    lazyImage: deps.text('md.ui.lazyImage'),
    lazyLoadAria: (params) => deps.text('md.ui.lazyLoadAria', params),
    tocTitle: deps.text('md.ui.tocTitle')
  }));

  const dispatcher = createDispatcher(registry);

  // 嵌套附件渲染实例登记（key=nested target）：同 target 重渲染先销毁旧实例，重渲前
  // reset / dispose 统一销毁（此前 dispatch 返回值被丢弃 → 实例与 worker 永不释放）。
  const nestedInstances = new Map<HTMLElement, RenderedInstance>();
  const releaseNestedInstances = (): void => {
    for (const instance of nestedInstances.values()) instance.destroy();
    nestedInstances.clear();
  };

  // 嵌套附件分派（foreign 20 组）：有渲染器 → dispatcher 渲染到 nested target；无渲染器 /
  // 超深度 → host save-attachment（替代浏览器 a[download]）。深度登记与 web viewer.ts 同源。
  nestedDispatchImpl = async (data, name, target, signal, depth) => {
    if (depth > FOREIGN_NESTED_DEPTH_LIMIT) {
      await saveAttachment(name, data);
      return;
    }
    const ext = extOf(name);
    if (!registry.byExtension(ext)) {
      await saveAttachment(name, data);
      return;
    }
    const source: FileSource = {
      storeId: 'foreign-nested',
      storeLabel: deps.text('viewer.nested.storeLabel'),
      path: name,
      name,
      store: NESTED_ATTACHMENT_STORE
    };
    markForeignNestedDepth(target, depth);
    const result = await dispatcher.dispatch(source, data as Uint8Array<ArrayBuffer>, target, {
      signal
    });
    if (disposed || signal.aborted) {
      result.instance.destroy();
      return;
    }
    const previous = nestedInstances.get(target);
    if (previous && previous !== result.instance) previous.destroy();
    nestedInstances.set(target, result.instance);
  };

  // archive 条目点击监听（Task 10 接 Task 9 裁决）：claim 事件 → 用包内 store 嵌套分派
  // 渲染到预览容器（保留外层树可见）；单槽预览——在嵌套 archive 预览内再点条目时，
  // 新预览替换当前预览元素并保留外层 main 树（reset/dispose 统一清理）。dispose 释放
  // 已接管 store（worker 不泄漏）。
  const claimedArchiveStores = new Set<TreeStore>();
  let archivePreviewEl: HTMLElement | null = null;
  let archivePreviewInstance: RenderedInstance | null = null;
  let archiveAbort: AbortController | null = null;
  let archiveOpenSeq = 0;

  const resolveArchiveTarget = (): HTMLElement | null => {
    const spec = deps.archiveEntryTarget;
    const provided = typeof spec === 'function' ? spec() : spec;
    if (provided) return provided;
    if (typeof document === 'undefined') return null;
    return document.querySelector<HTMLElement>('.vv-shell__main') ?? document.body ?? null;
  };

  const resetArchiveEntry = (): void => {
    archiveAbort?.abort();
    archiveAbort = null;
    archiveOpenSeq += 1;
    archivePreviewInstance?.destroy();
    archivePreviewInstance = null;
    archivePreviewEl?.remove();
    archivePreviewEl = null;
    releaseNestedInstances();
    for (const store of claimedArchiveStores) releaseArchiveStore(store);
    claimedArchiveStores.clear();
  };

  const openArchiveEntry = async (
    detail: ArchiveOpenDetail,
    targetHost: HTMLElement
  ): Promise<void> => {
    const seq = ++archiveOpenSeq;
    archiveAbort?.abort();
    const controller = new AbortController();
    archiveAbort = controller;
    archivePreviewInstance?.destroy();
    archivePreviewInstance = null;
    archivePreviewEl?.remove();
    archivePreviewEl = null;

    const preview = document.createElement('div');
    preview.className = 'vv-archive-entry';
    preview.dataset['path'] = detail.path;
    preview.title = detail.path || detail.name;
    targetHost.append(preview);
    archivePreviewEl = preview;

    const source: FileSource = {
      storeId: detail.store.id,
      storeLabel: detail.store.displayName(),
      path: detail.path,
      name: detail.name,
      store: detail.store,
      ...(detail.size != null ? { size: detail.size } : {})
    };
    try {
      const result = await dispatcher.dispatch(source, null, preview, {
        signal: controller.signal,
        read: async (range, signal) => {
          const bytes = await detail.store.read(detail.path, { range, signal });
          return bytes as Uint8Array<ArrayBuffer>;
        }
      });
      // 迟到落定守卫：装配已 dispose / 新条目已取代（seq 变化）/ 请求被 abort 时销毁
      // 实例并丢弃（不覆盖新预览、不挂孤儿 DOM）。
      if (disposed || seq !== archiveOpenSeq || controller.signal.aborted) {
        result.instance.destroy();
        return;
      }
      archivePreviewInstance = result.instance;
    } catch (err: unknown) {
      // 迟到/已取消失败同样丢弃（不向新预览/已销毁装配挂错误卡）。
      if (disposed || seq !== archiveOpenSeq || controller.signal.aborted) return;
      const code = (err as { code?: unknown } | null)?.code;
      // 有码错误经 errorMessageOf 求值目录译文；但 `dispatch.read-failed` 是结构身份码
      // （不上键，message 构造时刻已承载底层错误译文）——直取 err.message 保留 detail，
      // 否则 errorMessageOf 会以泛化串擦除底层原因（core errors.ts M21 域面裁决）。
      const message =
        typeof code === 'string' && code !== '' && code !== 'dispatch.read-failed'
          ? errorMessageOf(err)
          : err instanceof Error
            ? err.message
            : errorMessageOf(err);
      archivePreviewInstance = showErrorCard(preview, message, { name: detail.name });
    }
  };

  const onArchiveOpen = (ev: Event): void => {
    if (disposed) return;
    const detail = (ev as CustomEvent<ArchiveOpenDetail>).detail;
    if (!detail || typeof detail.path !== 'string' || !detail.store) return;
    const targetHost = resolveArchiveTarget();
    if (!targetHost) return;
    // 接管 store 所有权（archiveRenderer 事件取消契约）
    ev.preventDefault();
    claimedArchiveStores.add(detail.store);
    void openArchiveEntry(detail, targetHost);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(ARCHIVE_OPEN_EVENT, onArchiveOpen);
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener(ARCHIVE_OPEN_EVENT, onArchiveOpen);
    }
    resetArchiveEntry();
  };

  return {
    registry,
    dispatcher,
    nestedDispatch,
    resetArchiveEntry,
    dispose,
    seams: {
      highlightFence: fenceToHtml,
      markdownBackend,
      resolveRemoteBase,
      markdownImageResolver: deps.resolveImage,
      relativeLinkResolver: deps.resolveLink,
      relativeLinkOpener: deps.openLink,
      diagramOptions,
      externalImagePolicyProvider,
      renderFailedText,
      errorCardTitleText,
      errorCardMetaNoExtText,
      errorCardMetaExtText,
      errorCardMetaBinaryText,
      errorCardRetryText,
      errorCardOpenAsText,
      errorCardOpenAsPlainText,
      errorCardOpenAsHexText,
      degradedCardTitleText,
      degradedCardDetailText,
      diagramFailureCardTitleText,
      diagramOversizeCardTitleText,
      diagramOversizeCardDetailText,
      markdownDegradedCardTitleText,
      markdownDegradedCardDetailText,
      mediaPlaybackFailedText,
      pdfWorkerUrlProvider,
      hexWorkerUrlProvider
    }
  };
}

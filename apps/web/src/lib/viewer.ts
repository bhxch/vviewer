import { createRegistry, createDispatcher, GENERATED_EXTENSIONS, getRemoteBase, type Dispatcher, type Registry, type Renderer, type FileSource } from '@bhxch/vviewer-core';
import { codeRenderer, attachHighlightRouter, setDegradedCardTitleText, setDegradedCardDetailText, setCodeUiTexts } from '@bhxch/vviewer-render-text';
import {
  createDiagramFileRenderers,
  setDiagramFailureCardTitleText,
  setDiagramOversizeCardTitleText,
  setDiagramOversizeCardDetailText,
  setDiagramViewToggleLabel
} from '@bhxch/vviewer-render-text/diagramFile';
import { createForeignFileRenderers, NESTED_ATTACHMENT_STORE } from './foreignRenderers';
import { createGplForeignRenderers, withGltfCodeCandidate } from './gplRenderers';
import { resolveGplRenderersBase } from './gplRenderersConfig';
import { withLocalizedLabel } from './rendererLabels';
import { degradedViewLabel } from './degradedViewLabels';
// markdown 渲染组合包（@bhxch/vviewer-markdown）：渲染器与注入缝的实现单源。装配语义
// 与 render-text 转出口时期一致（render-text/markdown/* 现为对组合包的纯转出口）。
import {
  markdownRenderer,
  setMarkdownBackend,
  setMarkdownImageResolver,
  setMarkdownDegradedCardTitleText,
  setMarkdownDegradedCardDetailText,
  setMarkdownDiagramErrorText,
  setMarkdownUiTexts,
  setRelativeLinkResolver,
  setRelativeLinkOpener,
  setDiagramOptions,
  setHighlightFence,
  setResolveRemoteBase,
  setLightboxUiTexts,
  renderMarkdownBody
} from '@bhxch/vviewer-markdown';
// 围栏高亮桥（HighlightClient worker 单例 → 围栏 HTML）：实现留在 render-text
// （client attach 于其 code 模块，桥必须与 attach 同包），经组合包 setHighlightFence
// 注入——同一实例只走这一条路径，包内默认主线程高亮器不参与（不双轨化）。
import { fenceToHtml } from '@bhxch/vviewer-render-text/markdown/markdownRenderer';
import { DEFAULT_KROKI_HOST, resolveDiagramType } from '@bhxch/vviewer-render-diagram';
import { htmlRenderer, setHtmlFrameTitle, setHtmlViewToggleLabel } from '@bhxch/vviewer-render-text/html';
import { imageRenderer } from '@bhxch/vviewer-render-media';
import { isMediaErrorCode } from '@bhxch/vviewer-render-media/errors';
import {
  avRenderer,
  setHlsFatalText,
  setMediaPlaybackFailedText,
  setMpegtsFatalText,
  setStreamLoaderFailedNoticeText
} from '@bhxch/vviewer-render-media/av';
import { pdfRenderer, setPdfUiTexts } from '@bhxch/vviewer-render-doc';
import { docxRenderer } from '@bhxch/vviewer-render-doc/docx';
import { setXlsxUiTexts, xlsxRenderer } from '@bhxch/vviewer-render-doc/xlsx';
import { setPptxUiTexts, pptxRenderer } from '@bhxch/vviewer-render-doc/pptx';
import { hexRenderer, setHexUiTexts } from '@bhxch/vviewer-render-binary';
import { archiveRenderer } from '@bhxch/vviewer-render-archive';
import { configureLibarchive } from '@bhxch/vviewer-render-archive/libarchiveStore';
import { jsonlRenderer, setJsonlUiTexts } from '@bhxch/vviewer-render-text/jsonl';
import { downloadNestedAttachment, markForeignNestedDepth, FOREIGN_NESTED_DEPTH_LIMIT, type NestedDispatch } from '@bhxch/vviewer-render-foreign';
import { browser } from '$app/env';
import {
  setRenderFailedText,
  setErrorCardMetaBinaryText,
  setErrorCardMetaExtText,
  setErrorCardMetaNoExtText,
  setErrorCardOpenAsHexText,
  setErrorCardOpenAsPlainText,
  setErrorCardOpenAsText,
  setErrorCardRetryText,
  setErrorCardTitleText,
  errorMessageOf
} from '@bhxch/vviewer-core';
import { setBlockedExternalImageTitle, setExternalImagePolicyProvider } from '@bhxch/vviewer-sanitize';
import { translate as t } from './i18n/core';
import { ensureHighlightClient, computeRouter } from './highlightClient';
import { routeLargeFileHighlight } from './highlightRouter';
import { resolveImageBlobUrl } from './markdownImages';
import { resolveRelativeLinkTarget } from './markdownLinks';
import { addTab, showStatusNotice } from './openFlow.svelte';
import { addDirStoreTab } from './tabsModel.svelte';
import { hasNonDiagramFence } from './markdownFence';
import { loadSettings } from './stores/settings';
import { resolveEnginesHost } from './cdnProfiles';
import { resolveWebOfflineEngines } from './offlineEngines';
import { loadCapabilities, loadDiagramCapabilities } from './serverCapsCache';
import { effectiveMode, resolveMermaidTheme } from './theme';

// BUG-22 启发式的单测锚（实现抽在 markdownFence.ts——无 $app 依赖的纯模块，
// markdownImages.ts 同款抽出模式；viewer.ts 转出口径一致）
export { hasNonDiagramFence };

/** M1 渲染器注册表：代码/文本、markdown、html 沙箱预览、图片（含消毒后的 SVG）、音视频。
 * M4 追加：PDF（render-doc）、hex/结构树（render-binary）、压缩包 zip/tar/7z/rar
 * （render-archive，libarchive worker 走静态拷贝的 /libarchive/worker-bundle.js）、
 * Office 三件套 docx/xlsx/pptx（render-doc；docx/pptx 的内置默认是 file-viewer 桥接
 * 的版式/幻灯片还原，render-doc 的 mammoth 简化视图/文本提纲以候选注册）。
 * Task 5 追加（spec 2026-11-04-file-viewer-integration §5.1）：图表文件 29 型
 * （id diagram-<type>），必须先于 codeRenderer 安装（generated 补空位铁律，见下）。
 * 计划 3 Task 2 追加（spec §6.3）：file-viewer 桥接第一波 10 组 41 扩展名 + 计划 4
 * Task 2 第二波 10 组 75 扩展名（jxl 不绑定，wasm 自 hex 转移；id foreign-<group>），
 * 同铁律下居 codeRenderer 之前（diagram 块之后）。
 *
 * 装配面包装：内置渲染器的 label 经目录键化（rendererLabels.ts——包内中文字面量
 * → `get label()` getter 派生，zh 值逐字节等价、en 值给英文）。包装点定在 install
 * 一处：装配语句序（diagram → foreign 桥接 → GPL 可选（启用时）→ code → … →
 * generated fallback）与其源序锚零改动。label 消费点同源生效——错误卡 open-as 动作钮（「以 X 打开」
 * 此前在 en 下渲染成「Open as HTML 预览」中英混排）、「打开方式」下拉、状态栏
 * 渲染器指示器。未列入键表者（图表渲染器 / markdown / pdf / jsonl——label 已是
 * 通行专名或英文）原样沿用包内 label。 */
const rawRegistry = createRegistry();
export const registry: Registry = {
  ...rawRegistry,
  install(renderer: Renderer): void {
    rawRegistry.install(withLocalizedLabel(renderer));
  }
};

// core dispatch 错误面兜底文案注入（Task 7 域 D，errors 域）：vviewer-core 保持零
// i18n 依赖（依赖方向不反转），errorMessageOf 空文案兜底经注入缝从目录取值——
// getter 形态使错误卡构造时刻现取当下 locale（apps/web 恒注入，渲染输出恒走目录；
// core 独立消费回落包内英文缺省，非显示面契约）。
setRenderFailedText(() => t('errors.renderFailed'));

// core 错误卡族文案注入（i18n Task 21 域 core，errors 域）：错误卡的标题 / meta 行
// 三片段 / 动作钮文案此前是包内中文字面量——现改为「包内英文缺省 + 注入缝」，本块
// 注入 zh/en 目录值（getter 形态 → 构造时刻现取当下 locale）。zh 目录值与被替换的
// 字面量逐字节等价 → zh locale 渲染输出零变化（既有 e2e 中文锚不翻）。选路失败
// detail 的两条 seam 已废除（design 2026-11-28 Task 3/M23：产出只喂 throw）——
// 该面改挂 dispatch 域码经 setCodedErrorText 有码缝求值（mountsSync.ts 装配段注入）。
// 渲染器注册 label（errorRenderer.label '错误'）属渲染器 label 族，不在此面——
// 已键化（L1 族①扩展 B：rendererLabels.ts BUILTIN_LABEL_KEYS 第 10 键
// viewer.renderer.error，包内字面量保留为缺省）。
setErrorCardTitleText(() => t('errors.card.title'));
setErrorCardMetaNoExtText(() => t('errors.card.metaNoExt'));
setErrorCardMetaExtText((ext) => t('errors.card.metaExt', { ext }));
setErrorCardMetaBinaryText(() => t('errors.card.metaBinary'));
setErrorCardRetryText(() => t('errors.card.retry'));
setErrorCardOpenAsText((label) => t('errors.card.openAs', { label }));
setErrorCardOpenAsPlainText(() => t('errors.card.openAsPlainText'));
setErrorCardOpenAsHexText(() => t('errors.card.openAsHex'));

// render-text 错误卡族文案注入（i18n Task 22 域 render-text，errors 域）：超大输入
// 降级卡的标题 / detail 与图表失败卡 / 图表降级卡的标题 / detail 此前是包内中文字面量
// ——现改为「包内英文缺省 + 注入缝」，本块注入 zh/en 目录值（getter 形态 → 构造时刻
// 现取当下 locale）。zh 目录值与被替换的字面量逐字节等价 → zh locale 渲染输出零变化
// （既有 e2e 中文锚不翻）。
// 降级视图标签：包内只传**稳定标识**（'source' / 'plainText'），显示词由本块经
// 目录键（errors.card.view*）按 locale 派生——包内传中文标签会让 en locale 的
// 降级卡成为中英混排句。失败原因 message（reasonText(e)）仍属包内错误 message 族，
// 遗留 L1，本族只 i18n 化句式不 i18n 化 message 本体。
// 缝归属：render-text 与 markdown / render-media 是并列包，各有各的 setter，缝不共用。
setDegradedCardTitleText(() => t('errors.card.degradedTitle'));
setDegradedCardDetailText((size, mode) =>
  t('errors.card.degradedDetail', { size, mode: degradedViewLabel(mode) })
);
setDiagramFailureCardTitleText(() => t('errors.card.diagramFailedTitle'));
setDiagramOversizeCardTitleText(() => t('errors.card.diagramOversizeTitle'));
setDiagramOversizeCardDetailText((size) => t('errors.card.diagramOversizeDetail', { size }));

// markdown 错误卡族文案注入（i18n Task 23 域 markdown，errors 域）：超大输入降级为
// 纯文本视图的提示卡标题 / detail 此前是包内中文字面量——现改为「包内英文缺省 +
// 注入缝」，本块注入 zh/en 目录值（getter 形态 → 构造时刻现取当下 locale）。zh 目录值
// 与被替换的字面量逐字节等价 → zh locale 渲染输出零变化（既有 e2e 中文锚不翻）。
// 降级视图标签（本包恒为「纯文本视图」）属包内显示标签族，遗留 L1，本族只 i18n 化
// 句式不 i18n 化标签本体。
// 缝归属：markdown 与 render-text / render-media 是并列包，各有各的 setter，缝不共用
// （故键名与 render-text 的 degraded* 区分）。
setMarkdownDegradedCardTitleText(() => t('errors.card.mdDegradedTitle'));
setMarkdownDegradedCardDetailText((size) => t('errors.card.mdDegradedDetail', { size }));

// markdown 图内错误卡失败原因求值缝（design 2026-11-28 L6 Task 5）：图表引擎错误码化
// 后（render-diagram errors.diagram.*，math 无 krokiType 的 katex 失败直上图内错误卡），
// pipeline 消费点经本缝求值——注入 core errorMessageOf（code → catalogs errors.diagram.*
// 译文，mountsSync 的 setCodedErrorText 有码缝同通道），缺省回落 raw message（包独立
// 消费零变化）。缝归属：markdown 与 render-text 并列包，缝不共用（T4 reasonText 先例）。
setMarkdownDiagramErrorText(errorMessageOf);

// markdown 管线 UI 文案注入（L1 族④，closure Task 12，md 域）：复制徽标四词/图源
// 切换钮两词/enrich 外域媒体 title 与 wikilink 降级 title/懒加载占位按钮三词与
// aria/导出 TOC 标题此前是包内中文缺省（DEFAULT_UI_TEXTS 等）——现改为「包内英文
// 缺省 + setMarkdownUiTexts 单缝」（getter 读取时刻求值，enrich/export 管线外消费
// 点经 markdownUiText 同通道），本块注入 zh/en 目录值。zh 目录值与被替换的字面量
// 逐字节等价 → zh locale 渲染输出零变化（既有 e2e 中文锚「图」「源码」「加载视频」
// 等不翻）。带占位符骨架键（externalMediaTitle/lazyLoadAria）经 LooseT 传 params
// （动态键同款宽松签名；静态键仍走严格 t——键名拼错编译红）。管线期 ctx.ui 仍为
// 实例级覆盖（本缝 < ctx.ui）。缝归属：markdown 与 render-text / render-media 是
// 并列包，各有各的 setter，缝不共用。
setMarkdownUiTexts(() => ({
  copyTitle: t('md.ui.copyTitle'),
  copyLabel: t('md.ui.copyLabel'),
  copiedLabel: t('md.ui.copiedLabel'),
  copyFailedLabel: t('md.ui.copyFailedLabel'),
  diagramLabel: t('md.ui.diagramLabel'),
  sourceLabel: t('md.ui.sourceLabel'),
  externalMediaTitle: (params) => (t as LooseT)('md.ui.externalMediaTitle', params),
  wikilinkUnsupportedTitle: t('md.ui.wikilinkUnsupportedTitle'),
  lazyVideo: t('md.ui.lazyVideo'),
  lazyAudio: t('md.ui.lazyAudio'),
  lazyImage: t('md.ui.lazyImage'),
  lazyLoadAria: (params) => (t as LooseT)('md.ui.lazyLoadAria', params),
  tocTitle: t('md.ui.tocTitle')
}));

/** 动态键目录取值形态（mountsSync.ts 同款）：`errors.<code>` 派生键不经静态键字面量。 */
type LooseT = (key: string, params?: Record<string, string | number>) => string;

// render-media 错误卡族文案注入（i18n Task 24 域 render-media，errors 域）：媒体播放
// 失败 detail 句式与本地 m3u8 不可播放两处静态错误卡文案此前是包内中文字面量——现为
// 「包内英文缺省 + 注入缝」，本块注入 zh/en 目录值（getter 形态 → 构造时刻现取当下
// locale）。zh 目录值与被替换的字面量逐字节等价 → zh locale 渲染输出零变化（既有 e2e
// 中文锚不翻）。
// L6 Task 6（design 2026-11-28 M21 族⑤）：{message} 槽改载 media 域码
// （videoErrorMessage 五档映射的 media.err-*）——**缝签名不变、产出语义变**，getter
// 以 isMediaErrorCode 分流：码形态缝内求值 `errors.<code>` 目录译文（errors.media.*，
// mountsSync 的 setCodedErrorText 有码缝同通道）再进句式；非码 message（HLS/mpegts
// fatal 文案——族③化见下方三缝，closure Task 11）原样进句式（行为零变化）。image 双 seam（setImageDecodeFailedText/
// setSvgParseFailedText）随 M23 废除：解码/SVG 失败改挂 media.decode-failed/
// svg-parse-failed 经 core errorMessageOf 求值（dispatcher 错误卡 / 超时兜底卡双点同源），
// 装配行与 errors.card.mediaDecodeFailed/svgParseFailed 旧键同步清除。
// 缝归属：render-media 与 core / render-text / markdown 是并列包，各有各的 setter，缝
// 不共用。媒体错误卡的动作钮文案沿用 core 已有的错误卡族缝（与 dispatcher 级错误卡
// 同源，不二次定义同义文案）。
setMediaPlaybackFailedText((message) =>
  t('errors.card.mediaPlaybackFailed', {
    message: isMediaErrorCode(message) ? (t as LooseT)(`errors.${message}`) : message
  })
);

// ArtPlayer notice / fatal 句式注入（L1 族③，closure Task 11，av 域 + T6 carry）：
// ArtPlayer notice 的「流播放器加载失败：」与 HLS/mpegts 运行期 fatal 升级错误卡的
// 两句 {message} 槽文案此前是包内中文字面量——现改为「包内英文缺省 + 注入缝」
// （getter 读取时刻求值），本块注入 zh/en 目录值。zh 目录值与被替换的字面量逐字节
// 等价 → zh locale 渲染输出零变化。
// T6 遗留接线（notice 码形态）：loader 装配失败的 {message} 槽承载 media 域码
// （media.mse-unsupported 守卫 throw，码先行落位）——getter 以 isMediaErrorCode
// 分流，码形态缝内求值 `errors.<code>` 目录译文（errors.media.*，与上方
// mediaPlaybackFailed 同一通道）再进句式；非码 message 原样进句式（行为零变化）。
// 本地 m3u8 不可播放的静态缝（setLocalHlsUnsupportedText）随 T6 评审裁定 M23 废除
// （唯一消费是 render throw）：throw 点改挂 media.local-hls-unsupported 有码错误，
// 译文经 core errorMessageOf（dispatch 错误卡 → errors.media.local-hls-unsupported，
// zh 与被废除缝的注入值逐字节等价）——本块不再装配该缝。
// 缝归属：render-media 与 core / render-text / markdown 是并列包，缝不共用。
setStreamLoaderFailedNoticeText((message) =>
  t('av.notice.loaderFailed', {
    message: isMediaErrorCode(message) ? (t as LooseT)(`errors.${message}`) : message
  })
);
setHlsFatalText((details) => (details === null ? t('av.fatal.hlsUnknown') : t('av.fatal.hls', { details })));
setMpegtsFatalText((errorType) => t('av.fatal.mpegts', { errorType }));

// hex 面板 UI 文案注入（L1 族③，closure Task 9，hex 域）：hex 渲染面板的工具条
// placeholder/aria-label/按钮与搜索/跳转状态行、结构树状态行此前是包内中文字面量
// ——现改为「包内英文缺省 + setHexUiTexts 单缝」（22 键聚一份 HexUiTexts 记录，
// 不搞逐键独立 setter），本块注入 zh/en 目录值（getter 形态 → 读取时刻现取当下
// locale，locale 切换即生效）。zh 目录值与被替换的字面量逐字节等价 → zh locale
// 渲染输出零变化（既有 e2e 中文锚不翻）。带占位符骨架键（hitIndexed/hitTotal/
// rootStatus/unknownBinary/parseFailed）经 LooseT 传 params（动态键同款宽松签名；
// 静态键仍走严格 t——键名拼错编译红）。缝归属：render-binary 与 core / render-text
// / markdown / render-media 是并列包，各有各的 setter，缝不共用。
setHexUiTexts({
  gotoPlaceholder: () => t('hex.toolbar.gotoPlaceholder'),
  gotoAria: () => t('hex.toolbar.gotoAria'),
  searchPlaceholder: () => t('hex.toolbar.searchPlaceholder'),
  searchAria: () => t('hex.toolbar.searchAria'),
  caseToggleAria: () => t('hex.toolbar.caseToggleAria'),
  prevHitAria: () => t('hex.toolbar.prevHitAria'),
  nextHitAria: () => t('hex.toolbar.nextHitAria'),
  cancel: () => t('hex.toolbar.cancel'),
  windowReadFailed: () => t('hex.toolbar.windowReadFailed'),
  jumpedToEnd: () => t('hex.status.jumpedToEnd'),
  noHits: () => t('hex.status.noHits'),
  hitIndexed: (params) => (t as LooseT)('hex.status.hitIndexed', params),
  hitTotal: (params) => (t as LooseT)('hex.status.hitTotal', params),
  truncatedSuffix: () => t('hex.status.truncatedSuffix'),
  searchReadFailed: () => t('hex.status.searchReadFailed'),
  evenDigitsRequired: () => t('hex.status.evenDigitsRequired'),
  cancelled: () => t('hex.status.cancelled'),
  structSummary: () => t('hex.struct.summary'),
  structTruncatedSuffix: () => t('hex.struct.truncatedSuffix'),
  rootStatus: (params) => (t as LooseT)('hex.struct.rootStatus', params),
  unknownBinary: (params) => (t as LooseT)('hex.struct.unknownBinary', params),
  parseFailed: (params) => (t as LooseT)('hex.struct.parseFailed', params)
});

// doc 包三渲染器部件 UI 文案注入（L1 族③，closure Task 10，doc 域）：pdf 页码指示/
// 工具条 aria/title、xlsx 空表与截断提示条、pptx 提纲 notice/卡片页头/空页此前是
// 包内中文字面量——现改为「包内英文缺省 + setPdfUiTexts / setXlsxUiTexts /
// setPptxUiTexts per-文件单缝」（共用包内 uiTexts.ts makeUiTexts 工厂，与 hex 单缝
// 同构），本块注入 zh/en 目录值（getter 形态 → 读取时刻现取当下 locale，locale 切换
// 即生效）。zh 目录值与被替换的字面量逐字节等价 → zh locale 渲染输出零变化（既有
// e2e 中文锚不翻：b-media-office-viewer「第 1 / 6 页」「放大」等）。带占位符骨架键
// （pageIndicator/rowsTruncated/colsTruncated/pageHeading）经 LooseT 传 params；
// 静态键仍走严格 t——键名拼错编译红。缝归属：render-doc 与 render-binary 是并列包，
// 各有各的 setter，缝不共用。
setPdfUiTexts({
  pageIndicator: (params) => (t as LooseT)('doc.pdf.pageIndicator', params),
  zoomOut: () => t('doc.pdf.zoomOut'),
  zoomIn: () => t('doc.pdf.zoomIn'),
  fitAria: () => t('doc.pdf.fitAria'),
  fitTitle: () => t('doc.pdf.fitTitle')
});
setXlsxUiTexts({
  emptySheet: () => t('doc.xlsx.emptySheet'),
  rowsTruncated: (params) => (t as LooseT)('doc.xlsx.rowsTruncated', params),
  colsTruncated: (params) => (t as LooseT)('doc.xlsx.colsTruncated', params),
  notePrefix: () => t('doc.xlsx.notePrefix')
});
setPptxUiTexts({
  notice: () => t('doc.pptx.notice'),
  pageHeading: (params) => (t as LooseT)('doc.pptx.pageHeading', params),
  emptyPage: () => t('doc.pptx.emptyPage')
});

// render-text jsonl 卡与 code 视图 UI 文案注入（L1 族③，closure Task 11，text 域）：
// jsonl 卡的状态条（行数口径/流式上限后缀/失败徽标/title）、卡片徽标与封顶截断条、
// 展开钮，code 视图的超限提示条三条、搜索扫描进度条骨架与命中后缀、错误卡 meta
// name 兜底词此前是包内中文字面量——现改为「包内英文缺省 + setJsonlUiTexts /
// setCodeUiTexts 单缝」（getter 读取时刻求值），本块注入 zh/en 目录值。zh 目录值与
// 被替换的字面量逐字节等价 → zh locale 渲染输出零变化（既有 e2e 中文锚不翻：
// b-jsonl-degrade-chain「已加载 N 行/共 N 行」、b-code-scan-resilience「扫描中 N%
// （已命中 M 处）」、b-io-streaming 流式上限横幅等）。带占位符骨架键经 LooseT 传
// params；静态键仍走严格 t——键名拼错编译红。缝归属：render-text 与 render-binary
// / render-doc 是并列包（缝各有各的 setter 不共用）；code 缝为包根 '.' 转出口，
// jsonl 缝在 '@bhxch/vviewer-render-text/jsonl' 子路径。
setCodeUiTexts({
  plainNotice: (params) => (t as LooseT)('text.code.plainNotice', params),
  lazyNotice: (params) => (t as LooseT)('text.code.lazyNotice', params),
  streamLimitNotice: (params) => (t as LooseT)('text.code.streamLimitNotice', params),
  scanPercent: (params) => (t as LooseT)('text.code.scanPercent', params),
  scanKb: (params) => (t as LooseT)('text.code.scanKb', params),
  scanHitsSuffix: (params) => (t as LooseT)('text.code.scanHitsSuffix', params),
  errorMetaName: () => t('text.code.errorMetaName')
});
setJsonlUiTexts({
  streamLimitSuffix: () => t('text.jsonl.streamLimitSuffix'),
  statusTitle: () => t('text.jsonl.statusTitle'),
  failedBadge: (params) => (t as LooseT)('text.jsonl.failedBadge', params),
  badgeParseFailed: () => t('text.jsonl.badgeParseFailed'),
  badgeLineTruncated: () => t('text.jsonl.badgeLineTruncated'),
  badgeLineOversize: () => t('text.jsonl.badgeLineOversize'),
  capNotice: (params) => (t as LooseT)('text.jsonl.capNotice', params),
  expandAll: () => t('text.jsonl.expandAll'),
  totalLines: (params) => (t as LooseT)('text.jsonl.totalLines', params),
  loadedLines: (params) => (t as LooseT)('text.jsonl.loadedLines', params)
});

// 「渲染/源码」切钮显示词派生（L1 族③，closure Task 11，稳定标识范式）：html.ts 与
// diagramFile.ts 的切钮缝只产出 'render' | 'source' 稳定标识（DegradedViewMode 先例
// ——包内传中文标签会让 en locale 的切钮成为中英混排），显示词由本块经目录键
// （text.view.render / text.view.source，两缝共用同表——同语义同词）按 locale 派生。
// html 沙箱 iframe title（「{name} 渲染预览」）同面处理（模板 getter 单缝，{name}
// 骨架目录值内插值）。
setHtmlViewToggleLabel((id) => t(id === 'render' ? 'text.view.render' : 'text.view.source'));
setDiagramViewToggleLabel((id) => t(id === 'render' ? 'text.view.render' : 'text.view.source'));
setHtmlFrameTitle((name) => t('text.html.frameTitle', { name }));

// 灯箱控制钮 aria 注入（L1 族③，closure Task 11，lightbox 域）：markdown 灯箱
// prev/next/缩放/重置/关闭六钮的 aria-label 此前是包内中文字面量——现改为「包内
// 英文缺省 + setLightboxUiTexts 单缝」（6 键聚一份记录，getter 读取时刻求值），
// 本块注入 zh/en 目录值。zh 目录值与被替换的字面量逐字节等价 → zh locale 渲染输出
// 零变化。缝归属：vviewer-lightbox 与 render-text / render-media 是并列包，缝不
// 共用；web 侧经 @bhxch/vviewer-markdown 转出口注入（无直接依赖），vscode 侧直引。
setLightboxUiTexts({
  prevAria: () => t('lightbox.aria.prev'),
  nextAria: () => t('lightbox.aria.next'),
  zoomOutAria: () => t('lightbox.aria.zoomOut'),
  zoomInAria: () => t('lightbox.aria.zoomIn'),
  resetAria: () => t('lightbox.aria.reset'),
  closeAria: () => t('lightbox.aria.close')
});

// 外域拦截 img title 注入（L1 族③，closure Task 11，sanitize 域）：BUG-17/BUG-40
// 拦截面的 title 域名提示句式（「已拦截外部图片：{host}」）此前是包内中文字面量
// ——现改为「包内英文缺省 + setBlockedExternalImageTitle 单缝」（getter 读取时刻
// 求值），本块注入 zh/en 目录值。zh 目录值与被替换的字面量逐字节等价 → zh locale
// 渲染输出零变化（既有 e2e 中文锚不翻：b-markdown-links-media）。缝归属：
// vviewer-sanitize 与各渲染包是并列包，缝不共用（setExternalImagePolicyProvider
// 档位 provider 缝同包既有先例）。
setBlockedExternalImageTitle((host) => t('sanitize.img.blockedTitle', { host }));

/** 图表文件 server 分支的远端调用通道（DiagramFileRenderOpts.remoteCall 执行缝）：
 * md 管线同源的 computeRouter 描述缝（{url, headers}，与 setDiagramOptions 注入点
 * 同一封装）在此代 fetch——传输面与 remoteMarkdown 同款（鉴权头 + JSON body +
 * 非 2xx 抛错 + JSON 解析）；未连接服务器 reject（server 模式由渲染端按
 * server→local→kroki 链降级）。 */
function diagramFileRemoteCall(path: string, init?: { method?: string; body?: unknown }): Promise<unknown> {
  const call = computeRouter.remoteCall(path);
  if (!call) return Promise.reject(new Error(t('viewer.remote.diagramNoServer')));
  return (async () => {
    const res = await fetch(call.url, {
      method: init?.method ?? 'POST',
      headers: { ...call.headers, 'content-type': 'application/json' },
      body: JSON.stringify(init?.body)
    });
    if (!res.ok) throw new Error(t('viewer.remote.diagramHttp', { status: res.status }));
    return res.json();
  })();
}

// 图表文件渲染器（29 型按映射序逐个 install）置顶安装：installFallbackExtensions 按
// 「专有先注册、generated 补空位」跳过已认领扩展名，顺序颠倒则 code 的 generated 补
// 空位先行认领 dot/mermaid/mmd/bpmn/dbml 等（均在 GENERATED_EXTENSIONS 内；gv/d2
// 不在其列，不依赖此序），diagram install 抛 RegistryError（装配序锚：render-text
// test/diagramFile.test.ts「装配序锚」组）。
for (const r of createDiagramFileRenderers({ remoteCall: diagramFileRemoteCall })) registry.install(r);

// ---------- file-viewer 桥接渲染器（spec §6.3：计划 3 Task 2 第一波 10 组 41 扩展名 + 计划 4 Task 2 第二波 10 组 75 扩展名） ----------

/** 嵌套附件分派（spec §6.4 数据画像 B 组：email 嵌套附件 → vviewer dispatcher
 * byExtension 承接，pdf/image/docx 等本地强项；深度限 3 由桥接层 renderNested 以
 * 显式 depth 形参强制——T2 评审 M1 精化：本实现收到 depth 后先登记到 target
 * （markForeignNestedDepth，桥接 render 启动时读回），再经 dispatch 分派；此处
 * depth 超限检查为防御性双闸（正常链路桥接层已拦截）。byExtension 无渲染器
 * 的附件回落下载（不落错误卡片）；有渲染器时的渲染失败由 dispatch 既有错误卡片面
 * 承接（落在 nested target 内）。合成 source 无 store（buffer 直传路径不触 store 面，
 * rangeCapable 探测读空对象即 false；sibling 解析经桥接层 read 探测兜 null）。 */
const foreignNestedDispatch: NestedDispatch = async (data, name, target, signal, depth) => {
  if (depth > FOREIGN_NESTED_DEPTH_LIMIT) {
    downloadNestedAttachment(data, name);
    return;
  }
  const i = name.lastIndexOf('.');
  const ext = i < 0 ? '' : name.slice(i + 1).toLowerCase();
  if (!registry.byExtension(ext)) {
    downloadNestedAttachment(data, name);
    return;
  }
  const source: FileSource = {
    storeId: 'foreign-nested',
    storeLabel: t('viewer.nested.storeLabel'),
    path: name,
    name,
    store: NESTED_ATTACHMENT_STORE
  };
  // 深度登记（M1 契约）：target 与嵌套渲染实例一一对应（兄弟并发各持独立 target、
  // 错误重试同 target 复读同值），桥接 render 以它读回自身深度，链式传递闭环。
  markForeignNestedDepth(target, depth);
  // 窄型收窄（运行时不变量）：foreign 嵌套回调的字节源自 foreign 渲染器侧
  // ArrayBuffer（renderNestedBuffer 的 nestedBuffer）→ 桥接层 new Uint8Array 包装，
  // 恒为 ArrayBuffer backed，无 SharedArrayBuffer 面。
  await dispatcher.dispatch(source, data as Uint8Array<ArrayBuffer>, target, { signal });
};

// 桥接块必须先于 codeRenderer 安装（generated 补空位铁律）：eml/fods 在
// GENERATED_EXTENSIONS 内、tsv 已自 code 内置清单原子移除（与本次装配同一 commit），
// 第二波 geojson/kml/gpx/typ/typst/sig 同居 GENERATED_EXTENSIONS（自兜底转移）、
// wasm 已自 hex 清单原子移除（同 commit）——顺序颠倒即被 code/hex 抢注。
// @file-viewer/* 全动态 import（foreignRenderers.ts 内），主 chunk 零混入
// （Review Focus 4，T4 门禁锚）。
for (const r of createForeignFileRenderers({ nestedDispatch: foreignNestedDispatch })) registry.install(r);
// GPL 可选渲染器（spec 2026-12-29-gpl-optional-cad-3d-renderers §5.3）：设置
// gplRenderers.base 装配期读一次快照（保存后刷新页面生效）；未配置（空串）零影响，
// 不注册 foreign-cad/model、零请求。SSR 阶段（browser === false）恒禁用。gltf 为 33
// 扩展名与 GENERATED_EXTENSIONS 唯一交集：启用后归 foreign-model，code 保留为
// open-as 候选（withGltfCodeCandidate 附加 altExtensions）；禁用时原样安装 codeRenderer。
const gplBase = browser ? resolveGplRenderersBase(loadSettings()) : '';
if (gplBase !== '') {
  for (const r of createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })) registry.install(r);
}
registry.install(gplBase !== '' ? withGltfCodeCandidate(codeRenderer) : codeRenderer);
registry.install(markdownRenderer);
registry.install(htmlRenderer);
registry.install(imageRenderer);
registry.install(avRenderer);
registry.install(pdfRenderer);
registry.install(docxRenderer);
registry.install(xlsxRenderer);
registry.install(pptxRenderer);
registry.install(hexRenderer);
registry.install(archiveRenderer);
// JSON Lines 渲染器（.jsonl/.ndjson）：注册于生成物 fallback 之前——installFallbackExtensions
// 冲突跳过语义保证生成物不会覆盖专有注册（与 hex/archive 等专有渲染器同序原则）
registry.install(jsonlRenderer);

// C 项：手工清单之外的语法类扩展名由生成物补充（专有渲染器已先注册，冲突跳过）。
const fallback = registry.installFallbackExtensions('code', GENERATED_EXTENSIONS);
if (fallback.added.length > 0) {
  console.debug(`[viewer] generated extensions → code: +${fallback.added.length} (skipped ${fallback.skipped.length})`);
}

// libarchive worker 路径：worker bundle + wasm 由 vite 插件拷到 static/libarchive/
// （见 vite.config.ts copyLibarchiveAssets），仅存 URL 字符串，首次解包时才起 worker
if (browser) {
  configureLibarchive({ workerUrl: `${import.meta.env.BASE_URL}libarchive/worker-bundle.js` });
}

export const dispatcher: Dispatcher = createDispatcher(registry);

// 默认渲染器偏好（设置「打开方式」节，settings.rendererDefaults）：闭包现读设置
// （setDiagramOptions 同款——「应用」后下一次选路即时生效，不持快照）。
// registry.byExtension 只在偏好 id 属于该扩展名候选时采用，否则回落扩展名所有者；
// dispatcher 选路、确认门文案、嵌套附件分派同经 byExtension，偏好一致生效。
// '' = 内置默认。SSR 无 localStorage，不注入即恒为所有者。
if (browser) {
  registry.setPreferenceResolver((ext) => loadSettings().rendererDefaults[ext] || undefined);
}

// M2：应用启动即预热 tree-sitter 高亮 Worker（握手 + 资产就绪早于首个 code tab；
// 失败只告警一次，渲染端对 code.ts 的 attachHighlightClient 保持未注入 → 降级 hljs）
if (browser) {
  ensureHighlightClient()?.catch((e: unknown) => {
    console.warn('[highlight] client init failed, falling back to hljs', e);
  });
  // BUG-10：>2MB 文件问路由（local/无 path/auto 门在注入侧硬拦为本地——server-served
  // auto 不限大小走服务端，本地来源恒 hljs 分块零 POST；裁决注释见 highlightRouter.ts）
  attachHighlightRouter(routeLargeFileHighlight);
}

// ---------- markdown 渲染组合包接线（@bhxch/vviewer-markdown，自 render-text 转出口切换） ----------

// 围栏高亮单一路径：app 的 tree-sitter worker client（highlightClient create →
// attachHighlightClient 注入 render-text code 模块）经 fenceToHtml 桥为组合包的
// HighlightFence。SSR/测试环境不渲染 markdown，不注入即保持包内默认值（不触达）。
if (browser) {
  setHighlightFence(fenceToHtml);
}

// 远程计算来源决策注入缝（组合包不依赖 @bhxch/vviewer-core 的 getRemoteBase）：远程
// store 文件（core 远程注册表有 remote base）向注入后端传 {path, storeId}，本地
// 恒 null——原 markdownRenderer 渲染路径内联判断的等价形态。纯注册表查询无
// 浏览器依赖，不入 browser 门（与渲染期原行为一致：任何环境都可裁决）。
setResolveRemoteBase((source) =>
  getRemoteBase(source.storeId) !== undefined ? { path: source.path, storeId: source.storeId } : null
);

// ---------- markdown 正文引擎接入 compute 路由（M7 Task 2，M6 遗留） ----------

/** 在途远程 markdown 渲染的中止控制器（cancelMarkdownRemote 随 tab 切换一并 abort，对齐 highlight 的 remoteAbort 模式）。 */
let markdownRemoteAbort: AbortController | null = null;

/** tab 切换/重渲染时取消在途远程 markdown 请求（不留无主连接）。 */
export function cancelMarkdownRemote(): void {
  markdownRemoteAbort?.abort();
  markdownRemoteAbort = null;
}

/**
 * 远程 markdown：POST /api/compute/markdown（Bearer），body {text, options}。
 * 未连接服务器抛错——router 的 auto 会回退本地 markdown-it；显式 remote 如实
 * 报错不静默回退（与远程高亮同一语义）。wikilinks 不开启：与本地引擎能力对齐
 * （markdown-it 无 wikilinks，开启会让 auto 回退前后渲染结果不一致）。
 * abort 抛错经 router 折叠：auto 回退本地、remote 走错误卡片（既有路径）。
 */
async function remoteMarkdown(text: string): Promise<string> {
  const call = computeRouter.remoteCall('/api/compute/markdown');
  if (!call) throw new Error(t('viewer.remote.mdNoServer'));
  // 挂 tab 级 abort：cancelMarkdownRemote（tab 切换/重渲染）时中止在途请求
  const ac = new AbortController();
  markdownRemoteAbort = ac;
  try {
    const res = await fetch(call.url, {
      method: 'POST',
      headers: { ...call.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ text, options: undefined }),
      signal: ac.signal
    });
    if (!res.ok) throw new Error(t('viewer.remote.mdHttp', { status: res.status }));
    const data = (await res.json()) as { html: string };
    return data.html;
  } finally {
    if (markdownRemoteAbort === ac) markdownRemoteAbort = null;
  }
}

/**
 * 注入 markdown 正文后端：renderer 只认注入的 fn，路由裁决与回退全在这里——
 * routeMarkdown 按 policy × compute 能力 × 服务端 path 裁决（auto 失败回退本地
 * markdown-it；remote 失败如实抛错 → ViewerPane 错误卡片），comrak 返回的 HTML
 * 由 renderer 走 sanitize+enrich+pipeline 全管线。
 */
if (browser) {
  setMarkdownBackend(async ({ text, src }) => {
    // BUG-22：auto 下含 fenced code block 的 markdown 留本地——围栏二级高亮仍由
    // 本地 hljs 完成（markdownRenderer fenceToHtml），「远程 comrak 正文 + 本地 hljs
    // 围栏」的组合会让「渲染: 远程」指示与实际语义割裂，且违背偏差 #5 的裁决精神
    // （带注入语言的内容留本地）。spec §2.5 细化（hasNonDiagramFence，纯函数见
    // markdownFence.ts）：仅「非图表语言或无语言」围栏才强制留本地；纯图表/math
    // 围栏文档路由服务端——原生子集（graphviz/svgbob）服务端直出，其余图表语言
    // 客户端管线接管，高亮语义无损（图表围栏本就跳过 hljs/tree-sitter）。行首
    // ≤3 空格的 ```/~~~ 启发式检测（代码块内的假围栏会误判，门控只损失远程机会、
    // 不损正确性）；显式 remote 仍远程。
    const policy = loadSettings().computePolicy;
    const localOnly = policy === 'auto' && hasNonDiagramFence(text);
    const res = await computeRouter.routeMarkdown(
      src,
      text,
      undefined,
      () => Promise.resolve(renderMarkdownBody(text)),
      src && !localOnly ? (mdText) => remoteMarkdown(mdText) : undefined
    );
    if (!res.ok) throw new Error(res.error ?? t('viewer.remote.mdFailed'));
    return { html: res.data ?? '', where: res.where };
  });
}

// ---------- markdown 相对图片解析（终审 M3：相对图片 404；L4 大小上限） ----------

if (browser) {
  // 相对图片 → 同 store 文件 blob URL：store 读失败（不存在/无权限）抛错由 renderer
  // 捕获后保留原 src（404 现状）；URL 随渲染实例 destroy 释放（renderer 侧 revoke）。
  // 解析逻辑（路径规范 + 大小上限）抽在 markdownImages.ts（无 $app 依赖，可单测）。
  setMarkdownImageResolver(async (src, source) =>
    // 组合包 resolver 形参为 FileSourceLike（结构子集，无 store 字段）；Renderer
    // 路径透传的实参恒为完整 FileSource（含 store），收窄取用。
    resolveImageBlobUrl((source as FileSource).store, source.path, src)
  );

  // spec D §3.1：外链图片档位 provider（loadSettings 现读——设置保存后下一渲染生效，
  // getDiagramOptions 同款口径；normalizeSettings 已归一 allowlist）
  setExternalImagePolicyProvider(() => {
    const s = loadSettings();
    return { policy: s.markdown.externalImages, allowlist: s.markdown.externalImagesAllowlist };
  });

  // spec D §3.2：相对链接解析 + 打开通道（source 窄取 FileSource.store——markdownImages
  // 同款收窄；resolver reject 由组合包的**显式 .catch** 吞掉=当次点击无动作——评审
  // C1 已把「.then 无第二参」改为显式 catch，此处注释同步订正）。
  setRelativeLinkResolver(async (href, source) =>
    resolveRelativeLinkTarget((source as FileSource).store, source.path, href)
  );
  setRelativeLinkOpener((target, href, source) => {
    const store = (source as FileSource).store;
    if (target.kind === 'file') addTab(store, target.path, target.path.split('/').pop() ?? target.path);
    else if (target.kind === 'directory') addDirStoreTab(store); // 目录 tab（根）——子目录定位 MVP 不做（§5 裁量记档）
    else showStatusNotice(t('notice.openflow.relativeMissing', { path: target.path ?? href })); // 提示文案含完整解析路径（不取 basename——sub/missing.md 形态，T6 MDL-02 断言同口径；计划评审二轮 ① 落定）
  });
}

// ---------- markdown 图表渲染选项注入（spec 2026-10-19 §2.1/§2.3，Task 6） ----------

if (browser) {
  // getDiagramOptions 每次 render 调用一次 → 闭包直读 loadSettings（routeMarkdown
  // 同款模式），设置变更即时生效且 renderer 不持副本。krokiHost 空串回退注册表
  // 默认主机；mermaid 主题与 vv:appearance-applied 派发值同源（resolveMermaidTheme，
  // theme.ts）；模式三级回退：用户覆盖 → 注册表 defaultMode → 'local'。
  // spec §8.3（Task 5）能力消费同样闭包内现读（连接发生在模块装载后，顶层快照
  // 会把连接前的空集永久钉死）：serverDiagramOf 按 health diagrams 子集（类型 id
  // 归一后比对），krokiProxy 按 capabilities 'kroki-proxy' 恒宣告项；remoteCall
  // 透传 computeRouter 缝（remoteMarkdown 同款 {url, headers} 形态）。
  // getDiagramOptions 每次 render 调用一次（markdown 正文 + diagramFile）；选项对象
  // 按 key（影响标量/捕获 settings 的字段 + 生效亮暗 + 构建期 offlineEngines）缓存，
  // 未变化时复用同一对象（免每 render 重建 7 键对象与闭包）；能力类闭包仍每次调用
  // 现读 sessionStorage 缓存，settings 变更经 AppShell rev++ 触发重渲染时 key 变化重建。
  let lastDiagramOptionsKey = '';
  let lastDiagramOptions: ReturnType<NonNullable<Parameters<typeof setDiagramOptions>[0]>> | null =
    null;
  setDiagramOptions(() => {
    const s = loadSettings();
    const mode = effectiveMode(s.themeMode);
    const offlineEngines = resolveWebOfflineEngines();
    const key = JSON.stringify([mode, s.diagrams, s.cdn.engines, s.cdn.enginesCustom, offlineEngines]);
    if (lastDiagramOptions !== null && key === lastDiagramOptionsKey) return lastDiagramOptions;
    lastDiagramOptionsKey = key;
    lastDiagramOptions = {
      krokiHost: s.diagrams.krokiHost || DEFAULT_KROKI_HOST,
      // mermaid 主题（spec §9.2）：'auto' = 跟随外观亮暗（resolveMermaidTheme，外观
      // 切换经 vv:appearance-applied 即时重画）；显式五枚举原样——settings 保存路径
      // 的显式变更经 vv:diagram-settings-applied 即时重画（AppShell 派发）。
      mermaidTheme: s.diagrams.mermaidTheme === 'auto' ? resolveMermaidTheme(mode) : s.diagrams.mermaidTheme,
      krokiVia: s.diagrams.krokiVia,
      // CDN 引擎 host 覆写（spec C §3.2，Task 3）：settings.cdn.engines custom 档解析
      // （resolveEnginesHost，两档）；engines 两字段 diff 变化经 AppShell 派发 +
      // rev++ 重渲染触发本注入器现读（getDiagramOptions 每次 render 调用）。
      cdnEnginesHost: resolveEnginesHost(s),
      // 离线构建本地 CDN 引擎接缝（Task 15）：VV_OFFLINE_ENGINES 注入时提供 7 引擎
      // 本地 URL；在线/未注入不增键（保持既有 CDN 直链行为与对象形状）。
      ...(offlineEngines !== undefined ? { offlineEngines } : {}),
      serverDiagramOf: (lang) => loadDiagramCapabilities().includes(resolveDiagramType(lang)?.id ?? lang),
      krokiProxy: loadCapabilities().includes('kroki-proxy'),
      remoteCall: (path) => computeRouter.remoteCall(path),
      modeOf: (lang) => s.diagrams.modes[lang] ?? resolveDiagramType(lang)?.defaultMode ?? 'local',
      // 本地渲染器覆盖（spec §9.1）：键归一为注册表 id（别名 dot 同命中 graphviz），
      // 值经 loadSettings 白名单（仅注册表 renderers 选择面）；未配置返回 undefined
      // = 注册表默认渲染器 viz-js。
      rendererOf: (lang) => s.diagrams.renderers[resolveDiagramType(lang)?.id ?? lang]
    };
    return lastDiagramOptions;
  });
}

// dev-only HMR 防线（遗留 T14）：本模块是装配单例来源（registry、libarchive worker
// 配置、markdown backend/图片 resolver 注入），Vite 局部热替换会重跑装配——重复
// install 与新旧模块状态并存。decline 使变更冒泡为整页刷新，杜绝半新半旧状态；
// 生产构建 import.meta.hot 恒为 undefined，分支不存在。vite 8 起 SSR module
// runner 也给出 truthy 的 import.meta.hot 但无 accept.decline——加 SSR 收窄；
// 浏览器端 decline 自 accept 属性挪为 hot.decline() 顶级方法（运行时存在，见
// vite/dist/client 的 HMRContext），但 types/hot.d.ts 漏声明——受控断言补缺口。
if (!import.meta.env.SSR && import.meta.hot) {
  (import.meta.hot as unknown as { decline(): void }).decline();
}

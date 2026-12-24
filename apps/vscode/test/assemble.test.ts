// assemble.test.ts — webview 装配层契约（spec H T3 Step 2）。
//
// 覆盖面（计划 T3 Step 2 明列）：注册表安装序（code → markdown → …；`md` 归 markdown）、
// **十二处 setter 逐一断言**（含 `setPdfWorkerUrlProvider` / `setHexWorkerUrlProvider`
// 两条**必须接线**的缝：断言注入后取到 worker URL，**不接即 pdf 渲染死 / hex 挂死**；
// ⑫ setHexUiTexts 为 L1 族③ closure Task 9 新增、⑬ setPdfUiTexts 为 L1 族③
// closure Task 10 新增、⑱ setMarkdownUiTexts 为 L1 族④ closure Task 12 新增）、
// dispatcher 对单文件 source 选中预期渲染器。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { errorMessageOf, GENERATED_EXTENSIONS } from '@bhxch/vviewer-core';
import {
  getDiagramOptions,
  getHighlightFence,
  getMarkdownBackend,
  getMarkdownImageResolver,
  getRelativeLinkOpener,
  getRelativeLinkResolver,
  getResolveRemoteBase,
  markdownDegradedCardDetailText,
  markdownDegradedCardTitleText,
  markdownUiText,
  setMarkdownUiTexts
} from '@bhxch/vviewer-markdown';
import { getExternalImagePolicyProvider, blockedExternalImageTitle, setBlockedExternalImageTitle } from '@bhxch/vviewer-sanitize';
import { lightboxUiText, setLightboxUiTexts } from '@bhxch/vviewer-lightbox';
import { getPdfWorkerUrl, pdfUiText, setPdfUiTexts } from '@bhxch/vviewer-render-doc';
import { setXlsxUiTexts, xlsxUiText } from '@bhxch/vviewer-render-doc/xlsx';
import { setPptxUiTexts, pptxUiText } from '@bhxch/vviewer-render-doc/pptx';
import { getHexWorkerUrl, hexUiText, setHexUiTexts } from '@bhxch/vviewer-render-binary';
import { fenceToHtml } from '@bhxch/vviewer-render-text/markdown/markdownRenderer';
import {
  degradedCardDetailText,
  degradedCardTitleText,
  codeUiText,
  setCodeUiTexts
} from '@bhxch/vviewer-render-text';
import {
  DIAGRAM_FILE_EXTS,
  diagramFailureCardTitleText,
  diagramOversizeCardDetailText,
  diagramOversizeCardTitleText,
  diagramViewToggleLabel,
  setDiagramViewToggleLabel
} from '@bhxch/vviewer-render-text/diagramFile';
import { htmlFrameTitle, htmlViewToggleLabel, setHtmlFrameTitle, setHtmlViewToggleLabel } from '@bhxch/vviewer-render-text/html';
import { jsonlUiText, setJsonlUiTexts } from '@bhxch/vviewer-render-text/jsonl';
import {
  hlsFatalText,
  mediaPlaybackFailedText,
  mpegtsFatalText,
  setHlsFatalText,
  setMpegtsFatalText,
  setStreamLoaderFailedNoticeText,
  streamLoaderFailedNoticeText
} from '@bhxch/vviewer-render-media/av';
import { assembleViewer, type AssembleDeps } from '../src/webview/assemble';
import { createSingleFileSource } from '../src/webview/store';
import { DEFAULT_WEBVIEW_SETTINGS, type AssetUris } from '../src/host/protocol';

const FOREIGN_IDS = [
  'foreign-email',
  'foreign-epub',
  'foreign-ofd',
  'foreign-chm',
  'foreign-word',
  'foreign-presentation',
  'foreign-spreadsheet',
  'foreign-iwork',
  'foreign-hangul',
  'foreign-wordperfect',
  'foreign-data',
  'foreign-design',
  'foreign-image',
  'foreign-geo',
  'foreign-typst',
  'foreign-dicom',
  'foreign-signature',
  'foreign-eda',
  'foreign-drawing',
  'foreign-midi'
];

const ASSETS: AssetUris = {
  grammarsBase: 'https://webview/assets/grammars/',
  queriesBase: 'https://webview/assets/queries/',
  runtimeDir: 'https://webview/assets/',
  grammars: {},
  binaryWorkerUrl: 'https://webview/binary-worker.js',
  pdfWorkerModernUrl: 'https://webview/pdf/pdf.worker.min.mjs',
  pdfWorkerLegacyUrl: 'https://webview/pdf/pdf.worker.legacy.min.mjs',
  fontsBase: 'https://webview/fonts/',
  katexCssUrl: 'https://webview/katex.min.css',
  katexExportCssUrl: 'https://webview/katex.export.css',
  themesUrl: 'https://webview/assets/themes.json',
  highlightWorkerSourceUrl: 'https://webview/highlight-worker.js',
  libarchiveWorkerUrl: 'https://webview/assets/libarchive/worker-bundle.js',
  foreignAssetsBase: 'https://webview/assets/foreign/'
};

function makeDeps(overrides: Partial<AssembleDeps> = {}): AssembleDeps {
  return {
    settings: DEFAULT_WEBVIEW_SETTINGS,
    assets: ASSETS,
    themeKind: 'light',
    resolveImage: async () => null,
    resolveLink: async () => ({ kind: 'missing' as const }),
    openLink: () => undefined,
    text: (key) => `t:${key}`,
    ...overrides
  };
}

// jsdom 无 ResizeObserver（code 渲染器的虚拟滚动用之）——照仓内 virtualScroller.test.ts 惯例打桩
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('装配层 · 注册表', () => {
  it('安装序：diagramFile 29 型 → foreign 20 组 → code → markdown → html → image → av → pdf → docx → xlsx → pptx → hex → archive → jsonl', () => {
    const { registry } = assembleViewer(makeDeps());
    expect(registry.all().map((r) => r.id)).toEqual([
      ...Object.keys(DIAGRAM_FILE_EXTS).map((type) => `diagram-${type}`),
      ...FOREIGN_IDS,
      'code',
      'markdown',
      'html',
      'image',
      'av',
      'pdf',
      'docx',
      'xlsx',
      'pptx',
      'hex',
      'archive',
      'jsonl'
    ]);
  });

  it('md/markdown 归 markdown 渲染器（非 code）', () => {
    const { registry } = assembleViewer(makeDeps());
    expect(registry.byExtension('md')?.id).toBe('markdown');
    expect(registry.byExtension('markdown')?.id).toBe('markdown');
  });

  it('html/htm 归 html 渲染器；pdf/png/mp4/jsonl 各归其主', () => {
    const { registry } = assembleViewer(makeDeps());
    expect(registry.byExtension('html')?.id).toBe('html');
    expect(registry.byExtension('htm')?.id).toBe('html');
    expect(registry.byExtension('pdf')?.id).toBe('pdf');
    expect(registry.byExtension('png')?.id).toBe('image');
    expect(registry.byExtension('mp4')?.id).toBe('av');
    expect(registry.byExtension('jsonl')?.id).toBe('jsonl');
  });

  it.skipIf(GENERATED_EXTENSIONS.length === 0)(
    'generated 兜底补空位（未被专有渲染器认领的语法类扩展名归 code）',
    () => {
      // 生成物未生成时（未跑 pnpm gen:sources，盘中仅 postinstall 写的占位空集）该认领面
      // 缺席 → 本例跳过（CI 恒有生成物 → 断言恒生效）
      const { registry } = assembleViewer(makeDeps());
      expect(registry.byExtension('zig')?.id).toBe('code');
      expect(registry.byExtension('nim')?.id).toBe('code');
    }
  );

  it('archive/Office/diagramFile 与 foreign 20 组均已装配', () => {
    const { registry } = assembleViewer(makeDeps());
    const ids = registry.all().map((r) => r.id);
    expect(ids).toContain('archive');
    expect(ids).toContain('docx');
    expect(ids).toContain('xlsx');
    expect(ids).toContain('pptx');
    expect(ids).toContain('diagram-mermaid');
    for (const id of FOREIGN_IDS) expect(ids).toContain(id);
    expect(registry.byExtension('eml')?.id).toBe('foreign-email');
    expect(registry.byExtension('docx')?.id).toBe('foreign-word');
    expect(registry.byExtension('xlsx')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('pptx')?.id).toBe('foreign-presentation');
  });

  it('补齐扩展名归其主：archive / Office / diagramFile', () => {
    const { registry } = assembleViewer(makeDeps());
    expect(registry.byExtension('zip')?.id).toBe('archive');
    expect(registry.byExtension('7z')?.id).toBe('archive');
    expect(registry.byExtension('tar')?.id).toBe('archive');
    expect(registry.byExtension('gz')?.id).toBe('archive');
    expect(registry.byExtension('docx')?.id).toBe('foreign-word');
    expect(registry.byExtension('xlsx')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('pptx')?.id).toBe('foreign-presentation');
    expect(registry.byExtension('mermaid')?.id).toBe('diagram-mermaid');
    expect(registry.byExtension('mmd')?.id).toBe('diagram-mermaid');
    expect(registry.byExtension('dot')?.id).toBe('diagram-graphviz');
    expect(registry.byExtension('gv')?.id).toBe('diagram-graphviz');
    expect(registry.byExtension('d2')?.id).toBe('diagram-d2');
    expect(registry.byExtension('dbml')?.id).toBe('diagram-dbml');
    expect(registry.byExtension('bpmn')?.id).toBe('diagram-bpmn');
  });
});

describe('装配层 · 十一处 setter 逐一断言', () => {
  it('① setHighlightFence（markdown 组合包）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getHighlightFence()).toBe(seams.highlightFence);
    expect(seams.highlightFence).toBe(fenceToHtml);
  });

  it('② setMarkdownBackend（恒本地）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getMarkdownBackend()).toBe(seams.markdownBackend);
  });

  it('③ setResolveRemoteBase（扩展无远程来源 → 恒 null）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getResolveRemoteBase()).toBe(seams.resolveRemoteBase);
    expect(seams.resolveRemoteBase({ storeId: 's', path: 'p' })).toBeNull();
  });

  it('④ setMarkdownImageResolver', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getMarkdownImageResolver()).toBe(seams.markdownImageResolver);
  });

  it('⑤ setRelativeLinkResolver', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getRelativeLinkResolver()).toBe(seams.relativeLinkResolver);
  });

  it('⑥ setRelativeLinkOpener', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getRelativeLinkOpener()).toBe(seams.relativeLinkOpener);
  });

  it('⑦ setDiagramOptions（返回注入值）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getDiagramOptions()).toBe(seams.diagramOptions());
    expect(getDiagramOptions()?.mermaidTheme).toBe('default');
    expect(getDiagramOptions()?.modeOf('mermaid')).toBe('local');
  });

  it('⑧ setExternalImagePolicyProvider（sanitize 包）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getExternalImagePolicyProvider()).toBe(seams.externalImagePolicyProvider);
    expect(getExternalImagePolicyProvider()?.()).toEqual({
      policy: 'blocked',
      allowlist: []
    });
  });

  it('⑨ setRenderFailedText（错误文案走注入值）', () => {
    const { seams } = assembleViewer(makeDeps());
    // 空文案回落注入的兜底（core 的 errorMessageOf 空串分支）
    expect(errorMessageOf(new Error(''))).toBe(seams.renderFailedText());
    expect(errorMessageOf(new Error(''))).toBe('t:errors.render.failed');
  });

  // ⑨'' render-text 错误卡族文案缝（i18n Task 22 域 render-text）：包内英文缺省 +
  // 注入缝，扩展恒注入本目录值——断言「注入后取到目录值」（不接即扩展侧回落英文
  // 缺省，en 用户见英文包内文案）。
  it('⑨2 render-text 错误卡族文案缝（注入后取到扩展目录值）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(degradedCardTitleText()).toBe(seams.degradedCardTitleText());
    expect(seams.degradedCardTitleText()).toBe('t:errors.card.degradedTitle');
    expect(degradedCardDetailText(20, 'source')).toBe(seams.degradedCardDetailText(20, 'source'));
    expect(seams.degradedCardDetailText(20, 'source')).toBe('t:errors.card.degradedDetail');
    expect(diagramFailureCardTitleText()).toBe(seams.diagramFailureCardTitleText());
    expect(seams.diagramFailureCardTitleText()).toBe('t:errors.card.diagramFailedTitle');
    expect(diagramOversizeCardTitleText()).toBe(seams.diagramOversizeCardTitleText());
    expect(seams.diagramOversizeCardTitleText()).toBe('t:errors.card.diagramOversizeTitle');
    expect(diagramOversizeCardDetailText(10)).toBe(seams.diagramOversizeCardDetailText(10));
    expect(seams.diagramOversizeCardDetailText(10)).toBe('t:errors.card.diagramOversizeDetail');
  });

  // ⑨''' markdown 错误卡族文案缝（i18n Task 23 域 markdown）：包内英文缺省 + 注入缝，
  // 扩展恒注入本目录值——断言「注入后取到目录值」（不接即扩展侧回落英文缺省）。
  it('⑨3 markdown 错误卡族文案缝（注入后取到扩展目录值）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(markdownDegradedCardTitleText()).toBe(seams.markdownDegradedCardTitleText());
    expect(seams.markdownDegradedCardTitleText()).toBe('t:errors.card.mdDegradedTitle');
    expect(markdownDegradedCardDetailText(20)).toBe(seams.markdownDegradedCardDetailText(20));
    expect(seams.markdownDegradedCardDetailText(20)).toBe('t:errors.card.mdDegradedDetail');
  });

  // ⑨'''' render-media 错误卡族文案缝（i18n Task 24 域 render-media）：包内英文缺省 +
  // 注入缝，扩展恒注入本目录值——断言「注入后取到目录值」（不接即扩展侧回落英文缺省）。
  // L6 Task 6：image 双 seam（mediaDecodeFailedText/svgParseFailedText）随 M23 废除，
  // 解码/SVG 失败改挂 media.decode-failed/svg-parse-failed 经 errorMessageOf 求值。
  it('⑨4 render-media 错误卡族文案缝（注入后取到扩展目录值）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(mediaPlaybackFailedText('boom')).toBe(seams.mediaPlaybackFailedText('boom'));
    expect(seams.mediaPlaybackFailedText('boom')).toBe('t:errors.card.mediaPlaybackFailed');
  });

  // ⑨4⁺ ArtPlayer notice / fatal 句式缝（L1 族③ closure Task 11，av 域 + T6 carry）：
  // 包内英文缺省 + 三缝，扩展恒注入本目录值——断言「注入后取到目录值」（notice 码
  // 形态经 isMediaErrorCode 分流求 errors.<code> 译文）。模块级态用后即清。
  it('⑨4⁺ setStreamLoaderFailedNoticeText / setHlsFatalText / setMpegtsFatalText（注入后取到扩展目录值）', () => {
    // text 桩带 params 展开：区分 notice {message} 槽的「码 → errors.<code> 译文」
    // 分流与「非码原样」直通（isMediaErrorCode 分流面，mediaPlaybackFailed 同通道）
    const textOf = (key: string, params?: Record<string, string | number>): string =>
      `t:${key}` + (params ? `{${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(',')}}` : '');
    assembleViewer(makeDeps({ text: textOf }));
    expect(streamLoaderFailedNoticeText('boom')).toBe('t:av.notice.loaderFailed{message=boom}');
    // 码形态：isMediaErrorCode 分流 → errors.<code> 目录键求值结果进 {message} 槽
    expect(streamLoaderFailedNoticeText('media.mse-unsupported')).toBe(
      't:av.notice.loaderFailed{message=t:errors.media.mse-unsupported}'
    );
    expect(hlsFatalText('bufferStalledError')).toBe('t:av.fatal.hls{details=bufferStalledError}');
    expect(hlsFatalText(null)).toBe('t:av.fatal.hlsUnknown');
    expect(mpegtsFatalText('NetworkError')).toBe('t:av.fatal.mpegts{errorType=NetworkError}');
    setStreamLoaderFailedNoticeText(null);
    setHlsFatalText(null);
    setMpegtsFatalText(null); // 模块级缝用后即清：缺省态不泄漏
    expect(streamLoaderFailedNoticeText('boom')).toBe('Stream player failed to load: boom');
    expect(hlsFatalText(null)).toBe('HLS stream error: unknown error');
    expect(mpegtsFatalText('NetworkError')).toBe('Stream playback error (NetworkError); playback stopped');
  });

  it('⑩ setPdfWorkerUrlProvider（注入后取到 worker URL——不接即 pdf 渲染死）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getPdfWorkerUrl()).toBe(seams.pdfWorkerUrlProvider());
    expect([ASSETS.pdfWorkerModernUrl, ASSETS.pdfWorkerLegacyUrl]).toContain(getPdfWorkerUrl());
  });

  it('⑪ setHexWorkerUrlProvider（注入后取到 worker URL——不接即 hex 挂死）', () => {
    const { seams } = assembleViewer(makeDeps());
    expect(getHexWorkerUrl()).toBe(seams.hexWorkerUrlProvider());
    expect(getHexWorkerUrl()).toBe(ASSETS.binaryWorkerUrl);
  });

  // ⑫ hex 面板 UI 文案缝（L1 族③ closure Task 9）：包内英文缺省 + setHexUiTexts 单缝，
  // 扩展恒注入本目录值——断言「注入后取到目录值」（不接即扩展侧回落英文缺省）。
  // 静态键 + 带占位符骨架键各抽一；hexUiText 为包级稳定访问面，模块级态用后即清。
  it('⑫ setHexUiTexts（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(hexUiText('cancel')).toBe('t:hex.toolbar.cancel');
    expect(hexUiText('structSummary')).toBe('t:hex.struct.summary');
    expect(hexUiText('hitIndexed', { index: 1, total: 2 })).toBe('t:hex.status.hitIndexed');
    setHexUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
    expect(hexUiText('cancel')).toBe('Cancel');
  });

  // ⑬ doc 域 UI 文案缝（L1 族③ closure Task 10；Task 9 补齐 Office 后 xlsx/pptx 两缝
  // 随装配接线）：包内英文缺省 + setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts
  // per-文件单缝，扩展恒注入本目录值——断言「注入后取到目录值」（不接即扩展侧回落
  // 英文缺省）。静态键 + 带占位符骨架键各抽一；模块级态用后即清。
  it('⑬ setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(pdfUiText('zoomIn')).toBe('t:doc.pdf.zoomIn');
    expect(pdfUiText('fitTitle')).toBe('t:doc.pdf.fitTitle');
    expect(pdfUiText('pageIndicator', { current: 1, total: 6 })).toBe('t:doc.pdf.pageIndicator');
    expect(xlsxUiText('emptySheet')).toBe('t:doc.xlsx.emptySheet');
    expect(xlsxUiText('rowsTruncated', { total: 250, limit: 200 })).toBe('t:doc.xlsx.rowsTruncated');
    expect(xlsxUiText('notePrefix')).toBe('t:doc.xlsx.notePrefix');
    expect(pptxUiText('notice')).toBe('t:doc.pptx.notice');
    expect(pptxUiText('pageHeading', { page: 2 })).toBe('t:doc.pptx.pageHeading');
    expect(pptxUiText('emptyPage')).toBe('t:doc.pptx.emptyPage');
    setPdfUiTexts(null);
    setXlsxUiTexts(null);
    setPptxUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
    expect(pdfUiText('zoomIn')).toBe('Zoom in');
    expect(xlsxUiText('emptySheet')).toBe('(empty worksheet)');
    expect(pptxUiText('notice')).toBe(
      'Text outline view: slide text only, original layout not reproduced'
    );
  });

  // ⑭ code 视图 + jsonl 卡 UI 文案缝（L1 族③ closure Task 11）：包内英文缺省 +
  // setCodeUiTexts / setJsonlUiTexts 单缝，扩展恒注入本目录值——断言「注入后取到
  // 目录值」。静态键 + 带占位符骨架键各抽一。模块级态用后即清。
  it('⑭ setCodeUiTexts / setJsonlUiTexts（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(codeUiText('errorMetaName')).toBe('t:text.code.errorMetaName');
    expect(codeUiText('scanPercent', { percent: 42 })).toBe('t:text.code.scanPercent');
    expect(codeUiText('plainNotice', { mb: 200 })).toBe('t:text.code.plainNotice');
    expect(jsonlUiText('expandAll')).toBe('t:text.jsonl.expandAll');
    expect(jsonlUiText('totalLines', { count: 3 })).toBe('t:text.jsonl.totalLines');
    setCodeUiTexts(null);
    setJsonlUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
    expect(codeUiText('errorMetaName')).toBe('Code');
    expect(jsonlUiText('expandAll')).toBe('Expand all');
  });

  // ⑮ 切钮稳定标识派生（L1 族③ closure Task 11）：html / diagramFile 两缝只产出
  // 'render' | 'source' 稳定标识，显示词经 text.view.render / text.view.source 目录
  // 键派生——断言标识 → 目录值的映射与 null 解绑回缺省英文。
  it('⑮ setHtmlViewToggleLabel / setDiagramViewToggleLabel / setHtmlFrameTitle（标识 → 目录值）', () => {
    assembleViewer(makeDeps());
    expect(htmlViewToggleLabel('render')).toBe('t:text.view.render');
    expect(htmlViewToggleLabel('source')).toBe('t:text.view.source');
    expect(diagramViewToggleLabel('render')).toBe('t:text.view.render');
    expect(diagramViewToggleLabel('source')).toBe('t:text.view.source');
    expect(htmlFrameTitle('a.html')).toBe('t:text.html.frameTitle');
    setHtmlViewToggleLabel(null);
    setDiagramViewToggleLabel(null);
    setHtmlFrameTitle(null); // 模块级缝用后即清：缺省态不泄漏
    expect(htmlViewToggleLabel('render')).toBe('Render');
    expect(diagramViewToggleLabel('source')).toBe('Source');
    expect(htmlFrameTitle('a.html')).toBe('a.html render preview');
  });

  // ⑯ 灯箱控制钮 aria 缝（L1 族③ closure Task 11）：包内英文缺省 +
  // setLightboxUiTexts 单缝，扩展恒注入本目录值——断言「注入后取到目录值」。
  // 模块级态用后即清。
  it('⑯ setLightboxUiTexts（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(lightboxUiText('prevAria')).toBe('t:lightbox.aria.prev');
    expect(lightboxUiText('closeAria')).toBe('t:lightbox.aria.close');
    setLightboxUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
    expect(lightboxUiText('prevAria')).toBe('Previous image');
  });

  // ⑰ 外域拦截 img title 缝（L1 族③ closure Task 11）：包内英文缺省 +
  // setBlockedExternalImageTitle 单缝，扩展恒注入本目录值——断言「注入后取到目录
  // 值」。模块级态用后即清。
  it('⑰ setBlockedExternalImageTitle（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(blockedExternalImageTitle('evil.example')).toBe('t:sanitize.img.blockedTitle');
    setBlockedExternalImageTitle(null); // 模块级缝用后即清：缺省态不泄漏
    expect(blockedExternalImageTitle('evil.example')).toBe('External image blocked: evil.example');
  });

  // ⑱ markdown 管线 UI 文案缝（L1 族④ closure Task 12）：包内英文缺省 +
  // setMarkdownUiTexts 单缝，扩展恒注入本目录值——断言「注入后取到目录值」（静态
  // 键 + 带占位符模板键各抽一；markdownUiText 为包级稳定访问面，enrich/export 消费
  // 点同通道）。模块级态用后即清：缺省态不泄漏。
  it('⑱ setMarkdownUiTexts（注入后取到扩展目录值）', () => {
    assembleViewer(makeDeps());
    expect(markdownUiText('diagramLabel')).toBe('t:md.ui.diagramLabel');
    expect(markdownUiText('copyTitle')).toBe('t:md.ui.copyTitle');
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      't:md.ui.externalMediaTitle'
    );
    expect(markdownUiText('lazyLoadAria', { label: 'x', host: 'e.example' })).toBe(
      't:md.ui.lazyLoadAria'
    );
    setMarkdownUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
    expect(markdownUiText('diagramLabel')).toBe('Diagram');
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      'External media: e.example (click to play to start the request)'
    );
  });
});

describe('装配层 · 数据面与 dispatcher', () => {
  it('单文件 store 注入 source（core singleFile 先例）', () => {
    const source = createSingleFileSource(new Uint8Array([1, 2, 3]), 'a.md', '/x/a.md');
    expect(source.name).toBe('a.md');
    expect(source.path).toBe('/x/a.md');
    expect(source.size).toBe(3);
    expect(source.store.id).toContain('single:a.md:3');
  });

  it('dispatcher 对单文件 source 选中预期渲染器（md → markdown）', async () => {
    const { dispatcher } = assembleViewer(makeDeps());
    const bytes = new TextEncoder().encode('# Title\n\ntext\n');
    const source = createSingleFileSource(bytes, 'a.md', '/x/a.md');
    const target = document.createElement('div');
    const result = await dispatcher.dispatch(source, bytes as Uint8Array<ArrayBuffer>, target);
    expect(result.rendererId).toBe('markdown');
    result.instance.destroy();
  });

  it('dispatcher 对单文件 source 选中预期渲染器（txt → code）', async () => {
    const { dispatcher } = assembleViewer(makeDeps());
    const bytes = new TextEncoder().encode('plain text\n');
    const source = createSingleFileSource(bytes, 'a.txt', '/x/a.txt');
    const target = document.createElement('div');
    const result = await dispatcher.dispatch(source, bytes as Uint8Array<ArrayBuffer>, target);
    expect(result.rendererId).toBe('code');
    result.instance.destroy();
  });
});

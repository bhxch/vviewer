// packageUiTexts.test.ts — 包缝 zh 断言 app 侧锚（候选3/C3：包内测试删 zh 值表，
// 值面迁本文件直读 catalog）。render-binary / render-doc / render-text / lightbox
// / sanitize / markdown 各包的 UI 文案缝在包内测试只保「缺省英文 + getter 机制」
// 断言——包测试不得 import apps（依赖方向根因），故 zh 值正确性由本文件直读
// i18n/catalogs 真 zh 值注入后断言「缝输出 == catalog 值」钉住
// （rendererLabels.test.ts 形态先例）。
//
// 覆盖缝全集（与 viewer.ts 装配注入一一对应）：
// - setHexUiTexts（hex.* 22 键）/ setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts（doc.* 12 键）
// - setJsonlUiTexts（text.jsonl.* 10 键）/ setCodeUiTexts（text.code.* 7 键）
// - setHtmlViewToggleLabel / setDiagramViewToggleLabel（text.view.* 稳定标识派生）
//   / setHtmlFrameTitle（text.html.frameTitle）
// - setLightboxUiTexts（lightbox.aria.* 6 键，经 @bhxch/vviewer-markdown 转出口）
// - setBlockedExternalImageTitle（sanitize.img.blockedTitle）
// - setMarkdownUiTexts（md.ui.* 13 键）/ setMarkdownDiagramErrorText（errors.md.* 3 码）
//
// 自证性质：catalog 值变更即红——本文件不是普通快照，是防包内值表复活的机制本身。
// 验证法：临时改任一 catalog zh 值 → 对应断言红；还原 → 绿（Task 3 Step 1 实测，
// 扩展轮多键合并自证同法）。
//
// DOM 形态面：hex 以 renderHex 直渲、lightbox 以 openLightbox 直开（aria == catalog
// 值）、sanitize 以 sanitizeHtml 直净（title == catalog 值）；doc/jsonl/code/md 的
// DOM 消费点与各自 UiText 同取一份 getter（包内 sentinel 注入 DOM 测试已钉接线面），
// 故值面在 UiText 级断言即 DOM 形态终值；zh DOM 另有 e2e 锚（b-media-office-viewer、
// b-jsonl-degrade-chain、md-diagrams「图」等）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hexUiText,
  renderHex,
  setHexUiTexts,
  type HexUiKey,
  type HexUiTextGetter
} from '@bhxch/vviewer-render-binary';
import { pdfUiText, setPdfUiTexts, type PdfUiKey } from '@bhxch/vviewer-render-doc';
import { setXlsxUiTexts, xlsxUiText, type XlsxUiKey } from '@bhxch/vviewer-render-doc/xlsx';
import { setPptxUiTexts, pptxUiText, type PptxUiKey } from '@bhxch/vviewer-render-doc/pptx';
import { codeUiText, setCodeUiTexts, type CodeUiKey } from '@bhxch/vviewer-render-text';
import { jsonlUiText, setJsonlUiTexts, type JsonlUiKey } from '@bhxch/vviewer-render-text/jsonl';
import {
  diagramViewToggleLabel,
  setDiagramViewToggleLabel
} from '@bhxch/vviewer-render-text/diagramFile';
import {
  htmlFrameTitle,
  htmlViewToggleLabel,
  setHtmlFrameTitle,
  setHtmlViewToggleLabel
} from '@bhxch/vviewer-render-text/html';
import {
  LIGHTBOX_OVERLAY_ID,
  collectGallery,
  lightboxUiText,
  markdownDiagramErrorText,
  markdownUiText,
  openLightbox,
  removeLightboxOverlay,
  setLightboxUiTexts,
  setMarkdownDiagramErrorText,
  setMarkdownUiTexts,
  MD_ERROR_CODES,
  type LightboxUiKey
} from '@bhxch/vviewer-markdown';
import {
  blockedExternalImageTitle,
  sanitizeHtml,
  setBlockedExternalImageTitle
} from '@bhxch/vviewer-sanitize';
import { interpolate } from './i18n/core';
import { messages as zhHex } from './i18n/catalogs/zh-CN/hex';
import { messages as zhDoc } from './i18n/catalogs/zh-CN/doc';
import { messages as zhText } from './i18n/catalogs/zh-CN/text';
import { messages as zhLightbox } from './i18n/catalogs/zh-CN/lightbox';
import { messages as zhSanitize } from './i18n/catalogs/zh-CN/sanitize';
import { messages as zhMd } from './i18n/catalogs/zh-CN/md';
import { messages as zhErrors } from './i18n/catalogs/zh-CN/errors';

type Params = Record<string, string | number>;

/** 目录直读 getter 表构造：seam 键 → 目录键映射（目录键拼错 → 目录键联合编译红）。
 * getter 读取时刻现取目录值——与装配 t() getter 同纪律。 */
function getterTable<K extends string, CK extends string>(
  mapping: Record<K, CK>,
  catalog: Record<CK, string>
): Record<K, (params?: Params) => string> {
  const table = {} as Record<K, (params?: Params) => string>;
  for (const [seamKey, catalogKey] of Object.entries(mapping) as [K, CK][]) {
    table[seamKey] = (params?: Params) => interpolate(catalog[catalogKey], params);
  }
  return table;
}

// —— seam 键 → catalog 键映射（与 viewer.ts 装配注入一一对应）——

const HEX_MAP: Record<HexUiKey, keyof typeof zhHex> = {
  gotoPlaceholder: 'hex.toolbar.gotoPlaceholder',
  gotoAria: 'hex.toolbar.gotoAria',
  searchPlaceholder: 'hex.toolbar.searchPlaceholder',
  searchAria: 'hex.toolbar.searchAria',
  caseToggleAria: 'hex.toolbar.caseToggleAria',
  prevHitAria: 'hex.toolbar.prevHitAria',
  nextHitAria: 'hex.toolbar.nextHitAria',
  cancel: 'hex.toolbar.cancel',
  windowReadFailed: 'hex.toolbar.windowReadFailed',
  jumpedToEnd: 'hex.status.jumpedToEnd',
  noHits: 'hex.status.noHits',
  hitIndexed: 'hex.status.hitIndexed',
  hitTotal: 'hex.status.hitTotal',
  truncatedSuffix: 'hex.status.truncatedSuffix',
  searchReadFailed: 'hex.status.searchReadFailed',
  evenDigitsRequired: 'hex.status.evenDigitsRequired',
  cancelled: 'hex.status.cancelled',
  structSummary: 'hex.struct.summary',
  structTruncatedSuffix: 'hex.struct.truncatedSuffix',
  rootStatus: 'hex.struct.rootStatus',
  unknownBinary: 'hex.struct.unknownBinary',
  parseFailed: 'hex.struct.parseFailed'
};

const PDF_MAP: Record<PdfUiKey, keyof typeof zhDoc> = {
  pageIndicator: 'doc.pdf.pageIndicator',
  zoomOut: 'doc.pdf.zoomOut',
  zoomIn: 'doc.pdf.zoomIn',
  fitAria: 'doc.pdf.fitAria',
  fitTitle: 'doc.pdf.fitTitle'
};

const XLSX_MAP: Record<XlsxUiKey, keyof typeof zhDoc> = {
  emptySheet: 'doc.xlsx.emptySheet',
  rowsTruncated: 'doc.xlsx.rowsTruncated',
  colsTruncated: 'doc.xlsx.colsTruncated',
  notePrefix: 'doc.xlsx.notePrefix'
};

const PPTX_MAP: Record<PptxUiKey, keyof typeof zhDoc> = {
  notice: 'doc.pptx.notice',
  pageHeading: 'doc.pptx.pageHeading',
  emptyPage: 'doc.pptx.emptyPage'
};

const JSONL_MAP: Record<JsonlUiKey, keyof typeof zhText> = {
  streamLimitSuffix: 'text.jsonl.streamLimitSuffix',
  statusTitle: 'text.jsonl.statusTitle',
  failedBadge: 'text.jsonl.failedBadge',
  badgeParseFailed: 'text.jsonl.badgeParseFailed',
  badgeLineTruncated: 'text.jsonl.badgeLineTruncated',
  badgeLineOversize: 'text.jsonl.badgeLineOversize',
  capNotice: 'text.jsonl.capNotice',
  expandAll: 'text.jsonl.expandAll',
  totalLines: 'text.jsonl.totalLines',
  loadedLines: 'text.jsonl.loadedLines'
};

const CODE_MAP: Record<CodeUiKey, keyof typeof zhText> = {
  plainNotice: 'text.code.plainNotice',
  lazyNotice: 'text.code.lazyNotice',
  streamLimitNotice: 'text.code.streamLimitNotice',
  scanPercent: 'text.code.scanPercent',
  scanKb: 'text.code.scanKb',
  scanHitsSuffix: 'text.code.scanHitsSuffix',
  errorMetaName: 'text.code.errorMetaName'
};

const LIGHTBOX_MAP: Record<LightboxUiKey, keyof typeof zhLightbox> = {
  prevAria: 'lightbox.aria.prev',
  nextAria: 'lightbox.aria.next',
  zoomOutAria: 'lightbox.aria.zoomOut',
  zoomInAria: 'lightbox.aria.zoomIn',
  resetAria: 'lightbox.aria.reset',
  closeAria: 'lightbox.aria.close'
};

/** 四缝 + jsonl/code/lightbox 全量 zh 注入（catalog 直读 getter 表） */
function injectZh(): void {
  setHexUiTexts(getterTable(HEX_MAP, zhHex) as Partial<Record<HexUiKey, HexUiTextGetter>>);
  setPdfUiTexts(getterTable(PDF_MAP, zhDoc));
  setXlsxUiTexts(getterTable(XLSX_MAP, zhDoc));
  setPptxUiTexts(getterTable(PPTX_MAP, zhDoc));
  setJsonlUiTexts(getterTable(JSONL_MAP, zhText));
  setCodeUiTexts(getterTable(CODE_MAP, zhText));
  setLightboxUiTexts(getterTable(LIGHTBOX_MAP, zhLightbox));
}

/** viewToggle 稳定标识派生 + html iframe title 注入（text.view.* / text.html.frameTitle） */
function injectViewToggle(): void {
  const viewLabel = (id: 'render' | 'source'): string =>
    id === 'render' ? zhText['text.view.render'] : zhText['text.view.source'];
  setHtmlViewToggleLabel(viewLabel);
  setDiagramViewToggleLabel(viewLabel);
  setHtmlFrameTitle((name) => interpolate(zhText['text.html.frameTitle'], { name }));
}

/** sanitize 拦截 title 注入（sanitize.img.blockedTitle，{host} 槽） */
function injectSanitize(): void {
  setBlockedExternalImageTitle((host) => interpolate(zhSanitize['sanitize.img.blockedTitle'], { host }));
}

/** markdown 管线文案注入（md.ui.* 全 13 键；模板键经 interpolate 现取） */
function injectMarkdown(): void {
  setMarkdownUiTexts(() => ({
    copyTitle: zhMd['md.ui.copyTitle'],
    copyLabel: zhMd['md.ui.copyLabel'],
    copiedLabel: zhMd['md.ui.copiedLabel'],
    copyFailedLabel: zhMd['md.ui.copyFailedLabel'],
    diagramLabel: zhMd['md.ui.diagramLabel'],
    sourceLabel: zhMd['md.ui.sourceLabel'],
    externalMediaTitle: (params) => interpolate(zhMd['md.ui.externalMediaTitle'], params),
    wikilinkUnsupportedTitle: zhMd['md.ui.wikilinkUnsupportedTitle'],
    lazyVideo: zhMd['md.ui.lazyVideo'],
    lazyAudio: zhMd['md.ui.lazyAudio'],
    lazyImage: zhMd['md.ui.lazyImage'],
    lazyLoadAria: (params) => interpolate(zhMd['md.ui.lazyLoadAria'], params),
    tocTitle: zhMd['md.ui.tocTitle']
  }));
}

/** markdown 图表错误卡有码缝注入（errors.md.* 3 码，{lang} 槽——viewer.ts
 * errorMessageOf 装配形态的同构直读版：码不在 errors.md.* 键域回落 raw message） */
function injectMarkdownDiagramError(): void {
  setMarkdownDiagramErrorText((e) => {
    const code = (e as { code?: unknown }).code;
    const known = MD_ERROR_CODES.find((c) => c === code);
    if (known === undefined) return e instanceof Error ? e.message : String(e);
    const lang = String((e as { params?: Record<string, string> }).params?.lang ?? '');
    return interpolate(zhErrors[`errors.${known}` as keyof typeof zhErrors], { lang });
  });
}

// jsdom 无 ResizeObserver（renderHex/jsonl 等虚拟滚动依赖），DOM 组前 stub（包测同法）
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
  // 模块级缝用后即清：不泄漏到其他测试文件进程内的同模块状态
  setHexUiTexts(null);
  setPdfUiTexts(null);
  setXlsxUiTexts(null);
  setPptxUiTexts(null);
  setJsonlUiTexts(null);
  setCodeUiTexts(null);
  setLightboxUiTexts(null);
  setBlockedExternalImageTitle(null);
  setMarkdownUiTexts(null);
  setMarkdownDiagramErrorText(null);
  setHtmlViewToggleLabel(null);
  setDiagramViewToggleLabel(null);
  setHtmlFrameTitle(null);
});

describe('hex 缝（setHexUiTexts）：注入后输出 == zh catalog 值', () => {
  it('静态键逐键 == catalog 值（含少量字面量锚防目录 import 断链）', () => {
    injectZh();
    expect(hexUiText('gotoPlaceholder')).toBe(zhHex['hex.toolbar.gotoPlaceholder']);
    expect(hexUiText('gotoPlaceholder')).toBe('跳转 (0x10 或 16)');
    expect(hexUiText('gotoAria')).toBe(zhHex['hex.toolbar.gotoAria']);
    expect(hexUiText('searchPlaceholder')).toBe(zhHex['hex.toolbar.searchPlaceholder']);
    expect(hexUiText('searchAria')).toBe(zhHex['hex.toolbar.searchAria']);
    expect(hexUiText('caseToggleAria')).toBe(zhHex['hex.toolbar.caseToggleAria']);
    expect(hexUiText('prevHitAria')).toBe(zhHex['hex.toolbar.prevHitAria']);
    expect(hexUiText('nextHitAria')).toBe(zhHex['hex.toolbar.nextHitAria']);
    expect(hexUiText('cancel')).toBe(zhHex['hex.toolbar.cancel']);
    expect(hexUiText('cancel')).toBe('取消');
    expect(hexUiText('windowReadFailed')).toBe(zhHex['hex.toolbar.windowReadFailed']);
    expect(hexUiText('jumpedToEnd')).toBe(zhHex['hex.status.jumpedToEnd']);
    expect(hexUiText('noHits')).toBe(zhHex['hex.status.noHits']);
    expect(hexUiText('truncatedSuffix')).toBe(zhHex['hex.status.truncatedSuffix']);
    expect(hexUiText('searchReadFailed')).toBe(zhHex['hex.status.searchReadFailed']);
    expect(hexUiText('evenDigitsRequired')).toBe(zhHex['hex.status.evenDigitsRequired']);
    expect(hexUiText('cancelled')).toBe(zhHex['hex.status.cancelled']);
    expect(hexUiText('structSummary')).toBe(zhHex['hex.struct.summary']);
    expect(hexUiText('structSummary')).toBe('结构');
    expect(hexUiText('structTruncatedSuffix')).toBe(zhHex['hex.struct.truncatedSuffix']);
  });

  it('带参骨架键经 params == catalog 骨架插值结果', () => {
    injectZh();
    expect(hexUiText('hitIndexed', { index: 1, total: 2 })).toBe(
      interpolate(zhHex['hex.status.hitIndexed'], { index: 1, total: 2 })
    );
    expect(hexUiText('hitIndexed', { index: 1, total: 2 })).toBe('1/2 处命中');
    expect(hexUiText('hitTotal', { total: 45 })).toBe(
      interpolate(zhHex['hex.status.hitTotal'], { total: 45 })
    );
    expect(hexUiText('rootStatus', { size: '1.0 KB', name: 'ELF' })).toBe(
      interpolate(zhHex['hex.struct.rootStatus'], { size: '1.0 KB', name: 'ELF' })
    );
    expect(hexUiText('unknownBinary', { size: '1.0 KB' })).toBe(
      interpolate(zhHex['hex.struct.unknownBinary'], { size: '1.0 KB' })
    );
    expect(hexUiText('parseFailed', { size: '1.0 KB' })).toBe(
      interpolate(zhHex['hex.struct.parseFailed'], { size: '1.0 KB' })
    );
  });

  it('DOM 形态：renderHex 工具条读缝 == catalog 值（placeholder/aria/按钮 textContent）', () => {
    injectZh();
    const target = document.createElement('div');
    document.body.append(target);
    const inst = renderHex(new Uint8Array(1 << 20), target, { createWorker: () => null });
    const goto = target.querySelector('.vv-hex-goto') as HTMLInputElement;
    const cancelBtn = target.querySelector('.vv-hex-search-cancel') as HTMLButtonElement;
    expect(goto.placeholder).toBe(zhHex['hex.toolbar.gotoPlaceholder']);
    expect(goto.getAttribute('aria-label')).toBe(zhHex['hex.toolbar.gotoAria']);
    expect(cancelBtn.textContent).toBe(zhHex['hex.toolbar.cancel']);
    inst.destroy();
    target.remove();
  });
});

describe('doc 缝（setPdf/Xlsx/PptxUiTexts）：注入后输出 == zh catalog 值', () => {
  it('pdf：静态与骨架键 == catalog 值', () => {
    injectZh();
    expect(pdfUiText('pageIndicator', { current: 1, total: 6 })).toBe(
      interpolate(zhDoc['doc.pdf.pageIndicator'], { current: 1, total: 6 })
    );
    expect(pdfUiText('pageIndicator', { current: 1, total: 6 })).toBe('第 1 / 6 页');
    expect(pdfUiText('zoomOut')).toBe(zhDoc['doc.pdf.zoomOut']);
    expect(pdfUiText('zoomOut')).toBe('缩小');
    expect(pdfUiText('zoomIn')).toBe(zhDoc['doc.pdf.zoomIn']);
    expect(pdfUiText('fitAria')).toBe(zhDoc['doc.pdf.fitAria']);
    expect(pdfUiText('fitTitle')).toBe(zhDoc['doc.pdf.fitTitle']);
  });

  it('xlsx：空表/截断骨架/前缀 == catalog 值', () => {
    injectZh();
    expect(xlsxUiText('emptySheet')).toBe(zhDoc['doc.xlsx.emptySheet']);
    expect(xlsxUiText('emptySheet')).toBe('（空工作表）');
    expect(xlsxUiText('rowsTruncated', { total: 250, limit: 200 })).toBe(
      interpolate(zhDoc['doc.xlsx.rowsTruncated'], { total: 250, limit: 200 })
    );
    expect(xlsxUiText('colsTruncated', { total: 249, limit: 200 })).toBe(
      interpolate(zhDoc['doc.xlsx.colsTruncated'], { total: 249, limit: 200 })
    );
    expect(xlsxUiText('notePrefix')).toBe(zhDoc['doc.xlsx.notePrefix']);
    expect(xlsxUiText('notePrefix')).toBe('内容较长：');
  });

  it('pptx：提纲/页头/空页 == catalog 值', () => {
    injectZh();
    expect(pptxUiText('notice')).toBe(zhDoc['doc.pptx.notice']);
    expect(pptxUiText('notice')).toBe('文本提纲视图：仅提取幻灯片文本，不还原原始版式');
    expect(pptxUiText('pageHeading', { page: 3 })).toBe(
      interpolate(zhDoc['doc.pptx.pageHeading'], { page: 3 })
    );
    expect(pptxUiText('pageHeading', { page: 3 })).toBe('第 3 页');
    expect(pptxUiText('emptyPage')).toBe(zhDoc['doc.pptx.emptyPage']);
    expect(pptxUiText('emptyPage')).toBe('（本页无文本）');
  });
});

describe('text 缝（setJsonl/setCodeUiTexts）：注入后输出 == zh catalog 值', () => {
  it('jsonl：10 键全量 == catalog 值（静态 + {count} 骨架）', () => {
    injectZh();
    expect(jsonlUiText('streamLimitSuffix')).toBe(zhText['text.jsonl.streamLimitSuffix']);
    expect(jsonlUiText('streamLimitSuffix')).toBe(' · 已达流式上限，建议以 hex 打开');
    expect(jsonlUiText('statusTitle')).toBe(zhText['text.jsonl.statusTitle']);
    expect(jsonlUiText('failedBadge', { count: 1 })).toBe(
      interpolate(zhText['text.jsonl.failedBadge'], { count: 1 })
    );
    expect(jsonlUiText('failedBadge', { count: 1 })).toBe(' · 1 行解析失败');
    expect(jsonlUiText('badgeParseFailed')).toBe(zhText['text.jsonl.badgeParseFailed']);
    expect(jsonlUiText('badgeParseFailed')).toBe('解析失败');
    expect(jsonlUiText('badgeLineTruncated')).toBe(zhText['text.jsonl.badgeLineTruncated']);
    expect(jsonlUiText('badgeLineOversize')).toBe(zhText['text.jsonl.badgeLineOversize']);
    expect(jsonlUiText('badgeLineOversize')).toBe('行过大（>1MB）');
    expect(jsonlUiText('capNotice', { count: 400 })).toBe(
      interpolate(zhText['text.jsonl.capNotice'], { count: 400 })
    );
    expect(jsonlUiText('capNotice', { count: 400 })).toBe('已截断显示（400 行）');
    expect(jsonlUiText('expandAll')).toBe(zhText['text.jsonl.expandAll']);
    expect(jsonlUiText('expandAll')).toBe('展开全部');
    expect(jsonlUiText('totalLines', { count: 3 })).toBe(
      interpolate(zhText['text.jsonl.totalLines'], { count: 3 })
    );
    expect(jsonlUiText('totalLines', { count: 3 })).toBe('共 3 行');
    expect(jsonlUiText('loadedLines', { count: 2048 })).toBe(
      interpolate(zhText['text.jsonl.loadedLines'], { count: 2048 })
    );
    expect(jsonlUiText('loadedLines', { count: 2048 })).toBe('已加载 2048 行');
  });

  it('code：7 键全量 == catalog 值（静态 + {mb}/{percent}/{kb}/{hits} 骨架）', () => {
    injectZh();
    expect(codeUiText('errorMetaName')).toBe(zhText['text.code.errorMetaName']);
    expect(codeUiText('errorMetaName')).toBe('代码');
    expect(codeUiText('plainNotice', { mb: 200 })).toBe(
      interpolate(zhText['text.code.plainNotice'], { mb: 200 })
    );
    expect(codeUiText('plainNotice', { mb: 200 })).toBe('文件超过 200MB，已按纯文本虚拟滚动显示（不做语法高亮）');
    expect(codeUiText('lazyNotice', { mb: 2 })).toBe(
      interpolate(zhText['text.code.lazyNotice'], { mb: 2 })
    );
    expect(codeUiText('streamLimitNotice', { mb: 512 })).toBe(
      interpolate(zhText['text.code.streamLimitNotice'], { mb: 512 })
    );
    expect(codeUiText('scanPercent', { percent: 42 })).toBe(
      interpolate(zhText['text.code.scanPercent'], { percent: 42 })
    );
    expect(codeUiText('scanPercent', { percent: 42 })).toBe('扫描中 42%');
    expect(codeUiText('scanKb', { kb: 7 })).toBe(
      interpolate(zhText['text.code.scanKb'], { kb: 7 })
    );
    expect(codeUiText('scanHitsSuffix', { hits: 3 })).toBe(
      interpolate(zhText['text.code.scanHitsSuffix'], { hits: 3 })
    );
    expect(codeUiText('scanHitsSuffix', { hits: 3 })).toBe('（已命中 3 处）');
  });
});

describe('viewToggle 稳定标识派生（text.view.* / text.html.frameTitle）', () => {
  it('html/diagramFile 切钮：render/source 稳定标识 → 目录显示词；iframe title == catalog 骨架插值', () => {
    injectViewToggle();
    expect(htmlViewToggleLabel('render')).toBe(zhText['text.view.render']);
    expect(htmlViewToggleLabel('render')).toBe('渲染');
    expect(htmlViewToggleLabel('source')).toBe(zhText['text.view.source']);
    expect(htmlViewToggleLabel('source')).toBe('源码');
    expect(diagramViewToggleLabel('render')).toBe(zhText['text.view.render']);
    expect(diagramViewToggleLabel('source')).toBe(zhText['text.view.source']);
    expect(htmlFrameTitle('page.html')).toBe(
      interpolate(zhText['text.html.frameTitle'], { name: 'page.html' })
    );
    expect(htmlFrameTitle('page.html')).toBe('page.html 渲染预览');
  });
});

describe('lightbox 缝（setLightboxUiTexts）：注入后输出 == zh catalog 值', () => {
  it('aria 六键 == catalog 值', () => {
    injectZh();
    expect(lightboxUiText('prevAria')).toBe(zhLightbox['lightbox.aria.prev']);
    expect(lightboxUiText('prevAria')).toBe('上一张');
    expect(lightboxUiText('nextAria')).toBe(zhLightbox['lightbox.aria.next']);
    expect(lightboxUiText('zoomOutAria')).toBe(zhLightbox['lightbox.aria.zoomOut']);
    expect(lightboxUiText('zoomOutAria')).toBe('缩小');
    expect(lightboxUiText('zoomInAria')).toBe(zhLightbox['lightbox.aria.zoomIn']);
    expect(lightboxUiText('resetAria')).toBe(zhLightbox['lightbox.aria.reset']);
    expect(lightboxUiText('closeAria')).toBe(zhLightbox['lightbox.aria.close']);
    expect(lightboxUiText('closeAria')).toBe('关闭');
  });

  it('DOM 形态：openLightbox 六钮 aria-label 读缝 == catalog 值', () => {
    injectZh();
    const doc = document.implementation.createHTMLDocument('');
    doc.body.innerHTML = '<img src="a.png" alt="A"><img src="b.png" alt="B">';
    openLightbox(doc.querySelector('img')!, {}, collectGallery(doc.body));
    const overlay = doc.getElementById(LIGHTBOX_OVERLAY_ID) as HTMLElement;
    expect(overlay.querySelector('.md-lightbox-btn-prev')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.prev']
    );
    expect(overlay.querySelector('.md-lightbox-btn-next')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.next']
    );
    expect(overlay.querySelector('.md-lightbox-btn-zoom-out')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.zoomOut']
    );
    expect(overlay.querySelector('.md-lightbox-btn-zoom-in')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.zoomIn']
    );
    expect(overlay.querySelector('.md-lightbox-btn-reset')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.reset']
    );
    expect(overlay.querySelector('.md-lightbox-btn-close')!.getAttribute('aria-label')).toBe(
      zhLightbox['lightbox.aria.close']
    );
    removeLightboxOverlay(doc);
  });
});

describe('sanitize 缝（setBlockedExternalImageTitle）：注入后输出 == zh catalog 值', () => {
  it('title == catalog {host} 骨架插值（字面量锚同布）', () => {
    injectSanitize();
    expect(blockedExternalImageTitle('tracker.example.com')).toBe(
      interpolate(zhSanitize['sanitize.img.blockedTitle'], { host: 'tracker.example.com' })
    );
    expect(blockedExternalImageTitle('tracker.example.com')).toBe('已拦截外部图片：tracker.example.com');
  });

  it('DOM 形态：sanitizeHtml 产物 img title 读缝 == catalog 值', () => {
    injectSanitize();
    const out = sanitizeHtml('<img src="https://evil.example/pic.png">', {
      externalImage: { policy: 'blocked', allowlist: [] }
    });
    expect(out).toContain('title="已拦截外部图片：evil.example"');
  });
});

describe('markdown 缝（setMarkdownUiTexts / setMarkdownDiagramErrorText）：注入后输出 == zh catalog 值', () => {
  it('md.ui.* 静态键全量 == catalog 值', () => {
    injectMarkdown();
    expect(markdownUiText('copyTitle')).toBe(zhMd['md.ui.copyTitle']);
    expect(markdownUiText('copyTitle')).toBe('点击复制代码');
    expect(markdownUiText('copyLabel')).toBe(zhMd['md.ui.copyLabel']);
    expect(markdownUiText('copiedLabel')).toBe(zhMd['md.ui.copiedLabel']);
    expect(markdownUiText('copyFailedLabel')).toBe(zhMd['md.ui.copyFailedLabel']);
    expect(markdownUiText('diagramLabel')).toBe(zhMd['md.ui.diagramLabel']);
    expect(markdownUiText('diagramLabel')).toBe('图');
    expect(markdownUiText('sourceLabel')).toBe(zhMd['md.ui.sourceLabel']);
    expect(markdownUiText('sourceLabel')).toBe('源码');
    expect(markdownUiText('wikilinkUnsupportedTitle')).toBe(zhMd['md.ui.wikilinkUnsupportedTitle']);
    expect(markdownUiText('lazyVideo')).toBe(zhMd['md.ui.lazyVideo']);
    expect(markdownUiText('lazyVideo')).toBe('加载视频');
    expect(markdownUiText('lazyAudio')).toBe(zhMd['md.ui.lazyAudio']);
    expect(markdownUiText('lazyImage')).toBe(zhMd['md.ui.lazyImage']);
    expect(markdownUiText('tocTitle')).toBe(zhMd['md.ui.tocTitle']);
    expect(markdownUiText('tocTitle')).toBe('目录');
  });

  it('md.ui.* 模板键（externalMediaTitle/lazyLoadAria）经 params == catalog 骨架插值', () => {
    injectMarkdown();
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      interpolate(zhMd['md.ui.externalMediaTitle'], { host: 'e.example' })
    );
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      '外域媒体：e.example（点击播放才发起请求）'
    );
    expect(markdownUiText('lazyLoadAria', { label: '加载视频', host: 'e.example' })).toBe(
      interpolate(zhMd['md.ui.lazyLoadAria'], { label: '加载视频', host: 'e.example' })
    );
    expect(markdownUiText('lazyLoadAria', { label: '加载视频', host: 'e.example' })).toBe(
      '加载视频：e.example'
    );
  });

  it('errors.md.* 三码经有码缝 == catalog 值（{lang} 槽；未知码回落 raw message）', () => {
    injectMarkdownDiagramError();
    const coded = (code: string, lang: string): Error =>
      Object.assign(new Error(code), { code, params: { lang } });
    for (const code of MD_ERROR_CODES) {
      const err = coded(code, 'plantuml');
      expect(markdownDiagramErrorText(err)).toBe(
        interpolate(zhErrors[`errors.${code}` as keyof typeof zhErrors], { lang: 'plantuml' })
      );
    }
    expect(markdownDiagramErrorText(coded('md.kroki-failed', 'plantuml'))).toBe('kroki 渲染失败（plantuml）');
    expect(markdownDiagramErrorText(coded('md.kroki-official-failed', 'graphviz'))).toBe(
      'kroki 与官方服务器渲染失败（graphviz）'
    );
    expect(markdownDiagramErrorText(coded('md.official-failed', 'mermaid'))).toBe(
      '官方服务器渲染失败（mermaid）'
    );
    const raw = new Error('raw message');
    expect(markdownDiagramErrorText(raw)).toBe('raw message');
  });
});

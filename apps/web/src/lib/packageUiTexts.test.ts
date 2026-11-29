// packageUiTexts.test.ts — 包缝 zh 断言 app 侧锚（候选3/C3：包内测试删 zh 值表，
// 值面迁本文件直读 catalog）。render-binary / render-doc 四条 UI 文案缝
// （setHexUiTexts / setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts）在包内测试只保
// 「缺省英文 + getter 机制」断言——包测试不得 import apps（依赖方向根因），故 zh 值
// 正确性由本文件直读 i18n/catalogs 真 zh 值注入后断言「缝输出 == catalog 值」钉住
// （rendererLabels.test.ts 形态先例）。
//
// 自证性质：catalog 值变更即红——本文件不是普通快照，是防包内值表复活的机制本身。
// 验证法：临时改任一 catalog zh 值 → 对应断言红；还原 → 绿（Task 3 Step 1 实测）。
//
// DOM 形态面：hex 以 renderHex 直渲（placeholder/aria/按钮 textContent == catalog 值）；
// doc 三缝的 DOM 消费点与 UiText 同取一份 getter（包内 sentinel 注入 DOM 测试已钉
// 接线面），故 doc 值面在 UiText 级断言即 DOM 形态终值；zh DOM 另有 e2e 锚
// （b-media-office-viewer「第 1 / 6 页」等）。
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
import { interpolate } from './i18n/core';
import { messages as zhHex } from './i18n/catalogs/zh-CN/hex';
import { messages as zhDoc } from './i18n/catalogs/zh-CN/doc';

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

/** 四缝全量 zh 注入（catalog 直读 getter 表） */
function injectZh(): void {
  setHexUiTexts(getterTable(HEX_MAP, zhHex) as Partial<Record<HexUiKey, HexUiTextGetter>>);
  setPdfUiTexts(getterTable(PDF_MAP, zhDoc));
  setXlsxUiTexts(getterTable(XLSX_MAP, zhDoc));
  setPptxUiTexts(getterTable(PPTX_MAP, zhDoc));
}

// jsdom 无 ResizeObserver（renderHex 虚拟滚动依赖），DOM 组前 stub（hexUiTexts 包测同法）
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

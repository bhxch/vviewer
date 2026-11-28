// uiTexts.test.ts — L1 族③（closure Task 10）：pdf/xlsx/pptx 部件文案 setter 缝单测。
//
// 缝形态（与 hexUiTexts.test.ts / closure Task 9 同构）：per-文件单缝
// `setPdfUiTexts` / `setXlsxUiTexts` / `setPptxUiTexts`（partial getter 对象 | null），
// 包内英文缺省，双端装配注入目录 getter（catalogs `doc.*` 键域，双端对称）。
// getter 为读取时刻求值纪律（T9 同款）——注入函数体内现取当下 locale 译文。
//
// 断言面：
// ① 缺省英文：三包 xxxUiText 逐键 + 带参键骨架 {占位符} 插值；
// ② 注入 zh 求值：逐字节比对双端 catalogs doc.* zh 值（与
//    apps/web/src/lib/i18n/catalogs/zh-CN/doc.ts 同源手工镜像）；
// ③ 读取时刻求值 / ④ 部分注入回落 / ⑤ null 解绑（模块级全局态用后即清）；
// ⑥ DOM：xlsx（截断条/空表）与 pptx（notice/页头/空页）经 jsdom 直 render
//    （office.test 先例）；pdf 面重依赖 pdfjs mock，DOM 求值由 pdf-zoom.test.ts
//    的 zh 注入组覆盖（工具条 aria/title + 页码指示可达性）。
import { afterEach, describe, expect, it } from 'vitest';
import * as JsZipNs from 'jszip';
import * as XlsxNs from 'xlsx';
import type { Detection, FileSource } from '@bhxch/vviewer-core';
import { MAX_COLS_PER_SHEET, MAX_ROWS_PER_SHEET, setXlsxUiTexts, xlsxRenderer, xlsxUiText } from '../src/xlsx';
import { pptxRenderer, pptxUiText, setPptxUiTexts } from '../src/pptx';
import { pdfUiText, setPdfUiTexts } from '../src/pdf';

// CJS 双形态互操作（office.test.ts 同法：先解包 default 再收敛为最小结构类型）
interface ZipInstance {
  file(name: string, data: string): unknown;
  generateAsync(opts: { type: 'uint8array' }): Promise<Uint8Array>;
}
type ZipCtor = new () => ZipInstance;
const JSZip = ((JsZipNs as unknown as { default?: ZipCtor }).default ?? JsZipNs) as ZipCtor;
const XLSX = ((XlsxNs as unknown as { default?: typeof XlsxNs }).default ?? XlsxNs);

const source: FileSource = {
  storeId: 't',
  storeLabel: '测试',
  path: '/sample',
  name: 'sample',
  store: {} as never
};
const det: Detection = { ext: 'xlsx', signature: 'zip' };

/** zh 值镜像（双端 catalogs doc.* 的 zh 值逐字节同源——改目录须同步此处）。 */
function zhGetter(key: string, params?: Record<string, string | number>): string {
  const zh: Record<string, string> = {
    pageIndicator: '第 {current} / {total} 页',
    zoomOut: '缩小',
    zoomIn: '放大',
    fitAria: '适应宽度',
    fitTitle: '适应宽度',
    emptySheet: '（空工作表）',
    rowsTruncated: '共 {total} 行，仅显示前 {limit} 行',
    colsTruncated: '共 {total} 列，仅显示前 {limit} 列',
    notePrefix: '内容较长：',
    notice: '文本提纲视图：仅提取幻灯片文本，不还原原始版式',
    pageHeading: '第 {page} 页',
    emptyPage: '（本页无文本）'
  };
  const tpl = zh[key];
  if (tpl === undefined) throw new Error(`zh 镜像缺键：${key}`);
  if (!params) return tpl;
  return tpl.replaceAll(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** zh 全键注入（三缝各一；getter 读取时刻求值形态与装配一致） */
function injectZh(): void {
  setPdfUiTexts({
    pageIndicator: (params) => zhGetter('pageIndicator', params),
    zoomOut: () => zhGetter('zoomOut'),
    zoomIn: () => zhGetter('zoomIn'),
    fitAria: () => zhGetter('fitAria'),
    fitTitle: () => zhGetter('fitTitle')
  });
  setXlsxUiTexts({
    emptySheet: () => zhGetter('emptySheet'),
    rowsTruncated: (params) => zhGetter('rowsTruncated', params),
    colsTruncated: (params) => zhGetter('colsTruncated', params),
    notePrefix: () => zhGetter('notePrefix')
  });
  setPptxUiTexts({
    notice: () => zhGetter('notice'),
    pageHeading: (params) => zhGetter('pageHeading', params),
    emptyPage: () => zhGetter('emptyPage')
  });
}

afterEach(() => {
  // 模块级缝用后即清：缺省态不泄漏到同文件其他用例
  setPdfUiTexts(null);
  setXlsxUiTexts(null);
  setPptxUiTexts(null);
});

describe('缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('pdfUiText 逐键英文缺省', () => {
    expect(pdfUiText('pageIndicator', { current: 1, total: 6 })).toBe('Page 1 / 6');
    expect(pdfUiText('zoomOut')).toBe('Zoom out');
    expect(pdfUiText('zoomIn')).toBe('Zoom in');
    expect(pdfUiText('fitAria')).toBe('Fit to width');
    expect(pdfUiText('fitTitle')).toBe('Fit to width');
  });

  it('xlsxUiText 逐键英文缺省（带参键经 params 插值）', () => {
    expect(xlsxUiText('emptySheet')).toBe('(empty worksheet)');
    expect(xlsxUiText('rowsTruncated', { total: 250, limit: MAX_ROWS_PER_SHEET })).toBe(
      `250 rows total, showing first ${MAX_ROWS_PER_SHEET}`
    );
    expect(xlsxUiText('colsTruncated', { total: 249, limit: MAX_COLS_PER_SHEET })).toBe(
      `249 columns total, showing first ${MAX_COLS_PER_SHEET}`
    );
    expect(xlsxUiText('notePrefix')).toBe('Content truncated: ');
  });

  it('pptxUiText 逐键英文缺省（带参键经 params 插值）', () => {
    expect(pptxUiText('notice')).toBe('Text outline view: slide text only, original layout not reproduced');
    expect(pptxUiText('pageHeading', { page: 3 })).toBe('Page 3');
    expect(pptxUiText('emptyPage')).toBe('(no text on this page)');
  });

  it('未提供的占位符保留原样（漏参可发现）', () => {
    expect(pdfUiText('pageIndicator')).toBe('Page {current} / {total}');
    expect(pptxUiText('pageHeading')).toBe('Page {page}');
  });
});

describe('注入 zh getter 求值（读取时刻求值纪律）', () => {
  it('注入后逐键 zh 求值；带参键经 params 求值（与原中文字面量逐字节等价）', () => {
    injectZh();
    expect(pdfUiText('pageIndicator', { current: 1, total: 6 })).toBe('第 1 / 6 页');
    expect(pdfUiText('zoomOut')).toBe('缩小');
    expect(pdfUiText('zoomIn')).toBe('放大');
    expect(pdfUiText('fitAria')).toBe('适应宽度');
    expect(pdfUiText('fitTitle')).toBe('适应宽度');
    expect(xlsxUiText('emptySheet')).toBe('（空工作表）');
    expect(xlsxUiText('rowsTruncated', { total: 250, limit: 200 })).toBe('共 250 行，仅显示前 200 行');
    expect(xlsxUiText('colsTruncated', { total: 249, limit: 200 })).toBe('共 249 列，仅显示前 200 列');
    expect(xlsxUiText('notePrefix')).toBe('内容较长：');
    expect(pptxUiText('notice')).toBe('文本提纲视图：仅提取幻灯片文本，不还原原始版式');
    expect(pptxUiText('pageHeading', { page: 3 })).toBe('第 3 页');
    expect(pptxUiText('emptyPage')).toBe('（本页无文本）');
  });

  it('getter 读取时刻求值：注入后改闭包变量，再求值取新值（locale 切换生效语义）', () => {
    let empty = '（本页无文本）';
    setPptxUiTexts({ emptyPage: () => empty });
    expect(pptxUiText('emptyPage')).toBe('（本页无文本）');
    empty = '(no text on this page)'; // 模拟 locale 切换（getter 闭包内现取）
    expect(pptxUiText('emptyPage')).toBe('(no text on this page)');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setXlsxUiTexts({ emptySheet: () => zhGetter('emptySheet') });
    expect(xlsxUiText('emptySheet')).toBe('（空工作表）');
    expect(xlsxUiText('notePrefix')).toBe('Content truncated: ');
  });

  it('null 解绑恢复缺省英文（三缝各自独立）', () => {
    injectZh();
    expect(pdfUiText('zoomOut')).toBe('缩小');
    setPdfUiTexts(null);
    expect(pdfUiText('zoomOut')).toBe('Zoom out');
    expect(xlsxUiText('emptySheet')).toBe('（空工作表）'); // 其余缝不受影响
    setXlsxUiTexts(null);
    setPptxUiTexts(null);
    expect(xlsxUiText('emptySheet')).toBe('(empty worksheet)');
    expect(pptxUiText('notice')).toBe('Text outline view: slide text only, original layout not reproduced');
  });
});

// ---- DOM 求值面（xlsx / pptx 经 jsdom 直 render，office.test 先例）----

/** 测试内用 SheetJS 造真实 xlsx buffer（office.test buildWorkbook 同法） */
function buildWorkbook(sheets: Record<string, unknown[][]>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

async function renderInto(
  renderer: typeof xlsxRenderer | typeof pptxRenderer,
  buffer: Uint8Array
): Promise<HTMLElement> {
  const target = document.createElement('div');
  document.body.append(target);
  const inst = await renderer.render(buffer, target, source, det);
  expect(typeof inst.destroy).toBe('function');
  return target;
}

/** 手工 zip 造 slide XML（office.test 同法） */
const A_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const P_NS = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
function slideXml(paragraphs: string[]): string {
  const ps = paragraphs
    .map((t) => `<a:p><a:r><a:t xml:space="preserve">${t}</a:t></a:r></a:p>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:sld ${A_NS} ${P_NS}><p:cSld><p:spTree><p:sp><p:txBody>${ps}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
}
async function buildMinimalPptx(slideFiles: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [name, xml] of Object.entries(slideFiles)) zip.file(name, xml);
  return new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
}

describe('DOM：xlsx 缺省英文（无注入 → 缺省表求值）', () => {
  it('空工作表提示条为英文缺省', async () => {
    const buf = buildWorkbook({ 空表: [] });
    const target = await renderInto(xlsxRenderer, buf);
    expect(target.querySelector('.vv-xlsx-truncated')?.textContent).toBe('(empty worksheet)');
  });

  it('行列双超限截断条为英文缺省（骨架键 + 后缀直拼）', async () => {
    const rows: unknown[][] = [];
    for (let i = 0; i < 201; i++) {
      const row: unknown[] = [];
      for (let c = 0; c < 201; c++) row.push(`${i},${c}`);
      rows.push(row);
    }
    const buf = buildWorkbook({ 大宽表: rows });
    const target = await renderInto(xlsxRenderer, buf);
    expect(target.querySelector('.vv-xlsx-truncated')?.textContent).toBe(
      'Content truncated: 201 rows total, showing first 200；201 columns total, showing first 200'
    );
  });
});

describe('DOM：注入 zh 后新建实例渲染 zh（装配恒注入 → zh locale 渲染输出与原中文逐字节等价）', () => {
  it('xlsx：空工作表 + 截断条 zh 逐字节', async () => {
    injectZh();
    const rows: unknown[][] = [['列']];
    for (let i = 1; i <= 201; i++) rows.push([`r${i}`]);
    const buf = buildWorkbook({ 大表: rows });
    const target = await renderInto(xlsxRenderer, buf);
    expect(target.querySelector('.vv-xlsx-truncated')?.textContent).toBe('内容较长：共 202 行，仅显示前 200 行');
  });

  it('pptx：notice / 页头 / 空页 zh 逐字节', async () => {
    injectZh();
    const buf = await buildMinimalPptx({
      'ppt/slides/slide1.xml': slideXml(['第一页']),
      'ppt/slides/slide2.xml':
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<p:sld ${A_NS} ${P_NS}><p:cSld><p:spTree></p:spTree></p:cSld></p:sld>`
    });
    const target = await renderInto(pptxRenderer, buf);
    expect(target.querySelector('.vv-pptx-notice')?.textContent).toBe(
      '文本提纲视图：仅提取幻灯片文本，不还原原始版式'
    );
    const cards = [...target.querySelectorAll('.vv-pptx-slide')];
    expect(cards[0]?.querySelector('.vv-pptx-slide-no')?.textContent).toBe('第 1 页');
    expect(cards[1]?.querySelector('.vv-pptx-empty')?.textContent).toBe('（本页无文本）');
  });

  it('pptx：缺省（未注入）为英文缺省', async () => {
    const buf = await buildMinimalPptx({ 'ppt/slides/slide1.xml': slideXml(['x']) });
    const target = await renderInto(pptxRenderer, buf);
    expect(target.querySelector('.vv-pptx-notice')?.textContent).toBe(
      'Text outline view: slide text only, original layout not reproduced'
    );
    expect(target.querySelector('.vv-pptx-slide-no')?.textContent).toBe('Page 1');
  });
});

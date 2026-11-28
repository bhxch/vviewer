// catalogs/en/doc.ts — doc 域 en 目录（L1 族③，closure Task 10；D15：全量覆盖，
// 占位符与 zh 一致）。vviewer-render-doc 包 pdf/xlsx/pptx 三渲染器部件 UI 文案：
// 包内英文缺省 + setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts per-文件单缝——
// 本域给出 en 侧渲染值（与包内缺省英文同文；zh 侧逐字节等价于被替换的中文字面量）。
export const domain = 'doc' as const;

export const messages = {
  // —— pdf（doc.pdf.*）——
  'doc.pdf.pageIndicator': 'Page {current} / {total}',
  'doc.pdf.zoomOut': 'Zoom out',
  'doc.pdf.zoomIn': 'Zoom in',
  'doc.pdf.fitAria': 'Fit to width',
  'doc.pdf.fitTitle': 'Fit to width',

  // —— xlsx（doc.xlsx.*）——
  'doc.xlsx.emptySheet': '(empty worksheet)',
  'doc.xlsx.rowsTruncated': '{total} rows total, showing first {limit}',
  'doc.xlsx.colsTruncated': '{total} columns total, showing first {limit}',
  'doc.xlsx.notePrefix': 'Content truncated: ',

  // —— pptx（doc.pptx.*）——
  'doc.pptx.notice': 'Text outline view: slide text only, original layout not reproduced',
  'doc.pptx.pageHeading': 'Page {page}',
  'doc.pptx.emptyPage': '(no text on this page)'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

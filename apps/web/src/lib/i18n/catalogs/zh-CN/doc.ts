// catalogs/zh-CN/doc.ts — doc 域目录（L1 族③，closure Task 10：vviewer-render-doc
// 包 pdf/xlsx/pptx 三渲染器部件 UI 文案——pdf 页码指示/工具条 aria/title、xlsx 空表
// 与截断提示条、pptx 提纲 notice/卡片页头/空页）。
// 包内形态：vviewer-render-doc 零 i18n 依赖，包内英文缺省 + per-文件单缝
// setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts（getter 读取时刻求值，共用
// src/uiTexts.ts makeUiTexts 工厂）——装配时经 viewer.ts 注入 getter。zh 值与被
// 替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染
// 输出零变化，既有 e2e 中文锚不翻（b-media-office-viewer「第 1 / 6 页」「放大」等）。
//
// 拼串拆分纪律：xlsx 截断提示条拆「前缀键（notePrefix）+ 骨架键 ×2（rowsTruncated/
// colsTruncated）+ 分隔符 '；' 直拼」；pdf 页码指示/卡片页头为带占位符骨架键。
export const domain = 'doc' as const;

export const messages = {
  // —— pdf（doc.pdf.*：页码指示 + 工具条）——
  'doc.pdf.pageIndicator': '第 {current} / {total} 页',
  'doc.pdf.zoomOut': '缩小',
  'doc.pdf.zoomIn': '放大',
  'doc.pdf.fitAria': '适应宽度',
  'doc.pdf.fitTitle': '适应宽度',

  // —— xlsx（doc.xlsx.*：空表 + 截断提示条）——
  'doc.xlsx.emptySheet': '（空工作表）',
  'doc.xlsx.rowsTruncated': '共 {total} 行，仅显示前 {limit} 行',
  'doc.xlsx.colsTruncated': '共 {total} 列，仅显示前 {limit} 列',
  'doc.xlsx.notePrefix': '内容较长：',

  // —— pptx（doc.pptx.*：提纲 notice + 卡片）——
  'doc.pptx.notice': '文本提纲视图：仅提取幻灯片文本，不还原原始版式',
  'doc.pptx.pageHeading': '第 {page} 页',
  'doc.pptx.emptyPage': '（本页无文本）'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

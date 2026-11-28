// catalogs/zh-CN/text.ts — text 域目录（L1 族③，closure Task 11：render-text 包
// jsonl 卡 / code 视图 / html·diagramFile 切钮的 UI 文案）。包内形态：
// vviewer-render-text 零 i18n 依赖，包内英文缺省 + setJsonlUiTexts / setCodeUiTexts
// 单缝与 setHtmlViewToggleLabel / setDiagramViewToggleLabel / setHtmlFrameTitle
// 稳定标识缝——装配时经 viewer.ts 注入 getter。zh 值与被替换的包内中文字面量
// **逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染输出零变化，既有 e2e
// 中文锚不翻。
//
// 切钮两缝只传稳定标识（'render' / 'source'），显示词由本域 text.view.render/
// text.view.source 按 locale 派生（DegradedViewMode 先例）——键归 text 域（归属跟随
// 组件，非错误卡面不落 errors 域）。
export const domain = 'text' as const;

export const messages = {
  // —— 切钮显示词（html.ts 与 diagramFile.ts 两缝共用同表——同语义同词，包内缝
  //    不共用、目录词单源）——
  'text.view.render': '渲染',
  'text.view.source': '源码',
  // —— html 沙箱 iframe title（{name} = 文件名）——
  'text.html.frameTitle': '{name} 渲染预览',

  // —— jsonl 卡（text.jsonl.*：状态条 4 + 卡片徽标/截断条 4 + 展开钮/流式上限 2）——
  'text.jsonl.streamLimitSuffix': ' · 已达流式上限，建议以 hex 打开',
  'text.jsonl.statusTitle': '失败行数随滚动解析渐进统计',
  'text.jsonl.failedBadge': ' · {count} 行解析失败',
  'text.jsonl.badgeParseFailed': '解析失败',
  'text.jsonl.badgeLineTruncated': '行过长，已截断（前 64KB）',
  'text.jsonl.badgeLineOversize': '行过大（>1MB）',
  'text.jsonl.capNotice': '已截断显示（{count} 行）',
  'text.jsonl.expandAll': '展开全部',
  'text.jsonl.totalLines': '共 {count} 行',
  'text.jsonl.loadedLines': '已加载 {count} 行',

  // —— code 视图（text.code.*：超限提示条 3 + 扫描进度条 3 + 错误卡 meta 兜底 1；
  //    renderCode 全量路径与 renderCodeWindowed 窗口路径共用一份键集——同名文案
  //    两路径逐字同文）——
  'text.code.plainNotice': '文件超过 {mb}MB，已按纯文本虚拟滚动显示（不做语法高亮）',
  'text.code.lazyNotice': '文件超过 {mb}MB，已按可视区懒高亮显示（滚动到即增量解析，稍候即着色）',
  'text.code.streamLimitNotice': '文件超过 {mb}MB，已达流式渲染上限（索引停止推进），建议以 hex 打开',
  'text.code.scanPercent': '扫描中 {percent}%',
  'text.code.scanKb': '扫描中 · 已扫描 {kb} KB',
  'text.code.scanHitsSuffix': '（已命中 {hits} 处）',
  'text.code.errorMetaName': '代码'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

// catalogs/en/text.ts — text 域 en 目录（D15：全量覆盖，占位符与 zh 一致）。
// L1 族③ closure Task 11：render-text 包 jsonl/code/切钮 UI 文案 setter 缝的 en 侧
// 渲染值（与包内缺省英文同文；zh 侧逐字节等价于被替换的中文字面量，见
// zh-CN/text.ts 同段注释）。
export const domain = 'text' as const;

export const messages = {
  // —— 切钮显示词（html.ts 与 diagramFile.ts 两缝共用同表）——
  'text.view.render': 'Render',
  'text.view.source': 'Source',
  // —— html 沙箱 iframe title（{name} = 文件名）——
  'text.html.frameTitle': '{name} render preview',

  // —— jsonl 卡（text.jsonl.*）——
  'text.jsonl.streamLimitSuffix': ' · Streaming limit reached; consider opening as hex',
  'text.jsonl.statusTitle': 'Failed lines are counted progressively while scrolling',
  'text.jsonl.failedBadge': ' · {count} line(s) failed to parse',
  'text.jsonl.badgeParseFailed': 'Parse failed',
  'text.jsonl.badgeLineTruncated': 'Line too long, truncated (first 64KB)',
  'text.jsonl.badgeLineOversize': 'Line too large (>1MB)',
  'text.jsonl.capNotice': 'Display truncated ({count} lines)',
  'text.jsonl.expandAll': 'Expand all',
  'text.jsonl.totalLines': '{count} lines in total',
  'text.jsonl.loadedLines': '{count} lines loaded',

  // —— code 视图（text.code.*）——
  'text.code.plainNotice': 'File exceeds {mb}MB, shown as plain text with virtual scrolling (no syntax highlighting)',
  'text.code.lazyNotice': 'File exceeds {mb}MB, lazy highlighting for the visible region (parsed incrementally while scrolling; coloring follows shortly)',
  'text.code.streamLimitNotice': 'File exceeds {mb}MB, streaming render limit reached (index stopped advancing); consider opening as hex',
  'text.code.scanPercent': 'Scanning {percent}%',
  'text.code.scanKb': 'Scanning · {kb} KB scanned',
  'text.code.scanHitsSuffix': ' ({hits} hits)',
  'text.code.errorMetaName': 'Code'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

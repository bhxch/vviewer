// catalogs/en/md.ts — md 域目录（en 直译；键集/占位符与 zh 侧一致，聚合机检锁；
// L1 族④，closure Task 12：包内英文缺省 + setMarkdownUiTexts 单缝——装配时经
// viewer.ts 注入 getter。en 值与包内缺省英文同文）。
export const domain = 'md' as const;

export const messages = {
  'md.ui.copyTitle': 'Click to copy code',
  'md.ui.copyLabel': 'Copy',
  'md.ui.copiedLabel': 'Copied',
  'md.ui.copyFailedLabel': 'Copy failed',
  'md.ui.diagramLabel': 'Diagram',
  'md.ui.sourceLabel': 'Source',
  'md.ui.externalMediaTitle': 'External media: {host} (click to play to start the request)',
  'md.ui.wikilinkUnsupportedTitle': 'Cross-file wikilinks are not supported',
  'md.ui.lazyVideo': 'Load video',
  'md.ui.lazyAudio': 'Load audio',
  'md.ui.lazyImage': 'Load image',
  'md.ui.lazyLoadAria': '{label}: {host}',
  'md.ui.tocTitle': 'Table of contents'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

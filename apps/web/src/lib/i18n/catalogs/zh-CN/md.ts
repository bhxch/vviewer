// catalogs/zh-CN/md.ts — md 域目录（L1 族④，closure Task 12：vviewer-markdown 包
// 管线 UI 文案——复制徽标 4 + 图源切换钮 2 + 外域媒体 title 1 + wikilink 降级 title
// 1 + 懒加载占位按钮 3 + 懒加载 aria 骨架 1 + 导出 TOC 标题 1）。包内形态：
// vviewer-markdown 零 i18n 依赖，包内英文缺省（DEFAULT_UI_TEXTS + 模板键缺省）+
// setMarkdownUiTexts 单缝（getter 读取时刻求值）——装配时经 viewer.ts 注入 getter；
// enrich/export 管线外消费点经 markdownUiText 同通道取词。zh 值与被替换的包内中文
// 字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染输出零变化
// （既有 e2e 中文锚「图」「源码」「加载视频」等不翻）。
export const domain = 'md' as const;

export const messages = {
  'md.ui.copyTitle': '点击复制代码',
  'md.ui.copyLabel': '复制',
  'md.ui.copiedLabel': '已复制',
  'md.ui.copyFailedLabel': '复制失败',
  'md.ui.diagramLabel': '图',
  'md.ui.sourceLabel': '源码',
  'md.ui.externalMediaTitle': '外域媒体：{host}（点击播放才发起请求）',
  'md.ui.wikilinkUnsupportedTitle': '跨文件 wikilink 不支持',
  'md.ui.lazyVideo': '加载视频',
  'md.ui.lazyAudio': '加载音频',
  'md.ui.lazyImage': '加载图片',
  'md.ui.lazyLoadAria': '{label}：{host}',
  'md.ui.tocTitle': '目录'
} as const satisfies Record<`${typeof domain}.${string}`, string>;

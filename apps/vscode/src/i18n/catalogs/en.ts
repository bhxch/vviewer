// en.ts — 扩展 i18n 目录（英文侧）。spec H T2。
//
// 键集与 zh-CN 逐键对齐（编译期由 `Record<keyof typeof zhCN, string>` 锁——键集不等即
// 编译报错；运行期另有 i18n.test.ts 的键集与占位符集合断言双锁）。
//
// 占位符纪律：与 zh-CN 侧同名同集合（{name} 双侧同名）。
import type { zhCN } from './zh-CN';

export type EnMessages = Record<keyof typeof zhCN, string>;

export const en: EnMessages = {
  // shell
  'shell.panel.tocTitle': 'Outline',
  'shell.panel.tocToggle': 'Outline panel',
  'shell.panel.tocEmpty': 'This document has no outline',
  'shell.panel.engineBadge': 'Highlight engine: {engine}',
  'shell.engine.workerFailed': 'Highlight engine unavailable, fell back to hljs ({reason})',
  'shell.engine.initTimeout': 'Highlight engine init timed out, fell back to hljs',

  // viewer
  'viewer.document.tooLarge': 'File exceeds {limit}; open it with the native VSCode editor instead',

  // notice
  'notice.export.saved': 'Exported to {path}',
  'notice.export.failed': 'Export failed: {reason}',
  'notice.export.cancelled': 'Export cancelled',
  'notice.settings.applied': 'Settings applied',
  'notice.settings.languageOverride': 'Language-specific settings for {lang} are in effect',
  'notice.file.missing': 'File not found: {path}',

  // errors
  'errors.render.failed': 'Rendering failed',
  // 错误卡族（core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案与选路失败 detail；
  // 包内英文缺省 + 注入缝，扩展侧恒注入本目录值）
  'errors.card.title': 'Unable to preview this file',
  'errors.card.metaNoExt': 'no extension',
  'errors.card.metaExt': 'extension ".{ext}"',
  'errors.card.metaBinary': '· detected as binary',
  'errors.card.retry': 'Retry',
  'errors.card.openAs': 'Open as {label}',
  'errors.card.openAsPlainText': 'Open as plain text',
  'errors.card.openAsHex': 'Open as hex',
  'errors.route.unsupportedType': 'Unsupported file type (no extension and content could not be recognized)',
  'errors.route.unsupportedExt': 'Unsupported extension ".{ext}"',
  // 错误卡族 · render-text 域（超大输入降级卡 / 图表失败卡 / 图表降级卡；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值；{mode} = 降级视图标签的**显示词**（本目录
  // errors.card.view* 给出；包内只传稳定标识 'source' / 'plainText'，显示词按
  // locale 派生——键化后 en locale 不再混排中文））
  'errors.card.degradedTitle': 'File is too large, degraded display',
  'errors.card.degradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to {mode} view (code view / plain text).',
  'errors.card.viewSource': 'source',
  'errors.card.viewPlainText': 'plain text',
  'errors.card.diagramFailedTitle': 'Diagram rendering failed, fell back to source view',
  'errors.card.diagramOversizeTitle': 'Diagram file is too large, degraded display',
  'errors.card.diagramOversizeDetail':
    'File exceeds {size}MB, diagram rendering was skipped (to avoid blocking), degraded to source view.',
  // 错误卡族 · markdown 域（超大输入降级为纯文本视图的提示卡；包内英文缺省 + 注入缝，
  // 扩展侧恒注入本目录值；{size} = 大小门阈值（MB））
  'errors.card.mdDegradedTitle': 'File is too large, degraded display',
  'errors.card.mdDegradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to plain text view.',
  // 错误卡族 · render-media 域（图片解码失败文案 / 媒体播放失败 detail 句式；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值；{message} = 运行期错误 message，属包内错误
  // message 族，遗留 L1——本目录只 i18n 化句式不 i18n 化 message 本体）
  'errors.card.mediaDecodeFailed': 'Image decoding failed: data is corrupted or the format is not supported',
  'errors.card.mediaPlaybackFailed': 'Unable to play this media: {message}',
  'errors.card.svgParseFailed': 'SVG parsing failed',
  'errors.card.localHlsUnsupported':
    'Playing local HLS (m3u8) files is not supported: open this file through a connected server',
  'errors.link.openExternalFailed': 'Failed to open the external link',
  'errors.common.unknown': 'An unknown error occurred'
};

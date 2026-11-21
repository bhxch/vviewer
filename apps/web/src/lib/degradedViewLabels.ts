// degradedViewLabels.ts — 降级视图标签的显示词派生（i18n）。
//
// render-text 包的降级卡 detail 句式里 {mode} 代入的是**降级视图标签**：包内只传
// 稳定标识（'source' / 'plainText'），显示词由本模块经目录键按 locale 派生——
// 包内传中文标签会让 en locale 的降级卡成为中英混排句（"degraded to 源码 view"）。
// 键归 errors 域：该标签只出现在错误卡族句子里（归属跟随组件）。
import type { DegradedViewMode } from '@bhxch/vviewer-render-text';
import { translate as t, type MessageKey } from './i18n/core';

/** 降级视图标识 → 目录键。 */
const DEGRADED_VIEW_LABEL_KEYS = {
  source: 'errors.card.viewSource',
  plainText: 'errors.card.viewPlainText'
} as const satisfies Record<DegradedViewMode, MessageKey>;

/**
 * 降级视图标签的显示词（取当下 locale 的目录值——纯层 translate 非响应式，
 * 读取时刻求值，与注入缝 getter 形态同口径）。
 */
export function degradedViewLabel(mode: DegradedViewMode): string {
  return t(DEGRADED_VIEW_LABEL_KEYS[mode]);
}

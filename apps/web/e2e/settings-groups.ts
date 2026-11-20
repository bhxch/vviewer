import type { Page } from '@playwright/test';

/**
 * 设置中心分组 id 的 e2e 期望序列（2026-11-20 e2e 缺陷收官 P3 / Task 19）。
 *
 * 背景：设置中心左导航的**组名**走 t()，随 locale 变（会话内切语言组名不就地重渲，
 * 重开面板才翻英——frontend-conventions §5 边界⑩）。e2e 若钉中文组名，换 locale 即
 * 假红，且新增分组时断言更新点散落在断言体内。产品侧给导航按钮挂 data-gid={g.id}
 * （稳定标识符，非显示用途），本清单即与之对应的期望序列。
 *
 * **本清单独立于产品实现**：产品组表在 SettingsCenter.svelte 内（.svelte 局部
 * 常量，含 content 组件引用，e2e 侧读不到），e2e 期望数组落此处——新增/删除/
 * 换序分组时必须同步更新本清单，SC-01（data-gid 序列断言）随即翻红（人工同步点，
 * 不会静默漂移）。
 *
 * 组序依据：spec §2 定稿序（外观/语言与辅助功能/字体/代码视图/图表/打开方式/
 * Markdown/布局/搜索与排除/自动刷新/计算/存储与数据/网络资源/关于）。
 */
export const SETTINGS_GROUP_IDS = [
  'appearance',
  'languageA11y',
  'fonts',
  'code',
  'diagrams',
  'renderers',
  'markdown',
  'layout',
  'search',
  'autorefresh',
  'compute',
  'storage',
  'cdn',
  'about'
] as const;

/**
 * 读设置中心左导航的 data-gid 序列（导航分组按钮；导入/导出动作区在 .vv-sc-navactions
 * 内，不属分组项，故不入序列）。
 */
export async function readSettingsGroupIds(page: Page): Promise<string[]> {
  return page.locator('.vv-sc-navitem').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-gid') ?? '')
  );
}

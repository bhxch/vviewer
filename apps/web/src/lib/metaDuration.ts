// metaDuration.ts — 属性面板媒体时长显示纯函数（D10 B-12）：从 MetaPanel.svelte 抽出
// 供 vitest 直测（AGENTS.md 纯 .ts 无 runes 约定）。亚秒目录档 durationText 依赖 t()
// （i18n/index.svelte 响应式模块，根 vitest 无 svelte 插件不可直 import）仍留组件内，
// 本模块只承接 mm:ss / h:mm:ss 通式。

/** 秒 → `h:mm:ss` / `m:ss`（满 1h 进位；`Math.floor` 取整——0.16s 不四舍五入进位）。
 * 消费面是 MetaPanel durationText（≥1s 时；直收 <1s 会落 0:00——亚秒无 mm:ss 形态，
 * 由组件走目录秒档，见 metaDuration.test.ts 现状注记）。 */
export function clockText(sec: number): string {
  const total = Math.floor(sec);
  const two = (n: number): string => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

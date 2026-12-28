// offlineEngines.ts — 离线 CDN 引擎本地来源配置（Task 15 web / Task 13 VSCode 共用）。
//
// 独立于 cdnEngines.ts（渲染函数/loader 仍只在需要时动态 import）：本模块只持有
// 类型/常量与 URL 解析纯函数，可被包根静态导出而不把 cdnEngines 拉进主 chunk。
//
// 7 个允许本地化的 CDN 引擎（bytefield-svg EPL-2.0 不在列）：
// - `hpcc`：graphviz 的 hpcc 渲染器
// - `vega`：同时服务 vega / vegalite（注册表 engine id `vegalite` 经别名归一）

/** 离线本地化引擎 id 集合（bytefield 无本地映射） */
export const OFFLINE_CDN_ENGINE_IDS = [
  'excalidraw',
  'bpmn',
  'vega',
  'hpcc',
  'wavedrom',
  'dbml',
  'd2'
] as const;

export type OfflineCdnEngineId = (typeof OFFLINE_CDN_ENGINE_IDS)[number];

/**
 * 注册表 engine id → 本地模块 id 别名（单一来源）：`vegalite` 与 `vega` 共用
 * `vega` 本地模块。消费者（如 VSCode diagramGate）据此把允许集派生为
 * 「模块 id 集 ∪ 别名键」，不各自硬编码 vegalite。
 */
export const OFFLINE_CDN_ENGINE_ALIASES = Object.freeze({
  vegalite: 'vega'
} as const);

/**
 * 离线引擎来源配置（DiagramRenderOptions.offlineEngines）：
 * - undefined / false：在线 CDN 直链（既有行为逐字节不变）
 * - true：本地缺省布局 `/engines/<id>.mjs`（web 离线构建）
 * - 对象：逐引擎本地 URL（VSCode asWebviewUri 绝对 URL）；缺键引擎视为无本地映射，
 *   抛 diagram.offline-engine-unavailable（**不回落 CDN**）
 */
export type OfflineCdnEngines = boolean | Partial<Record<OfflineCdnEngineId, string>>;

const OFFLINE_CDN_ENGINE_SET: ReadonlySet<string> = new Set(OFFLINE_CDN_ENGINE_IDS);

/** 离线配置是否在场（undefined/false = 在线 CDN 路径）。 */
export function isOfflineEnginesEnabled(offlineEngines?: OfflineCdnEngines): boolean {
  return offlineEngines !== undefined && offlineEngines !== false;
}

/**
 * 解析引擎的本地 URL（纯函数）：未启用离线配置 / 该引擎不在允许集 → null。
 * `bytefield`（EPL-2.0）与未知引擎恒 null（无本地映射）。
 */
export function resolveOfflineEngineUrl(
  engine: string,
  offlineEngines?: OfflineCdnEngines
): string | null {
  if (!isOfflineEnginesEnabled(offlineEngines)) return null;
  const alias = (OFFLINE_CDN_ENGINE_ALIASES as Readonly<Record<string, OfflineCdnEngineId | undefined>>)[engine];
  const key =
    alias ??
    (OFFLINE_CDN_ENGINE_SET.has(engine) ? (engine as OfflineCdnEngineId) : null);
  if (key === null) return null;
  if (offlineEngines === true) return `/engines/${key}.mjs`;
  if (typeof offlineEngines === 'object' && offlineEngines !== null) {
    const url = offlineEngines[key];
    return typeof url === 'string' && url.trim() !== '' ? url.trim() : null;
  }
  return null;
}

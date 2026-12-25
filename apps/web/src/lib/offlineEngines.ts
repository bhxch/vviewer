// offlineEngines.ts — web 离线构建的本地 CDN 图表引擎配置（Task 15）。
//
// 复用 packages/vviewer-render-diagram 的 offlineEngines 接缝（Task 13 fix round 共用）：
// 构建期 vite define 注入 `import.meta.env.VV_OFFLINE_ENGINES`（offline 变体缺省
// `${VV_BASE_PATH}/engines/`；未设/online 为空串 → 在线 CDN 直链既有行为不变；
// '1'/'true' 走接缝的缺省 `/engines/<id>.mjs`）。允许集 7 引擎（bytefield-svg EPL-2.0
// 无本地映射 → 接缝抛 diagram.offline-engine-unavailable 走既有回退链）。
import {
  OFFLINE_CDN_ENGINE_IDS,
  type OfflineCdnEngineId,
  type OfflineCdnEngines
} from '@bhxch/vviewer-render-diagram';

function readOfflineEnginesEnv(): string {
  // vite define 注入面；vitest/node 下 import.meta.env 可能缺省——防御性可选链
  const env = (import.meta as { env?: { VV_OFFLINE_ENGINES?: string } }).env;
  return env?.VV_OFFLINE_ENGINES ?? '';
}

/**
 * 解析构建期注入的离线引擎配置（纯函数，raw 可注入供单测）：
 * - 空 / '0' / 'false' → undefined（在线 CDN，既有行为）
 * - '1' / 'true' → true（接缝缺省 `/engines/<id>.mjs`）
 * - 其它值视为本地引擎目录 base（尾斜杠归一；子路径托管如 `/vviewer/engines/`），
 *   逐允许引擎生成 `<base><id>.mjs`（不含 bytefield）。
 */
export function resolveWebOfflineEngines(raw?: string): OfflineCdnEngines | undefined {
  const value = (raw ?? readOfflineEnginesEnv()).trim();
  if (value === '' || value === '0' || value === 'false') return undefined;
  if (value === '1' || value === 'true') return true;
  const base = value.endsWith('/') ? value : `${value}/`;
  const map: Partial<Record<OfflineCdnEngineId, string>> = {};
  for (const id of OFFLINE_CDN_ENGINE_IDS) {
    map[id] = `${base}${id}.mjs`;
  }
  return map;
}

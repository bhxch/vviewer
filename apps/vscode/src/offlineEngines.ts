// offlineEngines.ts — 离线 VSCode 构建的本地 CDN 引擎映射（Task 13 fix round）。
//
// 允许集单源 = packages/vviewer-render-diagram 的 `OFFLINE_CDN_ENGINE_IDS`（7 个允许
// 本地化的 CDN 引擎；bytefield-svg EPL-2.0 不在列，无本地映射 → 走既有错误/回退链）。
// - offline 变体：返回逐引擎本地 URL 映射对象（即使空对象也返回——离线绝不回落 CDN）
// - online 变体：返回 undefined（走既有 CDN 直链，受 allowRemoteServices 门控）
import {
  OFFLINE_CDN_ENGINE_IDS,
  type OfflineCdnEngineId,
  type OfflineCdnEngines
} from '@bhxch/vviewer-render-diagram';
import type { VscodeVariant } from './buildVariant';

/** 离线允许本地化的 CDN 引擎 id（单源派生：render-diagram OFFLINE_CDN_ENGINE_IDS） */
export const OFFLINE_ENGINE_IDS = OFFLINE_CDN_ENGINE_IDS;

export type OfflineEngineId = OfflineCdnEngineId;

/** 由 AssetUris.offlineEngineUrls 构造离线引擎配置（online → undefined）。 */
export function resolveOfflineEngines(
  variant: VscodeVariant,
  urls: Record<string, string> | undefined
): OfflineCdnEngines | undefined {
  if (variant !== 'offline') return undefined;
  const out: Partial<Record<OfflineEngineId, string>> = {};
  for (const id of OFFLINE_ENGINE_IDS) {
    const raw = urls?.[id];
    if (typeof raw === 'string' && raw.trim() !== '') out[id] = raw.trim();
  }
  return out;
}

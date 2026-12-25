// offlineEngines.ts — 离线 VSCode 构建的本地 CDN 引擎映射（Task 13 fix round）。
//
// 与 packages/vviewer-render-diagram 的 `OFFLINE_CDN_ENGINE_IDS` 同集（7 个允许本地化
// 的 CDN 引擎；bytefield-svg EPL-2.0 不在列，无本地映射 → 走既有错误/回退链）。
// - offline 变体：返回逐引擎本地 URL 映射对象（即使空对象也返回——离线绝不回落 CDN）
// - online 变体：返回 undefined（走既有 CDN 直链，受 allowRemoteServices 门控）
import type { OfflineCdnEngines } from '@bhxch/vviewer-render-diagram';
import type { VscodeVariant } from './buildVariant';

/** 离线允许本地化的 CDN 引擎 id（与 collect-assets.mjs OFFLINE_ENGINE_IDS 同集） */
export const OFFLINE_ENGINE_IDS = [
  'excalidraw',
  'bpmn',
  'vega',
  'hpcc',
  'wavedrom',
  'dbml',
  'd2'
] as const;

export type OfflineEngineId = (typeof OFFLINE_ENGINE_IDS)[number];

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

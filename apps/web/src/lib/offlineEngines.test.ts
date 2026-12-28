// offlineEngines.test.ts — web 离线构建的本地 CDN 图表引擎解析（Task 15）。
// 复用 packages/vviewer-render-diagram 的 offlineEngines 接缝（Task 13 fix round）：
// 构建期 env VV_OFFLINE_ENGINES 注入本地引擎 base（offline 变体缺省 `/engines/`，
// 子路径托管带 VV_BASE_PATH 前缀）→ 7 个允许引擎逐 URL 映射；bytefield-svg（EPL-2.0）
// 无本地映射，离线配置下抛既有 diagram.offline-engine-unavailable 码走回退链；在线/
// 未设置时保持 undefined（CDN 直链既有行为逐字节不变）。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  OFFLINE_CDN_ENGINE_IDS,
  renderDiagramEngine,
  resolveOfflineEngineUrl
} from '@bhxch/vviewer-render-diagram';
import { resolveWebOfflineEngines } from './offlineEngines';

function readSource(rel: string): string {
  for (const base of ['', '../../', '../']) {
    const p = resolve(process.cwd(), `${base}${rel}`);
    if (existsSync(p)) return readFileSync(p, 'utf8');
  }
  for (const fallback of [rel.replace(/^apps\/web\//, ''), rel]) {
    const p = resolve(process.cwd(), fallback);
    if (existsSync(p)) return readFileSync(p, 'utf8');
  }
  throw new Error(`${rel} 不可达（源码锚须在 monorepo 内运行）`);
}

function readViewerSource(): string {
  return readSource('apps/web/src/lib/viewer.ts');
}

describe('resolveWebOfflineEngines（构建期 VV_OFFLINE_ENGINES → OfflineCdnEngines）', () => {
  it('未设置/空串/显式禁用 → undefined（在线 CDN 既有行为不变）', () => {
    expect(resolveWebOfflineEngines('')).toBeUndefined();
    expect(resolveWebOfflineEngines('   ')).toBeUndefined();
    expect(resolveWebOfflineEngines(undefined)).toBeUndefined();
    expect(resolveWebOfflineEngines('0')).toBeUndefined();
    expect(resolveWebOfflineEngines('false')).toBeUndefined();
  });

  it('缺省开关 1/true → 按运行时 base 展开本地引擎 URL（子路径托管保留前缀）', () => {
    const root = resolveWebOfflineEngines('1', '/') as Record<string, string>;
    expect(root).toBeTypeOf('object');
    expect(root.excalidraw).toBe('/engines/excalidraw.mjs');
    expect(Object.keys(root).sort()).toEqual([...OFFLINE_CDN_ENGINE_IDS].sort());
    expect(resolveOfflineEngineUrl('excalidraw', root)).toBe('/engines/excalidraw.mjs');
    expect(resolveOfflineEngineUrl('vegalite', root)).toBe('/engines/vega.mjs');
    const subpath = resolveWebOfflineEngines('true', '/vviewer') as Record<string, string>;
    expect(subpath.excalidraw).toBe('/vviewer/engines/excalidraw.mjs');
    expect(subpath.d2).toBe('/vviewer/engines/d2.mjs');
    const trailing = resolveWebOfflineEngines('1', '/vviewer/') as Record<string, string>;
    expect(trailing.bpmn).toBe('/vviewer/engines/bpmn.mjs');
    expect(JSON.stringify(trailing)).not.toContain('//engines');
  });

  it('本地 base（含子路径托管前缀）→ 7 个允许引擎逐 URL 映射；无 bytefield、无任何 CDN 域', () => {
    const engines = resolveWebOfflineEngines('/engines/');
    expect(engines).toBeTypeOf('object');
    const map = engines as Record<string, string>;
    expect(Object.keys(map).sort()).toEqual([...OFFLINE_CDN_ENGINE_IDS].sort());
    expect(map.excalidraw).toBe('/engines/excalidraw.mjs');
    expect(map.vega).toBe('/engines/vega.mjs');
    expect(map.d2).toBe('/engines/d2.mjs');
    expect(map.bytefield).toBeUndefined();
    for (const id of OFFLINE_CDN_ENGINE_IDS) {
      expect(map[id], id).toBe(`/engines/${id}.mjs`);
      expect(resolveOfflineEngineUrl(id, engines), id).toBe(`/engines/${id}.mjs`);
    }
    // vegalite 别名复用 vega 本地模块
    expect(resolveOfflineEngineUrl('vegalite', engines)).toBe('/engines/vega.mjs');
    // bytefield EPL-2.0 无本地映射
    expect(resolveOfflineEngineUrl('bytefield', engines)).toBeNull();
    for (const url of Object.values(map)) {
      expect(url).not.toMatch(/^https?:/);
      expect(url).not.toContain('cdn.jsdelivr.net');
    }

    const subpath = resolveWebOfflineEngines('/vviewer/engines/') as Record<string, string>;
    expect(subpath.excalidraw).toBe('/vviewer/engines/excalidraw.mjs');
    expect(subpath.bpmn).toBe('/vviewer/engines/bpmn.mjs');
    expect(subpath.vega).toBe('/vviewer/engines/vega.mjs');
  });

  it('无尾斜杠 base 归一补 /', () => {
    const engines = resolveWebOfflineEngines('/vviewer/engines') as Record<string, string>;
    expect(engines.hpcc).toBe('/vviewer/engines/hpcc.mjs');
    expect(engines.wavedrom).toBe('/vviewer/engines/wavedrom.mjs');
    expect(engines.dbml).toBe('/vviewer/engines/dbml.mjs');
  });
});

describe('离线引擎与回退链（bytefield 无本地映射 → 既有 diagram 错误码）', () => {
  it('offline 配置下 bytefield 抛 diagram.offline-engine-unavailable（不触 CDN loader）', async () => {
    const engines = resolveWebOfflineEngines('/engines/');
    await expect(
      renderDiagramEngine('bytefield', '(draw-column-headers)', { offlineEngines: engines })
    ).rejects.toMatchObject({
      code: 'diagram.offline-engine-unavailable',
      params: { engine: 'bytefield' }
    });
  });

  it('在线配置（undefined）下 bytefield 不走离线拒绝分支（保持 CDN 既有路径）', () => {
    expect(resolveOfflineEngineUrl('bytefield', resolveWebOfflineEngines(''))).toBeNull();
    expect(resolveWebOfflineEngines('')).toBeUndefined();
  });
});

describe('offline 引擎 SW 路由（源码锚，Task 15 fix）', () => {
  it('vite.config：同源 /engines/<id>.mjs CacheFirst 路由（复用 vv-cdn-engines 族，置于 CDN 通配前）', () => {
    const src = readSource('apps/web/vite.config.ts');
    const routeAt = src.indexOf('urlPattern: /\\/engines\\/[^/]+\\.mjs$/');
    expect(routeAt, '缺同源 /engines/<id>.mjs CacheFirst 路由').toBeGreaterThan(-1);
    const cdnEnginesAt = src.indexOf('urlPattern: CDN_ENGINES_PATTERN');
    expect(cdnEnginesAt).toBeGreaterThan(-1);
    expect(routeAt).toBeLessThan(cdnEnginesAt);
    // 复用 vv-cdn-engines 缓存族（已入 genSwCleanup 跨版本清理与 check-pwa-build 断言）
    const routeBlock = src.slice(routeAt, routeAt + 600);
    expect(routeBlock).toContain("handler: 'CacheFirst'");
    expect(routeBlock).toContain('cacheName: `vv-cdn-engines-${BUILD_REVISION}`');
  });

  it('offline 引擎不落入 PWA precache globPatterns（仅 .mjs 且 build 根拷贝，不进 client 预缓存）', () => {
    const src = readSource('apps/web/vite.config.ts');
    expect(src).not.toMatch(/globPatterns:[^\n]*mjs/);
  });
});

describe('viewer.ts 接线（源码锚）', () => {
  it('setDiagramOptions 注入 offlineEngines（仅配置在场时增键，在线对象形状不变）', () => {
    const src = readViewerSource();
    expect(src).toMatch(/from '\.\/offlineEngines'/);
    expect(src).toContain('resolveWebOfflineEngines');
    expect(src).toContain('offlineEngines');
  });

  it('getDiagramOptions 提供器按设置/亮暗/offlineEngines key 缓存对象（未变化复用）', () => {
    const src = readViewerSource();
    expect(src).toMatch(/lastDiagramOptionsKey/);
    expect(src).toMatch(/if \(lastDiagramOptions !== null && key === lastDiagramOptionsKey\) return lastDiagramOptions/);
    expect(src).toMatch(/JSON\.stringify\(\[mode, s\.diagrams, s\.cdn\.engines, s\.cdn\.enginesCustom, offlineEngines\]\)/);
  });
});

// offlineEngines.test.ts — VSCode 离线 CDN 引擎本地化接线（Task 13 fix round）。
//
// 覆盖面：
// - offline 变体 offlineEngineUrls → offlineEngines 映射（7 个允许引擎；bytefield 无映射）
// - diagramOptionsOf：offline 闸关下 7 个 CDN 引擎族作为本地引擎（local），bytefield/
//   kroki-only 仍 source；online 仍走既有 CDN 门控（offlineEngines 缺省）
// - resolveOfflineEngineUrl（render-diagram 包根纯函数）逐引擎 URL 指向本地资产、
//   vegalite 复用 vega、bytefield null、缺 URL 不回落 CDN
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DIAGRAM_TYPES,
  OFFLINE_CDN_ENGINE_ALIASES,
  OFFLINE_CDN_ENGINE_IDS,
  resolveOfflineEngineUrl
} from '@bhxch/vviewer-render-diagram';
import { OFFLINE_ENGINE_IDS as COLLECT_OFFLINE_ENGINE_IDS } from '../scripts/collect-assets.mjs';
import { OFFLINE_ENGINE_IDS, resolveOfflineEngines, type OfflineEngineId } from '../src/offlineEngines';
import { diagramOptionsOf } from '../src/webview/assemble';
import { OFFLINE_CDN_ENGINES } from '../src/webview/diagramGate';
import { DEFAULT_WEBVIEW_SETTINGS, type AssetUris, type WebviewSettings } from '../src/host/protocol';
import type { AssembleDeps } from '../src/webview/assemble';

const LOCAL_BASE = 'https://webview.internal/ext/dist/webview/assets/engines/';

const LOCAL_URLS = Object.fromEntries(
  OFFLINE_ENGINE_IDS.map((id) => [id, `${LOCAL_BASE}${id}.mjs`])
) as Record<OfflineEngineId, string>;

const OFFLINE_TYPES_5 = ['graphviz', 'math', 'mermaid', 'nomnoml', 'svgbob'];
const OFFLINE_CDN_TYPES = ['bpmn', 'd2', 'dbml', 'excalidraw', 'vega', 'vegalite', 'wavedrom'];
const KROKI_ONLY_TYPES = DIAGRAM_TYPES.filter((t) => !t.local && t.krokiType !== '').map((t) => t.id);

const ASSETS: AssetUris = {
  grammarsBase: 'https://webview/assets/grammars/',
  queriesBase: 'https://webview/assets/queries/',
  runtimeDir: 'https://webview/assets/',
  grammars: {},
  binaryWorkerUrl: 'https://webview/binary-worker.js',
  pdfWorkerModernUrl: 'https://webview/pdf/pdf.worker.min.mjs',
  pdfWorkerLegacyUrl: 'https://webview/pdf/pdf.worker.legacy.min.mjs',
  fontsBase: 'https://webview/fonts/',
  katexCssUrl: 'https://webview/katex.min.css',
  katexExportCssUrl: 'https://webview/katex.export.css',
  themesUrl: 'https://webview/assets/themes.json',
  highlightWorkerSourceUrl: 'https://webview/highlight-worker.js',
  libarchiveWorkerUrl: 'https://webview/assets/libarchive/worker-bundle.js',
  foreignAssetsBase: 'https://webview/assets/foreign/',
  offlineEngineUrls: LOCAL_URLS
};

function makeDeps(overrides: Partial<AssembleDeps> = {}): AssembleDeps {
  return {
    settings: DEFAULT_WEBVIEW_SETTINGS,
    assets: ASSETS,
    themeKind: 'light',
    variant: 'online',
    resolveImage: async () => null,
    resolveLink: async () => ({ kind: 'missing' as const }),
    openLink: () => undefined,
    text: (key) => `t:${key}`,
    ...overrides
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('离线引擎映射 · 引擎集合单源', () => {
  it('四消费面由 render-diagram OFFLINE_CDN_ENGINE_IDS 单源派生（+ vegalite 别名），bytefield 不在列', () => {
    // 跨文件/漂移：render-diagram 单源 ↔ VSCode src ↔ collect-assets 采集集
    expect([...OFFLINE_ENGINE_IDS].sort()).toEqual([...OFFLINE_CDN_ENGINE_IDS].sort());
    expect([...OFFLINE_ENGINE_IDS].sort()).toEqual([...COLLECT_OFFLINE_ENGINE_IDS].sort());
    expect(OFFLINE_ENGINE_IDS).toHaveLength(7);
    expect(OFFLINE_ENGINE_IDS).not.toContain('bytefield');

    // diagramGate 允许集 = 单源模块 id ∪ 别名键（含 hpcc 与 vegalite）
    expect([...OFFLINE_CDN_ENGINES].sort()).toEqual(
      [...new Set([...OFFLINE_CDN_ENGINE_IDS, ...Object.keys(OFFLINE_CDN_ENGINE_ALIASES)])].sort()
    );
    expect(OFFLINE_CDN_ENGINES.has('hpcc')).toBe(true);
    expect(OFFLINE_CDN_ENGINES.has('vegalite')).toBe(true);
    expect(OFFLINE_CDN_ENGINES.has('bytefield')).toBe(false);

    // 与注册表类型表交叉：命中允许集的注册表 engine 恰好是 7 个 CDN 引擎族
    // （hpcc 仅作为 graphviz 渲染器模块 id 存在，不是任何类型的 engine 字段）
    const registryOfflineCdnTypes = DIAGRAM_TYPES.filter(
      (type) => type.engine !== undefined && OFFLINE_CDN_ENGINES.has(type.engine)
    ).map((type) => type.id);
    expect(registryOfflineCdnTypes.sort()).toEqual([...OFFLINE_CDN_TYPES].sort());
    expect(DIAGRAM_TYPES.some((type) => (type.engine as string | undefined) === 'hpcc')).toBe(false);
  });

  it('resolveOfflineEngines：online → undefined；offline → 7 引擎 URL 映射（缺 URL 不回落 CDN）', () => {
    expect(resolveOfflineEngines('online', LOCAL_URLS)).toBeUndefined();
    expect(resolveOfflineEngines('offline', LOCAL_URLS)).toEqual(LOCAL_URLS);
    const partial = resolveOfflineEngines('offline', {
      excalidraw: LOCAL_URLS.excalidraw,
      bpmn: '   ',
      bytefield: 'https://webview/should-not-leak.mjs'
    });
    expect(partial).toEqual({ excalidraw: LOCAL_URLS.excalidraw });
    expect(partial).not.toHaveProperty('bytefield');
    expect(partial).not.toHaveProperty('bpmn');
    // 无 AssetUris.offlineEngineUrls 时仍返回对象（离线配置在场 → 缺映射抛码而非回落 CDN）
    expect(resolveOfflineEngines('offline', undefined)).toEqual({});
  });
});

describe('offline 变体 · diagramOptionsOf 接缝', () => {
  it('闸关（allowRemoteServices=false）：7 个 CDN 引擎族本地化 local；bytefield/kroki-only 仍 source', () => {
    const opts = diagramOptionsOf(makeDeps({ variant: 'offline' }));
    expect(opts.allowRemote).toBe(false);
    expect(opts.offlineEngines).toEqual(LOCAL_URLS);

    for (const id of [...OFFLINE_TYPES_5, ...OFFLINE_CDN_TYPES]) {
      expect(opts.modeOf(id), `offline ${id} 应为 local`).toBe('local');
    }
    expect(opts.modeOf('bytefield')).toBe('source');
    for (const id of KROKI_ONLY_TYPES) {
      expect(opts.modeOf(id), `kroki-only ${id}`).toBe('source');
    }
    for (const type of DIAGRAM_TYPES) {
      expect(['kroki', 'official', 'server']).not.toContain(opts.modeOf(type.id));
    }
  });

  it('各引擎 loader URL 指向本地资产（含 vegalite→vega、hpcc 独立；bytefield null）', () => {
    const opts = diagramOptionsOf(makeDeps({ variant: 'offline' }));
    const engines = opts.offlineEngines;
    expect(engines).toBeDefined();
    for (const id of OFFLINE_ENGINE_IDS) {
      const url = resolveOfflineEngineUrl(id, engines);
      expect(url, `engine ${id}`).toBe(`${LOCAL_BASE}${id}.mjs`);
      expect(url!.startsWith('https://webview.internal/')).toBe(true);
      expect(url).not.toContain('jsdelivr');
    }
    expect(resolveOfflineEngineUrl('vegalite', engines)).toBe(`${LOCAL_BASE}vega.mjs`);
    expect(resolveOfflineEngineUrl('bytefield', engines)).toBeNull();
  });

  it('offline 缺 offlineEngineUrls：offlineEngines={}（不回落 CDN），onsite 引擎仍 local 但无本地映射', () => {
    const assets = { ...ASSETS };
    delete assets.offlineEngineUrls;
    const opts = diagramOptionsOf(makeDeps({ variant: 'offline', assets }));
    expect(opts.offlineEngines).toEqual({});
    expect(opts.modeOf('excalidraw')).toBe('local');
    expect(resolveOfflineEngineUrl('excalidraw', opts.offlineEngines)).toBeNull();
  });

  it('online 变体：offlineEngines 缺省（既有 CDN 门控不变）；闸开时仍为 local 走 CDN 路径', () => {
    const onlineOff = diagramOptionsOf(makeDeps({ variant: 'online' }));
    expect(onlineOff.offlineEngines).toBeUndefined();
    expect(onlineOff.allowRemote).toBe(false);
    expect(onlineOff.modeOf('mermaid')).toBe('local');
    for (const id of ['excalidraw', 'bpmn', 'vega', 'vegalite', 'wavedrom', 'dbml', 'd2', 'bytefield']) {
      expect(onlineOff.modeOf(id), `online 闸关 ${id}`).toBe('source');
    }

    const gateOn: WebviewSettings = { ...DEFAULT_WEBVIEW_SETTINGS, allowRemoteServices: true };
    const onlineOn = diagramOptionsOf(
      makeDeps({ variant: 'online', settings: gateOn })
    );
    expect(onlineOn.offlineEngines).toBeUndefined();
    expect(onlineOn.allowRemote).toBe(true);
    expect(onlineOn.modeOf('excalidraw')).toBe('local');
    expect(onlineOn.modeOf('bytefield')).toBe('local');
    expect(resolveOfflineEngineUrl('excalidraw', onlineOn.offlineEngines)).toBeNull();
  });

  it('显式 variant 注入压过进程环境（VV_VSCODE_VARIANT=offline 不翻转旧在线测试语义）', () => {
    vi.stubEnv('VV_VSCODE_VARIANT', 'offline');
    // 旧装配测试的确定性依赖显式注入：variant='online' 时即使环境为 offline 仍走在线语义
    const explicitOnline = diagramOptionsOf(makeDeps({ variant: 'online' }));
    expect(explicitOnline.offlineEngines).toBeUndefined();
    expect(explicitOnline.modeOf('excalidraw')).toBe('source');

    // 未注入 variant 的旧 deps 形态默认读取构建变体（此处环境 offline → 离线语义）
    const { variant: _dropped, ...noVariant } = makeDeps();
    const envDriven = diagramOptionsOf(noVariant);
    expect(envDriven.offlineEngines).toEqual(LOCAL_URLS);
    expect(envDriven.modeOf('excalidraw')).toBe('local');
  });
});

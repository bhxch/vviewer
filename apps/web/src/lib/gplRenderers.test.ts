// gplRenderers.test.ts — GPL 可选 CAD / 3D 渲染器运行期加载器与工厂锚（Task 4）。
// 覆盖：manifest 整包校验各失败分支；loadGplPlugin 全局槽先写后 import 顺序；
// 成功缓存；entry 重试 ?retry=n 与 manifest 可重拉；导出校验失败；createGplForeignRenderers
// 的 id/extensions/label getter；mount 顺序（load 先于 assetBaseFor，manifest 已入缓存）；
// withGltfCodeCandidate；vite define 源锚。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Detection, FileSource, Renderer } from '@bhxch/vviewer-core';
import type { ForeignPlugin } from './foreignMountCore';
import {
  HOST_CORE_ASSETS_SYMBOL,
  HOST_CORE_SYMBOL,
  __setGplLoaderHooksForTest,
  createGplForeignRenderers,
  loadGplPlugin,
  validateGplManifest,
  withGltfCodeCandidate,
  type GplManifest
} from './gplRenderers';
import { GPL_RENDERER_SPECS } from './gplRenderersConfig';
import { translate as t, setLocaleInternal } from './i18n/core';
import { messages as zhViewer } from './i18n/catalogs/zh-CN/viewer';

const coreMock = vi.hoisted(() => ({
  state: { base: '' },
  baseEvents: [] as string[],
  handlerSeenBase: [] as string[],
  handlerCalls: 0
}));

// @file-viewer/core 最小桩（mount 顺序用例）：记录全局资产基座切换与 handler 观察值。
vi.mock('@file-viewer/core', () => ({
  setDefaultFileViewerAssetBaseUrl: (base: string) => {
    coreMock.state.base = base;
    coreMock.baseEvents.push(base);
  },
  createRendererRegistry: (definitions: readonly unknown[]) => ({ definitions }),
  createFileViewerRendererDispatcher: () => ({
    get: () => async () => {
      coreMock.handlerCalls += 1;
      coreMock.handlerSeenBase.push(coreMock.state.base);
      return { unmount: () => {} };
    }
  }),
  findFileViewerZoomProvider: () => null
}));

vi.mock('@file-viewer/core/assets', () => ({ assetsSentinel: true }));

const BASE = 'https://gpl.test/pkg/';
const CORE_SENTINEL = { sentinel: 'core' };
const ASSETS_SENTINEL = { sentinel: 'assets' };

const MODEL_EXTENSIONS = [
  'glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae', '3ds', '3mf', 'amf',
  'usd', 'usda', 'usdc', 'usdz', 'kmz', 'step', 'stp', 'iges', 'igs', 'ifc',
  '3dm', 'brep', 'pcd', 'wrl', 'vrml', 'xyz', 'vtk', 'vtp'
];

const validManifest: GplManifest = {
  schemaVersion: 1,
  coreVersion: '3.4.2',
  assetsBase: 'assets/viewer/',
  renderers: {
    cad: {
      id: 'foreign-cad',
      entry: 'dist/cad/index.js',
      export: 'cadRenderer',
      extensions: ['dxf', 'dwg', 'dwf', 'dwfx', 'xps']
    },
    model: {
      id: 'foreign-model',
      entry: 'dist/model/index.js',
      export: 'modelRenderer',
      extensions: MODEL_EXTENSIONS
    }
  }
};

function cloneManifest(): GplManifest {
  return JSON.parse(JSON.stringify(validManifest)) as GplManifest;
}

function fakePlugin(kind: 'cad' | 'model'): ForeignPlugin {
  const spec = GPL_RENDERER_SPECS.find((s) => s.kind === kind)!;
  return { id: spec.id, definitions: [], handlers: [] } as unknown as ForeignPlugin;
}

function successModule(kind: 'cad' | 'model', plugin: ForeignPlugin = fakePlugin(kind)) {
  const spec = GPL_RENDERER_SPECS.find((s) => s.kind === kind)!;
  return { schemaVersion: 1, rendererId: spec.id, [spec.exportName]: plugin };
}

function readViteConfigSource(): string {
  for (const rel of ['apps/web/vite.config.ts', '../../apps/web/vite.config.ts', 'vite.config.ts']) {
    try {
      return readFileSync(resolve(process.cwd(), rel), 'utf8');
    } catch {
      /* 下一候选 */
    }
  }
  throw new Error('apps/web/vite.config.ts 不可达');
}

beforeEach(() => {
  vi.stubEnv('VV_FILE_VIEWER_CORE_VERSION', '3.4.2');
  coreMock.state.base = '';
  coreMock.baseEvents.length = 0;
  coreMock.handlerSeenBase.length = 0;
  coreMock.handlerCalls = 0;
  setLocaleInternal('zh-CN');
});

afterEach(() => {
  __setGplLoaderHooksForTest(null);
  vi.unstubAllEnvs();
});

describe('validateGplManifest', () => {
  it('accepts the canonical manifest and returns the normalized shape', () => {
    expect(validateGplManifest(validManifest, '3.4.2')).toEqual(validManifest);
  });

  it('rejects key-set violations (missing model / extra key)', () => {
    const missing = cloneManifest();
    delete (missing.renderers as Partial<GplManifest['renderers']>).model;
    expect(() => validateGplManifest(missing, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);

    const extra = cloneManifest();
    (extra.renderers as Record<string, unknown>).extra = {
      id: 'foreign-extra',
      entry: 'dist/extra/index.js',
      export: 'extraRenderer',
      extensions: ['x']
    };
    expect(() => validateGplManifest(extra, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);
  });

  it('rejects any field drift from the host binding table', () => {
    const extChanged = cloneManifest();
    extChanged.renderers.cad.extensions = ['dxf', 'dwg', 'dwf', 'dwfx', 'dx'];
    expect(() => validateGplManifest(extChanged, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);

    const modelExtChanged = cloneManifest();
    modelExtChanged.renderers.model.extensions = MODEL_EXTENSIONS.slice(0, -1);
    expect(() => validateGplManifest(modelExtChanged, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);

    const idChanged = cloneManifest();
    idChanged.renderers.model.id = 'foreign-other';
    expect(() => validateGplManifest(idChanged, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);

    const exportChanged = cloneManifest();
    exportChanged.renderers.cad.export = 'otherRenderer';
    expect(() => validateGplManifest(exportChanged, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);
  });

  it('rejects coreVersion mismatch with the localized coreMismatch message', () => {
    const wrong = cloneManifest();
    wrong.coreVersion = '9.9.9';
    expect(() => validateGplManifest(wrong, '3.4.2')).toThrow(
      t('errors.gplRenderers.coreMismatch', { expected: '3.4.2', actual: '9.9.9' })
    );
  });

  it('rejects non-relative or escaping entries', () => {
    for (const entry of ['../evil.js', 'https://evil/x.js', '/abs/x.js', 'a/../../x.js', 'a//b.js', 'a\\b.js']) {
      const bad = cloneManifest();
      bad.renderers.cad.entry = entry;
      expect(() => validateGplManifest(bad, '3.4.2'), entry).toThrow(/GPL 可选渲染器包清单不合法/);
    }
  });

  it('rejects invalid assetsBase and defaults missing assetsBase', () => {
    const bad = cloneManifest();
    bad.assetsBase = '../escape/';
    expect(() => validateGplManifest(bad, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);

    const missing = cloneManifest() as Partial<GplManifest>;
    delete missing.assetsBase;
    expect(validateGplManifest(missing, '3.4.2').assetsBase).toBe('assets/viewer/');
  });

  it('rejects non-objects and illegal schemaVersion', () => {
    for (const raw of [null, 'str', 42, [], { schemaVersion: 2, coreVersion: '3.4.2', renderers: {} }]) {
      expect(() => validateGplManifest(raw, '3.4.2')).toThrow(/GPL 可选渲染器包清单不合法/);
    }
    expect(() => validateGplManifest({ ...validManifest, schemaVersion: 2 }, '3.4.2')).toThrow(
      /GPL 可选渲染器包清单不合法/
    );
  });
});

describe('loadGplPlugin', () => {
  it('writes host core slots before importing the entry and returns the plugin export', async () => {
    const plugin = fakePlugin('cad');
    const order: string[] = [];
    const fetchManifest = vi.fn(async (url: string) => {
      order.push('manifest');
      expect(url).toBe(`${BASE}manifest.json`);
      return validManifest;
    });
    const importModule = vi.fn(async (url: string) => {
      order.push('import');
      expect(url).toBe(`${BASE}dist/cad/index.js`);
      const slots = globalThis as unknown as Record<symbol, unknown>;
      expect(slots[HOST_CORE_SYMBOL]).toBe(CORE_SENTINEL);
      expect(slots[HOST_CORE_ASSETS_SYMBOL]).toBe(ASSETS_SENTINEL);
      return successModule('cad', plugin);
    });
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest,
      importModule
    });
    await expect(loadGplPlugin('cad', BASE)).resolves.toBe(plugin);
    expect(fetchManifest).toHaveBeenCalledTimes(1);
    expect(importModule).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['manifest', 'import']);
  });

  it('caches the successful plugin by base + kind', async () => {
    const plugin = fakePlugin('cad');
    const fetchManifest = vi.fn(async () => validManifest);
    const importModule = vi.fn(async () => successModule('cad', plugin));
    const resolveHostCore = vi.fn(async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }));
    __setGplLoaderHooksForTest({ resolveHostCore, fetchManifest, importModule });

    const first = await loadGplPlugin('cad', BASE);
    const second = await loadGplPlugin('cad', BASE);
    expect(first).toBe(plugin);
    expect(second).toBe(plugin);
    expect(fetchManifest).toHaveBeenCalledTimes(1);
    expect(importModule).toHaveBeenCalledTimes(1);
  });

  it('retries entry import with ?retry=<n> while fetching the manifest only once', async () => {
    const plugin = fakePlugin('cad');
    const fetchManifest = vi.fn(async () => validManifest);
    const urls: string[] = [];
    let calls = 0;
    const importModule = vi.fn(async (url: string) => {
      urls.push(url);
      calls += 1;
      if (calls === 1) throw new Error('network boom');
      return successModule('cad', plugin);
    });
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest,
      importModule
    });

    await expect(loadGplPlugin('cad', BASE)).rejects.toThrow(/GPL 可选渲染器加载失败/);
    await expect(loadGplPlugin('cad', BASE)).resolves.toBe(plugin);

    expect(urls).toEqual([`${BASE}dist/cad/index.js`, `${BASE}dist/cad/index.js?retry=1`]);
    expect(fetchManifest).toHaveBeenCalledTimes(1);
  });

  it('refetches the manifest after a fetch failure and localizes manifestFailed', async () => {
    const plugin = fakePlugin('cad');
    let calls = 0;
    const fetchManifest = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new SyntaxError('Unexpected token');
      return validManifest;
    });
    const importModule = vi.fn(async () => successModule('cad', plugin));
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest,
      importModule
    });

    await expect(loadGplPlugin('cad', BASE)).rejects.toThrow(
      t('errors.gplRenderers.manifestFailed', { base: BASE })
    );
    expect(fetchManifest).toHaveBeenCalledTimes(1);
    expect(importModule).not.toHaveBeenCalled();

    await expect(loadGplPlugin('cad', BASE)).resolves.toBe(plugin);
    expect(fetchManifest).toHaveBeenCalledTimes(2);
    expect(importModule).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid manifests without caching success and refetches on retry', async () => {
    const plugin = fakePlugin('model');
    const bad = cloneManifest();
    delete (bad.renderers as Partial<GplManifest['renderers']>).cad;
    const fetchManifest = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(bad)
      .mockResolvedValueOnce(validManifest);
    const importModule = vi.fn(async () => successModule('model', plugin));
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest,
      importModule
    });

    await expect(loadGplPlugin('model', BASE)).rejects.toThrow(/GPL 可选渲染器包清单不合法/);
    expect(importModule).not.toHaveBeenCalled();
    await expect(loadGplPlugin('model', BASE)).resolves.toBe(plugin);
    expect(fetchManifest).toHaveBeenCalledTimes(2);
  });

  it('rejects coreVersion mismatch through the localized coreMismatch message', async () => {
    const wrong = cloneManifest();
    wrong.coreVersion = '9.9.9';
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest: async () => wrong,
      importModule: async () => successModule('cad')
    });
    await expect(loadGplPlugin('cad', BASE)).rejects.toThrow(
      t('errors.gplRenderers.coreMismatch', { expected: '3.4.2', actual: '9.9.9' })
    );
  });

  it('validates entry exports: schemaVersion, rendererId and plugin shape failures use loadFailed', async () => {
    const cases: Array<{ label: string; mod: unknown }> = [
      { label: 'missing export', mod: { schemaVersion: 1, rendererId: 'foreign-cad' } },
      { label: 'rendererId mismatch', mod: { schemaVersion: 1, rendererId: 'foreign-other', cadRenderer: {} } },
      { label: 'schemaVersion mismatch', mod: { schemaVersion: 2, rendererId: 'foreign-cad', cadRenderer: {} } },
      {
        label: 'plugin shape invalid',
        mod: { schemaVersion: 1, rendererId: 'foreign-cad', cadRenderer: { id: 'foreign-cad' } }
      }
    ];
    for (const { label, mod } of cases) {
      __setGplLoaderHooksForTest({
        resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
        fetchManifest: async () => validManifest,
        importModule: async () => mod
      });
      await expect(loadGplPlugin('cad', BASE), label).rejects.toThrow(/GPL 可选渲染器加载失败/);
      await expect(loadGplPlugin('cad', BASE), label).rejects.toThrow(/若持续失败请刷新页面重试/);
    }
  });
});

describe('createGplForeignRenderers', () => {
  it('builds two renderers matching GPL_RENDERER_SPECS with localized labels', () => {
    const renderers = createGplForeignRenderers({ baseUrl: BASE, nestedDispatch: async () => {} });
    expect(renderers).toHaveLength(2);
    expect(renderers.map((r) => r.id)).toEqual(GPL_RENDERER_SPECS.map((s) => s.id));
    expect(renderers.map((r) => r.extensions)).toEqual(GPL_RENDERER_SPECS.map((s) => [...s.extensions]));
    expect(renderers.map((r) => r.extensions)).toEqual([
      ['dxf', 'dwg', 'dwf', 'dwfx', 'xps'],
      MODEL_EXTENSIONS
    ]);
    expect(renderers[0]!.label).toBe(zhViewer['viewer.renderer.foreign-cad']);
    expect(renderers[1]!.label).toBe(zhViewer['viewer.renderer.foreign-model']);
    expect(renderers[0]!.label).toBe('CAD 图纸');
    expect(renderers[1]!.label).toBe('3D 模型');
    for (const r of renderers) expect(r.streaming).toBe(false);
  });

  it('label getter reads the catalog on every access (locale switch reflects)', () => {
    const renderers = createGplForeignRenderers({ baseUrl: BASE, nestedDispatch: async () => {} });
    expect(renderers[0]!.label).toBe('CAD 图纸');
    setLocaleInternal('en');
    expect(renderers[0]!.label).toBe('CAD drawings');
    expect(renderers[1]!.label).toBe('3D models');
  });

  it('assetBaseFor reads the manifest cached by load (load precedes assetBaseFor on mount)', async () => {
    const manifest = cloneManifest();
    manifest.assetsBase = 'assets/custom-viewer/';
    const plugin = fakePlugin('cad');
    const fetchManifest = vi.fn(async () => manifest);
    const importModule = vi.fn(async () => successModule('cad', plugin));
    __setGplLoaderHooksForTest({
      resolveHostCore: async () => ({ core: CORE_SENTINEL, assets: ASSETS_SENTINEL }),
      fetchManifest,
      importModule
    });

    const renderer = createGplForeignRenderers({ baseUrl: BASE, nestedDispatch: async () => {} })[0]!;
    const target = document.createElement('div');
    const source = {
      storeId: 'single:a.dxf:1:1',
      storeLabel: 'test',
      path: 'a.dxf',
      name: 'a.dxf',
      store: {}
    } as unknown as FileSource;
    const rendered = await renderer.render(
      new Uint8Array([1, 2, 3]),
      target,
      source,
      {} as Detection
    );
    await rendered.destroy();

    expect(fetchManifest).toHaveBeenCalledTimes(1);
    expect(importModule).toHaveBeenCalledTimes(1);
    expect(coreMock.handlerCalls).toBe(1);
    // 自定义 assetsBase 证明 assetBaseFor 读取的是 load 阶段写入缓存的 manifest
    //（fallback 'assets/viewer/' 会是另一个 URL）
    expect(coreMock.handlerSeenBase).toEqual([new URL('assets/custom-viewer/', BASE).href]);
  });
});

describe('withGltfCodeCandidate', () => {
  const codeRenderer = {
    id: 'code',
    label: '代码/文本',
    extensions: ['txt'],
    altExtensions: ['csv'],
    streaming: false,
    render: async () => ({ destroy: () => {} })
  } as unknown as Renderer;

  it('returns a new object appending gltf to altExtensions without mutating the original', () => {
    const wrapped = withGltfCodeCandidate(codeRenderer);
    expect(wrapped).not.toBe(codeRenderer);
    expect(wrapped.altExtensions).toEqual(['csv', 'gltf']);
    expect(codeRenderer.altExtensions).toEqual(['csv']);
    expect(wrapped.id).toBe('code');
    expect(wrapped.extensions).toEqual(['txt']);
  });

  it('deduplicates gltf while preserving order', () => {
    const already = { ...codeRenderer, altExtensions: ['csv', 'gltf'] };
    expect(withGltfCodeCandidate(already).altExtensions).toEqual(['csv', 'gltf']);
    const noAlt = { ...codeRenderer, altExtensions: undefined };
    expect(withGltfCodeCandidate(noAlt).altExtensions).toEqual(['gltf']);
  });

  it('keeps a label getter dynamic', () => {
    let calls = 0;
    const dynamic = {
      ...codeRenderer,
      get label() {
        calls += 1;
        return `label-${calls}`;
      }
    } as unknown as Renderer;
    const wrapped = withGltfCodeCandidate(dynamic);
    const first = wrapped.label;
    const second = wrapped.label;
    expect(first).toMatch(/^label-\d+$/);
    expect(second).not.toBe(first);
  });
});

describe('vite.config.ts define', () => {
  it('defines import.meta.env.VV_FILE_VIEWER_CORE_VERSION from package.json @file-viewer/core', () => {
    const src = readViteConfigSource();
    expect(src).toContain("'import.meta.env.VV_FILE_VIEWER_CORE_VERSION'");
    expect(src).toContain("dependencies['@file-viewer/core']");
  });
});

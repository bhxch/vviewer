// foreignParity.test.ts — VSCode foreign 20 组桥接、嵌套附件另存与 archive 条目通道（Task 10）。
//
// 覆盖面：
// - 20 组 / 122 扩展名与 web `createForeignFileRenderers` 逐字一致（id/label/extensions）
// - 安装序与 owner：foreign 组居 diagramFile 之后、code 之前；Office/xlsx/pptx/csv 归 foreign
//   默认所有，core 简化视图降为候选
// - selector 同源（collectClaimedExtensions）
// - 资产基座解析（AssetUris.foreignAssetsBase 覆盖 / null 回落缺省 CDN；per-package 派生）
// - 嵌套附件分派：有渲染器走 dispatcher；无渲染器/超深度走 save-attachment
// - archive 条目点击监听：claim 事件、嵌套渲染预览、dispose 释放 store
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Detection, FileSource, TreeStore } from '@bhxch/vviewer-core';
import { FOREIGN_NESTED_DEPTH_LIMIT } from '@bhxch/vviewer-render-foreign';
import { ARCHIVE_OPEN_EVENT, type ArchiveOpenDetail } from '@bhxch/vviewer-render-archive';
import {
  createForeignFileRenderers,
  foreignAssetPackageForExtension,
  nestedDispatchName,
  nestedName
} from '../src/webview/foreignRenderers';
import {
  FOREIGN_ASSET_PACKAGES,
  resolveForeignAssetBase,
  resolveForeignAssetPackageBase,
  type ForeignAssetPackage
} from '../src/webview/foreignAssets';
import { assembleViewer, type AssembleDeps } from '../src/webview/assemble';
import { createVscodeRegistry } from '../src/webview/renderers';
import { collectClaimedExtensions } from '../scripts/collect-extensions';
import { DEFAULT_WEBVIEW_SETTINGS, type AssetUris, type WebviewToHost } from '../src/host/protocol';
import { HostBridge } from '../src/webview/dispatchHost';
import { en } from '../src/i18n/catalogs/en';
import { zhCN } from '../src/i18n/catalogs/zh-CN';
import { setLocale } from '../src/i18n/core';

const coreMocks = vi.hoisted(() => ({
  setBase: vi.fn()
}));
const handlerMocks = vi.hoisted(() => ({
  email: vi.fn(async (_buffer: ArrayBuffer, target: HTMLElement) => {
    target.textContent = 'mock-email';
    return { destroy: vi.fn() };
  }),
  chm: vi.fn(async (_buffer: ArrayBuffer, target: HTMLElement) => {
    target.textContent = 'mock-chm';
    return { destroy: vi.fn() };
  })
}));

vi.mock('@file-viewer/core', () => ({
  setDefaultFileViewerAssetBaseUrl: coreMocks.setBase,
  createRendererRegistry: () => ({}),
  createFileViewerRendererDispatcher: () => ({
    get: (ext: string) => {
      if (ext === 'eml') return handlerMocks.email;
      if (ext === 'chm') return handlerMocks.chm;
      return undefined;
    }
  }),
  findFileViewerZoomProvider: () => null
}));

vi.mock('@file-viewer/renderer-email', () => ({
  emailRenderer: {
    definitions: [],
    handlers: [{ rendererId: 'email', handler: handlerMocks.email }]
  }
}));
vi.mock('@file-viewer/renderer-chm', () => ({
  chmRenderer: {
    definitions: [],
    handlers: [{ rendererId: 'chm', handler: handlerMocks.chm }]
  }
}));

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
  foreignAssetsBase: 'https://webview/assets/foreign/'
};

function makeDeps(overrides: Partial<AssembleDeps> = {}): AssembleDeps {
  return {
    settings: DEFAULT_WEBVIEW_SETTINGS,
    assets: ASSETS,
    themeKind: 'light',
    resolveImage: async () => null,
    resolveLink: async () => ({ kind: 'missing' as const }),
    openLink: () => undefined,
    text: (key) => `t:${key}`,
    ...overrides
  };
}

/** web `createForeignFileRenderers` 表逐字（20 组 / 122 扩展名） */
const EXPECTED: readonly { id: string; extensions: readonly string[] }[] = [
  { id: 'foreign-email', extensions: ['eml', 'msg', 'mbox'] },
  { id: 'foreign-epub', extensions: ['epub', 'fb2', 'umd'] },
  { id: 'foreign-ofd', extensions: ['ofd'] },
  { id: 'foreign-chm', extensions: ['chm'] },
  { id: 'foreign-word', extensions: ['docx', 'doc', 'docm', 'dotx', 'dotm', 'odt', 'odp', 'rtf'] },
  { id: 'foreign-presentation', extensions: ['pptx', 'ppt', 'pot', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'] },
  {
    id: 'foreign-spreadsheet',
    extensions: [
      'xlsx', 'xlsm', 'xls', 'xltx', 'xlsb', 'xlt', 'xla', 'xlam', 'xltm', 'ods', 'fods',
      'dbf', 'tsv', 'csv'
    ]
  },
  { id: 'foreign-iwork', extensions: ['pages', 'numbers', 'key'] },
  { id: 'foreign-hangul', extensions: ['hwp', 'hwpx'] },
  { id: 'foreign-wordperfect', extensions: ['wpd', 'wp', 'wp5', 'wp6'] },
  {
    id: 'foreign-data',
    extensions: ['sqlite', 'parquet', 'avro', 'webarchive', 'ttf', 'otf', 'woff', 'woff2', 'wasm']
  },
  {
    id: 'foreign-design',
    extensions: [
      'psb', 'pdd', 'psdt', 'psd', 'ait', 'ai', 'idml', 'icml', 'idms', 'inx', 'fla', 'xfl',
      'xd', 'indd', 'indt', 'ps', 'eps', 'ase', 'aco', 'abr', 'csh', 'pat', 'grd', 'asl'
    ]
  },
  { id: 'foreign-image', extensions: ['tiff', 'tif', 'heic', 'heif'] },
  { id: 'foreign-geo', extensions: ['geojson', 'kml', 'gpx', 'shp'] },
  { id: 'foreign-typst', extensions: ['typ', 'typst'] },
  { id: 'foreign-dicom', extensions: ['dcm', 'dicom'] },
  {
    id: 'foreign-signature',
    extensions: [
      'p7m', 'p7s', 'p7c', 'p7b', 'pkcs7', 'cms', 'cmsc', 'tsd', 'tst', 'tsq', 'tsr',
      'asics', 'scs', 'asice', 'sce', 'ers', 'asc', 'sig', 'pgp', 'gpg', 'jws'
    ]
  },
  { id: 'foreign-eda', extensions: ['olb', 'dra', 'gds', 'oas', 'oasis'] },
  { id: 'foreign-drawing', extensions: ['drawio', 'dio'] },
  { id: 'foreign-midi', extensions: ['midi', 'mid'] }
];

const ALL_EXTENSIONS = EXPECTED.flatMap((group) => group.extensions);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  setLocale('en');
  document.body.replaceChildren();
});

describe('foreign · 20 组 / 122 扩展名与 web 表逐字一致', () => {
  it('id / extensions / streaming 逐字；122 扩展名无重复', () => {
    const renderers = createForeignFileRenderers({ nestedDispatch: async () => {} });
    expect(renderers).toHaveLength(20);
    for (const expected of EXPECTED) {
      const r = renderers.find((x) => x.id === expected.id);
      expect(r, expected.id).toBeDefined();
      expect(r!.extensions).toEqual([...expected.extensions]);
      expect(r!.streaming).toBe(false);
    }
    expect(ALL_EXTENSIONS).toHaveLength(122);
    expect(new Set(ALL_EXTENSIONS).size).toBe(122);
  });

  it('label 经目录 getter 派生（zh/en 随 locale 切换）', () => {
    setLocale('zh-CN');
    const renderers = createForeignFileRenderers({ nestedDispatch: async () => {} });
    const byId = new Map(renderers.map((r) => [r.id, r]));
    for (const expected of EXPECTED) {
      const key = `viewer.renderer.${expected.id}` as keyof typeof zhCN;
      expect(byId.get(expected.id)!.label).toBe(zhCN[key]);
    }
    setLocale('en');
    for (const expected of EXPECTED) {
      const key = `viewer.renderer.${expected.id}` as keyof typeof en;
      expect(byId.get(expected.id)!.label).toBe(en[key]);
    }
  });

  it('nestedName / nestedDispatchName 消毒口径与 web 一致', () => {
    expect(nestedName(' PDF ')).toBe('attachment.pdf');
    expect(nestedName('')).toBe('attachment');
    expect(nestedDispatchName('pdf', 'leaf.pdf')).toBe('leaf.pdf');
    expect(nestedDispatchName('z/evil', 'dir/sub/file.bin')).toBe('file.bin');
    expect(nestedDispatchName('z/evil', '..')).not.toContain('/');
  });

  it('FOREIGN_ASSET_PACKAGES 为 10 包清单', () => {
    expect([...FOREIGN_ASSET_PACKAGES]).toEqual([
      'assets-standard',
      'assets-chm',
      'assets-hangul',
      'assets-iwork',
      'assets-ppt',
      'assets-wordperfect',
      'assets-data',
      'assets-design',
      'assets-typst',
      'assets-drawing'
    ]);
  });
});

describe('foreign · 注册表 owner 与 selector 同源', () => {
  it('122 扩展名逐项归属对应 foreign 组（含 Office/csv/wasm/midi）', () => {
    const registry = createVscodeRegistry();
    for (const group of EXPECTED) {
      for (const ext of group.extensions) {
        expect(registry.byExtension(ext)?.id, ext).toBe(group.id);
        expect(registry.byExtension(ext.toUpperCase())?.id, ext.toUpperCase()).toBe(group.id);
      }
    }
    expect(registry.byExtension('docx')?.id).toBe('foreign-word');
    expect(registry.byExtension('xlsx')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('pptx')?.id).toBe('foreign-presentation');
    expect(registry.byExtension('csv')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('wasm')?.id).toBe('foreign-data');
    expect(registry.byExtension('midi')?.id).toBe('foreign-midi');
  });

  it('Office 三件套 core 渲染器降为候选，可经偏好改派', () => {
    const registry = createVscodeRegistry();
    expect(registry.candidatesOf('docx').map((r) => r.id)).toEqual(['foreign-word', 'docx']);
    expect(registry.candidatesOf('xlsx').map((r) => r.id)).toEqual(['foreign-spreadsheet', 'xlsx']);
    expect(registry.candidatesOf('pptx').map((r) => r.id)).toEqual(['foreign-presentation', 'pptx']);
    expect(registry.candidatesOf('csv').map((r) => r.id)).toEqual(['foreign-spreadsheet', 'code']);
    registry.setPreferenceResolver((ext) => (ext === 'docx' ? 'docx' : undefined));
    expect(registry.byExtension('docx')?.id).toBe('docx');
    expect(registry.ownerOf('docx')?.id).toBe('foreign-word');
  });

  it('collectClaimedExtensions 与注册表认领面逐项一致（含 122 foreign）', () => {
    const registry = createVscodeRegistry();
    const claimed = collectClaimedExtensions();
    for (const group of EXPECTED) {
      for (const ext of group.extensions) {
        expect(claimed.owners[ext], ext).toBe(group.id);
        expect(registry.byExtension(ext)?.id).toBe(claimed.owners[ext]);
      }
    }
  });
});

describe('foreign · 资产基座解析（Task 12 ruling：绝不回落 CDN）', () => {
  it('base override 尾斜杠归一；null/空 → 空串（不回落 CDN）', () => {
    expect(resolveForeignAssetBase(null)).toBe('');
    expect(resolveForeignAssetBase('')).toBe('');
    expect(resolveForeignAssetBase('   ')).toBe('');
    expect(resolveForeignAssetBase('https://webview/assets/foreign')).toBe(
      'https://webview/assets/foreign/'
    );
  });

  it('per-package 派生：CDN 形态替换包名；本地合并树同 base；无 base → 空串', () => {
    const base = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/';
    expect(resolveForeignAssetPackageBase('assets-standard', base)).toBe(base);
    expect(resolveForeignAssetPackageBase('assets-chm', base)).toBe(
      'https://cdn.jsdelivr.net/npm/@file-viewer/assets-chm@3.4.2/viewer/'
    );
    const merged = 'https://webview/assets/foreign/';
    for (const pkg of FOREIGN_ASSET_PACKAGES as readonly ForeignAssetPackage[]) {
      expect(resolveForeignAssetPackageBase(pkg, merged), pkg).toBe(merged);
    }
    expect(resolveForeignAssetPackageBase('assets-chm', '')).toBe('');
  });

  it('扩展名 → 所需资产包映射', () => {
    expect(foreignAssetPackageForExtension('chm')).toBe('assets-chm');
    expect(foreignAssetPackageForExtension('.DOCX')).toBe('assets-standard');
    expect(foreignAssetPackageForExtension('ppt')).toBe('assets-ppt');
    expect(foreignAssetPackageForExtension('eml')).toBeNull();
  });

  it('mount 时经 setDefaultFileViewerAssetBaseUrl 注入覆写基座；null 无 CDN 回落', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const renderer = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: 'https://webview/assets/foreign/'
    }).find((r) => r.id === 'foreign-email')!;
    const bytes = new Uint8Array([1, 2, 3]);
    const source: FileSource = {
      storeId: 'single:a.eml',
      storeLabel: 'a.eml',
      path: 'a.eml',
      name: 'a.eml',
      store: { id: 's', displayName: () => 's', listChildren: async () => [], read: async () => bytes }
    };
    const instance = await renderer.render(bytes, target, source, { ext: 'eml' } as Detection);
    expect(coreMocks.setBase).toHaveBeenCalledWith('https://webview/assets/foreign/');
    expect(target.textContent).toBe('mock-email');
    instance.destroy();

    coreMocks.setBase.mockClear();
    const rendererNull = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: null
    }).find((r) => r.id === 'foreign-email')!;
    const target2 = document.createElement('div');
    document.body.append(target2);
    const instance2 = await rendererNull.render(bytes, target2, source, { ext: 'eml' } as Detection);
    expect(target2.textContent).toBe('mock-email');
    // ruling：null 绝不回落 jsdelivr CDN（无基座时不注入任何 CDN setBase）
    const called = coreMocks.setBase.mock.calls.map((c) => c[0] as string);
    expect(called.some((v) => v.includes('jsdelivr'))).toBe(false);
    instance2.destroy();
  });

  it('在线缺失包 → 触发 ensureAssets；成功切到逐包缓存基座并回调', async () => {
    const ensureAssets = vi.fn(async () => ({
      ok: true,
      base: 'https://webview/storage/foreign-assets-cache/v1/assets-chm/'
    }));
    const onAssetsReady = vi.fn();
    const renderer = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: null,
      ensureAssets,
      onAssetsReady
    }).find((r) => r.id === 'foreign-chm')!;
    coreMocks.setBase.mockClear();
    const target = document.createElement('div');
    document.body.append(target);
    const bytes = new Uint8Array([1, 2, 3]);
    const source: FileSource = {
      storeId: 'single:a.chm',
      storeLabel: 'a.chm',
      path: 'a.chm',
      name: 'a.chm',
      store: { id: 's', displayName: () => 's', listChildren: async () => [], read: async () => bytes }
    };
    const instance = await renderer.render(bytes, target, source, { ext: 'chm' } as Detection);
    expect(ensureAssets).toHaveBeenCalledTimes(1);
    expect(ensureAssets).toHaveBeenCalledWith('assets-chm');
    expect(onAssetsReady).toHaveBeenCalledWith(
      'assets-chm',
      'https://webview/storage/foreign-assets-cache/v1/assets-chm/'
    );
    expect(coreMocks.setBase).toHaveBeenCalledWith(
      'https://webview/storage/foreign-assets-cache/v1/assets-chm/'
    );
    expect(target.textContent).toBe('mock-chm');
    instance.destroy();
  });

  it('在线 ensure 失败 → 抛错落错误卡（不静默回落 CDN）', async () => {
    const ensureAssets = vi.fn(async () => ({
      ok: false,
      reason: 'foreign-download-failed'
    }));
    const renderer = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: null,
      ensureAssets
    }).find((r) => r.id === 'foreign-chm')!;
    coreMocks.setBase.mockClear();
    const target = document.createElement('div');
    document.body.append(target);
    const bytes = new Uint8Array([1, 2, 3]);
    const source: FileSource = {
      storeId: 'single:a.chm',
      storeLabel: 'a.chm',
      path: 'a.chm',
      name: 'a.chm',
      store: { id: 's', displayName: () => 's', listChildren: async () => [], read: async () => bytes }
    };
    await expect(
      renderer.render(bytes, target, source, { ext: 'chm' } as Detection)
    ).rejects.toThrow(/assets-chm/);
    const called = coreMocks.setBase.mock.calls.map((c) => c[0] as string);
    expect(called.some((v) => v.includes('jsdelivr'))).toBe(false);
  });

  it('逐包缓存映射：按组切换基座（chm → assets-chm；email 回落 assets-standard）', async () => {
    const renderers = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: null,
      assetBases: {
        'assets-chm': 'https://webview/storage/foreign-assets-cache/v1/assets-chm/',
        'assets-standard': 'https://webview/storage/foreign-assets-cache/v1/assets-standard/'
      }
    });
    const chm = renderers.find((r) => r.id === 'foreign-chm')!;
    const email = renderers.find((r) => r.id === 'foreign-email')!;
    coreMocks.setBase.mockClear();
    const bytes = new Uint8Array([1, 2, 3]);
    const sourceOf = (name: string): FileSource => ({
      storeId: `single:${name}`,
      storeLabel: name,
      path: name,
      name,
      store: { id: 's', displayName: () => 's', listChildren: async () => [], read: async () => bytes }
    });
    const t1 = document.createElement('div');
    document.body.append(t1);
    const i1 = await chm.render(bytes, t1, sourceOf('a.chm'), { ext: 'chm' } as Detection);
    const t2 = document.createElement('div');
    document.body.append(t2);
    const i2 = await email.render(bytes, t2, sourceOf('a.eml'), { ext: 'eml' } as Detection);
    const called = coreMocks.setBase.mock.calls.map((c) => c[0] as string);
    expect(called).toContain('https://webview/storage/foreign-assets-cache/v1/assets-chm/');
    expect(called).toContain('https://webview/storage/foreign-assets-cache/v1/assets-standard/');
    i1.destroy();
    i2.destroy();
  });

  it('per-package 资产组按包名切换基座（chm → assets-chm）并恢复', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const base = 'https://cdn.example/@file-viewer/assets-standard@3.4.2/viewer/';
    const renderer = createForeignFileRenderers({
      nestedDispatch: async () => {},
      assetBase: base
    }).find((r) => r.id === 'foreign-chm')!;
    const bytes = new Uint8Array([1, 2, 3]);
    const source: FileSource = {
      storeId: 'single:a.chm',
      storeLabel: 'a.chm',
      path: 'a.chm',
      name: 'a.chm',
      store: { id: 's', displayName: () => 's', listChildren: async () => [], read: async () => bytes }
    };
    const instance = await renderer.render(bytes, target, source, { ext: 'chm' } as Detection);
    const calls = coreMocks.setBase.mock.calls.map((c) => c[0] as string);
    expect(calls).toContain('https://cdn.example/@file-viewer/assets-chm@3.4.2/viewer/');
    expect(calls[calls.length - 1]).toBe(base);
    instance.destroy();
  });
});

describe('foreign · 嵌套附件分派（dispatcher / save-attachment）', () => {
  it('无渲染器扩展名 → saveAttachment（不落 DOM 下载）', async () => {
    const saveAttachment = vi.fn(async () => undefined);
    const assembled = assembleViewer(makeDeps({ saveAttachment }));
    try {
      const target = document.createElement('div');
      document.body.append(target);
      const data = new Uint8Array([4, 5, 6]);
      await assembled.nestedDispatch(
        data,
        'mystery.zzz',
        target,
        new AbortController().signal,
        1
      );
      expect(saveAttachment).toHaveBeenCalledTimes(1);
      expect(saveAttachment).toHaveBeenCalledWith('mystery.zzz', data);
      expect(target.childElementCount).toBe(0);
    } finally {
      assembled.dispose();
    }
  });

  it('超深度限 → saveAttachment（防御性双闸）', async () => {
    const saveAttachment = vi.fn(async () => undefined);
    const assembled = assembleViewer(makeDeps({ saveAttachment }));
    try {
      const target = document.createElement('div');
      document.body.append(target);
      const data = new Uint8Array([1]);
      await assembled.nestedDispatch(
        data,
        'deep.md',
        target,
        new AbortController().signal,
        FOREIGN_NESTED_DEPTH_LIMIT + 1
      );
      expect(saveAttachment).toHaveBeenCalledWith('deep.md', data);
    } finally {
      assembled.dispose();
    }
  });

  it('有渲染器的附件 → dispatcher 渲染到 nested target（不走 save）', async () => {
    const saveAttachment = vi.fn(async () => undefined);
    const assembled = assembleViewer(makeDeps({ saveAttachment }));
    try {
      const target = document.createElement('div');
      document.body.append(target);
      const data = new TextEncoder().encode('# Nested');
      await assembled.nestedDispatch(
        data,
        'note.md',
        target,
        new AbortController().signal,
        1
      );
      expect(saveAttachment).not.toHaveBeenCalled();
      expect(target.textContent).toContain('Nested');
    } finally {
      assembled.dispose();
    }
  });
});

describe('archive · 条目点击监听与 store 释放', () => {
  function makeFakeStore(close: () => void): TreeStore {
    const content = new TextEncoder().encode('entry content');
    return {
      id: 'zip:sample.zip',
      displayName: () => 'sample.zip',
      listChildren: async () => [{ name: 'hello.txt', path: 'hello.txt', kind: 'file', size: content.length }],
      read: async (path: string) => {
        if (path !== 'hello.txt') throw new Error('archive.path-not-found');
        return content.slice() as Uint8Array<ArrayBuffer>;
      },
      close
    };
  }

  it('点击条目 → claim 事件、渲染预览到指定宿主；dispose 关闭 store 并清预览', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const close = vi.fn();
    const store = makeFakeStore(close);
    const saveAttachment = vi.fn(async () => undefined);
    const assembled = assembleViewer(makeDeps({ archiveEntryTarget: host, saveAttachment }));
    try {
      const detail: ArchiveOpenDetail = {
        store,
        path: 'hello.txt',
        name: 'hello.txt',
        size: 13
      };
      const ev = new CustomEvent<ArchiveOpenDetail>(ARCHIVE_OPEN_EVENT, {
        detail,
        cancelable: true
      });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      await vi.waitFor(() => {
        const preview = host.querySelector('.vv-archive-entry');
        if (!preview) throw new Error('archive entry preview missing');
        expect(preview.textContent).toContain('entry content');
      });
      expect(saveAttachment).not.toHaveBeenCalled();
    } finally {
      assembled.dispose();
    }
    expect(close).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.vv-archive-entry')).toBeNull();
  });

  it('dispose 后不再监听事件（未 claim）', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const assembled = assembleViewer(makeDeps({ archiveEntryTarget: host }));
    assembled.dispose();
    const ev = new CustomEvent(ARCHIVE_OPEN_EVENT, {
      detail: { store: makeFakeStore(vi.fn()), path: 'a.txt', name: 'a.txt' },
      cancelable: true
    });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('host bridge · save-attachment 请求/回执 id 配对', () => {
  it('发送 save-attachment（单调 id）并按 id 解析结果；错 id 忽略', async () => {
    const posted: WebviewToHost[] = [];
    const bridge = new HostBridge({
      api: { postMessage: (message) => posted.push(message as WebviewToHost) }
    });
    const bytes = new Uint8Array([1, 2, 3]);
    const pending = bridge.saveAttachment('att.txt', bytes);
    expect(posted).toHaveLength(1);
    const request = posted[0]!;
    expect(request.kind).toBe('save-attachment');
    if (request.kind !== 'save-attachment') throw new Error('unexpected kind');
    expect(request).toMatchObject({ name: 'att.txt', id: expect.any(Number) });
    expect(Array.from(request.bytes)).toEqual([1, 2, 3]);

    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    bridge.handleMessage({
      kind: 'save-attachment-result',
      id: request.id + 1,
      ok: true,
      path: '/wrong'
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    bridge.handleMessage({
      kind: 'save-attachment-result',
      id: request.id,
      ok: true,
      path: '/tmp/att.txt'
    });
    await expect(pending).resolves.toEqual({ ok: true, path: '/tmp/att.txt' });
  });
});

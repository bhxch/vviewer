// protocol.test.ts — host ↔ webview 消息协议契约（spec H T2）。
//
// 覆盖面（计划 T2 Step 1 明列）：消息判别 kind 穷尽、read-file/export-html 的 id
// 单调性、WebviewSettings 归一（缺省面）。
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEBVIEW_SETTINGS,
  HOST_TO_WEBVIEW_KINDS,
  MAX_BYTES,
  WEBVIEW_TO_HOST_KINDS,
  createRequestIdFactory,
  isHostToWebview,
  isWebviewToHost,
  type AssetUris,
  type HostToWebview,
  type RemoteLanguageTable,
  type WebviewToHost
} from '../src/host/protocol';

describe('协议 · kind 穷尽', () => {
  it('host → webview 的 kind 集与类型声明一致（新增 kind 须同步）', () => {
    const samples: HostToWebview[] = [
      {
        kind: 'init',
        doc: { name: 'a.md', path: '/a.md', size: 3, bytes: new Uint8Array([1, 2, 3]) },
        theme: { kind: 'light', cssVars: {} },
        settings: DEFAULT_WEBVIEW_SETTINGS,
        assets: emptyAssets(),
        toc: { collapsed: true }
      },
      { kind: 'settings', settings: DEFAULT_WEBVIEW_SETTINGS },
      {
        kind: 'theme',
        theme: { kind: 'dark', cssVars: {}, themeJson: '{"name":"T","colors":{"editor.background":"#111"}}' }
      },
      { kind: 'file-bytes', id: 1, bytes: null },
      { kind: 'file-stat', id: 1, exists: true },
      { kind: 'export-request' },
      { kind: 'export-result', id: 1, ok: true },
      { kind: 'save-attachment-result', id: 3, ok: true, path: '/tmp/a.txt' },
      {
        kind: 'grammar-ready',
        id: 4,
        lang: 'python',
        entry: { file: 'python.wasm', aliases: ['py'], base: 'https://webview/cache/python/' },
        grammarsBase: 'https://webview/cache/',
        queriesBase: 'https://webview/cache/queries/'
      },
      { kind: 'grammar-failed', id: 5, lang: 'nim', reason: 'grammar-not-found' },
      { kind: 'remote-grammars', languages: { python: { aliases: ['py'] }, rust: {} }, complete: true },
      {
        kind: 'foreign-assets-ready',
        id: 6,
        package: 'assets-data',
        base: 'https://webview/cache/assets-data/'
      },
      { kind: 'foreign-assets-failed', id: 7, package: 'assets-data', reason: 'foreign-download-failed' }
    ];
    expect(new Set(samples.map((m) => m.kind))).toEqual(new Set(HOST_TO_WEBVIEW_KINDS));
    for (const sample of samples) expect(isHostToWebview(sample)).toBe(true);
  });

  it('webview → host 的 kind 集与类型声明一致', () => {
    const samples: WebviewToHost[] = [
      { kind: 'ready' },
      { kind: 'read-file', id: 1, path: 'sub/other.md' },
      { kind: 'stat-file', id: 1, path: 'sub/other.md' },
      { kind: 'export-html', id: 2, html: '<p>x</p>', suggestedName: 'a.html' },
      { kind: 'save-attachment', id: 3, name: 'a.txt', bytes: new Uint8Array([1, 2]) },
      { kind: 'open-external', url: 'https://example.com' },
      { kind: 'navigate', path: 'sub/other.md' },
      { kind: 'toc-collapsed', collapsed: true },
      { kind: 'ensure-grammar', id: 4, lang: 'python' },
      { kind: 'ensure-foreign-assets', id: 5, package: 'assets-data' },
      { kind: 'report', level: 'warn', message: 'boom' }
    ];
    expect(new Set(samples.map((m) => m.kind))).toEqual(new Set(WEBVIEW_TO_HOST_KINDS));
    for (const sample of samples) expect(isWebviewToHost(sample)).toBe(true);
  });

  it('非消息与未知 kind 一律不判别为协议消息（不静默吞）', () => {
    expect(isHostToWebview(null)).toBe(false);
    expect(isHostToWebview('init')).toBe(false);
    expect(isHostToWebview({ kind: 'unknown' })).toBe(false);
    expect(isWebviewToHost({ kind: 'init' })).toBe(false);
    expect(isWebviewToHost({ nope: 1 })).toBe(false);
  });
});

describe('协议 · remote-grammars 消息（Task 10）', () => {
  it('isHostToWebview 接受 remote-grammars；languages/complete 形状与 RemoteLanguageTable 一致', () => {
    const table: RemoteLanguageTable = {
      languages: { python: { aliases: ['py'] }, rust: {} },
      complete: true
    };
    const message: HostToWebview = { kind: 'remote-grammars', ...table };
    expect(isHostToWebview(message)).toBe(true);
    expect(isHostToWebview({ kind: 'remote-grammars', languages: {}, complete: false })).toBe(true);
    expect(HOST_TO_WEBVIEW_KINDS).toContain('remote-grammars');
  });
});

describe('协议 · 主题载荷可选 themeJson（Task 11）', () => {
  it('theme 消息带 themeJson 仍判别为协议消息；缺省形态保持兼容', () => {
    const withThemeJson: HostToWebview = {
      kind: 'theme',
      theme: { kind: 'dark', cssVars: { '--ui-bg': '#111' }, themeJson: '{}' }
    };
    const without: HostToWebview = { kind: 'theme', theme: { kind: 'light', cssVars: {} } };
    expect(isHostToWebview(withThemeJson)).toBe(true);
    expect(isHostToWebview(without)).toBe(true);
    expect('themeJson' in without.theme).toBe(false);
  });
});

describe('协议 · 请求 id 单调性', () => {
  it('id 从 1 起严格递增（read-file / export-html 按 id 配对）', () => {
    const nextId = createRequestIdFactory();
    const ids = [nextId(), nextId(), nextId()];
    expect(ids).toEqual([1, 2, 3]);
    for (let i = 1; i < ids.length; i++) {
      expect(ids[i]!).toBeGreaterThan(ids[i - 1]!);
    }
  });

  it('两个分配器各自独立（跨会话不撞号）', () => {
    const a = createRequestIdFactory();
    const b = createRequestIdFactory();
    expect(a()).toBe(1);
    expect(b()).toBe(1);
    expect(a()).toBe(2);
  });
});

describe('协议 · 设置缺省与归一面', () => {
  it('缺省值与 spec §4.5 / 计划一致', () => {
    expect(DEFAULT_WEBVIEW_SETTINGS).toEqual({
      tocSide: 'right',
      tocDefaultCollapsed: true,
      highlightEngine: 'tree-sitter',
      diagramMode: 'local',
      allowRemoteServices: false,
      externalImages: 'blocked',
      externalImageAllowlist: []
    });
  });

  it('大文件上限 200MB（对齐 web 端 PLAIN_MAX_BYTES）', () => {
    expect(MAX_BYTES).toBe(200 * 1024 * 1024);
  });
});

describe('协议 · 资产 URI 族', () => {
  it('worker 各有专名，无悬空 workerUrl 字段（Errata ⑦）', () => {
    const keys = Object.keys(emptyAssets());
    expect(keys).toContain('highlightWorkerSourceUrl');
    expect(keys).toContain('binaryWorkerUrl');
    expect(keys).toContain('pdfWorkerModernUrl');
    expect(keys).toContain('pdfWorkerLegacyUrl');
    expect(keys).toContain('libarchiveWorkerUrl');
    expect(keys).toContain('foreignAssetsBase');
    expect(keys).not.toContain('workerUrl');
  });

  it('资产 URI 字段齐备（RF 5：三段基址 + 四 worker + 字体与 katex）', () => {
    expect(Object.keys(emptyAssets()).sort()).toEqual(
      [
        'binaryWorkerUrl',
        'fontsBase',
        'foreignAssetsBase',
        'grammars',
        'grammarsBase',
        'highlightWorkerSourceUrl',
        'katexCssUrl',
        'katexExportCssUrl',
        'libarchiveWorkerUrl',
        'pdfWorkerLegacyUrl',
        'pdfWorkerModernUrl',
        'queriesBase',
        'runtimeDir',
        'themesUrl'
      ].sort()
    );
  });
});

function emptyAssets(): AssetUris {
  return {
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
    foreignAssetsBase: null
  };
}

describe('协议 · 远程资产可选字段（Task 12）', () => {
  it('AssetUris 可携带 queriesBases 与 foreignAssetBases（可选，缺省兼容）', () => {
    const withRemote: AssetUris = {
      ...emptyAssets(),
      grammars: { python: { file: 'python.wasm', base: 'https://webview/cache/v1/python/' } },
      queriesBases: { python: 'https://webview/cache/v1/queries/' },
      foreignAssetBases: { 'assets-data': 'https://webview/cache/assets-data/' },
      offlineEngineUrls: { excalidraw: 'https://webview/assets/engines/excalidraw.mjs' }
    };
    expect(withRemote.queriesBases?.['python']).toBe('https://webview/cache/v1/queries/');
    expect(withRemote.foreignAssetBases?.['assets-data']).toBe('https://webview/cache/assets-data/');
    expect(withRemote.offlineEngineUrls?.['excalidraw']).toBe(
      'https://webview/assets/engines/excalidraw.mjs'
    );
  });
});

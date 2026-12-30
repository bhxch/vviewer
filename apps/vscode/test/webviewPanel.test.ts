// webviewPanel.test.ts — panel 选项与资产 URI 映射契约（spec H T2）。
//
// 覆盖面（计划 T2 验收锚）：**`enableScripts: true` + `localResourceRoots` 含 dist**
// （评审订正④的回归锚）+ 资产 URI 三段自洽（RF 5）+ 主题令牌缺省。
//
// 本模块 vscode 只做 type-only import（运行时零 vscode 依赖）→ 可直测。
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OFFLINE_ENGINE_IDS } from '../src/offlineEngines';
import { OFFLINE_FOREIGN_DEST_REL } from '../scripts/collect-assets.mjs';
import { makeTar, nodeRemoteFs } from './remoteFixtures';
import type { FetchLike } from '../src/host/remoteAssets';
import {
  FOREIGN_ASSETS_SUBDIR,
  attachmentBytes,
  buildAssetUris,
  buildProviderWebviewOptions,
  buildWebviewOptions,
  createNonce,
  PANEL_STATE_KEY,
  PanelHost,
  documentName,
  normalizePanelStates,
  pickRestoreEntry,
  removePanelState,
  resolveAssetRoot,
  safeAttachmentName,
  saveAttachmentFile,
  themeCssVars,
  upsertPanelState
} from '../src/host/webviewPanel';

/** 假 URI（结构面够用即可） */
interface FakeUri {
  path: string;
  fsPath: string;
  toString(): string;
}

function fakeUri(path: string): FakeUri {
  return { path, fsPath: path, toString: () => `file://${path}` };
}

/** 假 `vscode.Uri.joinPath` */
function fakeJoinPath(base: FakeUri, ...segments: string[]): FakeUri {
  const parts = [base.path.replace(/\/+$/, ''), ...segments.map((s) => s.replace(/^\/+/, ''))];
  return fakeUri(parts.join('/'));
}

/** 假 webview（asWebviewUri → 绝对 URL） */
const fakeWebview = {
  asWebviewUri(uri: FakeUri) {
    return { toString: () => `https://webview.internal${uri.path}` };
  }
} as never;

const EXTENSION_URI = fakeUri('/ext');

describe('panel 选项 · webview 必需选项（评审订正④）', () => {
  it('enableScripts 为 true（不开则 webview 内脚本不执行 → 白屏）', () => {
    const options = buildWebviewOptions(EXTENSION_URI as never);
    expect(options.enableScripts).toBe(true);
  });

  it('localResourceRoots 覆盖资产根（asWebviewUri 资源不在 roots 内即 404）', () => {
    const options = buildWebviewOptions(fakeUri('/ext/dist') as never);
    expect(options.localResourceRoots).toHaveLength(1);
    expect((options.localResourceRoots![0] as FakeUri).path).toBe('/ext/dist');
  });

  it('extraRoots（GPL 目录 / globalStorage）追加进 localResourceRoots', () => {
    const options = buildWebviewOptions(fakeUri('/ext/dist') as never, [
      fakeUri('/gpl') as never,
      fakeUri('/storage') as never
    ]);
    expect((options.localResourceRoots ?? []).map((r) => (r as FakeUri).path)).toEqual([
      '/ext/dist',
      '/gpl',
      '/storage'
    ]);
  });

  it('provider 注册选项带 enableFindWidget 与 retainContextWhenHidden', () => {
    expect(buildProviderWebviewOptions()).toEqual({
      enableFindWidget: true,
      retainContextWhenHidden: true
    });
  });
});

describe('资产根解析（评审 critical ①：安装态全 404 → 白屏）', () => {
  it('安装态（VSIX 打包根 = dist/ 本身，产物在扩展根下）→ 资产根 = 扩展根', async () => {
    const root = await resolveAssetRoot(
      EXTENSION_URI as never,
      fakeJoinPath as never,
      async () => false
    );
    expect((root as FakeUri).path).toBe('/ext');
  });

  it('开发态（产物在 <ext>/dist 下）→ 资产根 = <ext>/dist', async () => {
    const root = await resolveAssetRoot(
      EXTENSION_URI as never,
      fakeJoinPath as never,
      async (uri) => (uri as FakeUri).path === '/ext/dist/webview/main.js'
    );
    expect((root as FakeUri).path).toBe('/ext/dist');
  });
});

describe('资产 URI 映射（RF 5）', () => {
  const assets = buildAssetUris({
    webview: fakeWebview,
    assetRoot: fakeUri('/ext/dist') as never,
    joinPath: fakeJoinPath as never,
    grammars: { bash: { file: 'bash.wasm', aliases: ['sh'] } }
  });

  it('全为 asWebviewUri 绝对 URL（不得混用相对路径）', () => {
    for (const value of Object.values(assets)) {
      if (typeof value === 'string') expect(value.startsWith('https://')).toBe(true);
    }
  });

  it('三段基址带尾斜杠（joinPath / fetch(`${dir}/${name}`) 语义）', () => {
    expect(assets.grammarsBase).toBe('https://webview.internal/ext/dist/webview/assets/grammars/');
    expect(assets.queriesBase).toBe('https://webview.internal/ext/dist/webview/assets/queries/');
    expect(assets.runtimeDir).toBe('https://webview.internal/ext/dist/webview/assets/');
    expect(assets.fontsBase).toBe('https://webview.internal/ext/dist/webview/fonts/');
  });

  it('runtimeDir 与 grammarsBase/queriesBase 同族（assets/ 与其子目录）', () => {
    expect(assets.grammarsBase.startsWith(assets.runtimeDir)).toBe(true);
    expect(assets.queriesBase.startsWith(assets.runtimeDir)).toBe(true);
  });

  it('worker 各有专名，无悬空 workerUrl 字段', () => {
    expect(assets.binaryWorkerUrl).toBe('https://webview.internal/ext/dist/webview/binary-worker.js');
    expect(assets.highlightWorkerSourceUrl).toBe(
      'https://webview.internal/ext/dist/webview/highlight-worker.js'
    );
    expect(assets.pdfWorkerModernUrl).toBe(
      'https://webview.internal/ext/dist/webview/pdf/pdf.worker.min.mjs'
    );
    expect(assets.pdfWorkerLegacyUrl).toBe(
      'https://webview.internal/ext/dist/webview/pdf/pdf.worker.legacy.min.mjs'
    );
    expect(assets.libarchiveWorkerUrl).toBe(
      'https://webview.internal/ext/dist/webview/assets/libarchive/worker-bundle.js'
    );
    expect(Object.keys(assets)).not.toContain('workerUrl');
  });

  it('foreignAssetsBase 缺省映射本地 foreign 资产目录（尾斜杠）', () => {
    expect(assets.foreignAssetsBase).toBe(
      'https://webview.internal/ext/dist/webview/assets/foreign/'
    );
  });

  it('离线 foreign 落盘目录常量与 collect-assets 采集目标同源（Task 13 布局）', () => {
    expect(OFFLINE_FOREIGN_DEST_REL).toBe(`webview/${FOREIGN_ASSETS_SUBDIR.join('/')}`);
    expect(assets.foreignAssetsBase).toBe(
      `https://webview.internal/ext/dist/webview/${FOREIGN_ASSETS_SUBDIR.join('/')}/`
    );
  });

  it('foreignAssetsBase 支持显式覆盖与 null（线上未就绪态）', () => {
    const overridden = buildAssetUris({
      webview: fakeWebview,
      assetRoot: fakeUri('/ext/dist') as never,
      joinPath: fakeJoinPath as never,
      grammars: {},
      foreignAssetsBase: 'https://cache.internal/foreign/'
    });
    expect(overridden.foreignAssetsBase).toBe('https://cache.internal/foreign/');
    const unavailable = buildAssetUris({
      webview: fakeWebview,
      assetRoot: fakeUri('/ext/dist') as never,
      joinPath: fakeJoinPath as never,
      grammars: {},
      foreignAssetsBase: null
    });
    expect(unavailable.foreignAssetsBase).toBeNull();
  });

  it('offlineEngineUrls：7 个本地 CDN 引擎 URL（asWebviewUri 绝对 URL；bytefield 不在列）', () => {
    expect(Object.keys(assets.offlineEngineUrls ?? {}).sort()).toEqual([...OFFLINE_ENGINE_IDS].sort());
    for (const id of OFFLINE_ENGINE_IDS) {
      expect(assets.offlineEngineUrls?.[id]).toBe(
        `https://webview.internal/ext/dist/webview/assets/engines/${id}.mjs`
      );
    }
    expect(assets.offlineEngineUrls?.bytefield).toBeUndefined();
  });

  it('pdfjs worker 双支不同（按能力选支的消费面）', () => {
    expect(assets.pdfWorkerModernUrl).not.toBe(assets.pdfWorkerLegacyUrl);
  });

  it('打包主题表 URL 在场（动态令牌面按 kind 取两条主题）', () => {
    expect(assets.themesUrl).toBe('https://webview.internal/ext/dist/webview/assets/themes.json');
  });

  it('katex 导出样式 URL 在场（自包含产物——字体 data URI 内联）', () => {
    expect(assets.katexExportCssUrl).toBe('https://webview.internal/ext/dist/webview/katex.export.css');
  });

  it('katex 样式与字体族齐备', () => {
    expect(assets.katexCssUrl).toBe('https://webview.internal/ext/dist/webview/katex.min.css');
    expect(assets.fontsBase.endsWith('/fonts/')).toBe(true);
  });

  it('grammar 清单原样透传', () => {
    expect(assets.grammars).toEqual({ bash: { file: 'bash.wasm', aliases: ['sh'] } });
  });

  it('queriesBases / foreignAssetBases 可选透传（Task 12）', () => {
    const withRemote = buildAssetUris({
      webview: fakeWebview,
      assetRoot: fakeUri('/ext/dist') as never,
      joinPath: fakeJoinPath as never,
      grammars: { nim: { file: 'nim.wasm', base: 'https://webview/gpl/grammars/' } },
      queriesBases: { nim: 'https://webview/gpl/queries/' },
      foreignAssetBases: { 'assets-data': 'https://webview/cache/assets-data/' }
    });
    expect(withRemote.grammars['nim']?.base).toBe('https://webview/gpl/grammars/');
    expect(withRemote.queriesBases).toEqual({ nim: 'https://webview/gpl/queries/' });
    expect(withRemote.foreignAssetBases).toEqual({
      'assets-data': 'https://webview/cache/assets-data/'
    });
  });
});

describe('主题令牌缺省（裁量 4：按 activeColorTheme.kind 注入）', () => {
  it('亮暗两套 `--ui-*` 缺省值齐备且不同', () => {
    const light = themeCssVars('light');
    const dark = themeCssVars('dark');
    for (const key of ['--ui-bg', '--ui-fg', '--ui-fg-muted', '--ui-border', '--ui-accent']) {
      // 值形态约束（评审 minor：此前仅 toBeTruthy —— 令牌被改成非法 CSS 值也不报警）：
      // 必须是合法 CSS 颜色字面量（#rgb / #rrggbb / rgb() / hsl() 形态）
      const valueRe = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))$/i;
      expect(light[key], `亮色缺 ${key}`).toMatch(valueRe);
      expect(dark[key], `暗色缺 ${key}`).toMatch(valueRe);
      expect(light[key]).not.toBe(dark[key]);
    }
  });

  it('返回副本（消费方改不改都不影响源）', () => {
    const first = themeCssVars('light');
    first['--ui-bg'] = 'mutated';
    expect(themeCssVars('light')['--ui-bg']).not.toBe('mutated');
  });
});

describe('面板序列化状态纯函数（Task 11）', () => {
  it('workspaceState 键为 vviewer.panelStates', () => {
    expect(PANEL_STATE_KEY).toBe('vviewer.panelStates');
  });

  it('normalizePanelStates 剔除脏条目并去重（同 URI 后写胜出）', () => {
    const states = normalizePanelStates([
      null,
      'bad',
      { documentUri: '' },
      { documentUri: 'file:///a.md', column: 1 },
      { documentUri: 'file:///a.md', column: 2 },
      { documentUri: 'file:///b.md', column: 'x' },
      { documentUri: 'file:///c.md', column: Number.NaN }
    ]);
    expect(states).toEqual([
      { documentUri: 'file:///a.md', column: 2 },
      { documentUri: 'file:///b.md' },
      { documentUri: 'file:///c.md' }
    ]);
  });

  it('upsert/remove 保持同文档单条目（面板复用语义）', () => {
    const initial = upsertPanelState([], { documentUri: 'file:///a.md', column: 1 });
    const updated = upsertPanelState(initial, { documentUri: 'file:///a.md', column: 3 });
    expect(updated).toEqual([{ documentUri: 'file:///a.md', column: 3 }]);
    expect(removePanelState(updated, 'file:///a.md')).toEqual([]);
    expect(removePanelState(updated, 'file:///missing.md')).toEqual(updated);
  });

  it('pickRestoreEntry：state 参数优先、按列匹配、跳过已认领、无可用返回 undefined', () => {
    const stored = [
      { documentUri: 'file:///a.md', column: 1 },
      { documentUri: 'file:///b.md', column: 2 }
    ];
    expect(pickRestoreEntry({ documentUri: 'file:///x.md' }, stored, 1, new Set())).toEqual({
      documentUri: 'file:///x.md'
    });
    expect(pickRestoreEntry(undefined, stored, 2, new Set())).toEqual({
      documentUri: 'file:///b.md',
      column: 2
    });
    expect(pickRestoreEntry(undefined, stored, 9, new Set(['file:///a.md']))).toEqual({
      documentUri: 'file:///b.md',
      column: 2
    });
    expect(
      pickRestoreEntry(undefined, stored, 1, new Set(['file:///a.md', 'file:///b.md']))
    ).toBeUndefined();
  });
});

describe('辅助面', () => {
  it('nonce 为 32 位十六进制且互不相同', () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });

  it('文档名取文件名', () => {
    expect(documentName(fakeUri('/a/b/c.md') as never)).toBe('c.md');
  });
});

describe('宿主 save-attachment 通道（嵌套附件另存）', () => {
  function makeRuntime(options: {
    target?: FakeUri | undefined;
    writeError?: Error;
  } = {}) {
    const writeFile = vi.fn(async (_uri: FakeUri, _bytes: Uint8Array) => {
      if (options.writeError) throw options.writeError;
    });
    const showSaveDialog = vi.fn(async () => options.target);
    const runtime = {
      Uri: { joinPath: fakeJoinPath },
      window: { showSaveDialog },
      workspace: {
        fs: { writeFile },
        workspaceFolders: [{ uri: fakeUri('/workspace') }]
      }
    };
    return { runtime: runtime as never, writeFile, showSaveDialog };
  }

  it('成功：showSaveDialog + workspace.fs.writeFile，返回落盘路径', async () => {
    const target = fakeUri('/workspace/a.txt');
    const { runtime, writeFile, showSaveDialog } = makeRuntime({ target });
    const bytes = new Uint8Array([1, 2, 3]);
    const result = await saveAttachmentFile(runtime, fakeUri('/workspace/doc.eml') as never, 'att/a.txt', bytes);
    expect(showSaveDialog).toHaveBeenCalledTimes(1);
    const dialogOptions = (showSaveDialog.mock.calls[0] as unknown as [{ defaultUri: FakeUri }])[0];
    expect(dialogOptions.defaultUri.path).toBe('/workspace/a.txt');
    expect(writeFile).toHaveBeenCalledWith(target, bytes);
    expect(result).toEqual({ ok: true, path: target.fsPath });
  });

  it('取消：showSaveDialog 返回 undefined → ok=false error=cancelled，不写盘', async () => {
    const { runtime, writeFile } = makeRuntime({ target: undefined });
    const result = await saveAttachmentFile(runtime, fakeUri('/workspace/doc.eml') as never, 'a.bin', new Uint8Array(1));
    expect(writeFile).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: 'cancelled' });
  });

  it('错误：writeFile 抛错 → ok=false error=错误消息', async () => {
    const target = fakeUri('/workspace/a.txt');
    const { runtime } = makeRuntime({ target, writeError: new Error('disk full') });
    const result = await saveAttachmentFile(runtime, fakeUri('/workspace/doc.eml') as never, 'a.txt', new Uint8Array(1));
    expect(result).toEqual({ ok: false, error: 'disk full' });
  });

  it('附件名消毒：取 basename，拒空/点段', () => {
    expect(safeAttachmentName('dir/sub/a.txt')).toBe('a.txt');
    expect(safeAttachmentName('dir\\sub\\a.txt')).toBe('a.txt');
    expect(safeAttachmentName('')).toBe('attachment');
    expect(safeAttachmentName('   ')).toBe('attachment');
    expect(safeAttachmentName('..')).toBe('attachment');
    expect(safeAttachmentName('.')).toBe('attachment');
    expect(safeAttachmentName('x/..')).toBe('attachment');
  });

  it('附件字节归一：ArrayBuffer / 带偏移视图正确转换；非法输入返回 null', () => {
    const source = new Uint8Array([9, 1, 2, 3, 8]);
    expect(Array.from(attachmentBytes(source.slice()) as Uint8Array)).toEqual([9, 1, 2, 3, 8]);
    expect(Array.from(attachmentBytes(source.buffer) as Uint8Array)).toEqual([9, 1, 2, 3, 8]);
    const view = new Uint8Array(source.buffer, 1, 3);
    expect(Array.from(attachmentBytes(view) as Uint8Array)).toEqual([1, 2, 3]);
    const dataView = new DataView(source.buffer, 2, 2);
    expect(Array.from(attachmentBytes(dataView) as Uint8Array)).toEqual([2, 3]);
    expect(attachmentBytes(undefined)).toBeNull();
    expect(attachmentBytes(null)).toBeNull();
    expect(attachmentBytes({})).toBeNull();
    expect(attachmentBytes('abc')).toBeNull();
  });

  it('非法字节拒绝写盘（防静默写空文件）：不弹保存框不触 writeFile', async () => {
    const target = fakeUri('/workspace/a.bin');
    const { runtime, writeFile, showSaveDialog } = makeRuntime({ target });
    const result = await saveAttachmentFile(
      runtime,
      fakeUri('/workspace/doc.eml') as never,
      'a.bin',
      undefined as unknown as Uint8Array
    );
    expect(result).toEqual({ ok: false, error: 'invalid-attachment-bytes' });
    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('ArrayBuffer 与带偏移视图按正确字节落盘', async () => {
    const target = fakeUri('/workspace/a.bin');
    const { runtime, writeFile } = makeRuntime({ target });
    const source = new Uint8Array([9, 1, 2, 3, 8]);
    await saveAttachmentFile(
      runtime,
      fakeUri('/workspace/doc.eml') as never,
      'a.bin',
      source.buffer as unknown as Uint8Array
    );
    expect(Array.from(writeFile.mock.calls[0]![1])).toEqual([9, 1, 2, 3, 8]);
    const view = new Uint8Array(source.buffer, 1, 3);
    await saveAttachmentFile(runtime, fakeUri('/workspace/doc.eml') as never, 'b.bin', view);
    expect(Array.from(writeFile.mock.calls[1]![1])).toEqual([1, 2, 3]);
  });
});

describe('宿主 · foreign 本地资产目录探测（Task 10/13 布局）', () => {
  async function initAssetsFor(files: Map<string, string | Uint8Array>) {
    const { runtime, context } = makeHostFixture({ files });
    const host = new PanelHost(runtime, context);
    const fake = makeFakePanelHostPanel();
    await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
    fake.fire({ kind: 'ready' });
    await vi.waitFor(() => {
      expect(fake.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(true);
    });
    return (
      fake.posted.find((m) => (m as { kind?: string }).kind === 'init') as {
        assets: { foreignAssetsBase: string | null };
      }
    ).assets;
  }

  it('规范目录 webview/assets/foreign 存在 → asWebviewUri 基座（尾斜杠）', async () => {
    const assets = await initAssetsFor(
      new Map<string, string | Uint8Array>([
        ['/workspace/doc.py', 'print(1)'],
        ['/ext/webview/assets/foreign', ''],
        ['/ext/webview/assets/foreign/package.json', '{}']
      ])
    );
    expect(assets.foreignAssetsBase).toBe('https://webview/ext/webview/assets/foreign/');
  });

  it('旧命名 webview/assets/foreign-assets 兼容探测', async () => {
    const assets = await initAssetsFor(
      new Map<string, string | Uint8Array>([
        ['/workspace/doc.py', 'print(1)'],
        ['/ext/webview/assets/foreign-assets', ''],
        ['/ext/webview/assets/foreign-assets/package.json', '{}']
      ])
    );
    expect(assets.foreignAssetsBase).toBe('https://webview/ext/webview/assets/foreign-assets/');
  });

  it('两目录均不存在（online）→ foreignAssetsBase 显式 null', async () => {
    const assets = await initAssetsFor(
      new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']])
    );
    expect(assets.foreignAssetsBase).toBeNull();
  });
});

describe('宿主消息入口 · save-attachment 回执（PanelHost 端到端）', () => {
  it('webview 发 save-attachment → showSaveDialog + writeFile → 回 save-attachment-result', async () => {
    const target = fakeUri('/workspace/saved.txt');
    const writeFile = vi.fn(async () => undefined);
    const showSaveDialog = vi.fn(async () => target);
    const posted: unknown[] = [];
    let receiver: ((message: unknown) => void) | undefined;
    const runtime = {
      Uri: { joinPath: fakeJoinPath },
      window: { showSaveDialog },
      workspace: {
        fs: {
          stat: vi.fn(async () => {
            throw new Error('missing');
          }),
          writeFile
        },
        workspaceFolders: [{ uri: fakeUri('/workspace') }]
      },
      env: { language: 'en' }
    };
    const host = new PanelHost(runtime as never, {
      extensionUri: fakeUri('/ext'),
      workspaceState: { get: vi.fn(), update: vi.fn() }
    } as never);
    const panel = {
      webview: {
        cspSource: 'vscode-webview://unit',
        asWebviewUri: (uri: FakeUri) => ({ toString: () => `https://webview.internal${uri.path}` }),
        onDidReceiveMessage: (cb: (message: unknown) => void) => {
          receiver = cb;
        },
        postMessage: vi.fn(async (message: unknown) => {
          posted.push(message);
        }),
        options: {},
        html: ''
      },
      onDidDispose: vi.fn(),
      onDidChangeViewState: vi.fn(),
      reveal: vi.fn(),
      dispose: vi.fn()
    };
    await host.attach(
      { uri: fakeUri('/workspace/doc.eml') } as never,
      panel as never
    );
    expect(receiver).toBeTypeOf('function');
    const bytes = new Uint8Array([7, 8]);
    receiver!({ kind: 'save-attachment', id: 42, name: 'nested/out.txt', bytes });
    await vi.waitFor(() => {
      expect(posted).toContainEqual({
        kind: 'save-attachment-result',
        id: 42,
        ok: true,
        path: '/workspace/saved.txt'
      });
    });
    expect(writeFile).toHaveBeenCalledWith(target, bytes);
    expect((showSaveDialog.mock.calls[0] as unknown as [{ defaultUri: FakeUri }])[0].defaultUri.path).toBe(
      '/workspace/out.txt'
    );
  });
});

// ---------------------------------------------------------------------------
// Task 12：host 侧 GPL 本地 grammar 合并 / 在线 ensure 通道 / CSP 透传
// ---------------------------------------------------------------------------

function makeHostFixture(options: {
  files: Map<string, string | Uint8Array>;
  config?: Record<string, unknown>;
  globalStorageUri?: FakeUri;
}) {
  const bytesOf = (value: string | Uint8Array): Uint8Array =>
    typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const getConfig = (section?: string) => ({
    get<T>(key: string): T | undefined {
      if (section === 'workbench') return undefined;
      return options.config?.[key] as T | undefined;
    },
    inspect: () => undefined
  });
  const runtime = {
    Uri: {
      file: (p: string) => fakeUri(p),
      joinPath: fakeJoinPath,
      parse: (v: string) => fakeUri(v.replace(/^file:\/\//, ''))
    },
    workspace: {
      getConfiguration: getConfig,
      textDocuments: [],
      openTextDocument: async () => ({ languageId: 'python' }),
      fs: {
        stat: async (uri: FakeUri) => {
          if (!options.files.has(uri.path)) throw new Error(`missing ${uri.path}`);
          return { size: bytesOf(options.files.get(uri.path)!).byteLength };
        },
        readFile: async (uri: FakeUri) => {
          const value = options.files.get(uri.path);
          if (value === undefined) throw new Error(`missing ${uri.path}`);
          return bytesOf(value);
        },
        writeFile: vi.fn(async () => undefined)
      },
      onDidChangeConfiguration: vi.fn(() => ({ dispose: () => undefined })),
      workspaceFolders: []
    },
    window: {
      activeColorTheme: { kind: 1 },
      onDidChangeActiveColorTheme: vi.fn(() => ({ dispose: () => undefined })),
      showErrorMessage: vi.fn(async () => undefined),
      showInformationMessage: vi.fn(async () => undefined),
      showSaveDialog: vi.fn(async () => undefined)
    },
    ColorThemeKind: { Light: 1, Dark: 2 },
    commands: { executeCommand: vi.fn(async () => undefined) },
    env: { language: 'en' },
    extensions: { all: [], getExtension: () => undefined }
  };
  const context = {
    extensionUri: fakeUri('/ext'),
    workspaceState: { get: vi.fn(() => undefined), update: vi.fn(async () => undefined) },
    ...(options.globalStorageUri ? { globalStorageUri: options.globalStorageUri } : {})
  };
  return { runtime: runtime as never, context: context as never };
}

function makeFakePanelHostPanel() {
  let receiver: ((message: unknown) => void) | undefined;
  const posted: unknown[] = [];
  const panel = {
    title: '',
    active: true,
    viewColumn: 1,
    webview: {
      cspSource: 'vscode-webview://unit',
      asWebviewUri: (uri: FakeUri) => ({ toString: () => `https://webview${uri.path}` }),
      onDidReceiveMessage: (cb: (message: unknown) => void) => {
        receiver = cb;
        return { dispose: () => undefined };
      },
      postMessage: vi.fn(async (message: unknown) => {
        posted.push(message);
      }),
      options: {},
      html: ''
    },
    onDidDispose: vi.fn(() => ({ dispose: () => undefined })),
    onDidChangeViewState: vi.fn(() => ({ dispose: () => undefined })),
    reveal: vi.fn(),
    dispose: vi.fn()
  };
  return {
    panel: panel as never,
    posted,
    fire: (message: unknown) => receiver?.(message)
  };
}

describe('宿主 · GPL 本地 grammar 目录合并（Task 12）', () => {
  it('合并本地 manifest + gplGrammarDir（条目带 base，queriesBases 同目录 sibling）；CSP 随 allowRemoteServices 放行 CDN', async () => {
    const files = new Map<string, string | Uint8Array>([
      ['/workspace/doc.py', 'print(1)'],
      [
        '/ext/webview/assets/grammars/manifest.json',
        JSON.stringify({ grammars: { bash: { file: 'bash.wasm', aliases: ['sh'] } } })
      ],
      [
        '/gpl/grammars/manifest.json',
        JSON.stringify({ grammars: { nim: { file: 'nim.wasm', aliases: ['nims'] } } })
      ]
    ]);
    const { runtime, context } = makeHostFixture({
      files,
      config: {
        'code.gplGrammarDir': ' /gpl ',
        'diagrams.allowRemoteServices': true
      }
    });
    const host = new PanelHost(runtime, context);
    const fake = makeFakePanelHostPanel();
    await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
    const webview = (fake.panel as { webview: { html: string; options: { localResourceRoots?: FakeUri[] } } }).webview;
    expect(webview.html).toContain('https://cdn.jsdelivr.net');
    expect((webview.options.localResourceRoots ?? []).map((r) => r.path)).toContain('/gpl');
    fake.fire({ kind: 'ready' });
    await vi.waitFor(() => {
      expect(fake.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(true);
    });
    const init = fake.posted.find((m) => (m as { kind?: string }).kind === 'init') as {
      assets: {
        grammars: Record<string, { file: string; aliases?: string[]; base?: string }>;
        queriesBases?: Record<string, string>;
      };
    };
    expect(init.assets.grammars['bash']).toEqual({ file: 'bash.wasm', aliases: ['sh'] });
    expect(init.assets.grammars['nim']).toEqual({
      file: 'nim.wasm',
      aliases: ['nims'],
      base: 'https://webview/gpl/grammars/'
    });
    expect(init.assets.queriesBases?.['nim']).toBe('https://webview/gpl/queries/');
  });

  it('不可读 GPL 目录仅 warn 不崩（保留本地表）', async () => {
    const files = new Map<string, string | Uint8Array>([
      ['/workspace/doc.py', 'print(1)'],
      [
        '/ext/webview/assets/grammars/manifest.json',
        JSON.stringify({ grammars: { bash: { file: 'bash.wasm' } } })
      ]
    ]);
    const { runtime, context } = makeHostFixture({
      files,
      config: { 'code.gplGrammarDir': '/missing-gpl' }
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const host = new PanelHost(runtime, context);
      const fake = makeFakePanelHostPanel();
      await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
      fake.fire({ kind: 'ready' });
      await vi.waitFor(() => {
        expect(fake.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(true);
      });
      const init = fake.posted.find((m) => (m as { kind?: string }).kind === 'init') as {
        assets: { grammars: Record<string, unknown> };
      };
      expect(Object.keys(init.assets.grammars)).toEqual(['bash']);
      expect(warn.mock.calls.some((c) => String(c[0]).includes('GPL grammar directory unusable'))).toBe(
        true
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe('宿主 · 在线 ensure 通道端到端（Task 12）', () => {
  it('ensure-grammar / ensure-foreign-assets 回 asWebviewUri 缓存基座；offline 不发起请求', async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-panel-remote-'));
    try {
      const files = new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']]);
      const calls: string[] = [];
      const routes: Record<string, string | Uint8Array> = {
        'https://cdn.test/grammars/manifest.json': JSON.stringify({
          grammars: { python: { file: 'python.wasm', aliases: ['py'] } }
        }),
        'https://cdn.test/grammars/python.wasm': new Uint8Array([1, 2, 3]),
        'https://cdn.test/queries/python/highlights.scm': '(identifier) @variable',
        'https://cdn.test/queries/python/injections.scm': '',
        'https://cdn.test/queries/python/tags.scm': ''
      };
      const tar = makeTar([
        { path: 'package/viewer/wasm/data/sql-wasm.wasm', content: 'wasm' }
      ]);
      routes['https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz'] = tar;
      const fetchImpl = async (url: string) => {
        calls.push(url);
        const body = routes[url];
        const ok = body !== undefined;
        const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : (body ?? new Uint8Array());
        return {
          ok,
          status: ok ? 200 : 404,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === 'content-type'
                ? typeof body === 'string'
                  ? 'application/json'
                  : 'application/octet-stream'
                : null
          },
          json: async () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
          text: async () => new TextDecoder().decode(bytes),
          arrayBuffer: async () => bytes.slice().buffer
        };
      };
      const { runtime, context } = makeHostFixture({
        files,
        globalStorageUri: fakeUri(storage)
      });
      const config = {
        variant: 'online' as const,
        cdnBases: ['https://cdn.test/grammars/'],
        versionKey: 'v1',
        foreignBaseUrls: {
          'assets-data': 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/'
        }
      };
      const host = new PanelHost(runtime, context, {
        resolveConfig: async () => config,
        fetchImpl,
        gunzipImpl: async (data) => data,
        fs: nodeRemoteFs()
      });
      const fake = makeFakePanelHostPanel();
      await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
      fake.fire({ kind: 'ensure-grammar', id: 11, lang: 'python' });
      await vi.waitFor(() => {
        expect(fake.posted.some((m) => (m as { kind?: string }).kind === 'grammar-ready')).toBe(true);
      });
      const ready = fake.posted.find((m) => (m as { kind?: string }).kind === 'grammar-ready') as {
        id: number;
        lang: string;
        entry: { file: string; aliases?: string[]; base: string };
        grammarsBase: string;
        queriesBase: string;
      };
      expect(ready.id).toBe(11);
      expect(ready.lang).toBe('python');
      expect(ready.entry.base).toBe(`https://webview${storage}/grammars-cache/v1/python/`);
      expect(ready.grammarsBase).toBe(`https://webview${storage}/grammars-cache/v1/`);
      expect(ready.queriesBase).toBe(`https://webview${storage}/grammars-cache/v1/queries/`);

      fake.fire({ kind: 'ensure-foreign-assets', id: 12, package: 'assets-data' });
      await vi.waitFor(() => {
        expect(
          fake.posted.some((m) => (m as { kind?: string }).kind === 'foreign-assets-ready')
        ).toBe(true);
      });
      const foreignReady = fake.posted.find(
        (m) => (m as { kind?: string }).kind === 'foreign-assets-ready'
      ) as { id: number; package: string; base: string };
      expect(foreignReady.id).toBe(12);
      expect(foreignReady.package).toBe('assets-data');
      expect(foreignReady.base).toBe(
        `https://webview${storage}/foreign-assets-cache/v1/assets-data/`
      );
      expect(calls).toContain('https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz');

      // offline 变体：ensure 一律失败且零网络请求
      const offlineCalls: string[] = [];
      const offline = new PanelHost(runtime, context, {
        resolveConfig: async () => ({ ...config, variant: 'offline', cdnBases: [], foreignBaseUrls: {} }),
        fetchImpl: async (url: string) => {
          offlineCalls.push(url);
          throw new Error('should not fetch');
        },
        fs: nodeRemoteFs()
      });
      const fake2 = makeFakePanelHostPanel();
      await offline.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake2.panel);
      fake2.fire({ kind: 'ensure-grammar', id: 21, lang: 'python' });
      fake2.fire({ kind: 'ensure-foreign-assets', id: 22, package: 'assets-data' });
      await vi.waitFor(() => {
        expect(fake2.posted.some((m) => (m as { kind?: string }).kind === 'grammar-failed')).toBe(true);
        expect(
          fake2.posted.some((m) => (m as { kind?: string }).kind === 'foreign-assets-failed')
        ).toBe(true);
      });
      expect(
        fake2.posted.find((m) => (m as { kind?: string }).kind === 'grammar-failed')
      ).toMatchObject({ id: 21, lang: 'python', reason: 'remote-disabled' });
      expect(
        fake2.posted.find((m) => (m as { kind?: string }).kind === 'foreign-assets-failed')
      ).toMatchObject({ id: 22, package: 'assets-data', reason: 'remote-disabled' });
      expect(offlineCalls).toEqual([]);
    } finally {
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });

  it('ready→init 后异步推送 remote-grammars；offline 不推；表获取失败静默', async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-panel-langtable-'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let restorePush: (() => void) | undefined;
    try {
      const files = new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']]);
      const manifest = JSON.stringify({
        grammars: { python: { file: 'python.wasm', aliases: ['py'] } }
      });
      const okFetch: FetchLike = async (url) => {
        if (url === 'https://cdn.test/grammars/manifest.json') {
          const bytes = new TextEncoder().encode(manifest);
          return {
            ok: true,
            status: 200,
            headers: {
              get: (name: string) =>
                name.toLowerCase() === 'content-type' ? 'application/json' : null
            },
            json: async () => JSON.parse(manifest) as unknown,
            text: async () => manifest,
            arrayBuffer: async () => bytes.slice().buffer
          };
        }
        return {
          ok: false,
          status: 404,
          headers: { get: () => null },
          json: async () => ({}),
          text: async () => '',
          arrayBuffer: async () => new ArrayBuffer(0)
        };
      };
      const { runtime, context } = makeHostFixture({
        files,
        globalStorageUri: fakeUri(storage)
      });
      const online = new PanelHost(runtime, context, {
        resolveConfig: async () => ({
          variant: 'online' as const,
          cdnBases: ['https://cdn.test/grammars/'],
          versionKey: 'v1',
          foreignBaseUrls: {}
        }),
        fetchImpl: okFetch,
        fs: nodeRemoteFs()
      });
      const fake = makeFakePanelHostPanel();
      await online.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
      fake.fire({ kind: 'ready' });
      await vi.waitFor(() => {
        expect(fake.posted).toContainEqual({
          kind: 'remote-grammars',
          languages: { python: { aliases: ['py'] } },
          complete: true
        });
      });

      // offline：不推 remote-grammars（确定性等待 pushRemoteGrammars 结束，不靠固定 sleep）
      const offline = new PanelHost(runtime, context, {
        resolveConfig: async () => ({
          variant: 'offline' as const,
          cdnBases: [],
          versionKey: 'v1',
          foreignBaseUrls: {}
        }),
        fetchImpl: async () => {
          throw new Error('should not fetch');
        },
        fs: nodeRemoteFs()
      });
      const fakeOffline = makeFakePanelHostPanel();
      const panelPrototype = PanelHost.prototype as unknown as {
        pushRemoteGrammars(panel: unknown): Promise<void>;
      };
      const originalPush = panelPrototype.pushRemoteGrammars;
      let offlinePush: Promise<void> | null = null;
      const pushSpy = vi.spyOn(panelPrototype, 'pushRemoteGrammars').mockImplementation(
        function (this: PanelHost, panel: unknown): Promise<void> {
          const pending = originalPush.call(this, panel);
          offlinePush = pending;
          return pending;
        }
      );
      restorePush = () => pushSpy.mockRestore();
      await offline.attach({ uri: fakeUri('/workspace/doc.py') } as never, fakeOffline.panel);
      fakeOffline.fire({ kind: 'ready' });
      await vi.waitFor(() => {
        expect(fakeOffline.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(true);
      });
      await vi.waitFor(() => {
        expect(offlinePush).not.toBeNull();
      });
      await offlinePush;
      restorePush();
      restorePush = undefined;
      expect(
        fakeOffline.posted.some((m) => (m as { kind?: string }).kind === 'remote-grammars')
      ).toBe(false);

      // 语言表获取失败：静默（仅 console.warn，不抛、不推 remote-grammars）
      const failing = new PanelHost(runtime, context, {
        resolveConfig: async () => ({
          variant: 'online' as const,
          cdnBases: ['https://cdn.test/grammars/'],
          versionKey: 'v1',
          foreignBaseUrls: {}
        }),
        fetchImpl: async () => {
          throw new Error('network down');
        },
        fs: nodeRemoteFs()
      });
      const fakeFail = makeFakePanelHostPanel();
      await failing.attach({ uri: fakeUri('/workspace/doc.py') } as never, fakeFail.panel);
      fakeFail.fire({ kind: 'ready' });
      await vi.waitFor(() => {
        expect(fakeFail.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(true);
        expect(
          warn.mock.calls.some((call) => String(call[0]).includes('remote grammar table'))
        ).toBe(true);
      });
      expect(
        fakeFail.posted.some((m) => (m as { kind?: string }).kind === 'remote-grammars')
      ).toBe(false);
    } finally {
      restorePush?.();
      warn.mockRestore();
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });

  it('ensure-grammar 未命中（grammar-not-found）后补推最新 remote-grammars', async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-panel-ensure-miss-'));
    try {
      const files = new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']]);
      const manifest = JSON.stringify({
        grammars: { python: { file: 'python.wasm', aliases: ['py'] } }
      });
      const fetchImpl: FetchLike = async (url) => {
        if (url === 'https://cdn.test/grammars/manifest.json') {
          const bytes = new TextEncoder().encode(manifest);
          return {
            ok: true,
            status: 200,
            headers: {
              get: (name: string) =>
                name.toLowerCase() === 'content-type' ? 'application/json' : null
            },
            json: async () => JSON.parse(manifest) as unknown,
            text: async () => manifest,
            arrayBuffer: async () => bytes.slice().buffer
          };
        }
        return {
          ok: false,
          status: 404,
          headers: { get: () => null },
          json: async () => ({}),
          text: async () => '',
          arrayBuffer: async () => new ArrayBuffer(0)
        };
      };
      const { runtime, context } = makeHostFixture({
        files,
        globalStorageUri: fakeUri(storage)
      });
      const host = new PanelHost(runtime, context, {
        resolveConfig: async () => ({
          variant: 'online' as const,
          cdnBases: ['https://cdn.test/grammars/'],
          versionKey: 'v1',
          foreignBaseUrls: {}
        }),
        fetchImpl,
        fs: nodeRemoteFs()
      });
      const fake = makeFakePanelHostPanel();
      await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
      fake.fire({ kind: 'ensure-grammar', id: 41, lang: 'cobol' });
      await vi.waitFor(() => {
        expect(fake.posted).toContainEqual({
          kind: 'grammar-failed',
          id: 41,
          lang: 'cobol',
          reason: 'grammar-not-found'
        });
        expect(fake.posted).toContainEqual({
          kind: 'remote-grammars',
          languages: { python: { aliases: ['py'] } },
          complete: true
        });
      });
      const failedIndex = fake.posted.findIndex(
        (m) => (m as { kind?: string }).kind === 'grammar-failed'
      );
      const grammarsIndex = fake.posted.findIndex(
        (m) => (m as { kind?: string }).kind === 'remote-grammars'
      );
      expect(failedIndex).toBeGreaterThanOrEqual(0);
      expect(grammarsIndex).toBeGreaterThan(failedIndex);
    } finally {
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });
});

describe('宿主 · 激活期缓存维护与构建变体 fail-safe（Task 12 minor）', () => {
  it('startRemoteMaintenance 激活即清理旧版本目录与残留 .tmp-*', async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-panel-maint-'));
    try {
      fs.mkdirSync(`${storage}/grammars-cache/v0/old`, { recursive: true });
      fs.mkdirSync(`${storage}/foreign-assets-cache/v1/assets-data.tmp-stale`, { recursive: true });
      const { runtime, context } = makeHostFixture({
        files: new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']]),
        globalStorageUri: fakeUri(storage)
      });
      const host = new PanelHost(runtime, context, {
        resolveConfig: async () => ({
          variant: 'online' as const,
          cdnBases: [],
          versionKey: 'v1',
          foreignBaseUrls: {}
        }),
        fs: nodeRemoteFs()
      });
      host.startRemoteMaintenance();
      await vi.waitFor(() => {
        expect(fs.existsSync(`${storage}/grammars-cache/v0`)).toBe(false);
        expect(
          fs.existsSync(`${storage}/foreign-assets-cache/v1/assets-data.tmp-stale`)
        ).toBe(false);
      });
    } finally {
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });

  it('resolveRemoteConfig 读取 remote-assets.json 的 queryDirAliases；非法形态回落 {}', async () => {
    const readConfig = (host: PanelHost): Promise<{ queryDirAliases?: Record<string, string[]> }> =>
      (
        host as unknown as {
          resolveRemoteConfig(): Promise<{ queryDirAliases?: Record<string, string[]> }>;
        }
      ).resolveRemoteConfig();
    const { runtime, context } = makeHostFixture({
      files: new Map<string, string | Uint8Array>([
        [
          '/ext/remote-assets.json',
          JSON.stringify({
            variant: 'online',
            cdnBases: ['https://cdn.test/grammars/'],
            versionKey: '1.0.0',
            queryDirAliases: { Jinja2: ['nunjucks', ''] }
          })
        ]
      ])
    });
    expect((await readConfig(new PanelHost(runtime, context))).queryDirAliases).toEqual({
      jinja2: ['nunjucks']
    });

    const bad = makeHostFixture({
      files: new Map<string, string | Uint8Array>([
        [
          '/ext/remote-assets.json',
          JSON.stringify({
            variant: 'online',
            cdnBases: [],
            versionKey: 'dev',
            queryDirAliases: ['nope']
          })
        ]
      ])
    });
    expect((await readConfig(new PanelHost(bad.runtime, bad.context))).queryDirAliases).toEqual({});

    // 原型键 + 大小写异形 key 的 malformed meta 不得令 resolveRemoteConfig/remoteContext 崩溃
    const protoKeys = makeHostFixture({
      files: new Map<string, string | Uint8Array>([
        [
          '/ext/remote-assets.json',
          '{"variant":"online","cdnBases":[],"versionKey":"dev","queryDirAliases":{"__proto__":["old"],"constructor":["ctor"],"Proto":["beta","alpha"],"proto":["alpha"]}}'
        ]
      ])
    });
    const resolved = await readConfig(new PanelHost(protoKeys.runtime, protoKeys.context));
    const aliases = resolved.queryDirAliases!;
    expect(Object.keys(aliases).sort()).toEqual(['__proto__', 'constructor', 'proto']);
    expect(aliases['__proto__']).toEqual(['old']);
    expect(aliases['constructor']).toEqual(['ctor']);
    expect(aliases['proto']).toEqual(['alpha', 'beta']);
  });

  it('remote-assets.json 缺失时仍以构建期 define 为 offline（fail-safe 零网络）', async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-panel-variant-'));
    const calls: string[] = [];
    vi.stubGlobal('__VV_VSCODE_VARIANT__', 'offline');
    try {
      const { runtime, context } = makeHostFixture({
        files: new Map<string, string | Uint8Array>([['/workspace/doc.py', 'print(1)']]),
        globalStorageUri: fakeUri(storage)
      });
      const host = new PanelHost(runtime, context, {
        fetchImpl: async (url) => {
          calls.push(url);
          throw new Error('should not fetch');
        },
        fs: nodeRemoteFs()
      });
      const fake = makeFakePanelHostPanel();
      await host.attach({ uri: fakeUri('/workspace/doc.py') } as never, fake.panel);
      fake.fire({ kind: 'ensure-grammar', id: 31, lang: 'python' });
      await vi.waitFor(() => {
        expect(fake.posted.some((m) => (m as { kind?: string }).kind === 'grammar-failed')).toBe(true);
      });
      expect(
        fake.posted.find((m) => (m as { kind?: string }).kind === 'grammar-failed')
      ).toMatchObject({ id: 31, lang: 'python', reason: 'remote-disabled' });
      expect(calls).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });
});

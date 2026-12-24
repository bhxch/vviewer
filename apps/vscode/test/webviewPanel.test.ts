// webviewPanel.test.ts — panel 选项与资产 URI 映射契约（spec H T2）。
//
// 覆盖面（计划 T2 验收锚）：**`enableScripts: true` + `localResourceRoots` 含 dist**
// （评审订正④的回归锚）+ 资产 URI 三段自洽（RF 5）+ 主题令牌缺省。
//
// 本模块 vscode 只做 type-only import（运行时零 vscode 依赖）→ 可直测。
import { describe, expect, it, vi } from 'vitest';
import {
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

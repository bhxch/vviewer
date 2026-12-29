// themeSerializer.test.ts — 活动主题 JSON 注入与 WebviewPanelSerializer 契约（Task 11）。
//
// 覆盖面（task-11-brief Step 1）：
// - host 主题读取（mock extensions / activeColorTheme）→ themeJson 有/无分支
// - webview 主题 JSON 转换：合法主题产出 `--vv-ts-*`，非法 JSON/校验失败回落 kind 缺省
// - serializer：workspaceState 持久化 `{documentUri, column?}`、恢复 panel、缺失/读取
//   失败占位 HTML、dispose 清状态
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PANEL_STATE_KEY,
  PanelHost,
  readActiveThemeJson,
  type PanelStateEntry
} from '../src/host/webviewPanel';
import { VViewerEditorProvider } from '../src/host/editorProvider';
import { renderPlaceholderHtml } from '../src/host/webviewHtml';
import {
  captureCssFromThemeJson,
  reportThemeJsonFailure,
  resolveThemeCaptureCss
} from '../src/webview/themeJson';
import { setLocale, t } from '../src/i18n/core';

interface FakeUri {
  path: string;
  fsPath: string;
  toString(): string;
}

function fakeUri(path: string): FakeUri {
  return { path, fsPath: path, toString: () => `file://${path}` };
}

function fakeJoinPath(base: FakeUri, ...segments: string[]): FakeUri {
  const parts = [base.path.replace(/\/+$/, ''), ...segments.map((s) => s.replace(/^\/+/, ''))];
  return fakeUri(parts.filter((s) => s !== '').join('/') || '/');
}

function fakeParse(raw: string): FakeUri {
  const path = raw.startsWith('file://') ? raw.slice('file://'.length) : raw;
  return fakeUri(path);
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

const THEME_JSON_TEXT = JSON.stringify({
  name: 'Unit Theme',
  type: 'dark',
  colors: { 'editor.background': '#101010' },
  tokenColors: [{ scope: 'keyword', settings: { foreground: '#ff0000' } }]
});

function makeWorkspaceState(initial?: unknown) {
  let value: unknown = initial;
  return {
    get: vi.fn((key: string) => (key === PANEL_STATE_KEY ? value : undefined)),
    update: vi.fn(async (key: string, next: unknown) => {
      if (key === PANEL_STATE_KEY) value = next;
    }),
    peek: () => value as PanelStateEntry[] | undefined
  };
}

interface RuntimeOptions {
  activeTheme?: { kind: number; id?: string; label?: string };
  themeExtension?: {
    extensionUri?: FakeUri;
    extensionPath?: string;
    packageJSON?: unknown;
  } | null;
  extensionsAll?: unknown[];
  workbenchColorTheme?: unknown;
  files?: Record<string, Uint8Array>;
  missing?: string[];
  unreadable?: string[];
}

function makeRuntime(options: RuntimeOptions = {}) {
  const files = options.files ?? {};
  const missing = new Set(options.missing ?? []);
  const unreadable = new Set(options.unreadable ?? []);
  const stat = vi.fn(async (uri: FakeUri) => {
    if (missing.has(uri.path)) throw new Error(`ENOENT: ${uri.path}`);
    const bytes = files[uri.path];
    return { size: bytes ? bytes.length : 0 };
  });
  const readFile = vi.fn(async (uri: FakeUri) => {
    if (unreadable.has(uri.path)) throw new Error('EACCES: permission denied');
    return files[uri.path] ?? new Uint8Array(0);
  });
  const getExtension = vi.fn((id: string) =>
    options.themeExtension && id === options.activeTheme?.id ? options.themeExtension : undefined
  );
  const getConfiguration = vi.fn((section?: string) => ({
    get: (key: string) =>
      section === 'workbench' && key === 'colorTheme' ? options.workbenchColorTheme : undefined,
    inspect: () => undefined
  }));
  const runtime = {
    Uri: {
      joinPath: fakeJoinPath,
      parse: fakeParse,
      file: (path: string) => fakeUri(path)
    },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    env: { language: 'en' },
    window: {
      activeColorTheme: options.activeTheme ?? { kind: 2 },
      onDidChangeConfiguration: vi.fn(() => ({ dispose() {} })),
      onDidChangeActiveColorTheme: vi.fn(() => ({ dispose() {} })),
      showErrorMessage: vi.fn(async () => undefined)
    },
    extensions: { getExtension, all: options.extensionsAll ?? [] },
    workspace: {
      fs: { stat, readFile },
      textDocuments: [],
      getConfiguration,
      onDidChangeConfiguration: vi.fn(() => ({ dispose() {} })),
      workspaceFolders: [{ uri: fakeUri('/workspace') }]
    },
    commands: { executeCommand: vi.fn(async () => undefined) }
  };
  return { runtime, stat, readFile, getExtension };
}

function makePanel(options: { viewColumn?: number } = {}) {
  let disposeCb: (() => void) | undefined;
  let receiver: ((message: unknown) => void) | undefined;
  const posted: unknown[] = [];
  const webview = {
    cspSource: 'vscode-webview://unit',
    asWebviewUri: (uri: FakeUri) => ({ toString: () => `https://webview.internal${uri.path}` }),
    onDidReceiveMessage: (cb: (message: unknown) => void) => {
      receiver = cb;
      return { dispose() {} };
    },
    postMessage: vi.fn(async (message: unknown) => {
      posted.push(message);
    }),
    options: {},
    html: ''
  };
  const panel = {
    title: '',
    viewColumn: options.viewColumn,
    active: true,
    webview,
    onDidDispose: (cb: () => void) => {
      disposeCb = cb;
      return { dispose() {} };
    },
    onDidChangeViewState: vi.fn(() => ({ dispose() {} })),
    reveal: vi.fn(),
    dispose: vi.fn()
  };
  return {
    panel,
    webview,
    posted,
    triggerDispose: () => disposeCb?.(),
    receive: (message: unknown) => receiver?.(message)
  };
}

function makeContext(state: ReturnType<typeof makeWorkspaceState>) {
  return {
    extensionUri: fakeUri('/ext'),
    workspaceState: state
  };
}

beforeEach(() => {
  setLocale('en');
});

describe('host · 活动主题 JSON 读取', () => {
  it('文本主题扩展命中 → 读取原始 JSON 文本（extensionUri 解析相对 path）', async () => {
    const { runtime, readFile } = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' },
      themeExtension: {
        extensionUri: fakeUri('/extensions/unit-theme'),
        extensionPath: '/extensions/unit-theme',
        packageJSON: {
          contributes: {
            themes: [{ id: 'pub.unit-theme', label: 'Unit Theme', path: './themes/unit-dark.json' }]
          }
        }
      },
      files: { '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT) }
    });
    const raw = await readActiveThemeJson(runtime as never);
    expect(raw).toBe(THEME_JSON_TEXT);
    expect(readFile.mock.calls[0]![0]).toMatchObject({
      path: '/extensions/unit-theme/themes/unit-dark.json'
    });
  });

  it('extensionPath 回落解析（无 extensionUri）同样可读', async () => {
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' },
      themeExtension: {
        extensionPath: '/extensions/unit-theme',
        packageJSON: {
          contributes: {
            themes: [{ id: 'pub.unit-theme', path: 'themes/unit-dark.json' }]
          }
        }
      },
      files: { '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT) }
    });
    expect(await readActiveThemeJson(runtime as never)).toBe(THEME_JSON_TEXT);
  });

  it('非主题扩展（无 contributes.themes）/ 缺扩展 / 读取抛错 / 读不到 id 一律省略', async () => {
    const noThemes = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' },
      themeExtension: { extensionPath: '/extensions/unit-theme', packageJSON: { contributes: {} } }
    });
    expect(await readActiveThemeJson(noThemes.runtime as never)).toBeUndefined();

    const missingExt = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.missing', label: 'Missing' },
      themeExtension: null
    });
    expect(await readActiveThemeJson(missingExt.runtime as never)).toBeUndefined();

    const readError = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' },
      themeExtension: {
        extensionUri: fakeUri('/extensions/unit-theme'),
        packageJSON: {
          contributes: {
            themes: [{ id: 'pub.unit-theme', path: 'themes/unit-dark.json' }]
          }
        }
      },
      unreadable: ['/extensions/unit-theme/themes/unit-dark.json']
    });
    expect(await readActiveThemeJson(readError.runtime as never)).toBeUndefined();

    // activeColorTheme.id 缺失（内置缺省主题 / 旧 API 形态）→ 省略
    const noId = makeRuntime({ activeTheme: { kind: 2 } });
    expect(await readActiveThemeJson(noId.runtime as never)).toBeUndefined();
  });

  it('PanelHost 初始化消息携带 themeJson，且保留 kind + cssVars 回落；缺主题时省略字段', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' },
      themeExtension: {
        extensionUri: fakeUri('/extensions/unit-theme'),
        packageJSON: {
          contributes: {
            themes: [{ id: 'pub.unit-theme', path: 'themes/unit-dark.json' }]
          }
        }
      },
      files: {
        '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT),
        '/workspace/doc.md': encode('# hi')
      }
    });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never);
    panel.receive({ kind: 'ready' });
    await vi.waitFor(() => {
      const init = panel.posted.find(
        (m): m is { kind: 'init'; theme: { kind: string; cssVars: Record<string, string>; themeJson?: string } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'init'
      );
      expect(init).toBeDefined();
      expect(init!.theme.kind).toBe('dark');
      expect(init!.theme.cssVars['--ui-bg']).toBeTruthy();
      expect(init!.theme.themeJson).toBe(THEME_JSON_TEXT);
    });

    const missingState = makeWorkspaceState();
    const missing = makeRuntime({
      activeTheme: { kind: 1 },
      files: { '/workspace/doc.md': encode('# hi') }
    });
    const host2 = new PanelHost(missing.runtime as never, makeContext(missingState) as never);
    const panel2 = makePanel();
    await host2.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel2.panel as never);
    panel2.receive({ kind: 'ready' });
    await vi.waitFor(() => {
      const init = panel2.posted.find(
        (m): m is { kind: 'init'; theme: { kind: string; themeJson?: string; cssVars: Record<string, string> } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'init'
      );
      expect(init).toBeDefined();
      expect(init!.theme.kind).toBe('light');
      expect(init!.theme.cssVars['--ui-bg']).toBeTruthy();
      expect('themeJson' in init!.theme).toBe(false);
    });
  });

  it('主题变更事件重推 theme 消息（含新 themeJson）', async () => {
    const active = { kind: 2, id: 'pub.unit-theme', label: 'Unit Theme' };
    const { runtime } = makeRuntime({
      activeTheme: active,
      themeExtension: {
        extensionUri: fakeUri('/extensions/unit-theme'),
        packageJSON: {
          contributes: { themes: [{ id: 'pub.unit-theme', path: 'themes/unit-dark.json' }] }
        }
      },
      files: {
        '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT),
        '/workspace/doc.md': encode('# hi')
      }
    });
    runtime.window.activeColorTheme = active;
    const state = makeWorkspaceState();
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    let onThemeChange: (() => void) | undefined;
    runtime.window.onDidChangeActiveColorTheme = vi.fn((cb: () => void) => {
      onThemeChange = cb;
      return { dispose() {} };
    }) as never;
    host.watchChanges();
    const panel = makePanel();
    await host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never);
    expect(onThemeChange).toBeTypeOf('function');
    onThemeChange!();
    await vi.waitFor(() => {
      const msg = panel.posted.find(
        (m): m is { kind: 'theme'; theme: { themeJson?: string; kind: string } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'theme'
      );
      expect(msg).toBeDefined();
      expect(msg!.theme.themeJson).toBe(THEME_JSON_TEXT);
    });
  });

  it('主题切换到另一主题后重推的 themeJson 与 kind 随之变化', async () => {
    const lightJson = JSON.stringify({
      name: 'Unit Light',
      type: 'light',
      tokenColors: [{ scope: 'keyword', settings: { foreground: '#0000aa' } }]
    });
    const extensionEntry = {
      id: 'pub.unit-theme',
      extensionUri: fakeUri('/extensions/unit-theme'),
      packageJSON: {
        contributes: {
          themes: [
            { id: 'unit-dark', label: 'Unit Dark', path: 'themes/unit-dark.json' },
            { id: 'unit-light', label: 'Unit Light', path: 'themes/unit-light.json' }
          ]
        }
      }
    };
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2 },
      extensionsAll: [extensionEntry],
      files: {
        '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT),
        '/extensions/unit-theme/themes/unit-light.json': encode(lightJson),
        '/workspace/doc.md': encode('# hi')
      }
    });
    let configured = 'Unit Dark';
    runtime.workspace.getConfiguration = vi.fn((section?: string) => ({
      get: (key: string) =>
        section === 'workbench' && key === 'colorTheme' ? configured : undefined,
      inspect: () => undefined
    })) as never;
    const state = makeWorkspaceState();
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    let onThemeChange: (() => void) | undefined;
    runtime.window.onDidChangeActiveColorTheme = vi.fn((cb: () => void) => {
      onThemeChange = cb;
      return { dispose() {} };
    }) as never;
    host.watchChanges();
    const panel = makePanel();
    await host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never);
    panel.receive({ kind: 'ready' });
    await vi.waitFor(() => {
      const init = panel.posted.find(
        (m): m is { kind: 'init'; theme: { themeJson?: string; kind: string } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'init'
      );
      expect(init?.theme.themeJson).toBe(THEME_JSON_TEXT);
      expect(init?.theme.kind).toBe('dark');
    });

    configured = 'Unit Light';
    runtime.window.activeColorTheme = { kind: 1 };
    onThemeChange!();
    await vi.waitFor(() => {
      const msg = panel.posted.find(
        (m): m is { kind: 'theme'; theme: { themeJson?: string; kind: string } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'theme'
      );
      expect(msg).toBeDefined();
      expect(msg!.theme.themeJson).toBe(lightJson);
      expect(msg!.theme.kind).toBe('light');
    });
  });
});

describe('host · workbench.colorTheme 回落（评审修复）', () => {
  const extensionEntry = {
    id: 'pub.unit-theme',
    extensionUri: fakeUri('/extensions/unit-theme'),
    extensionPath: '/extensions/unit-theme',
    packageJSON: {
      contributes: {
        themes: [
          { id: 'unit-dark', label: 'Unit Dark', path: 'themes/unit-dark.json' },
          { id: 'unit-light', label: 'Unit Light', path: 'themes/unit-light.json' }
        ]
      }
    }
  };
  const themeFiles = {
    '/extensions/unit-theme/themes/unit-dark.json': encode(THEME_JSON_TEXT),
    '/extensions/unit-theme/themes/unit-light.json': encode(
      JSON.stringify({ name: 'Unit Light', type: 'light', tokenColors: [] })
    )
  };

  it('activeColorTheme.id 缺失 → workbench.colorTheme 匹配主题 id', async () => {
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2 },
      workbenchColorTheme: 'unit-dark',
      extensionsAll: [extensionEntry],
      files: themeFiles
    });
    expect(await readActiveThemeJson(runtime as never)).toBe(THEME_JSON_TEXT);
  });

  it('workbench.colorTheme 匹配主题 label', async () => {
    const { runtime } = makeRuntime({
      activeTheme: { kind: 1 },
      workbenchColorTheme: 'Unit Light',
      extensionsAll: [extensionEntry],
      files: themeFiles
    });
    expect(await readActiveThemeJson(runtime as never)).toBe(
      JSON.stringify({ name: 'Unit Light', type: 'light', tokenColors: [] })
    );
  });

  it('workbench.colorTheme 支持 <extId>/<themeId> 形态', async () => {
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2 },
      workbenchColorTheme: 'pub.unit-theme/unit-dark',
      extensionsAll: [extensionEntry],
      files: themeFiles
    });
    expect(await readActiveThemeJson(runtime as never)).toBe(THEME_JSON_TEXT);
  });

  it('activeColorTheme.id 不可用/读取失败时回落到 workbench.colorTheme 候选', async () => {
    const { runtime } = makeRuntime({
      activeTheme: { kind: 2, id: 'pub.unit-theme' },
      themeExtension: {
        extensionUri: fakeUri('/extensions/unit-theme'),
        packageJSON: {
          contributes: { themes: [{ id: 'pub.unit-theme', path: 'themes/unit-broken.json' }] }
        }
      },
      workbenchColorTheme: 'Unit Dark',
      extensionsAll: [extensionEntry],
      files: themeFiles,
      unreadable: ['/extensions/unit-theme/themes/unit-broken.json']
    });
    expect(await readActiveThemeJson(runtime as never)).toBe(THEME_JSON_TEXT);
  });

  it('workbench.colorTheme 无匹配 / 读取失败 → undefined（回落 kind 令牌）', async () => {
    const noMatch = makeRuntime({
      activeTheme: { kind: 2 },
      workbenchColorTheme: 'No Such Theme',
      extensionsAll: [extensionEntry],
      files: themeFiles
    });
    expect(await readActiveThemeJson(noMatch.runtime as never)).toBeUndefined();

    const unreadable = makeRuntime({
      activeTheme: { kind: 2 },
      workbenchColorTheme: 'Unit Dark',
      extensionsAll: [extensionEntry],
      files: themeFiles,
      unreadable: ['/extensions/unit-theme/themes/unit-dark.json']
    });
    expect(await readActiveThemeJson(unreadable.runtime as never)).toBeUndefined();
  });
});

describe('webview · 主题 JSON → --vv-ts-* 转换与回落', () => {
  it('合法主题 JSON 产出捕获色 CSS，不读打包主题表', async () => {
    const converted = captureCssFromThemeJson(THEME_JSON_TEXT);
    expect(converted.ok).toBe(true);
    if (!converted.ok) return;
    expect(converted.captureCss).toContain('--vv-ts-keyword: #ff0000;');

    const loadPackaged = vi.fn(async () => '--vv-ts-keyword: #0000ff;');
    const resolved = await resolveThemeCaptureCss(
      { kind: 'dark', themeJson: THEME_JSON_TEXT },
      loadPackaged
    );
    expect(resolved.failure).toBeUndefined();
    expect(resolved.captureCss).toContain('--vv-ts-keyword: #ff0000;');
    expect(loadPackaged).not.toHaveBeenCalled();
  });

  it('非法 JSON 回落打包主题表（按 kind）并带失败原因', async () => {
    const loadPackaged = vi.fn(async () => '--vv-ts-keyword: #0000ff;');
    const resolved = await resolveThemeCaptureCss(
      { kind: 'light', themeJson: '{not json' },
      loadPackaged
    );
    expect(loadPackaged).toHaveBeenCalledTimes(1);
    expect(resolved.captureCss).toBe('--vv-ts-keyword: #0000ff;');
    expect(resolved.failure?.reasonKey).toBe('errors.theme.json-parse');
    expect(resolved.failure?.params?.['message']).toBeTruthy();
  });

  it('结构校验失败（缺 name 等）回落打包主题表并映射 highlight 错误码', async () => {
    const loadPackaged = vi.fn(async () => '--vv-ts-keyword: #112233;');
    const resolved = await resolveThemeCaptureCss(
      { kind: 'dark', themeJson: '{}' },
      loadPackaged
    );
    expect(loadPackaged).toHaveBeenCalledTimes(1);
    expect(resolved.captureCss).toBe('--vv-ts-keyword: #112233;');
    expect(resolved.failure?.reasonKey).toBe('errors.highlight.theme-name-required');
  });

  it('themeJson 缺省 → 走既有打包主题表（零变化）', async () => {
    const loadPackaged = vi.fn(async () => '--vv-ts-keyword: #abcdef;');
    const resolved = await resolveThemeCaptureCss({ kind: 'dark' }, loadPackaged);
    expect(loadPackaged).toHaveBeenCalledTimes(1);
    expect(resolved.captureCss).toBe('--vv-ts-keyword: #abcdef;');
    expect(resolved.failure).toBeUndefined();
  });

  it('仅 colors 无 tokenColors（捕获色为空）→ 回落打包主题表并带原因', async () => {
    const colorsOnly = JSON.stringify({
      name: 'Colors Only',
      type: 'dark',
      colors: { 'editor.background': '#101010' }
    });
    const converted = captureCssFromThemeJson(colorsOnly);
    expect(converted).toEqual({ ok: false, reasonKey: 'errors.theme.no-token-colors' });
    const loadPackaged = vi.fn(async () => '--vv-ts-keyword: #abcdef;');
    const resolved = await resolveThemeCaptureCss({ kind: 'dark', themeJson: colorsOnly }, loadPackaged);
    expect(loadPackaged).toHaveBeenCalledTimes(1);
    expect(resolved.captureCss).toBe('--vv-ts-keyword: #abcdef;');
    expect(resolved.failure?.reasonKey).toBe('errors.theme.no-token-colors');
  });

  it('applyTheme 回落上报：英文诊断日志（码+参数）与本地化 report 文案分离', () => {
    setLocale('zh-CN');
    const warn = vi.fn();
    const report = vi.fn();
    const notice = vi.fn();
    reportThemeJsonFailure(
      { reasonKey: 'errors.highlight.theme-type-invalid', params: { type: 'bogus' } },
      { warn, report, text: t, notice }
    );
    expect(warn).toHaveBeenCalledTimes(1);
    const log = warn.mock.calls[0]![0] as string;
    expect(log).toBe(
      '[vviewer] active theme JSON rejected: errors.highlight.theme-type-invalid {"type":"bogus"}'
    );
    expect(/[\u4e00-\u9fff]/.test(log)).toBe(false);
    // host 报告只用英文诊断（不许本地化文案进 host console）
    expect(report).toHaveBeenCalledTimes(1);
    const [level, message] = report.mock.calls[0] as [string, string];
    expect(level).toBe('warn');
    expect(message).toBe('active theme JSON rejected: errors.highlight.theme-type-invalid {"type":"bogus"}');
    // 用户可见提示经 webview 提示条本地化下发
    expect(notice).toHaveBeenCalledTimes(1);
    const noticeText = notice.mock.calls[0]![0] as string;
    expect(noticeText).toContain('活动主题 JSON 注入失败');
    expect(noticeText).toContain('type 须为');
  });
});

describe('custom editor attach · 缺失/读取失败走占位 HTML（评审修复）', () => {
  it('attach 文档缺失 → 同款占位 HTML（不装配 main.js）', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({ missing: ['/workspace/missing.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.attach({ uri: fakeUri('/workspace/missing.md') } as never, panel.panel as never);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('/workspace/missing.md');
    expect(panel.webview.html).not.toContain('/webview/main.js');
    expect(panel.webview.options).toEqual({ enableScripts: false });
  });

  it('attach 文档存在但读取失败 → 同款占位 HTML，且不推空字节 init', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({ unreadable: ['/workspace/secret.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.attach({ uri: fakeUri('/workspace/secret.md') } as never, panel.panel as never);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('/workspace/secret.md');
    expect(panel.webview.html).not.toContain('/webview/main.js');
    // 占位路径不注册 main.js 消息处理脚本；即便手动触发 ready 也不投递空 init
    panel.receive({ kind: 'ready' });
    await Promise.resolve();
    expect(panel.posted.some((m) => (m as { kind?: string }).kind === 'init')).toBe(false);
  });

  it('VViewerEditorProvider.resolveCustomEditor → attach 读失败占位（custom editor 恢复链）', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({ unreadable: ['/workspace/locked.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const provider = new VViewerEditorProvider(host);
    const panel = makePanel({ viewColumn: 1 });
    await provider.resolveCustomEditor(
      { uri: fakeUri('/workspace/locked.md'), dispose() {} } as never,
      panel.panel as never
    );
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('/workspace/locked.md');
  });

  it('attach 成功路径仍装配 main.js 且 dispose 清理状态', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({ files: { '/workspace/doc.md': encode('# hi') } });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never);
    expect(panel.webview.html).toContain('/webview/main.js');
    expect(state.peek()).toEqual([{ documentUri: 'file:///workspace/doc.md', column: 1 }]);
    panel.triggerDispose();
    await vi.waitFor(() => {
      expect(state.peek()).toEqual([]);
    });
  });

  it('attach 持久化失败仅告警不阻断装配', async () => {
    const state = makeWorkspaceState();
    state.update.mockRejectedValueOnce(new Error('disk full'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { runtime } = makeRuntime({ files: { '/workspace/doc.md': encode('# hi') } });
      const host = new PanelHost(runtime as never, makeContext(state) as never);
      const panel = makePanel({ viewColumn: 1 });
      await expect(
        host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never)
      ).resolves.toBeUndefined();
      expect(panel.webview.html).toContain('/webview/main.js');
      expect(
        warn.mock.calls.some((c) => String(c[0]).includes('failed to persist panel state'))
      ).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  it('持久化状态不缓存：外部改写 workspaceState 后 attach 不覆盖旧值', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/a.md', column: 1 }
    ]);
    const { runtime } = makeRuntime({
      files: {
        '/workspace/a.md': encode('# a'),
        '/workspace/c.md': encode('# c')
      }
    });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    await host.attach(
      { uri: fakeUri('/workspace/a.md') } as never,
      makePanel({ viewColumn: 1 }).panel as never
    );
    // 模拟其他宿主/窗口改写持久化状态
    await state.update(PANEL_STATE_KEY, [
      { documentUri: 'file:///workspace/b.md', column: 2 }
    ]);
    await host.attach(
      { uri: fakeUri('/workspace/c.md') } as never,
      makePanel({ viewColumn: 3 }).panel as never
    );
    expect(state.peek()).toEqual([
      { documentUri: 'file:///workspace/b.md', column: 2 },
      { documentUri: 'file:///workspace/c.md', column: 3 }
    ]);
  });
});

describe('serializer · WebviewPanelSerializer 恢复与持久化', () => {
  it('attach 持久化 {documentUri, column}；面板 dispose 清理状态', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime({ files: { '/workspace/doc.md': encode('# hi') } });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 2 });
    await host.attach({ uri: fakeUri('/workspace/doc.md') } as never, panel.panel as never);
    expect(state.peek()).toEqual([{ documentUri: 'file:///workspace/doc.md', column: 2 }]);

    panel.triggerDispose();
    await vi.waitFor(() => {
      expect(state.peek()).toEqual([]);
    });
  });

  it('restorePanel 从 workspaceState 恢复 panel（文档存在 → 装配 main.js，ready 复用预读不二次读）', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/doc.md', column: 1 }
    ]);
    const { runtime, readFile } = makeRuntime({
      files: { '/workspace/doc.md': encode('# restored') }
    });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('/webview/main.js');
    expect(readFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/workspace/doc.md' }));
    // 恢复后状态仍保留（再次 attach 刷新同一条目）
    expect(state.peek()).toEqual([{ documentUri: 'file:///workspace/doc.md', column: 1 }]);

    // ready 握手投递 init：使用 restore 预读结果，不再第二次读文档（大文件避免二读）
    panel.receive({ kind: 'ready' });
    await vi.waitFor(() => {
      const init = panel.posted.find(
        (m): m is { kind: 'init'; doc: { name: string; bytes: Uint8Array } } =>
          typeof m === 'object' && m !== null && (m as { kind?: string }).kind === 'init'
      );
      expect(init).toBeDefined();
      expect(new TextDecoder().decode(init!.doc.bytes)).toBe('# restored');
    });
    expect(readFile.mock.calls.filter((c) => c[0].path === '/workspace/doc.md')).toHaveLength(1);
  });

  it('restorePanel Uri.parse 抛错 → 清理脏持久化条目并展示占位', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'not a valid uri', column: 1 }
    ]);
    const { runtime } = makeRuntime({});
    (runtime.Uri as { parse: (raw: string) => unknown }).parse = vi.fn(() => {
      throw new Error('invalid uri');
    });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('could not be determined');
    expect(state.peek()).toEqual([]);
  });

  it('restorePanel 文档不存在 → 占位 HTML（含路径与重开引导），不抛错', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/missing.md', column: 1 }
    ]);
    const { runtime } = makeRuntime({ missing: ['/workspace/missing.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await expect(host.restorePanel(panel.panel as never, undefined)).resolves.toBeUndefined();
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('/workspace/missing.md');
    expect(panel.webview.html).toContain('Reopen it from the Explorer');
    expect(panel.webview.options).toEqual({ enableScripts: false });
  });

  it('restorePanel 文档存在但读取失败 → 同样展示占位 HTML', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/secret.md', column: 1 }
    ]);
    const { runtime } = makeRuntime({ unreadable: ['/workspace/secret.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('/workspace/secret.md');
  });

  it('restorePanel 无持久化状态 → 占位 HTML（未知路径引导），不崩', async () => {
    const state = makeWorkspaceState();
    const { runtime } = makeRuntime();
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel();
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).toContain('could not be determined');
  });

  it('restorePanel 多面板按 viewColumn 匹配持久化条目', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/a.md', column: 1 },
      { documentUri: 'file:///workspace/b.md', column: 2 }
    ]);
    const { runtime } = makeRuntime({
      files: {
        '/workspace/a.md': encode('# a'),
        '/workspace/b.md': encode('# b')
      }
    });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 2 });
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('/webview/main.js');
    expect((panel.panel as { title?: string }).title).toBe('b.md');
  });

  it('占位面板 dispose 清理对应持久化状态', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/missing.md', column: 1 }
    ]);
    const { runtime } = makeRuntime({ missing: ['/workspace/missing.md'] });
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    const panel = makePanel({ viewColumn: 1 });
    await host.restorePanel(panel.panel as never, undefined);
    panel.triggerDispose();
    await vi.waitFor(() => {
      expect(state.peek()).toEqual([]);
    });
  });
});

describe('占位 HTML 模板', () => {
  it('CSP default-src none + 转义标题与消息', () => {
    const html = renderPlaceholderHtml({
      nonce: 'abc123',
      title: '<Restore>',
      message: 'path "/a&b"',
      lang: 'en'
    });
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("style-src 'nonce-abc123'");
    expect(html).toContain('&lt;Restore&gt;');
    expect(html).not.toContain('<Restore>');
    expect(html).toContain('&quot;/a&amp;b&quot;');
  });

  it('role="alert" 在内层容器而非 <main> 地标上', () => {
    const html = renderPlaceholderHtml({ nonce: 'n', title: 't', message: 'm' });
    expect(html).toContain('<main class="vv-restore-placeholder">');
    expect(html).not.toMatch(/<main[^>]*role="alert"/);
    expect(html).toContain('<div role="alert">');
  });
});

describe('配置变更 · 恢复占位面板不被重装 HTML', () => {
  it('refreshPanelsHtml 跳过占位面板（保持无脚本占位）', async () => {
    const state = makeWorkspaceState([
      { documentUri: 'file:///workspace/missing.md', column: 1 }
    ]);
    const { runtime } = makeRuntime({ missing: ['/workspace/missing.md'] });
    let configListener:
      | ((event: { affectsConfiguration(section: string): boolean }) => void)
      | undefined;
    runtime.workspace.onDidChangeConfiguration = vi.fn(
      (cb: (event: { affectsConfiguration(section: string): boolean }) => void) => {
        configListener = cb;
        return { dispose() {} };
      }
    ) as never;
    const host = new PanelHost(runtime as never, makeContext(state) as never);
    host.watchChanges();
    const panel = makePanel({ viewColumn: 1 });
    await host.restorePanel(panel.panel as never, undefined);
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.options).toEqual({ enableScripts: false });

    configListener!({
      affectsConfiguration: (section) => section === 'vviewer.diagrams.allowRemoteServices'
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(panel.webview.html).toContain('Unable to restore document panel');
    expect(panel.webview.html).not.toContain('/webview/main.js');
    expect(panel.webview.options).toEqual({ enableScripts: false });
  });
});

// rendererParity.test.ts — VSCode 渲染器补齐 A 契约（archive / Office 三件套 / diagramFile）。
//
// 覆盖面（spec 2026-12-24 §5.8 + Task 9 brief）：
// - 安装序：diagramFile（29 型）→ code → markdown → html → image → av → pdf → docx →
//   xlsx → pptx → hex → archive → jsonl → generated 兜底
// - 认领面：archive（zip/7z/tar/gz/tgz…）、Office（docx/xlsx/xlsm/xls/pptx）、
//   diagramFile 代表扩展名（mermaid/mmd/dot/gv/d2/dbml/bpmn）归其主
// - 与 collectClaimedExtensions（selector 生成脚本实跑面）逐项一致
// - assemble 注入 configureLibarchive({ workerUrl }) 与 diagramFile remoteCall；
//   无 remoteCall 时 server 档回落既有链（不挂起）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDiagramOptions } from '@bhxch/vviewer-markdown';
import { DIAGRAM_FILE_EXTS } from '@bhxch/vviewer-render-text/diagramFile';
import type { Registry } from '@bhxch/vviewer-core';
import { DEFAULT_WEBVIEW_SETTINGS, type AssetUris } from '../src/host/protocol';
import { createSingleFileSource } from '../src/webview/store';
import type { AssembleDeps } from '../src/webview/assemble';

const configureLibarchiveMock = vi.hoisted(() => vi.fn());
vi.mock('@bhxch/vviewer-render-archive/libarchiveStore', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@bhxch/vviewer-render-archive/libarchiveStore')>();
  return { ...actual, configureLibarchive: configureLibarchiveMock };
});

import { assembleViewer } from '../src/webview/assemble';
import { createMvpRegistry, createVscodeRegistry } from '../src/webview/renderers';
import { collectClaimedExtensions } from '../scripts/collect-extensions';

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
    variant: 'online',
    resolveImage: async () => null,
    resolveLink: async () => ({ kind: 'missing' as const }),
    openLink: () => undefined,
    text: (key) => `t:${key}`,
    ...overrides
  };
}

const DIAGRAM_IDS = Object.keys(DIAGRAM_FILE_EXTS).map((type) => `diagram-${type}`);
const FOREIGN_IDS = [
  'foreign-email',
  'foreign-epub',
  'foreign-ofd',
  'foreign-chm',
  'foreign-word',
  'foreign-presentation',
  'foreign-spreadsheet',
  'foreign-iwork',
  'foreign-hangul',
  'foreign-wordperfect',
  'foreign-data',
  'foreign-design',
  'foreign-image',
  'foreign-geo',
  'foreign-typst',
  'foreign-dicom',
  'foreign-signature',
  'foreign-eda',
  'foreign-drawing',
  'foreign-midi'
];

/** 渲染一个 diagramFile 测试夹具，返回实例与挂载目标 */
async function renderDiagram(
  registry: Registry,
  id: string,
  ext: string,
  text: string
): Promise<{ instance: { destroy(): void }; target: HTMLElement }> {
  const renderer = registry.byId(id);
  if (!renderer) throw new Error(`未注册渲染器：${id}`);
  const target = document.createElement('div');
  document.body.append(target);
  const bytes = new TextEncoder().encode(text);
  const source = createSingleFileSource(bytes, `diagram.${ext}`, `diagram.${ext}`);
  const instance = await renderer.render(
    bytes,
    target,
    source,
    { ext, encoding: 'utf-8' },
    undefined,
    undefined
  );
  return { instance, target };
}

beforeEach(() => {
  configureLibarchiveMock.mockClear();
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
  setDiagramOptions(null);
  vi.unstubAllGlobals();
});

describe('渲染器补齐 A · 安装序与注册面', () => {
  it('安装序：diagramFile 29 型 → foreign 20 组 → code → markdown → html → image → av → pdf → docx → xlsx → pptx → hex → archive → jsonl', () => {
    const registry = createVscodeRegistry();
    expect(DIAGRAM_IDS).toHaveLength(29);
    expect(FOREIGN_IDS).toHaveLength(20);
    expect(registry.all().map((r) => r.id)).toEqual([
      ...DIAGRAM_IDS,
      ...FOREIGN_IDS,
      'code',
      'markdown',
      'html',
      'image',
      'av',
      'pdf',
      'docx',
      'xlsx',
      'pptx',
      'hex',
      'archive',
      'jsonl'
    ]);
  });

  it('createMvpRegistry 保留为 createVscodeRegistry() 的兼容别名', () => {
    const full = createVscodeRegistry();
    const alias = createMvpRegistry();
    expect(alias.all().map((r) => r.id)).toEqual(full.all().map((r) => r.id));
    expect(alias.byExtension('zip')?.id).toBe('archive');
    expect(alias.byExtension('docx')?.id).toBe('foreign-word');
    expect(alias.byExtension('mermaid')?.id).toBe('diagram-mermaid');
  });

  it('archive 认领 zip / 7z / tar / gz / tgz / bz2 / xz / rar', () => {
    const registry = createVscodeRegistry();
    for (const ext of ['zip', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'rar']) {
      expect(registry.byExtension(ext)?.id, `扩展名 ${ext}`).toBe('archive');
    }
  });

  it('Office 三件套归 foreign 组为默认所有者，core 渲染器降为候选', () => {
    const registry = createVscodeRegistry();
    expect(registry.byExtension('docx')?.id).toBe('foreign-word');
    expect(registry.byExtension('xlsx')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('xlsm')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('xls')?.id).toBe('foreign-spreadsheet');
    expect(registry.byExtension('pptx')?.id).toBe('foreign-presentation');
    expect(registry.candidatesOf('docx').map((r) => r.id)).toEqual(['foreign-word', 'docx']);
    expect(registry.candidatesOf('xlsx').map((r) => r.id)).toEqual(['foreign-spreadsheet', 'xlsx']);
    expect(registry.candidatesOf('pptx').map((r) => r.id)).toEqual(['foreign-presentation', 'pptx']);
  });

  it('diagramFile 代表扩展名归其主（mermaid/mmd/dot/gv/d2/dbml/bpmn）', () => {
    const registry = createVscodeRegistry();
    expect(registry.byExtension('mermaid')?.id).toBe('diagram-mermaid');
    expect(registry.byExtension('mmd')?.id).toBe('diagram-mermaid');
    expect(registry.byExtension('dot')?.id).toBe('diagram-graphviz');
    expect(registry.byExtension('gv')?.id).toBe('diagram-graphviz');
    expect(registry.byId('diagram-graphviz')?.extensions).toEqual(['dot', 'gv']);
    expect(registry.byExtension('d2')?.id).toBe('diagram-d2');
    expect(registry.byExtension('dbml')?.id).toBe('diagram-dbml');
    expect(registry.byExtension('bpmn')?.id).toBe('diagram-bpmn');
  });
});

describe('渲染器补齐 A · selector 同源（collectClaimedExtensions）', () => {
  it('新增扩展名的所有者与注册表逐项一致', () => {
    const registry = createVscodeRegistry();
    const claimed = collectClaimedExtensions();
    for (const ext of ['zip', '7z', 'gz', 'docx', 'xlsx', 'pptx', 'mermaid', 'mmd', 'dot', 'd2', 'dbml', 'bpmn']) {
      expect(claimed.owners[ext], `collect 缺 ${ext}`).toBe(registry.byExtension(ext)?.id);
    }
  });

  it('collect 全集与注册表认领面逐项同源（generated 就绪时含兜底项）', () => {
    const registry = createVscodeRegistry();
    const claimed = collectClaimedExtensions();
    expect(claimed.extensions.length).toBeGreaterThan(0);
    expect([...claimed.extensions].sort()).toEqual(claimed.extensions);
    for (const ext of claimed.extensions) {
      expect(registry.byExtension(ext)?.id, `扩展名 ${ext} 的 owner`).toBe(claimed.owners[ext]);
    }
  });
});

describe('渲染器补齐 A · assemble 注入面', () => {
  it('configureLibarchive 以 asWebviewUri workerUrl 注入', () => {
    assembleViewer(makeDeps());
    expect(configureLibarchiveMock).toHaveBeenCalledTimes(1);
    expect(configureLibarchiveMock).toHaveBeenCalledWith({ workerUrl: ASSETS.libarchiveWorkerUrl });
  });

  it('diagramFile remoteCall 由 deps 注入（server 档走注入通道）', async () => {
    const remoteCall = vi.fn(async () => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }));
    const { registry } = assembleViewer(makeDeps({ diagramFileRemoteCall: remoteCall }));
    setDiagramOptions(() => ({
      krokiHost: 'https://kroki.io',
      mermaidTheme: 'default',
      modeOf: (lang) => (lang === 'plantuml' ? 'server' : 'source'),
      // server 档生效须同时宣告服务端能力（resolveEffectiveMode 同款门——无能力时
      // 回落 local/kroki）；外联闸放行才能走 server 档（allowRemote=false 时钳为 source）
      serverDiagramOf: () => true,
      allowRemote: true
    }));
    const text = '@startuml\nA -> B\n@enduml';
    const { instance, target } = await renderDiagram(registry, 'diagram-plantuml', 'puml', text);
    expect(remoteCall).toHaveBeenCalledWith('/api/compute/diagram', {
      method: 'POST',
      body: { lang: 'plantuml', source: text }
    });
    expect(target.querySelector('svg')).not.toBeNull();
    instance.destroy();
  });

  it('闸关（allowRemote=false）时 server 档不外联：直落源码回退（零 img 外联）', async () => {
    const { registry } = assembleViewer(makeDeps());
    setDiagramOptions(() => ({
      krokiHost: 'https://kroki.io',
      mermaidTheme: 'default',
      modeOf: () => 'server',
      allowRemote: false
    }));
    const { instance, target } = await renderDiagram(
      registry,
      'diagram-plantuml',
      'puml',
      '@startuml\nA -> B\n@enduml'
    );
    expect(target.querySelector('img')).toBeNull();
    expect(target.querySelector('.vv-code-body')?.textContent ?? '').toContain('@startuml');
    instance.destroy();
  });

  it('无 remoteCall（扩展无服务端）且闸开：server 档回落既有链（kroki img，不挂起）', async () => {
    const { registry } = assembleViewer(makeDeps());
    setDiagramOptions(() => ({
      krokiHost: 'https://kroki.io',
      mermaidTheme: 'default',
      modeOf: () => 'server',
      allowRemote: true
    }));
    const { instance, target } = await renderDiagram(
      registry,
      'diagram-plantuml',
      'puml',
      '@startuml\nA -> B\n@enduml'
    );
    const img = target.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src') ?? '').toContain('kroki');
    instance.destroy();
  });
});

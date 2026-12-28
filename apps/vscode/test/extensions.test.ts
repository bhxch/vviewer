// extensions.test.ts — 扩展名清单契约（spec H T1 Step 3）。
//
// 覆盖面（计划 T1 Step 3 明列）：markdown 类扩展名（md/markdown）由 markdown 认领
// （非 code）、generated 兜底扩展名在集内、集合非空且与渲染器 extensions 并集一致（RF 8）。
//
// 单一来源纪律：清单由**实跑真实注册表**得出（scripts/collect-extensions.ts），
// custom editor 的 selector 由该清单生成——认领面与 selector 同源（Review Focus 8）。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GENERATED_EXTENSIONS } from '@bhxch/vviewer-core';
import { collectClaimedExtensions } from '../scripts/collect-extensions';
import { createVscodeRegistry } from '../src/webview/renderers';
import { assembleViewer, type AssembleDeps } from '../src/webview/assemble';
import { DEFAULT_WEBVIEW_SETTINGS } from '../src/host/protocol';
import { GENERATED_EXTENSIONS_PATH, REPO_ROOT, toSelector } from '../scripts/gen-manifest.mjs';

/** 装配入参夹具（与 assemble.test.ts 同款——跨文件守卫需真实装配层注册表） */
function makeDeps(overrides: Partial<AssembleDeps> = {}): AssembleDeps {
  return {
    settings: DEFAULT_WEBVIEW_SETTINGS,
    assets: {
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
    },
    themeKind: 'light',
    variant: 'online',
    resolveImage: async () => null,
    resolveLink: async () => ({ kind: 'missing' as const }),
    openLink: () => undefined,
    text: (key) => key,
    ...overrides
  };
}

/**
 * 生成物**在位**判定（构建源头化 spec F + 评审 important ⑫）：
 * 该文件**不入库**（生成物）：占位（空集）由 `pnpm install` 的 postinstall 钩子写
 * （tools/grammar-builder/gen-placeholder.mjs——保证模块图可解析：core barrel 静态
 * re-export 本模块，缺失则整个 barrel 的导入方全红）；真实清单由 `pnpm gen:sources`
 * 就地覆写生成。清单为空 = 只有占位（未跑 gen:sources）→ 本域用例**跳过**（不使根
 * vitest 变红），修复命令见跳过原因。
 */
const GENERATED_READY = GENERATED_EXTENSIONS.length > 0;

/** 生成物文件缺失即 fail-fast 并给出修复命令（生成物不入库） */
function assertGeneratedFile(): void {
  const file = path.join(REPO_ROOT, GENERATED_EXTENSIONS_PATH);
  if (!fs.existsSync(file)) {
    throw new Error(`生成物缺失：${GENERATED_EXTENSIONS_PATH}\n修复命令：pnpm gen:sources`);
  }
}

describe('扩展名清单 · 注册表实跑', () => {
  it('生成物文件在位（占位空集即生成物未生成——本域其余用例据此跳过）', () => {
    assertGeneratedFile();
  });

  it.skipIf(!GENERATED_READY)('集合非空且升序、无重复', () => {
    assertGeneratedFile();
    const { extensions } = collectClaimedExtensions();
    expect(extensions.length).toBeGreaterThan(0);
    expect(new Set(extensions).size).toBe(extensions.length);
    expect([...extensions].sort()).toEqual(extensions);
  });

  it.skipIf(!GENERATED_READY)('markdown 类扩展名（md/markdown）由 markdown 认领（非 code）', () => {
    assertGeneratedFile();
    const { owners } = collectClaimedExtensions();
    expect(owners['md']).toBe('markdown');
    expect(owners['markdown']).toBe('markdown');
  });

  it.skipIf(!GENERATED_READY)('专有渲染器的扩展名各归其主（html/htm→html、pdf→pdf、png→image、mp4→av、jsonl→jsonl）', () => {
    assertGeneratedFile();
    const { owners } = collectClaimedExtensions();
    expect(owners['html']).toBe('html');
    expect(owners['htm']).toBe('html');
    expect(owners['pdf']).toBe('pdf');
    expect(owners['png']).toBe('image');
    expect(owners['mp4']).toBe('av');
    expect(owners['jsonl']).toBe('jsonl');
    expect(owners['ndjson']).toBe('jsonl');
  });

  it.skipIf(!GENERATED_READY)('补齐渲染器扩展名各归其主（archive/Office→foreign/diagramFile/foreign 组）', () => {
    assertGeneratedFile();
    const { owners } = collectClaimedExtensions();
    expect(owners['zip']).toBe('archive');
    expect(owners['7z']).toBe('archive');
    expect(owners['tgz']).toBe('archive');
    expect(owners['docx']).toBe('foreign-word');
    expect(owners['xlsx']).toBe('foreign-spreadsheet');
    expect(owners['pptx']).toBe('foreign-presentation');
    expect(owners['eml']).toBe('foreign-email');
    expect(owners['epub']).toBe('foreign-epub');
    expect(owners['ofd']).toBe('foreign-ofd');
    expect(owners['chm']).toBe('foreign-chm');
    expect(owners['hwp']).toBe('foreign-hangul');
    expect(owners['wasm']).toBe('foreign-data');
    expect(owners['psd']).toBe('foreign-design');
    expect(owners['typ']).toBe('foreign-typst');
    expect(owners['dcm']).toBe('foreign-dicom');
    expect(owners['sig']).toBe('foreign-signature');
    expect(owners['gds']).toBe('foreign-eda');
    expect(owners['drawio']).toBe('foreign-drawing');
    expect(owners['midi']).toBe('foreign-midi');
    expect(owners['mermaid']).toBe('diagram-mermaid');
    expect(owners['mmd']).toBe('diagram-mermaid');
    expect(owners['dot']).toBe('diagram-graphviz');
    expect(owners['d2']).toBe('diagram-d2');
    expect(owners['dbml']).toBe('diagram-dbml');
    expect(owners['bpmn']).toBe('diagram-bpmn');
  });

  it.skipIf(!GENERATED_READY)('**跨文件守卫**：selector（生成脚本输出）与运行时认领面（装配层实际注册表）同源', () => {
    // 认领面 > selector → 用户双击不接管；< selector → 接管后无渲染器。两面必须逐项
    // 相等——若只在装配层加渲染器而生成脚本未同步，本断言即红（Review Focus 8）。
    const claimed = collectClaimedExtensions().extensions;
    const { registry } = assembleViewer(makeDeps());
    const runtime = new Set<string>();
    const candidates = new Set<string>();
    for (const renderer of registry.all()) {
      for (const ext of renderer.extensions) candidates.add(ext.toLowerCase());
      for (const ext of renderer.altExtensions ?? []) candidates.add(ext.toLowerCase());
    }
    for (const ext of GENERATED_EXTENSIONS) candidates.add(ext.toLowerCase());
    for (const ext of candidates) {
      if (registry.byExtension(ext)) runtime.add(ext.toLowerCase());
    }
    expect([...runtime].sort()).toEqual([...claimed].sort());
  });

  it.skipIf(!GENERATED_READY)('generated 兜底扩展名在集内（装序铁律：generated 只补空位，不覆盖专有认领）', () => {
    assertGeneratedFile();
    const { extensions, owners } = collectClaimedExtensions();
    const set = new Set(extensions);
    const registry = createVscodeRegistry();
    const dedicated = new Set<string>();
    for (const renderer of registry.all()) {
      for (const ext of renderer.extensions) dedicated.add(ext.toLowerCase());
      for (const ext of renderer.altExtensions ?? []) {
        if (registry.byExtension(ext)?.id === renderer.id) dedicated.add(ext.toLowerCase());
      }
    }
    // generated 中未被任何专有渲染器认领的项 → 兜底归 code（全集断言，不取样）
    const fallbackOnly = GENERATED_EXTENSIONS.filter((e) => !dedicated.has(e.toLowerCase()));
    expect(fallbackOnly.length).toBeGreaterThan(0);
    for (const ext of fallbackOnly) {
      const key = ext.toLowerCase();
      expect(set.has(key), `generated 兜底扩展名 ${ext} 缺失`).toBe(true);
      expect(owners[key]).toBe('code');
    }
    // 已被专有渲染器认领的 generated 项不被兜底覆盖
    expect(owners['jsonl']).toBe('jsonl');
    expect(owners['pdf']).toBe('pdf');
    expect(owners['md']).toBe('markdown');
  });

  it.skipIf(!GENERATED_READY)('集合与渲染器 extensions 并集一致（每个渲染器的每个扩展名都在集内）', () => {
    const { extensions } = collectClaimedExtensions();
    const set = new Set(extensions);
    const registry = createVscodeRegistry();
    for (const renderer of registry.all()) {
      for (const ext of renderer.extensions) {
        expect(set.has(ext.toLowerCase()), `渲染器 ${renderer.id} 的扩展名 ${ext} 缺失`).toBe(true);
      }
      for (const ext of renderer.altExtensions ?? []) {
        if (registry.byExtension(ext)?.id === renderer.id) {
          expect(set.has(ext.toLowerCase()), `渲染器 ${renderer.id} 认领的候选扩展名 ${ext} 缺失`).toBe(true);
        }
      }
    }
  });

  it.skipIf(!GENERATED_READY)('selector glob 形态为「*.<ext>」且与清单一一对应', () => {
    const { extensions } = collectClaimedExtensions();
    const selector = toSelector(extensions);
    expect(selector).toHaveLength(extensions.length);
    expect(selector).toContain('*.md');
    expect(selector).toContain('*.markdown');
    expect(selector.every((g) => g.startsWith('*.') && g.length > 2)).toBe(true);
    // glob 元字符不得出现在扩展名里（否则 selector 语义漂移）
    expect(selector.filter((g) => /[*?[\]{}]/.test(g.slice(2)))).toEqual([]);
  });
});

describe('生成物入库纪律（构建源头化 spec F：生成内容不入库）', () => {
  it('清单文件不在 git 索引中（生成内容入库即与 helix pin 漂移，且绕过构建源头化）', () => {
    // 该文件已解除跟踪：占位由 `pnpm install` 的 postinstall 钩子写、真实清单由
    // `pnpm gen:sources` 覆写，两者都不入库。误提交生成内容 → 本断言红。
    let tracked: string;
    try {
      tracked = execFileSync('git', ['ls-files', '--', GENERATED_EXTENSIONS_PATH], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
      });
    } catch {
      return; // 非 git 环境（浅克隆/打包件）→ 无索引可比，不作断言
    }
    expect(tracked.trim()).toBe('');
  });

  it('.gitignore 排除该路径（否则生成内容会被 git add -A 误带入）', () => {
    const ignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    expect(ignore).toContain(GENERATED_EXTENSIONS_PATH);
  });
});

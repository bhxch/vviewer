// assets.test.ts — 扩展离线资产采集契约（spec H T1 Step 2）。
//
// 覆盖面（计划 T1 Step 2 明列）：
// - queries 语言过滤：按 manifest 语言集取目录、缺目录跳过
// - pdf worker 采集清单：modern/legacy 两文件均需存在且非空
// - katex 字体清单：20 个 woff2 名单与体积
// - 主题裁剪：输出只含两键
// - icon 存在性
// - 缺件时错误信息含修复命令
//
// 纯函数直测 .mjs 实现（vitest 直解析 .mjs；tsc 侧靠 scripts/collect-assets.d.mts 声明）。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_FENCE_SCAN_BYTES,
  collectGrammarCandidates,
  toGrammarTable
} from '../src/webview/assets';
import {
  FIX_COMMANDS,
  FULL_GRAMMAR_BUILD_COMMAND,
  LIBARCHIVE_DEST,
  LIBARCHIVE_FILES,
  PACKAGED_THEMES,
  REPO_ROOT,
  assertIcon,
  collectLibarchiveAssets,
  collectSvgbobWasm,
  listKatexFonts,
  missingSourceError,
  planPdfWorkers,
  readGrammarManifest,
  resolvePkgDir,
  selectOfflineQueryDirs,
  selectQueryLanguages,
  trimThemes
} from '../scripts/collect-assets.mjs';

const APP_DIR = path.join(REPO_ROOT, 'apps/vscode');

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `vv-vscode-${prefix}-`));
}

function writeFile(file: string, content = 'x'): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

describe('资产采集 · grammar manifest', () => {
  it('读出 manifest 的 grammars 键集（canonical 语言名）', () => {
    const dir = tmpDir('grammars');
    writeFile(
      path.join(dir, 'manifest.json'),
      JSON.stringify({ grammars: { bash: { file: 'bash.wasm' }, python: { file: 'python.wasm' } } })
    );
    const { languages } = readGrammarManifest(dir);
    expect(languages).toEqual(['bash', 'python']);
  });

  it('manifest 缺失即 fail-fast，错误信息含可执行修复命令', () => {
    const dir = tmpDir('grammars-missing');
    expect(() => readGrammarManifest(dir)).toThrow(/资产源缺失/);
    expect(() => readGrammarManifest(dir)).toThrow(new RegExp(escapeRe(FIX_COMMANDS.grammars)));
  });

  it('manifest 无 grammars 键即 fail-fast（含修复命令）', () => {
    const dir = tmpDir('grammars-bad');
    writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ note: 'x' }));
    expect(() => readGrammarManifest(dir)).toThrow(/修复命令/);
  });
});

describe('资产采集 · queries 语言过滤', () => {
  it('仅取 manifest 语言集命中项；缺目录跳过（不入 missing 即抛错）', () => {
    const dir = tmpDir('queries');
    fs.mkdirSync(path.join(dir, 'bash'));
    fs.mkdirSync(path.join(dir, 'python'));
    fs.mkdirSync(path.join(dir, 'extra'));
    const { selected, missing } = selectQueryLanguages(['bash', 'python', 'rust'], dir);
    expect(selected).toEqual(['bash', 'python']);
    expect(missing).toEqual(['rust']);
  });

  it('queries 目录缺失即 fail-fast（含修复命令）', () => {
    expect(() => selectQueryLanguages(['bash'], path.join(tmpDir('queries-none'), 'nope'))).toThrow(
      new RegExp(escapeRe(FIX_COMMANDS.queries))
    );
  });
});

describe('资产采集 · pdfjs worker 双分支', () => {
  it('modern/legacy 两文件均纳入清单且非空', () => {
    const dir = tmpDir('pdfjs');
    writeFile(path.join(dir, 'build/pdf.worker.min.mjs'), 'modern-worker');
    writeFile(path.join(dir, 'legacy/build/pdf.worker.min.mjs'), 'legacy-worker');
    const plan = planPdfWorkers(dir);
    expect(plan.map((w) => w.id)).toEqual(['modern', 'legacy']);
    expect(plan.map((w) => w.outRel)).toEqual(['pdf/pdf.worker.min.mjs', 'pdf/pdf.worker.legacy.min.mjs']);
    expect(plan.every((w) => w.bytes > 0)).toBe(true);
  });

  it('任一分支缺失即 fail-fast（含修复命令）', () => {
    const dir = tmpDir('pdfjs-missing');
    writeFile(path.join(dir, 'build/pdf.worker.min.mjs'), 'modern');
    expect(() => planPdfWorkers(dir)).toThrow(new RegExp(escapeRe(FIX_COMMANDS.packages)));
  });

  it('分支文件为空即 fail-fast（空文件非「无内容」）', () => {
    const dir = tmpDir('pdfjs-empty');
    writeFile(path.join(dir, 'build/pdf.worker.min.mjs'), '');
    writeFile(path.join(dir, 'legacy/build/pdf.worker.min.mjs'), 'legacy');
    expect(() => planPdfWorkers(dir)).toThrow(/为空文件/);
  });
});

describe('资产采集 · katex 字体清单', () => {
  it('只取 woff2（woff/ttf 不取——web 端同款取舍）', () => {
    const dir = tmpDir('katex');
    fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true });
    for (let i = 0; i < 20; i++) writeFile(path.join(dir, 'fonts', `KaTeX_Test-${i}.woff2`), 'f');
    writeFile(path.join(dir, 'fonts', 'KaTeX_Test.woff'), 'f');
    writeFile(path.join(dir, 'fonts', 'KaTeX_Test.ttf'), 'f');
    const fonts = listKatexFonts(dir);
    expect(fonts).toHaveLength(20);
    expect(fonts.every((f) => f.endsWith('.woff2'))).toBe(true);
  });

  it('字体目录缺失即 fail-fast（含修复命令）', () => {
    expect(() => listKatexFonts(tmpDir('katex-none'))).toThrow(
      new RegExp(escapeRe(FIX_COMMANDS.packages))
    );
  });

  it('真实仓内 katex dist：20 个 woff2 且逐个非空', () => {
    const dist = resolvePkgDir('katex', APP_DIR, 'entry');
    const fonts = listKatexFonts(dist);
    expect(fonts).toHaveLength(20);
    for (const font of fonts) {
      expect(fs.statSync(path.join(dist, 'fonts', font)).size).toBeGreaterThan(0);
    }
  });
});

describe('资产采集 · 主题裁剪', () => {
  it('输出只含 onelight 与 serika-dark 两键', () => {
    const trimmed = trimThemes({
      onelight: { keyword: '#cf222e' },
      'serika-dark': { keyword: '#c792ea' },
      'dracula': { keyword: '#ff79c6' }
    });
    expect(Object.keys(trimmed)).toEqual(['onelight', 'serika-dark']);
    expect(PACKAGED_THEMES).toEqual(['onelight', 'serika-dark']);
  });

  it('缺键即 fail-fast（含修复命令）', () => {
    expect(() => trimThemes({ onelight: {} })).toThrow(new RegExp(escapeRe(FIX_COMMANDS.themes)));
  });

  it('真实仓内 themes.json 裁剪后仍只含两键', () => {
    const themesPath = path.join(REPO_ROOT, 'packages/vviewer-highlight/assets/themes.json');
    const themes = JSON.parse(fs.readFileSync(themesPath, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(themes).length).toBeGreaterThan(100);
    const trimmed = trimThemes(themes);
    expect(Object.keys(trimmed)).toEqual(['onelight', 'serika-dark']);
  });
});

describe('资产采集 · icon', () => {
  it('存在且非空', () => {
    const dir = tmpDir('icon');
    const file = writeFile(path.join(dir, 'icon.png'), 'png-bytes');
    expect(assertIcon(file).bytes).toBeGreaterThan(0);
  });

  it('缺失即 fail-fast（含修复命令）', () => {
    expect(() => assertIcon(path.join(tmpDir('icon-none'), 'icon.png'))).toThrow(
      new RegExp(escapeRe(FIX_COMMANDS.icon))
    );
  });

  it('真实仓内 icon.png 是 ≥128×128 的 PNG（vsce 禁 SVG）', () => {
    const iconPath = path.join(APP_DIR, 'media/icon.png');
    expect(assertIcon(iconPath).bytes).toBeGreaterThan(0);
    const buf = fs.readFileSync(iconPath);
    expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    // IHDR：偏移 8 起「IHDR」+ 4 字节长 + width(4) + height(4)
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    expect(width).toBeGreaterThanOrEqual(128);
    expect(height).toBeGreaterThanOrEqual(128);
  });
});

describe('资产采集 · 真实仓内源齐备（构建前置可见性）', () => {
  // 生成物不入库（构建源头化 spec F）：干净克隆上 grammar 资产与 queries 树均不在场
  // ——本组断言「仓内源齐备」，缺源即跳过（不使根 vitest 变红；评审 important ⑫：
  // 无条件读出库生成物使干净克隆的 `pnpm vitest run` 直接红）。
  const grammarsDir = path.join(REPO_ROOT, 'apps/web/static/grammars');
  const queriesDir = path.join(REPO_ROOT, 'packages/vviewer-highlight/assets/queries');
  const sourcesReady = fs.existsSync(path.join(grammarsDir, 'manifest.json')) && fs.existsSync(queriesDir);

  it.skipIf(!sourcesReady)('grammar manifest 的语言集非空且 queries 命中大部分语言', () => {
    const { languages } = readGrammarManifest(grammarsDir);
    expect(languages.length).toBeGreaterThan(0);
    const { selected, missing } = selectQueryLanguages(languages, queriesDir);
    expect(selected.length).toBeGreaterThan(0);
    // selected 与 missing 互斥（构造面互斥）——此前断言恒真（missing 空时 every 恒真），
    // 改为判别力断言：两者无交集，且并集 == manifest 语言集（评审 minor）
    expect(selected.filter((lang) => missing.includes(lang))).toEqual([]);
    expect([...selected, ...missing].sort()).toEqual([...languages].sort());
  });
});

describe('资产采集 · 错误信息形态', () => {
  it('missingSourceError 的 message 含修复命令原文', () => {
    const err = missingSourceError('某某源', 'pnpm gen:sources');
    expect(err.message).toContain('资产源缺失');
    expect(err.message).toContain('pnpm gen:sources');
  });
});

describe('资产采集 · libarchive worker + wasm（Task 9 archive 渲染器）', () => {
  it('worker-bundle.js 与 libarchive.wasm 复制到 assets/libarchive/', () => {
    const dist = tmpDir('libarchive');
    writeFile(path.join(dist, 'worker-bundle.js'), 'worker-source');
    writeFile(path.join(dist, 'libarchive.wasm'), 'wasm-bytes');
    const out = tmpDir('libarchive-out');
    const res = collectLibarchiveAssets(dist, out);
    expect(res.files.map((f) => f.file)).toEqual([...LIBARCHIVE_FILES]);
    expect(res.dest).toBe(LIBARCHIVE_DEST);
    expect(res.bytes).toBeGreaterThan(0);
    for (const file of LIBARCHIVE_FILES) {
      const copied = path.join(out, LIBARCHIVE_DEST, file);
      expect(fs.existsSync(copied), `缺 ${file}`).toBe(true);
      expect(fs.statSync(copied).size).toBeGreaterThan(0);
    }
  });

  it('libarchive.wasm 缺失即 fail-fast（含修复命令）', () => {
    const dist = tmpDir('libarchive-missing');
    writeFile(path.join(dist, 'worker-bundle.js'), 'worker-source');
    const out = tmpDir('libarchive-missing-out');
    expect(() => collectLibarchiveAssets(dist, out)).toThrow(/资产源缺失/);
    expect(() => collectLibarchiveAssets(dist, out)).toThrow(
      new RegExp(escapeRe(FIX_COMMANDS.packages))
    );
  });

  it('任一文件为空即 fail-fast（空文件非「无内容」）', () => {
    const dist = tmpDir('libarchive-empty');
    writeFile(path.join(dist, 'worker-bundle.js'), 'worker-source');
    writeFile(path.join(dist, 'libarchive.wasm'), '');
    expect(() => collectLibarchiveAssets(dist, tmpDir('libarchive-empty-out'))).toThrow(/为空文件/);
  });

  it('真实仓内 libarchive.js dist：两文件存在且非空', () => {
    const pkgRoot = resolvePkgDir(
      'libarchive.js',
      path.join(REPO_ROOT, 'packages/vviewer-render-archive'),
      'root'
    );
    const dist = path.join(pkgRoot, 'dist');
    for (const file of LIBARCHIVE_FILES) {
      expect(fs.statSync(path.join(dist, file)).size).toBeGreaterThan(0);
    }
    expect(LIBARCHIVE_FILES).toEqual(['worker-bundle.js', 'libarchive.wasm']);
  });
});

describe('资产采集 · svgbob wasm 引擎（评审 important ⑦：wasm 从未进包 → 扩展内 svgbob 必降级）', () => {
  it('glue 与 wasm 都在 → wasm 复制进 webview 根（glue 的 import.meta.url 相对定位面）', () => {
    const gen = tmpDir('svgbob');
    const out = tmpDir('svgbob-out');
    writeFile(path.join(gen, 'svgbob_wasm.js'), 'export default async function init() {}');
    writeFile(path.join(gen, 'svgbob_wasm_bg.wasm'), 'wasm-bytes');
    const res = collectSvgbobWasm(gen, out);
    expect(res.packaged).toBe(true);
    expect(res.bytes).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(out, 'svgbob_wasm_bg.wasm'))).toBe(true);
  });

  it('glue 缺（未跑 gen:svgbob-wasm）→ 不采集不报错（构建走条件桩，按设计降级）', () => {
    const gen = tmpDir('svgbob-noglue');
    const out = tmpDir('svgbob-noglue-out');
    const res = collectSvgbobWasm(gen, out);
    expect(res.packaged).toBe(false);
    expect(fs.existsSync(path.join(out, 'svgbob_wasm_bg.wasm'))).toBe(false);
  });

  it('glue 在、wasm 缺（半产物）→ fail-fast 并指修复命令（不静默降级）', () => {
    const gen = tmpDir('svgbob-half');
    const out = tmpDir('svgbob-half-out');
    writeFile(path.join(gen, 'svgbob_wasm.js'), 'export default async function init() {}');
    expect(() => collectSvgbobWasm(gen, out)).toThrow(/svgbob wasm/);
    expect(() => collectSvgbobWasm(gen, out)).toThrow(/pnpm gen:svgbob-wasm/);
  });
});

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('webview 资产表 · Task 12 候选收集与 base 保留', () => {
  const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

  it('toGrammarTable 保留条目 base；折叠校验字段', () => {
    const table = toGrammarTable({
      grammars: {
        nim: { file: 'nim.wasm', aliases: ['nims'], base: 'https://webview/gpl/grammars/' },
        bash: { file: 'bash.wasm', abi: null, sha256: 'x' }
      }
    });
    expect(table['nim']).toEqual({
      file: 'nim.wasm',
      aliases: ['nims'],
      base: 'https://webview/gpl/grammars/'
    });
    expect(table['bash']).toEqual({ file: 'bash.wasm' });
  });

  it('超限 markdown 不扫围栏；本地别名命中的围栏语言被过滤', () => {
    const huge = `\`\`\`python\n${'x'.repeat(MAX_FENCE_SCAN_BYTES + 16)}\n\`\`\`\n`;
    expect(
      collectGrammarCandidates({ name: 'big.md', languageId: 'markdown', bytes: enc(huge) }, {})
    ).toEqual([]);
    expect(
      collectGrammarCandidates(
        { name: 'a.md', languageId: 'markdown', bytes: enc('```sh\nls\n```\n~~~yaml\na: 1\n~~~\n') },
        { bash: { file: 'bash.wasm', aliases: ['sh'] } }
      )
    ).toEqual(['yaml']);
  });
});

describe('资产采集 · 离线查询目录过滤（Task 13）', () => {
  it('排除 non-core 直接同名与 languages.json 映射（如 nunjucks→jinja2），保留 helper/非 manifest 附属目录', () => {
    // 保留项：ecma/helpers（inherits 父目录）、gemini/wren（helix use-grammars.except）、
    // llvm-mir-yaml（无 manifest wasm 的映射名）——均不命中 core 加载面，按全树减 non-core 口径保留
    const dirs = [
      '_typescript',
      'bash',
      'ecma',
      'blueprint',
      'gemini',
      'groovy',
      'helpers',
      'llvm-mir-yaml',
      'nunjucks',
      'wren'
    ];
    const languages = {
      bash: { grammar: 'bash' },
      ecma: { grammar: 'ecma' },
      blueprint: { grammar: 'blueprint' },
      groovy: { grammar: 'groovy' },
      nunjucks: { grammar: 'jinja2' },
      wren: { grammar: 'wren' },
      gemini: { grammar: 'gemini' },
      'llvm-mir-yaml': { grammar: 'llvm-mir-yaml' }
    };
    expect(
      selectOfflineQueryDirs(dirs, {
        languagesTable: languages,
        nonCoreLanguages: ['blueprint', 'groovy', 'jinja2']
      })
    ).toEqual([
      '_typescript',
      'bash',
      'ecma',
      'gemini',
      'helpers',
      'llvm-mir-yaml',
      'wren'
    ]);
  });

  it('无 languages.json 映射时按目录同名排除 non-core', () => {
    expect(
      selectOfflineQueryDirs(['bash', 'blueprint', 'groovy'], {
        languagesTable: null,
        nonCoreLanguages: ['blueprint', 'groovy']
      })
    ).toEqual(['bash']);
  });
});

describe('资产采集 · 缺件修复命令（Task 13 评审 Important）', () => {
  it('FIX_COMMANDS 全部不含 --lite；grammars/queries/runtimeWasm 为全量 --fetch + --self-build --all', () => {
    for (const [key, cmd] of Object.entries(FIX_COMMANDS)) {
      expect(cmd, `FIX_COMMANDS.${key} 不得含 --lite`).not.toContain('--lite');
    }
    for (const key of ['grammars', 'queries', 'runtimeWasm'] as const) {
      const cmd = FIX_COMMANDS[key];
      expect(cmd).toContain('node tools/grammar-builder/build.mjs --fetch');
      expect(cmd).toContain('node tools/grammar-builder/build.mjs --self-build --all');
      expect(cmd).toBe(FULL_GRAMMAR_BUILD_COMMAND);
    }
  });

  it('manifest / queries 缺件错误消息含全量修复命令且不出现 --lite', () => {
    const capture = (fn: () => unknown): string => {
      try {
        fn();
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
      throw new Error('预期抛错但未抛');
    };
    const manifestErr = capture(() =>
      readGrammarManifest(path.join(tmpDir('grammars-missing-cmd'), 'nope'))
    );
    expect(manifestErr).toMatch(/资产源缺失/);
    expect(manifestErr).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(manifestErr).not.toContain('--lite');

    const queriesErr = capture(() =>
      selectQueryLanguages(['bash'], path.join(tmpDir('queries-missing-cmd'), 'nope'))
    );
    expect(queriesErr).toMatch(/资产源缺失/);
    expect(queriesErr).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(queriesErr).not.toContain('--lite');
  });
});

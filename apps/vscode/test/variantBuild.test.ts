// variantBuild.test.ts — VSCode 构建双变体（online/offline）契约（Task 13）。
//
// 覆盖面：
// - planAssets：online 跳过 grammars/queries/foreign/engines；offline 按 grammar-policy
//   class=core 过滤 wasm + 排除 gpl/exclude 语言查询、合并 foreign 树与允许的 7 个 CDN
//   引擎（bytefield 排除）、许可 bundle 规划
// - collectAssets：两版都落 licenses/js + helix + THIRD_PARTY_NOTICES 与 remote-assets.json；
//   offline 另含 core grammar/queries/foreign/engines 资产；online 不依赖离线输入
// - 缺件 fail-fast（core wasm / queries 根 / foreign / engines / 许可）
// - 独立离线扩展 ID 与显示名（manifest 细节另见 manifest.test.ts）
// - 体积门：variant 上限 50/500 MiB、dist 上限、许可目录 ≤ 10 MiB、dist 覆盖参数
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIX_COMMANDS,
  FULL_GRAMMAR_BUILD_COMMAND,
  OFFLINE_ENGINE_IDS,
  OFFLINE_NO_WASM_CORE_GAPS,
  collectAssets,
  deriveQueryDirAliases,
  planAssets
} from '../scripts/collect-assets.mjs';
import { buildVsixManifest, readSourceManifest } from '../scripts/gen-manifest.mjs';
import {
  LICENSE_DIR_LIMIT_BYTES,
  SIZE_LIMIT_BYTES,
  VARIANT_DIST_LIMITS,
  VARIANT_SIZE_LIMITS,
  assertLicenseDirSize,
  checkSize,
  distLimitForVariant,
  resolveDistLimit,
  sizeLimitForVariant
} from '../scripts/check-size.mjs';
import {
  normalizeVariant,
  parseCdnBases,
  resolveVariant,
  vsixFileName
} from '../scripts/variant.mjs';
import { normalizeVscodeVariant } from '../src/buildVariant';
import { parseCdnBases as parseRemoteCdnBases } from '../src/host/remoteConfig';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_REPO_ROOT = path.resolve(HERE, '..', '..', '..');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeFile(file: string, content = 'x'): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function tmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vv-vscode-variant-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

function captureError(fn: () => unknown): Error {
  try {
    fn();
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
  throw new Error('预期抛错但未抛');
}

function makeFixtureRepo(prefix = 'repo'): string {
  const root = tmpDir(prefix);

  writeFile(path.join(root, 'THIRD_PARTY_NOTICES.md'), '# Third-Party Notices\n');
  writeFile(
    path.join(root, 'pnpm-lock.yaml'),
    [
      "lockfileVersion: '9.0'",
      '',
      'importers:',
      '  .:',
      '    dependencies:',
      '      fixture-pkg:',
      '        specifier: 1.0.0',
      '        version: 1.0.0',
      '',
      'packages: {}',
      '',
      'snapshots:',
      '  fixture-pkg@1.0.0: {}',
      ''
    ].join('\n')
  );
  writeFile(
    path.join(root, 'node_modules/fixture-pkg/package.json'),
    JSON.stringify({ name: 'fixture-pkg', version: '1.0.0', license: 'MIT' })
  );
  writeFile(path.join(root, 'node_modules/fixture-pkg/LICENSE'), 'MIT fixture\n');

  writeFile(path.join(root, 'apps/vscode/media/icon.png'), 'png');
  writeFile(path.join(root, 'apps/web/static/web-tree-sitter.wasm'), 'runtime-wasm');

  writeFile(
    path.join(root, 'apps/web/static/grammars/manifest.json'),
    JSON.stringify({
      note: 'fixture',
      grammars: {
        bash: { file: 'bash.wasm', aliases: [] },
        vim: { file: 'vim.wasm', aliases: ['vi'] },
        blueprint: { file: 'blueprint.wasm', aliases: [] },
        groovy: { file: 'groovy.wasm', aliases: [] },
        jinja2: { file: 'jinja2.wasm', aliases: [] }
      }
    })
  );
  for (const file of ['bash.wasm', 'vim.wasm', 'blueprint.wasm', 'groovy.wasm', 'jinja2.wasm']) {
    writeFile(path.join(root, 'apps/web/static/grammars', file), `wasm-${file}`);
  }

  writeFile(
    path.join(root, 'tools/grammar-builder/grammar-policy.json'),
    JSON.stringify({
      schemaVersion: 1,
      policies: [
        { grammar: 'bash', class: 'core', license: 'MIT' },
        { grammar: 'vim', class: 'core', license: 'Vim' },
        // 5 个文档化无 wasm 缺口（policy core 但 web manifest 永不产 wasm）：合法缺省
        { grammar: 'djot', class: 'core', license: 'MIT' },
        { grammar: 'gitcommit', class: 'core', license: 'MIT' },
        { grammar: 'ink', class: 'core', license: 'MIT' },
        { grammar: 'nim', class: 'core', license: 'MIT' },
        { grammar: 'wit', class: 'core', license: 'MIT' },
        { grammar: 'blueprint', class: 'gpl', license: 'GPL-3.0-only' },
        { grammar: 'groovy', class: 'exclude' },
        { grammar: 'jinja2', class: 'gpl', license: 'GPL-3.0-only' }
      ]
    })
  );

  for (const dir of ['bash', 'vim', 'blueprint', 'groovy', 'ecma', 'nunjucks']) {
    writeFile(
      path.join(root, 'packages/vviewer-highlight/assets/queries', dir, 'highlights.scm'),
      dir === 'bash' ? '; inherits: ecma\n' : `; ${dir}\n`
    );
  }
  writeFile(
    path.join(root, 'packages/vviewer-highlight/assets/languages.json'),
    JSON.stringify({
      bash: { grammar: 'bash' },
      vim: { grammar: 'vim' },
      blueprint: { grammar: 'blueprint' },
      groovy: { grammar: 'groovy' },
      ecma: { grammar: 'ecma' },
      nunjucks: { grammar: 'jinja2' }
    })
  );
  writeFile(
    path.join(root, 'packages/vviewer-highlight/assets/themes.json'),
    JSON.stringify({ onelight: {}, 'serika-dark': {}, dracula: {} })
  );
  writeFile(path.join(root, 'packages/vviewer-highlight/assets/MPL-2.0.txt'), 'MPL fixture\n');
  writeFile(
    path.join(root, 'packages/vviewer-highlight/assets/LICENSE-README.md'),
    'helix readme\n'
  );

  writeFile(
    path.join(root, 'server/grammar-licenses/index.json'),
    JSON.stringify({
      schemaVersion: 1,
      grammars: [
        { grammar: 'bash', class: 'core' },
        { grammar: 'vim', class: 'core' },
        { grammar: 'blueprint', class: 'gpl' },
        { grammar: 'groovy', class: 'exclude' }
      ]
    })
  );
  writeFile(path.join(root, 'server/grammar-licenses/bash/LICENSE'), 'bash license\n');
  writeFile(path.join(root, 'server/grammar-licenses/vim/LICENSE'), 'vim license\n');
  writeFile(path.join(root, 'server/grammar-licenses/blueprint/LICENSE'), 'gpl license\n');

  const offlineOut = path.join(root, 'tools/offline-assets/out');
  writeFile(path.join(offlineOut, 'foreign-assets/standard/viewer.js'), 'foreign-js');
  writeFile(path.join(offlineOut, 'foreign-assets/data/table.bin'), 'foreign-bin');
  writeFile(path.join(offlineOut, 'licenses/foreign/assets-standard/LICENSE'), 'foreign license\n');
  for (const id of OFFLINE_ENGINE_IDS) {
    writeFile(path.join(offlineOut, 'engines', `${id}.mjs`), `export const id = '${id}';\n`);
    writeFile(path.join(offlineOut, 'licenses/engines', id, 'LICENSE'), `${id} license\n`);
  }
  // decoy：bytefield-svg（EPL-2.0）不得进入离线包/许可目录
  writeFile(path.join(offlineOut, 'engines/bytefield-svg.mjs'), 'export default 1;\n');
  writeFile(path.join(offlineOut, 'licenses/engines/bytefield/LICENSE'), 'EPL-2.0\n');

  writeFile(
    path.join(root, 'packages/vviewer-render-doc/node_modules/pdfjs-dist/package.json'),
    JSON.stringify({ name: 'pdfjs-dist', version: '1.0.0' })
  );
  writeFile(
    path.join(root, 'packages/vviewer-render-doc/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
    'modern'
  );
  writeFile(
    path.join(
      root,
      'packages/vviewer-render-doc/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'
    ),
    'legacy'
  );
  writeFile(
    path.join(root, 'packages/vviewer-render-archive/node_modules/libarchive.js/package.json'),
    JSON.stringify({ name: 'libarchive.js', version: '1.0.0' })
  );
  writeFile(
    path.join(
      root,
      'packages/vviewer-render-archive/node_modules/libarchive.js/dist/worker-bundle.js'
    ),
    'worker'
  );
  writeFile(
    path.join(
      root,
      'packages/vviewer-render-archive/node_modules/libarchive.js/dist/libarchive.wasm'
    ),
    'libarchive-wasm'
  );
  writeFile(
    path.join(root, 'node_modules/katex/package.json'),
    JSON.stringify({ name: 'katex', version: '1.0.0', main: 'dist/katex.js' })
  );
  writeFile(path.join(root, 'node_modules/katex/dist/katex.js'), 'export default {};');
  writeFile(path.join(root, 'node_modules/katex/dist/katex.min.css'), '.katex{}');
  writeFile(path.join(root, 'node_modules/katex/dist/fonts/KaTeX_Test.woff2'), 'font');

  return root;
}

describe('构建变体 · 解析与命令名', () => {
  it('normalizeVariant / resolveVariant：offline 显式命中，其余 online；argv 优先 env', () => {
    expect(normalizeVariant('offline')).toBe('offline');
    expect(normalizeVariant('  OFFLINE ')).toBe('offline');
    expect(normalizeVariant('online')).toBe('online');
    expect(normalizeVariant(undefined)).toBe('online');
    expect(normalizeVariant('banana')).toBe('online');
    expect(resolveVariant({ env: {}, argv: [] })).toBe('online');
    expect(resolveVariant({ env: { VV_VSCODE_VARIANT: 'offline' }, argv: [] })).toBe('offline');
    expect(
      resolveVariant({ env: { VV_VSCODE_VARIANT: 'offline' }, argv: ['--variant', 'online'] })
    ).toBe('online');
    expect(
      resolveVariant({ env: { VV_VSCODE_VARIANT: 'online' }, argv: ['--variant=offline'] })
    ).toBe('offline');
  });

  it('vsixFileName 按 variant 区分', () => {
    expect(vsixFileName('online')).toBe('vviewer-vscode.vsix');
    expect(vsixFileName('offline')).toBe('vviewer-vscode-offline.vsix');
  });

  it('parseCdnBases 支持 | / 逗号 / 空白分隔，规范尾斜杠并去重', () => {
    expect(
      parseCdnBases('https://a/x/grammars,https://b/y|https://a/x/grammars/  https://c/z/ ')
    ).toEqual(['https://a/x/grammars/', 'https://b/y/', 'https://c/z/']);
    expect(parseCdnBases(undefined)).toEqual([]);
  });

  it('构建期与运行期归一/多基解析同语义（variant.mjs vs src 两模块防漂移）', () => {
    const raw = 'https://a/x/grammars,https://b/y|https://a/x/grammars/  https://c/z/ ';
    expect(parseCdnBases(raw)).toEqual(parseRemoteCdnBases(raw));
    for (const value of ['offline', ' OFFLINE ', 'online', 'banana', undefined]) {
      expect(normalizeVariant(value)).toBe(normalizeVscodeVariant(value));
    }
    expect(parseCdnBases(undefined)).toEqual(parseRemoteCdnBases(undefined));
  });
});

describe('构建变体 · planAssets', () => {
  it('deriveQueryDirAliases：grammar≠language 键按 languages.json 派生（proto/jinja2/yaml 形态）', () => {
    expect(
      deriveQueryDirAliases({
        proto: { grammar: 'proto' },
        protobuf: { grammar: 'proto' },
        jinja: { grammar: 'jinja2' },
        nunjucks: { grammar: 'jinja2' },
        jinja2: { grammar: 'jinja2' },
        rust: { grammar: 'rust' }
      })
    ).toEqual({ proto: ['protobuf'], jinja2: ['jinja', 'nunjucks'] });
  });

  it('deriveQueryDirAliases：key 小写化、值按字典序排序（输入序非字典序）', () => {
    const aliases = deriveQueryDirAliases({
      Zeta: { grammar: 'Alpha' },
      Beta: { grammar: 'ALPHA' },
      Foo: { grammar: 'Bar' }
    });
    expect(aliases).toEqual({
      alpha: ['Beta', 'Zeta'],
      bar: ['Foo']
    });
    expect(Object.keys(aliases)).toEqual(['alpha', 'bar']);
  });

  // 防御性契约：畸形入参（null/非对象/数组）静默返回 {}，不抛错——调用方都只传合法
  // JSON 对象（派生源为已校验的 languages.json）。
  it('deriveQueryDirAliases：非对象输入返回 {}（防御性行为）', () => {
    const call = (value: unknown) => deriveQueryDirAliases(value as never);
    expect(call(null)).toEqual({});
    expect(call(undefined)).toEqual({});
    expect(call([])).toEqual({});
    expect(call('proto')).toEqual({});
  });

  it('online 跳过 grammars/queries/foreign/engines，保留许可与远端元数据', () => {
    const root = makeFixtureRepo('plan-online');
    const plan = planAssets({ variant: 'online', repoRoot: root, env: {} });
    expect(plan.variant).toBe('online');
    expect(plan.grammars).toBeNull();
    expect(plan.queries).toBeNull();
    expect(plan.foreign).toBeNull();
    expect(plan.engines).toBeNull();
    expect(plan.licenses.js.map((e) => e.name)).toContain('fixture-pkg');
    expect(plan.licenses.grammarCore).toBeNull();
    expect(plan.licenses.foreign).toBeNull();
    expect(plan.licenses.engines).toBeNull();
    expect(plan.licenses.helix.map((f) => f.destRel)).toEqual([
      'licenses/helix/MPL-2.0.txt',
      'licenses/helix/LICENSE-README.md'
    ]);
    expect(plan.licenses.notices.destRel).toBe('THIRD_PARTY_NOTICES.md');
    expect(plan.remoteAssets).toEqual({
      variant: 'online',
      cdnBases: [],
      versionKey: 'dev',
      queryDirAliases: { jinja2: ['nunjucks'] }
    });
  });

  it('online 远端元数据注入 CDN 多基与解析版本（CDN 解析版本优先于 tag + 包清单摘要）', () => {
    const root = makeFixtureRepo('plan-online-meta');
    const env = {
      VV_VSCODE_CDN_BASES: 'https://a/x/grammars,https://b/y|https://a/x/grammars/',
      VV_VSCODE_VERSION: '0.1.6',
      VV_VSCODE_CDN_VERSION: ' 0.1.5 '
    };
    const plan = planAssets({ variant: 'online', repoRoot: root, env });
    expect(plan.remoteAssets).toEqual({
      variant: 'online',
      cdnBases: ['https://a/x/grammars/', 'https://b/y/'],
      versionKey: expect.stringMatching(/^0\.1\.5-[0-9a-f]{8}$/),
      queryDirAliases: { jinja2: ['nunjucks'] }
    });
    // 同输入稳定；bases（包清单）变化 → key 变化（缓存失效）
    const again = planAssets({ variant: 'online', repoRoot: root, env });
    expect(again.remoteAssets.versionKey).toBe(plan.remoteAssets.versionKey);
    const changed = planAssets({
      variant: 'online',
      repoRoot: root,
      env: { ...env, VV_VSCODE_CDN_BASES: 'https://a/x/grammars/' }
    });
    expect(changed.remoteAssets.versionKey).not.toBe(plan.remoteAssets.versionKey);
  });

  it('offline 按 policy core 过滤 wasm、排除 gpl/exclude 查询，规划 foreign/engines/许可', () => {
    const root = makeFixtureRepo('plan-offline');
    const plan = planAssets({
      variant: 'offline',
      repoRoot: root,
      env: { VV_VSCODE_CDN_BASES: 'https://cdn/x', VV_VSCODE_VERSION: '2.3.4' }
    });
    expect(plan.variant).toBe('offline');
    expect(plan.grammars?.languages).toEqual(['bash', 'vim']);
    expect(plan.grammars?.files.map((f) => f.destRel)).toEqual([
      'webview/assets/grammars/bash.wasm',
      'webview/assets/grammars/vim.wasm'
    ]);
    const filtered = plan.grammars?.manifest as {
      grammars: Record<string, unknown>;
    };
    expect(Object.keys(filtered.grammars)).toEqual(['bash', 'vim']);

    expect(plan.queries?.languages).toEqual(
      expect.arrayContaining(['bash', 'vim', 'ecma'])
    );
    expect(plan.queries?.languages).not.toContain('blueprint');
    expect(plan.queries?.languages).not.toContain('groovy');
    expect(plan.queries?.languages).not.toContain('nunjucks');

    expect(plan.foreign?.files.map((f) => f.destRel)).toEqual([
      'webview/assets/foreign/data/table.bin',
      'webview/assets/foreign/standard/viewer.js'
    ]);
    expect(plan.engines?.ids).toEqual([...OFFLINE_ENGINE_IDS]);
    expect(plan.engines?.files.map((f) => f.destRel)).not.toContain(
      'webview/assets/engines/bytefield-svg.mjs'
    );
    expect(plan.engines?.files).toHaveLength(OFFLINE_ENGINE_IDS.length);

    expect(plan.licenses.grammarCore?.map((f) => f.destRel)).toEqual([
      'licenses/grammars/core/bash/LICENSE',
      'licenses/grammars/core/vim/LICENSE'
    ]);
    expect(plan.licenses.foreign?.map((f) => f.destRel)).toEqual([
      'licenses/foreign/assets-standard/LICENSE'
    ]);
    expect(plan.licenses.engines?.map((f) => f.destRel)).toContain(
      'licenses/engines/excalidraw/LICENSE'
    );
    expect(plan.licenses.engines?.map((f) => f.destRel)).not.toContain(
      'licenses/engines/bytefield/LICENSE'
    );
    expect(plan.remoteAssets).toEqual({
      variant: 'offline',
      cdnBases: [],
      versionKey: '2.3.4',
      queryDirAliases: { jinja2: ['nunjucks'] }
    });
  });

  it('offline 缺 core wasm / queries / foreign / engines / 许可即 fail-fast', () => {
    const rootWasm = makeFixtureRepo('missing-wasm');
    fs.rmSync(path.join(rootWasm, 'apps/web/static/grammars/bash.wasm'));
    const wasmErr = captureError(() => planAssets({ variant: 'offline', repoRoot: rootWasm }));
    expect(wasmErr.message).toMatch(/bash/);
    expect(wasmErr.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(wasmErr.message).toContain('node tools/grammar-builder/build.mjs --fetch');
    expect(wasmErr.message).toContain('node tools/grammar-builder/build.mjs --self-build --all');
    expect(wasmErr.message).not.toContain('--lite');

    const rootQueries = makeFixtureRepo('missing-queries');
    fs.rmSync(path.join(rootQueries, 'packages/vviewer-highlight/assets/queries'), {
      recursive: true,
      force: true
    });
    const queriesErr = captureError(() =>
      planAssets({ variant: 'offline', repoRoot: rootQueries })
    );
    expect(queriesErr.message).toMatch(/queries/);
    expect(queriesErr.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(queriesErr.message).not.toContain('--lite');

    const rootQueryLang = makeFixtureRepo('missing-query-lang');
    fs.rmSync(path.join(rootQueryLang, 'packages/vviewer-highlight/assets/queries/vim'), {
      recursive: true,
      force: true
    });
    const queryLangErr = captureError(() =>
      planAssets({ variant: 'offline', repoRoot: rootQueryLang })
    );
    expect(queryLangErr.message).toMatch(/vim/);
    expect(queryLangErr.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(queryLangErr.message).not.toContain('--lite');

    const rootForeign = makeFixtureRepo('missing-foreign');
    fs.rmSync(path.join(rootForeign, 'tools/offline-assets/out/foreign-assets'), {
      recursive: true,
      force: true
    });
    expect(() => planAssets({ variant: 'offline', repoRoot: rootForeign })).toThrow(
      /foreign-assets/
    );

    const rootEngines = makeFixtureRepo('missing-engines');
    fs.rmSync(path.join(rootEngines, 'tools/offline-assets/out/engines/d2.mjs'));
    expect(() => planAssets({ variant: 'offline', repoRoot: rootEngines })).toThrow(/d2/);

    const rootLicense = makeFixtureRepo('missing-license');
    fs.rmSync(path.join(rootLicense, 'server/grammar-licenses/vim/LICENSE'));
    expect(() => planAssets({ variant: 'offline', repoRoot: rootLicense })).toThrow(/vim/);
  });

  it('offline 忽略非 core 缺失（blueprint wasm 删除不影响 core 计划）', () => {
    const root = makeFixtureRepo('noncore-missing');
    fs.rmSync(path.join(root, 'apps/web/static/grammars/blueprint.wasm'));
    const plan = planAssets({ variant: 'offline', repoRoot: root });
    expect(plan.grammars?.languages).toEqual(['bash', 'vim']);
  });

  it('offline 目录遍历遇 symlink 环路终止且不重复计入文件', () => {
    const root = makeFixtureRepo('symlink-cycle');
    const foreignDir = path.join(root, 'tools/offline-assets/out/foreign-assets');
    fs.symlinkSync(foreignDir, path.join(foreignDir, 'loop'), 'dir');
    const plan = planAssets({ variant: 'offline', repoRoot: root });
    expect(plan.foreign?.files.map((f) => f.destRel)).toEqual([
      'webview/assets/foreign/data/table.bin',
      'webview/assets/foreign/standard/viewer.js'
    ]);
    expect(plan.foreign?.files.some((f) => f.destRel.includes('loop'))).toBe(false);
  });

  it('languages.json 缺失/非法即 fail-fast（附修复命令）', () => {
    const missing = makeFixtureRepo('missing-languages');
    fs.rmSync(path.join(missing, 'packages/vviewer-highlight/assets/languages.json'));
    const missingErr = captureError(() =>
      planAssets({ variant: 'online', repoRoot: missing, env: {} })
    );
    expect(missingErr.message).toMatch(/languages\.json/);
    expect(missingErr.message).toContain('pnpm gen:sources');

    const invalid = makeFixtureRepo('invalid-languages');
    writeFile(
      path.join(invalid, 'packages/vviewer-highlight/assets/languages.json'),
      '{not json'
    );
    const invalidErr = captureError(() =>
      planAssets({ variant: 'online', repoRoot: invalid, env: {} })
    );
    expect(invalidErr.message).toMatch(/languages\.json/);
    expect(invalidErr.message).toContain('pnpm gen:sources');

    // 非对象 JSON（[]/null）：文件存在但结构非法 → 不得复用「资产源缺失」措辞
    for (const [label, payload] of [
      ['array', '[]'],
      ['null', 'null']
    ] as const) {
      const nonObject = makeFixtureRepo(`non-object-languages-${label}`);
      writeFile(
        path.join(nonObject, 'packages/vviewer-highlight/assets/languages.json'),
        payload
      );
      const nonObjectErr = captureError(() =>
        planAssets({ variant: 'online', repoRoot: nonObject, env: {} })
      );
      expect(nonObjectErr.message).toMatch(/languages\.json 结构非法/);
      expect(nonObjectErr.message).not.toMatch(/资产源缺失/);
      expect(nonObjectErr.message).toContain('pnpm gen:sources');
    }
  });

  it('缺 policy 即 fail-fast（附修复命令）', () => {
    const root = makeFixtureRepo('missing-policy');
    fs.rmSync(path.join(root, 'tools/grammar-builder/grammar-policy.json'));
    expect(() => planAssets({ variant: 'offline', repoRoot: root })).toThrow(
      /grammar-policy\.json/
    );
  });

  it('offline core 完整性：文档化 5 个无 wasm 缺口（djot/gitcommit/ink/nim/wit）合法集通过', () => {
    expect([...OFFLINE_NO_WASM_CORE_GAPS]).toEqual([
      'djot',
      'gitcommit',
      'ink',
      'nim',
      'wit'
    ]);
    const root = makeFixtureRepo('core-gaps-ok');
    const plan = planAssets({ variant: 'offline', repoRoot: root });
    // policy core = {bash,vim}+5 缺口；减 5 缺口后与 manifest∩core（bash/vim）严格相等
    expect(plan.grammars?.languages).toEqual(['bash', 'vim']);
    expect(plan.grammars?.files.map((f) => f.grammar)).toEqual(['bash', 'vim']);
  });

  it('offline core 完整性：lite 34 子集（policy core 34 语 vs manifest 仅 2 语）→ fail-fast', () => {
    const root = makeFixtureRepo('core-lite34');
    const policyPath = path.join(root, 'tools/grammar-builder/grammar-policy.json');
    const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8')) as {
      policies: Array<Record<string, unknown>>;
    };
    const lite34 = [
      'bash',
      'vim',
      ...Array.from({ length: 32 }, (_, i) => `lite-${String(i + 1).padStart(2, '0')}`)
    ];
    for (const grammar of lite34) {
      if (!policy.policies.some((p) => p.grammar === grammar)) {
        policy.policies.push({ grammar, class: 'core', license: 'MIT' });
      }
    }
    fs.writeFileSync(policyPath, JSON.stringify(policy));
    const err = captureError(() => planAssets({ variant: 'offline', repoRoot: root }));
    expect(err.message).toMatch(/offline core grammar 完整性校验失败/);
    expect(err.message).toMatch(/缺 32 个 core 语言 wasm/);
    expect(err.message).toMatch(/lite-01/);
    expect(err.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(err.message).toContain('node tools/grammar-builder/build.mjs --fetch');
    expect(err.message).toContain('node tools/grammar-builder/build.mjs --self-build --all');
    expect(err.message).not.toContain('--lite');
  });

  it('offline core 完整性：缺失单个 core 语言（policy 有 python、manifest 无）→ fail-fast', () => {
    const root = makeFixtureRepo('core-missing-lang');
    const policyPath = path.join(root, 'tools/grammar-builder/grammar-policy.json');
    const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8')) as {
      policies: Array<Record<string, unknown>>;
    };
    policy.policies.push({ grammar: 'python', class: 'core', license: 'MIT' });
    fs.writeFileSync(policyPath, JSON.stringify(policy));
    const err = captureError(() => planAssets({ variant: 'offline', repoRoot: root }));
    expect(err.message).toMatch(/缺 1 个 core 语言 wasm（python）/);
    expect(err.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(err.message).not.toContain('--lite');
  });

  it('offline core 完整性：无 wasm 缺口语言若出现在 manifest∩core（预期集外）→ fail-fast', () => {
    const root = makeFixtureRepo('core-gap-present');
    const manifestPath = path.join(root, 'apps/web/static/grammars/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      grammars: Record<string, unknown>;
    };
    manifest.grammars.nim = { file: 'nim.wasm', aliases: [] };
    writeFile(path.join(root, 'apps/web/static/grammars/nim.wasm'), 'wasm-nim.wasm');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const err = captureError(() => planAssets({ variant: 'offline', repoRoot: root }));
    expect(err.message).toMatch(/manifest∩core 含预期外 core（nim/);
    expect(err.message).toContain(FULL_GRAMMAR_BUILD_COMMAND);
    expect(err.message).not.toContain('--lite');
  });

  it('offline 策略含缺口/非 core 之外的 stale 条目 → 完整性后仍严格拒绝', () => {
    const root = makeFixtureRepo('stale-non-gap');
    const policyPath = path.join(root, 'tools/grammar-builder/grammar-policy.json');
    const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8')) as {
      policies: Array<Record<string, unknown>>;
    };
    policy.policies.push({ grammar: 'phantom-lang', class: 'gpl', license: 'GPL-3.0-only' });
    fs.writeFileSync(policyPath, JSON.stringify(policy));
    const err = captureError(() => planAssets({ variant: 'offline', repoRoot: root }));
    expect(err.message).toMatch(/stale policy entry.*phantom-lang/);
  });
});

describe('构建变体 · collectAssets', () => {
  it('offline 落 core 资产、foreign/engines、licenses 与 remote-assets.json', () => {
    const root = makeFixtureRepo('collect-offline');
    const outDir = path.join(root, 'dist-out');
    const summary = collectAssets({
      variant: 'offline',
      repoRoot: root,
      outDir,
      env: {}
    });
    expect(summary.variant).toBe('offline');
    expect(summary.languages).toBe(2);
    expect(summary.foreign?.files).toBe(2);
    expect(summary.engines?.ids).toEqual([...OFFLINE_ENGINE_IDS]);

    const exists = (rel: string): boolean => fs.existsSync(path.join(outDir, rel));
    expect(exists('webview/assets/grammars/bash.wasm')).toBe(true);
    expect(exists('webview/assets/grammars/vim.wasm')).toBe(true);
    expect(exists('webview/assets/grammars/blueprint.wasm')).toBe(false);
    expect(exists('webview/assets/grammars/groovy.wasm')).toBe(false);
    expect(exists('webview/assets/queries/bash/highlights.scm')).toBe(true);
    expect(exists('webview/assets/queries/ecma/highlights.scm')).toBe(true);
    expect(exists('webview/assets/queries/blueprint')).toBe(false);
    expect(exists('webview/assets/queries/groovy')).toBe(false);
    expect(exists('webview/assets/queries/nunjucks')).toBe(false);
    expect(exists('webview/assets/foreign/standard/viewer.js')).toBe(true);
    expect(exists('webview/assets/engines/d2.mjs')).toBe(true);
    expect(exists('webview/assets/engines/bytefield-svg.mjs')).toBe(false);
    expect(exists('webview/assets/libarchive/worker-bundle.js')).toBe(true);
    expect(exists('webview/assets/libarchive/libarchive.wasm')).toBe(true);
    expect(exists('licenses/js/fixture-pkg/LICENSE')).toBe(true);
    expect(exists('licenses/helix/MPL-2.0.txt')).toBe(true);
    expect(exists('licenses/helix/LICENSE-README.md')).toBe(true);
    expect(exists('licenses/grammars/core/bash/LICENSE')).toBe(true);
    expect(exists('licenses/grammars/core/vim/LICENSE')).toBe(true);
    expect(exists('licenses/grammars/core/blueprint')).toBe(false);
    expect(exists('licenses/foreign/assets-standard/LICENSE')).toBe(true);
    expect(exists('licenses/engines/excalidraw/LICENSE')).toBe(true);
    expect(exists('licenses/engines/bytefield')).toBe(false);
    expect(exists('THIRD_PARTY_NOTICES.md')).toBe(true);

    const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'remote-assets.json'), 'utf8'));
    expect(meta).toEqual({
      variant: 'offline',
      cdnBases: [],
      versionKey: 'dev',
      queryDirAliases: { jinja2: ['nunjucks'] }
    });
  });

  it('online 不依赖 grammar/queries/offline-assets 输入，仍落许可与 remote-assets.json', () => {
    const root = makeFixtureRepo('collect-online');
    fs.rmSync(path.join(root, 'apps/web/static/grammars'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'packages/vviewer-highlight/assets/queries'), {
      recursive: true,
      force: true
    });
    fs.rmSync(path.join(root, 'tools/offline-assets'), { recursive: true, force: true });
    const outDir = path.join(root, 'dist-online');
    const summary = collectAssets({
      variant: 'online',
      repoRoot: root,
      outDir,
      env: { VV_VSCODE_CDN_BASES: 'https://cdn.example/grammars', VV_VSCODE_VERSION: '1.2.3' }
    });
    expect(summary.variant).toBe('online');
    expect(summary.languages).toBe(0);
    expect(summary.foreign).toBeNull();
    expect(summary.engines).toBeNull();

    const exists = (rel: string): boolean => fs.existsSync(path.join(outDir, rel));
    expect(exists('webview/assets/grammars')).toBe(false);
    expect(exists('webview/assets/queries')).toBe(false);
    expect(exists('webview/assets/foreign')).toBe(false);
    expect(exists('webview/assets/engines')).toBe(false);
    expect(exists('webview/assets/libarchive/worker-bundle.js')).toBe(true);
    expect(exists('licenses/js/fixture-pkg/LICENSE')).toBe(true);
    expect(exists('licenses/helix/MPL-2.0.txt')).toBe(true);
    expect(exists('licenses/grammars')).toBe(false);
    expect(exists('licenses/foreign')).toBe(false);
    expect(exists('licenses/engines')).toBe(false);
    expect(exists('THIRD_PARTY_NOTICES.md')).toBe(true);

    const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'remote-assets.json'), 'utf8'));
    expect(meta).toEqual({
      variant: 'online',
      cdnBases: ['https://cdn.example/grammars/'],
      versionKey: expect.stringMatching(/^1\.2\.3-[0-9a-f]{8}$/),
      queryDirAliases: { jinja2: ['nunjucks'] }
    });
  });

  it('offline 缺件错误信息含可执行修复命令', () => {
    const root = makeFixtureRepo('fix-command');
    fs.rmSync(path.join(root, 'tools/offline-assets/out/engines'), {
      recursive: true,
      force: true
    });
    expect(() => planAssets({ variant: 'offline', repoRoot: root })).toThrow(
      new RegExp(escapeRe(FIX_COMMANDS.offlineEngines))
    );
  });
});

describe('构建变体 · 独立离线扩展 ID', () => {
  const source = readSourceManifest(REAL_REPO_ROOT);
  const claimed = { extensions: ['md'], owners: { md: 'markdown' } };

  it('online 保持 vviewer-vscode / 源 displayName（ID bhxch.vviewer-vscode）', () => {
    const built = buildVsixManifest(source, claimed, { variant: 'online' });
    expect(built.name).toBe('vviewer-vscode');
    expect(built.displayName).toBe(source.displayName);
    expect(built.displayName).toBe('VViewer');
    expect(`${String(built.publisher)}.${String(built.name)}`).toBe('bhxch.vviewer-vscode');
    expect(built.activationEvents).toEqual(source.activationEvents);
  });

  it('offline 为 vviewer-vscode-offline / VViewer Offline（ID bhxch.vviewer-vscode-offline）', () => {
    const built = buildVsixManifest(source, claimed, { variant: 'offline' });
    expect(built.name).toBe('vviewer-vscode-offline');
    expect(built.displayName).toBe('VViewer Offline');
    expect(`${String(built.publisher)}.${String(built.name)}`).toBe(
      'bhxch.vviewer-vscode-offline'
    );
    expect(built.activationEvents).toEqual(source.activationEvents);
  });
});

describe('构建变体 · 体积门', () => {
  it('variant 上限：online ≤50 MiB / offline ≤500 MiB；许可目录 ≤10 MiB', () => {
    expect(SIZE_LIMIT_BYTES).toBe(50 * 1024 * 1024);
    expect(VARIANT_SIZE_LIMITS).toEqual({
      online: 50 * 1024 * 1024,
      offline: 500 * 1024 * 1024
    });
    expect(sizeLimitForVariant('online')).toBe(50 * 1024 * 1024);
    expect(sizeLimitForVariant('offline')).toBe(500 * 1024 * 1024);
    expect(VARIANT_DIST_LIMITS.online).toBe(100 * 1024 * 1024);
    expect(VARIANT_DIST_LIMITS.offline).toBeGreaterThanOrEqual(500 * 1024 * 1024);
    expect(distLimitForVariant('online')).toBe(100 * 1024 * 1024);
    expect(distLimitForVariant('offline')).toBe(VARIANT_DIST_LIMITS.offline);
    expect(LICENSE_DIR_LIMIT_BYTES).toBe(10 * 1024 * 1024);
  });

  it('resolveDistLimit：默认按 variant，env/arg 覆写，非法值 fail-fast', () => {
    expect(resolveDistLimit({ variant: 'online', env: {}, argv: [] })).toBe(
      100 * 1024 * 1024
    );
    expect(
      resolveDistLimit({
        variant: 'online',
        env: { VV_VSCODE_DIST_LIMIT_BYTES: '12345' },
        argv: []
      })
    ).toBe(12345);
    expect(
      resolveDistLimit({ variant: 'offline', env: {}, argv: ['--dist-limit-bytes=999999'] })
    ).toBe(999999);
    expect(
      resolveDistLimit({
        variant: 'online',
        env: {},
        argv: ['--dist-limit-bytes', '777']
      })
    ).toBe(777);
    expect(() =>
      resolveDistLimit({
        variant: 'online',
        env: { VV_VSCODE_DIST_LIMIT_BYTES: 'not-a-number' },
        argv: []
      })
    ).toThrow(/上限/);
  });

  it('checkSize 按 variant 校 dist/vsix 并检查 licenses 目录', () => {
    const dir = tmpDir('size');
    const distDir = path.join(dir, 'dist');
    const vsixPath = path.join(dir, 'vviewer-vscode.vsix');
    writeFile(path.join(distDir, 'extension.js'), '1234567890');
    writeFile(path.join(distDir, 'licenses/a.txt'), '12345');
    writeFile(vsixPath, '12345678901234567890');

    const ok = checkSize({ distDir, vsixPath, variant: 'online' });
    expect(ok.variant).toBe('online');
    expect(ok.distBytes).toBeGreaterThanOrEqual(15);
    expect(ok.vsixBytes).toBe(20);
    expect(ok.licenseBytes).toBe(5);

    // ≤ 语义：恰等于上限通过，超过才超限（vsix 实包 20 / dist 实测字节）
    expect(checkSize({ distDir, vsixPath, variant: 'online', limit: 20 }).vsixBytes).toBe(20);
    expect(
      checkSize({ distDir, vsixPath, variant: 'online', distLimit: ok.distBytes }).distBytes
    ).toBe(ok.distBytes);
    expect(() => checkSize({ distDir, vsixPath, variant: 'online', limit: 19 })).toThrow(/超限/);
    expect(() =>
      checkSize({ distDir, vsixPath, variant: 'online', distLimit: ok.distBytes - 1 })
    ).toThrow(/超限/);
    expect(() =>
      checkSize({
        distDir,
        vsixPath,
        variant: 'online',
        licensesDir: path.join(dir, 'missing-licenses')
      })
    ).toThrow(/许可目录/);
  });

  it('assertLicenseDirSize：单产物许可目录 ≤ 10 MiB（超限 fail-fast，等号通过）', () => {
    const dir = tmpDir('license-size');
    writeFile(path.join(dir, 'a.txt'), '1234567890');
    expect(assertLicenseDirSize(dir, 10)).toBe(10);
    writeFile(path.join(dir, 'b.txt'), 'x');
    expect(() => assertLicenseDirSize(dir, 10)).toThrow(/许可目录超限/);
  });
});

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

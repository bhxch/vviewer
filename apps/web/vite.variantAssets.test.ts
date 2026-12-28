// @vitest-environment node
// vite.variantAssets.test.ts — web 双变体构建资产规划/落盘纯函数单测（Task 15）。
// 全用 mkdtemp 本地 fixture，不触网、不依赖真实仓库资产；覆盖：
// 变体解析、offline core grammar/queries 过滤与完整性 fail-fast、offline-assets
// foreign/engines/licenses 规划与修复命令、许可目录组装（含 10MiB 门）、静态目录组装
// 与 post-build 离线运行资产拷贝。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FIX_COMMANDS,
  OFFLINE_ENGINE_IDS,
  OFFLINE_NO_WASM_CORE_GAPS,
  assembleVariantBuildAssets,
  copyBaseStaticEntries,
  copyOfflineRuntimeAssets,
  listFilesRecursive,
  parseWebVariant,
  planCommonLicenses,
  planGrammarLicenses,
  planOfflineEngines,
  planOfflineForeign,
  planOfflineGrammars,
  planOfflineQueries,
  prepareVariantStaticAssets,
  resolveOfflineDirs,
  variantStaticDirName,
  writeVariantLicenses
} from './vite.variantAssets.mjs';

const CORE_LANGS = ['alpha', 'bravo'];
const NON_CORE = { gpl: ['gpllang'], exclude: ['excllang'] };

let root: string;

function write(rel: string, content: string | Buffer = 'x'): string {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}

function writePolicy(rel = 'tools/grammar-builder/grammar-policy.json'): string {
  const policies = [
    ...CORE_LANGS.map((g) => ({ grammar: g, class: 'core', license: 'MIT' })),
    ...OFFLINE_NO_WASM_CORE_GAPS.map((g) => ({ grammar: g, class: 'core', license: 'MIT' })),
    ...NON_CORE.gpl.map((g) => ({ grammar: g, class: 'gpl', license: 'GPL-3.0-only' })),
    ...NON_CORE.exclude.map((g) => ({ grammar: g, class: 'exclude', reason: 'none' }))
  ];
  return write(rel, JSON.stringify({ schemaVersion: 1, policies }, null, 2));
}

function makeRepoFixture(): void {
  // 基础静态资产（gen-icons / gen:grammars 产物）
  write('apps/web/static/icons/pwa-192.png', 'png');
  write('apps/web/static/web-tree-sitter.wasm', 'wasm');
  // 默认 static 中的生成资产不应被变体静态组装复制
  write('apps/web/static/grammars/ignored.wasm', 'x');
  write('apps/web/static/queries/ignored/a.scm', 'x');
  write('apps/web/static/licenses/old.txt', 'x');

  writePolicy();
  const manifest = {
    note: 'fixture',
    grammars: {
      alpha: { file: 'alpha.wasm', abi: null, sha256: 'a', aliases: [] },
      bravo: { file: 'bravo.wasm', abi: null, sha256: 'b', aliases: [] },
      gpllang: { file: 'gpllang.wasm', abi: null, sha256: 'g', aliases: [] },
      excllang: { file: 'excllang.wasm', abi: null, sha256: 'e', aliases: [] }
    }
  };
  write('apps/web/static/grammars/manifest.json', JSON.stringify(manifest, null, 2));
  write('apps/web/static/grammars/alpha.wasm', 'alpha-wasm');
  write('apps/web/static/grammars/bravo.wasm', 'bravo-wasm');
  write('apps/web/static/grammars/gpllang.wasm', 'gpl-wasm');
  write('apps/web/static/grammars/excllang.wasm', 'excl-wasm');

  // queries + languages 映射（nunjucks 映射到 non-core gpllang；helper 目录保留）
  write('packages/vviewer-highlight/assets/queries/alpha/a.scm', '(a)');
  write('packages/vviewer-highlight/assets/queries/bravo/b.scm', '(b)');
  write('packages/vviewer-highlight/assets/queries/_typescript/helper.scm', '(h)');
  write('packages/vviewer-highlight/assets/queries/gpllang/g.scm', '(g)');
  write('packages/vviewer-highlight/assets/queries/excllang/e.scm', '(e)');
  write('packages/vviewer-highlight/assets/queries/nunjucks/n.scm', '(n)');
  write(
    'packages/vviewer-highlight/assets/languages.json',
    JSON.stringify({ nunjucks: { grammar: 'gpllang' } })
  );
  write('packages/vviewer-highlight/assets/MPL-2.0.txt', 'MPL-2.0 text\n');
  write('packages/vviewer-highlight/assets/LICENSE-README.md', 'helix license readme\n');

  // 仓库根许可
  write('LICENSE', 'Apache License\n');
  write('THIRD_PARTY_NOTICES.md', '# Third party notices\n');

  // grammar 许可索引与全文
  write(
    'server/grammar-licenses/index.json',
    JSON.stringify({
      schemaVersion: 1,
      grammars: [
        { grammar: 'alpha', class: 'core', license: 'MIT' },
        { grammar: 'bravo', class: 'core', license: 'Apache-2.0' },
        { grammar: 'gpllang', class: 'gpl', license: 'GPL-3.0-only' }
      ]
    })
  );
  for (const lang of CORE_LANGS) {
    write(`server/grammar-licenses/${lang}/LICENSE`, `${lang} license\n`);
  }

  // offline-assets 产出（foreign + engines + licenses）
  write('tools/offline-assets/out/foreign-assets/vendor/docx/a.js', 'foreign-js');
  write('tools/offline-assets/out/foreign-assets/wasm/data/sql.wasm', 'foreign-wasm');
  write('tools/offline-assets/out/licenses/foreign/assets-standard/LICENSE', 'standard license\n');
  for (const id of OFFLINE_ENGINE_IDS) {
    write(`tools/offline-assets/out/engines/${id}.mjs`, `export const id = '${id}';\n`);
    write(`tools/offline-assets/out/licenses/engines/${id}/LICENSE`, `${id} license\n`);
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'web-variant-assets-'));
  makeRepoFixture();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('parseWebVariant / variantStaticDirName', () => {
  it('空/未设 → 默认空串；online/offline 透传且 trim；非法值 fail-fast', () => {
    expect(parseWebVariant(undefined)).toBe('');
    expect(parseWebVariant('')).toBe('');
    expect(parseWebVariant('  ')).toBe('');
    expect(parseWebVariant('online')).toBe('online');
    expect(parseWebVariant(' offline ')).toBe('offline');
    expect(() => parseWebVariant('lite')).toThrow(/VV_WEB_VARIANT/);
  });

  it('变体静态目录名以 .svelte-kit-variant- 前缀（.gitignore 既定覆盖）', () => {
    expect(variantStaticDirName('online')).toBe('.svelte-kit-variant-static-online');
    expect(variantStaticDirName('offline')).toBe('.svelte-kit-variant-static-offline');
  });
});

describe('planOfflineGrammars（policy core 过滤 + Task 13 同款完整性断言）', () => {
  it('只收 core wasm（排除 gpl/exclude）；过滤 manifest；无 wasm 缺口不要求 manifest 在场', () => {
    const plan = planOfflineGrammars({ repoRoot: root });
    expect(plan.languages).toEqual(CORE_LANGS);
    expect(Object.keys(plan.manifest.grammars)).toEqual(CORE_LANGS);
    expect(plan.files.map((f: { grammar: string }) => f.grammar)).toEqual(CORE_LANGS);
    expect(plan.nonCoreLanguages.sort()).toEqual(['excllang', 'gpllang']);
  });

  it('lite 子集/缺 core 语言 → fail-fast，点名缺失并附全量修复命令（不含 --lite）', () => {
    const manifestPath = path.join(root, 'apps/web/static/grammars/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    delete manifest.grammars.bravo;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/缺 1 个 core 语言/);
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(FIX_COMMANDS.grammars);
    expect(FIX_COMMANDS.grammars).not.toContain('--lite');
    // wasm 文件缺失同样 fail-fast
    manifest.grammars.bravo = { file: 'bravo.wasm', abi: null, sha256: 'b', aliases: [] };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    fs.rmSync(path.join(root, 'apps/web/static/grammars/bravo.wasm'));
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/bravo/);
  });

  it('manifest 缺失语言、空 wasm、非法文件名、策略条目缺失/非法均 fail-fast', () => {
    const manifestPath = path.join(root, 'apps/web/static/grammars/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.grammars.alpha.file = '../evil.wasm';
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/文件名非法/);

    manifest.grammars.alpha.file = 'alpha.wasm';
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    fs.writeFileSync(path.join(root, 'apps/web/static/grammars/alpha.wasm'), '');
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/为空文件/);

    fs.writeFileSync(path.join(root, 'apps/web/static/grammars/alpha.wasm'), 'ok');
    const policyPath = path.join(root, 'tools/grammar-builder/grammar-policy.json');
    const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    policy.policies = policy.policies.filter((p: { grammar: string }) => p.grammar !== 'bravo');
    fs.writeFileSync(policyPath, JSON.stringify(policy));
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/缺少策略条目|缺.*策略|策略/);
  });

  it('gaps 语言出现在 manifest → 预期外 core fail-fast', () => {
    const manifestPath = path.join(root, 'apps/web/static/grammars/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.grammars.djot = { file: 'djot.wasm', abi: null, sha256: 'd', aliases: [] };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    fs.writeFileSync(path.join(root, 'apps/web/static/grammars/djot.wasm'), 'djot');
    expect(() => planOfflineGrammars({ repoRoot: root })).toThrow(/预期外 core.*djot/);
  });
});

describe('planOfflineQueries（non-core 目录与映射别名排除）', () => {
  it('保留 core 与 helper 目录，排除 non-core 同名与映射别名目录；core 缺查询即 fail-fast', () => {
    const plan = planOfflineQueries({
      repoRoot: root,
      coreLanguages: CORE_LANGS,
      nonCoreLanguages: ['gpllang', 'excllang']
    });
    expect(plan.languages).toEqual(['_typescript', 'alpha', 'bravo']);
    expect(plan.dirs.map((d: { lang: string }) => d.lang)).toEqual(['_typescript', 'alpha', 'bravo']);

    expect(() =>
      planOfflineQueries({
        repoRoot: root,
        coreLanguages: ['alpha', 'bravo', 'charlie'],
        nonCoreLanguages: ['gpllang', 'excllang']
      })
    ).toThrow(/缺对应 queries 目录.*charlie/);
  });

  it('queries 源缺失报错并附全量修复命令', () => {
    fs.rmSync(path.join(root, 'packages/vviewer-highlight/assets/queries'), { recursive: true, force: true });
    expect(() =>
      planOfflineQueries({ repoRoot: root, coreLanguages: CORE_LANGS, nonCoreLanguages: [] })
    ).toThrow(FIX_COMMANDS.queries);
  });
});

describe('offline-assets 目录解析与 foreign/engines/licenses 规划', () => {
  it('缺省路径锚定 repoRoot；VV_OFFLINE_*_DIR 相对/绝对均可覆写', () => {
    expect(resolveOfflineDirs({ repoRoot: root, env: {} })).toEqual({
      foreignAssetsDir: path.join(root, 'tools/offline-assets/out/foreign-assets'),
      enginesDir: path.join(root, 'tools/offline-assets/out/engines'),
      licensesDir: path.join(root, 'tools/offline-assets/out/licenses')
    });
    const dirs = resolveOfflineDirs({
      repoRoot: root,
      env: {
        VV_OFFLINE_FOREIGN_DIR: 'custom/foreign',
        VV_OFFLINE_ENGINES_DIR: '/abs/engines',
        VV_OFFLINE_LICENSES_DIR: 'custom/licenses'
      }
    });
    expect(dirs.foreignAssetsDir).toBe(path.join(root, 'custom/foreign'));
    expect(dirs.enginesDir).toBe('/abs/engines');
    expect(dirs.licensesDir).toBe(path.join(root, 'custom/licenses'));
  });

  it('foreign 合并树与许可齐全 → 列文件；缺目录/空目录 fail-fast 附 fetch 命令', () => {
    const plan = planOfflineForeign({ repoRoot: root, env: {} });
    expect(plan.files.map((f: { rel: string }) => f.rel)).toEqual([
      'vendor/docx/a.js',
      'wasm/data/sql.wasm'
    ]);
    expect(plan.licenseFiles.map((f: { destRel: string }) => f.destRel)).toEqual([
      'foreign/assets-standard/LICENSE'
    ]);

    fs.rmSync(path.join(root, 'tools/offline-assets/out/foreign-assets'), { recursive: true, force: true });
    expect(() => planOfflineForeign({ repoRoot: root, env: {} })).toThrow(FIX_COMMANDS.offlineForeign);
    fs.rmSync(path.join(root, 'tools/offline-assets/out/licenses/foreign'), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'tools/offline-assets/out/foreign-assets'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tools/offline-assets/out/foreign-assets/a'), 'a');
    expect(() => planOfflineForeign({ repoRoot: root, env: {} })).toThrow(FIX_COMMANDS.offlineForeign);
  });

  it('engines 7 引擎齐全、无 bytefield；缺文件/空文件/bytefield 在场 fail-fast 附命令', () => {
    const plan = planOfflineEngines({ repoRoot: root, env: {} });
    expect(plan.files.map((f: { id: string }) => f.id)).toEqual([...OFFLINE_ENGINE_IDS]);
    expect(plan.licenseFiles.length).toBe(OFFLINE_ENGINE_IDS.length);

    fs.writeFileSync(path.join(root, 'tools/offline-assets/out/engines/bytefield.mjs'), 'x');
    expect(() => planOfflineEngines({ repoRoot: root, env: {} })).toThrow(/bytefield/);
    fs.rmSync(path.join(root, 'tools/offline-assets/out/engines/bytefield.mjs'));

    fs.rmSync(path.join(root, 'tools/offline-assets/out/engines/vega.mjs'));
    expect(() => planOfflineEngines({ repoRoot: root, env: {} })).toThrow(FIX_COMMANDS.offlineEngines);

    fs.writeFileSync(path.join(root, 'tools/offline-assets/out/engines/vega.mjs'), '');
    expect(() => planOfflineEngines({ repoRoot: root, env: {} })).toThrow(/为空文件/);
  });

  it('grammar 许可索引/目录缺失 fail-fast 附 gen-licenses 命令', () => {
    const plan = planGrammarLicenses({ repoRoot: root, languages: CORE_LANGS });
    expect(plan.map((f: { destRel: string }) => f.destRel)).toEqual([
      'grammars/core/alpha/LICENSE',
      'grammars/core/bravo/LICENSE'
    ]);
    fs.rmSync(path.join(root, 'server/grammar-licenses/bravo'), { recursive: true, force: true });
    expect(() => planGrammarLicenses({ repoRoot: root, languages: CORE_LANGS })).toThrow(
      FIX_COMMANDS.grammarLicenses
    );
  });

  it('common 许可清单含 LICENSE/THIRD_PARTY_NOTICES/helix 全文；缺件 fail-fast', () => {
    const files = planCommonLicenses({ repoRoot: root });
    expect(files.map((f: { destRel: string }) => f.destRel)).toEqual([
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'helix/MPL-2.0.txt',
      'helix/LICENSE-README.md'
    ]);
    fs.rmSync(path.join(root, 'THIRD_PARTY_NOTICES.md'));
    expect(() => planCommonLicenses({ repoRoot: root })).toThrow(/THIRD_PARTY_NOTICES/);
  });
});

describe('writeVariantLicenses（licenses/ 组装与 10MiB 门）', () => {
  const jsEntry = () => ({
    name: 'fixture-pkg',
    license: 'MIT',
    declaredLicense: 'MIT',
    licenseSource: 'file' as const,
    fallbackReason: null,
    files: [path.join(root, 'provider-license.txt')],
    canonicalFiles: []
  });

  beforeEach(() => {
    write('provider-license.txt', 'MIT fixture license\n');
  });

  it('online：LICENSE/notices/helix/JS 闭包齐全，无 grammar/foreign/engines 许可', () => {
    const dest = path.join(root, 'out/licenses');
    const summary = writeVariantLicenses({
      repoRoot: root,
      env: {},
      variant: 'online',
      destDir: dest,
      jsLicenseEntries: [jsEntry()]
    });
    expect(summary.bytes).toBeGreaterThan(0);
    for (const rel of [
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'helix/MPL-2.0.txt',
      'helix/LICENSE-README.md',
      'js/fixture-pkg/provider-license.txt',
      'manifest.json'
    ]) {
      expect(fs.existsSync(path.join(dest, rel)), rel).toBe(true);
    }
    expect(fs.existsSync(path.join(dest, 'grammars'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'foreign'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'engines'))).toBe(false);
  });

  it('offline：附加 core grammar 许可、foreign 许可、7 引擎许可', () => {
    const dest = path.join(root, 'out/licenses');
    writeVariantLicenses({
      repoRoot: root,
      env: {},
      variant: 'offline',
      destDir: dest,
      jsLicenseEntries: [jsEntry()]
    });
    expect(fs.existsSync(path.join(dest, 'grammars/core/alpha/LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars/core/bravo/LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars/core/gpllang'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'foreign/assets-standard/LICENSE'))).toBe(true);
    for (const id of OFFLINE_ENGINE_IDS) {
      expect(fs.existsSync(path.join(dest, `engines/${id}/LICENSE`)), id).toBe(true);
    }
    expect(fs.existsSync(path.join(dest, 'engines/bytefield'))).toBe(false);
  });

  it('许可目录超 10MiB 上限 fail-fast', () => {
    expect(() =>
      writeVariantLicenses({
        repoRoot: root,
        env: {},
        variant: 'online',
        destDir: path.join(root, 'out/licenses'),
        jsLicenseEntries: [jsEntry()],
        maxBytes: 4
      })
    ).toThrow(/许可目录超限/);
  });
});

describe('prepareVariantStaticAssets / copyBaseStaticEntries / assembleVariantBuildAssets', () => {
  beforeEach(() => {
    write('provider-license.txt', 'MIT fixture license\n');
  });

  const jsEntry = () => ({
    name: 'fixture-pkg',
    license: 'MIT',
    declaredLicense: 'MIT',
    licenseSource: 'file' as const,
    fallbackReason: null,
    files: [path.join(root, 'provider-license.txt')],
    canonicalFiles: []
  });

  it('copyBaseStaticEntries 排除 grammars/queries/licenses 等变体归属目录', () => {
    const dest = path.join(root, 'variant-static');
    copyBaseStaticEntries({
      staticDir: path.join(root, 'apps/web/static'),
      destDir: dest
    });
    expect(fs.existsSync(path.join(dest, 'icons/pwa-192.png'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'web-tree-sitter.wasm'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'queries'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'licenses/old.txt'))).toBe(false);
  });

  it('online 静态目录：仅基础资产 + common licenses，无 grammars/queries/foreign/engines', () => {
    const dest = path.join(root, 'out-static-online');
    prepareVariantStaticAssets({
      repoRoot: root,
      env: {},
      variant: 'online',
      staticDir: dest,
      jsLicenseEntries: [jsEntry()]
    });
    expect(fs.existsSync(path.join(dest, 'icons/pwa-192.png'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'licenses/LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'licenses/js/fixture-pkg/provider-license.txt'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'queries'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'licenses/grammars'))).toBe(false);
  });

  it('offline 静态目录：core grammar/queries 过滤落盘 + 全量 licenses；gpl/exclude 不入', () => {
    const dest = path.join(root, 'out-static-offline');
    prepareVariantStaticAssets({
      repoRoot: root,
      env: {},
      variant: 'offline',
      staticDir: dest,
      jsLicenseEntries: [jsEntry()]
    });
    expect(fs.existsSync(path.join(dest, 'grammars/alpha.wasm'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars/bravo.wasm'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'grammars/gpllang.wasm'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'grammars/excllang.wasm'))).toBe(false);
    const manifest = JSON.parse(fs.readFileSync(path.join(dest, 'grammars/manifest.json'), 'utf8'));
    expect(Object.keys(manifest.grammars)).toEqual(CORE_LANGS);
    expect(fs.existsSync(path.join(dest, 'queries/alpha/a.scm'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'queries/_typescript/helper.scm'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'queries/gpllang'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'queries/nunjucks'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'licenses/grammars/core/alpha/LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'licenses/engines/hpcc/LICENSE'))).toBe(true);
  });

  it('assembleVariantBuildAssets：offline 将 foreign-assets/engines 拷贝进 build；online 清空不产', () => {
    const buildDir = path.join(root, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    const offline = assembleVariantBuildAssets({
      repoRoot: root,
      env: {},
      variant: 'offline',
      buildDir
    });
    expect(fs.readFileSync(path.join(buildDir, 'foreign-assets/vendor/docx/a.js'), 'utf8')).toBe('foreign-js');
    expect(fs.existsSync(path.join(buildDir, 'engines/vega.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'engines/bytefield.mjs'))).toBe(false);
    expect(offline.foreign?.files).toBe(2);
    expect(offline.engines?.files).toBe(OFFLINE_ENGINE_IDS.length);

    // 再跑 online：不得残留离线资产
    const online = assembleVariantBuildAssets({
      repoRoot: root,
      env: {},
      variant: 'online',
      buildDir
    });
    expect(online.foreign).toBeNull();
    expect(fs.existsSync(path.join(buildDir, 'foreign-assets'))).toBe(false);
    expect(fs.existsSync(path.join(buildDir, 'engines'))).toBe(false);
  });

  it('copyOfflineRuntimeAssets 缺件时 fail-fast 附修复命令', () => {
    const buildDir = path.join(root, 'build');
    fs.rmSync(path.join(root, 'tools/offline-assets/out/engines/hpcc.mjs'));
    expect(() => copyOfflineRuntimeAssets({ repoRoot: root, env: {}, buildDir })).toThrow(
      FIX_COMMANDS.offlineEngines
    );
  });

  it('listFilesRecursive 拒绝符号链接目录环路（防无界递归）', () => {
    if (process.platform === 'win32') return;
    const loopRoot = path.join(root, 'list-loop');
    fs.mkdirSync(path.join(loopRoot, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(loopRoot, 'sub/a.txt'), 'a');
    fs.symlinkSync(path.join(loopRoot, 'sub'), path.join(loopRoot, 'sub/loop'), 'dir');
    expect(() => listFilesRecursive(loopRoot)).toThrow(/符号链接环路/);
  });

  it('prepareVariantStaticAssets 复用同一组 offline 计划（static / licenses 不再各跑一遍）', () => {
    const dest = path.join(root, 'out-static-offline-plans');
    const summary = prepareVariantStaticAssets({
      repoRoot: root,
      env: {},
      variant: 'offline',
      staticDir: dest,
      jsLicenseEntries: [jsEntry()]
    });
    expect(summary.offlinePlans?.grammarPlan.languages).toEqual(CORE_LANGS);
    expect(summary.offlinePlans?.queryPlan.languages).toEqual(['_typescript', 'alpha', 'bravo']);
    expect(summary.offlinePlans?.foreignPlan.files.length).toBe(2);
    expect(summary.offlinePlans?.enginesPlan.files.length).toBe(OFFLINE_ENGINE_IDS.length);
    // 复用计划调用 licenses/copy 仍产出一致产物
    writeVariantLicenses({
      repoRoot: root,
      env: {},
      variant: 'offline',
      destDir: path.join(root, 'out-licenses-reuse'),
      jsLicenseEntries: [jsEntry()],
      offlinePlans: summary.offlinePlans
    });
    expect(fs.existsSync(path.join(root, 'out-licenses-reuse/engines/hpcc/LICENSE'))).toBe(true);
    // 传入的离线计划被实际消费（不再各自重算）：只给 alpha 的 grammarPlan → 只复制 alpha 许可
    writeVariantLicenses({
      repoRoot: root,
      env: {},
      variant: 'offline',
      destDir: path.join(root, 'out-licenses-alpha-only'),
      jsLicenseEntries: [jsEntry()],
      offlinePlans: {
        ...summary.offlinePlans,
        grammarPlan: { ...summary.offlinePlans!.grammarPlan, languages: ['alpha'] }
      }
    });
    expect(fs.existsSync(path.join(root, 'out-licenses-alpha-only/grammars/core/alpha/LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'out-licenses-alpha-only/grammars/core/bravo'))).toBe(false);
    const buildDir = path.join(root, 'build-reuse');
    fs.mkdirSync(buildDir, { recursive: true });
    const reused = assembleVariantBuildAssets({
      repoRoot: root,
      env: {},
      variant: 'offline',
      buildDir,
      foreignPlan: summary.offlinePlans?.foreignPlan,
      enginesPlan: summary.offlinePlans?.enginesPlan
    });
    expect(reused.foreign?.files).toBe(2);
    expect(reused.engines?.files).toBe(OFFLINE_ENGINE_IDS.length);
  });
});

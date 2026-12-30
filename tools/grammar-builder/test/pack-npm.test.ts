import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync, appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  packNpm,
  packNpmSplit,
  main,
  NPM_FILES_FIELD,
  NPM_GPL_FILES_FIELD,
  NPM_PACKAGE_CLASSES,
  MANIFEST_ENTRY_BASE,
  DEFAULT_PACK_LIMIT_BYTES,
  DEFAULT_MIN_SPLIT_PACKS,
  DEFAULT_GPL_LIMIT_BYTES,
  LICENSE_DIR_LIMIT_BYTES,
  renderLicensesReadme,
} from '../pack-npm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

interface PkgJson {
  name: string;
  version: string;
  private: boolean;
  files: string[];
  license: string;
  description: string;
  repository?: string | { url: string };
}
interface PackedManifest {
  note: string;
  grammars: Record<string, { file: string; abi: number | null; sha256: string; aliases: string[]; base?: string }>;
}

/**
 * 许可分类 fixture：按语言造 index.json + licenses/<lang>/LICENSE(+canonical) + core manifest +
 * notices 固定文件 + 源树（out/grammars/<lang>/）+ languages.toml（上游 git/rev）。
 * core 语言为 MIT、gpl 语言为 GPL-3.0-or-later 且 licenseMismatch=true（附 canonical 伴生全文）。
 */
function writeLicenseMetadata(dir: string, { core, gpl = [], exclude = [] }: { core: string[]; gpl?: string[]; exclude?: string[] }) {
  const licensesDir = path.join(dir, 'grammar-licenses');
  mkdirSync(licensesDir, { recursive: true });
  const entries: Record<string, unknown>[] = [];
  for (const lang of core) {
    mkdirSync(path.join(licensesDir, lang), { recursive: true });
    writeFileSync(path.join(licensesDir, lang, 'LICENSE'), `${lang} upstream license text\n`);
    entries.push({
      grammar: lang,
      class: 'core',
      license: 'MIT',
      declaredLicense: 'MIT',
      notes: null,
      reason: null,
      licenseFile: `server/grammar-licenses/${lang}/LICENSE`,
      canonicalCompanionFile: null,
      licenseSource: 'upstream',
      licenseMismatch: false,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/MIT.txt',
      canonicalLicenseNote: null,
      upstreamFile: `${lang}/LICENSE`,
      fallbackReason: null,
    });
  }
  for (const lang of gpl) {
    mkdirSync(path.join(licensesDir, lang), { recursive: true });
    writeFileSync(path.join(licensesDir, lang, 'LICENSE'), `${lang} upstream license text\n`);
    writeFileSync(path.join(licensesDir, lang, 'LICENSE-canonical.txt'), `${lang} canonical GPL full text\n`);
    entries.push({
      grammar: lang,
      class: 'gpl',
      license: 'GPL-3.0-or-later',
      declaredLicense: 'GPL-3.0-or-later',
      notes: 'fixture gpl',
      reason: null,
      licenseFile: `server/grammar-licenses/${lang}/LICENSE`,
      canonicalCompanionFile: `server/grammar-licenses/${lang}/LICENSE-canonical.txt`,
      licenseSource: 'upstream',
      licenseMismatch: true,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/GPL-3.0-only.txt',
      canonicalLicenseNote: null,
      upstreamFile: `${lang}/LICENSE`,
      fallbackReason: null,
    });
  }
  for (const lang of exclude) {
    entries.push({
      grammar: lang,
      class: 'exclude',
      license: null,
      declaredLicense: '',
      notes: null,
      reason: 'fixture excluded: no license',
      licenseFile: null,
      canonicalCompanionFile: null,
      licenseSource: 'none',
      licenseMismatch: false,
      canonicalTemplateFile: null,
      canonicalLicenseNote: 'excluded from distribution: no license full text emitted',
      upstreamFile: null,
      fallbackReason: null,
    });
  }
  writeFileSync(path.join(licensesDir, 'index.json'), JSON.stringify({ schemaVersion: 1, grammars: entries }, null, 2));
  const coreManifest = path.join(dir, 'grammars-core-manifest.json');
  writeFileSync(
    coreManifest,
    JSON.stringify({
      note: 'fixture core manifest',
      generatedAt: '2026-10-10T00:00:00.000Z',
      grammars: core.map((name) => ({ name, dir: name, subpath: '', cSymbol: `tree_sitter_${name}`, queries: true })),
    }),
  );
  const thirdPartyNotices = path.join(dir, 'THIRD_PARTY_NOTICES.md');
  writeFileSync(thirdPartyNotices, '# Third-Party Notices\n\nfixture notices\n');
  const licenseReadme = path.join(dir, 'LICENSE-README.md');
  writeFileSync(licenseReadme, '# MPL-2.0 modification notice\n\nfixture license readme\n');
  const mplFile = path.join(dir, 'MPL-2.0.txt');
  writeFileSync(mplFile, 'Mozilla Public License Version 2.0\n\nfixture MPL text\n');
  const sourcesDir = path.join(dir, 'grammars-out');
  const tomlLines = ['# fixture languages.toml'];
  const allLangs = [...core, ...gpl];
  for (const [i, lang] of allLangs.entries()) {
    mkdirSync(path.join(sourcesDir, lang, 'src'), { recursive: true });
    writeFileSync(path.join(sourcesDir, lang, 'grammar.js'), `// ${lang} grammar.js\n`);
    writeFileSync(path.join(sourcesDir, lang, 'src', 'parser.c'), `// ${lang} parser.c\n`);
    writeFileSync(path.join(sourcesDir, lang, 'LICENSE'), `${lang} upstream license text\n`);
    const rev = String(i + 1).repeat(40).slice(0, 40);
    tomlLines.push(
      '',
      '[[grammar]]',
      `name = "${lang}"`,
      `source = { git = "https://github.com/example/tree-sitter-${lang}", rev = "${rev}", subpath = "" }`,
    );
  }
  const languagesToml = path.join(dir, 'languages.toml');
  writeFileSync(languagesToml, tomlLines.join('\n') + '\n');
  return { licensesDir, coreManifest, thirdPartyNotices, licenseReadme, mplFile, sourcesDir, languagesToml };
}

function sha256Of(buf: Buffer | Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * fixture：临时目录造 3 个假 wasm（2 core：javascript/swift + 1 gpl：jq）+ 假 manifest +
 * queries（javascript/c/jq）+ 许可分类元数据 + 带 repository 的根 package.json 替身。
 * options.exclude 追加 groovy（class=exclude）用于断言排除。
 */
function fixture(options: { exclude?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-pack-'));
  const exclude = options.exclude ? ['groovy'] : [];
  const coreLangs = ['javascript', 'swift'];
  const gplLangs = ['jq'];
  const grammars = path.join(dir, 'grammars-src');
  mkdirSync(grammars);
  writeFileSync(path.join(grammars, 'javascript.wasm'), Buffer.from([1, 2, 3, 4]));
  writeFileSync(path.join(grammars, 'swift.wasm'), Buffer.from([9, 8, 7, 6, 5]));
  writeFileSync(path.join(grammars, 'jq.wasm'), Buffer.from([6, 6, 6]));
  const manifestGrammars: Record<string, unknown> = {
    javascript: { file: 'javascript.wasm', abi: null, sha256: 'a'.repeat(64), aliases: ['js'] },
    swift: { file: 'swift.wasm', abi: null, sha256: 'b'.repeat(64), aliases: [] },
    jq: { file: 'jq.wasm', abi: null, sha256: 'c'.repeat(64), aliases: [] },
  };
  if (options.exclude) {
    writeFileSync(path.join(grammars, 'groovy.wasm'), Buffer.from([7, 7]));
    manifestGrammars.groovy = { file: 'groovy.wasm', abi: null, sha256: 'd'.repeat(64), aliases: [] };
  }
  writeFileSync(
    path.join(grammars, 'manifest.json'),
    JSON.stringify({
      note: 'fixture manifest',
      generatedAt: '2026-10-10T00:00:00.000Z',
      source: 'self-built',
      grammars: manifestGrammars,
    }),
  );
  const queries = path.join(dir, 'queries-src');
  mkdirSync(path.join(queries, 'javascript'), { recursive: true });
  mkdirSync(path.join(queries, 'c'), { recursive: true });
  mkdirSync(path.join(queries, 'jq'), { recursive: true });
  writeFileSync(path.join(queries, 'javascript', 'highlights.scm'), '; js highlights');
  writeFileSync(path.join(queries, 'javascript', 'injections.scm'), '; js injections');
  writeFileSync(path.join(queries, 'c', 'highlights.scm'), '; c highlights');
  writeFileSync(path.join(queries, 'jq', 'highlights.scm'), '; jq highlights');
  if (options.exclude) {
    mkdirSync(path.join(queries, 'groovy'), { recursive: true });
    writeFileSync(path.join(queries, 'groovy', 'highlights.scm'), '; groovy highlights');
  }
  const repoPkgJson = path.join(dir, 'repo-pkg.json');
  writeFileSync(repoPkgJson, JSON.stringify({ name: 'vviewer', repository: 'https://github.com/x/vviewer' }));
  const meta = writeLicenseMetadata(dir, { core: coreLangs, gpl: gplLangs, exclude });
  return { dir, grammars, queries, repoPkgJson, ...meta, outDir: path.join(dir, 'dist-npm') };
}

/** 测试内独立重走 outDir（与实现各自的遍历互为对照） */
function walkOut(dir: string): { file: string; bytes: number }[] {
  const out: { file: string; bytes: number }[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkOut(p));
    else out.push({ file: p, bytes: statSync(p).size });
  }
  return out;
}

const ARGS = (f: ReturnType<typeof fixture>) => ({
  grammarsDir: f.grammars,
  queriesDir: f.queries,
  outDir: f.outDir,
  name: '@scope/vviewer-grammars-full',
  version: '1.2.3',
  repoPkgJson: f.repoPkgJson,
  licensesDir: f.licensesDir,
  coreManifest: f.coreManifest,
  grammarSourcesDir: f.sourcesDir,
  languagesToml: f.languagesToml,
  thirdPartyNotices: f.thirdPartyNotices,
  licenseReadme: f.licenseReadme,
  mplFile: f.mplFile,
});

const CORE_FILES = ['grammars', 'queries', 'GRAMMAR_LICENSES.md', 'LICENSES/', 'THIRD_PARTY_NOTICES.md', 'LICENSE-README.md', 'MPL-2.0.txt'];
const GPL_FILES = [...CORE_FILES, 'SOURCE', 'SOURCE-MANIFEST.json'];

describe('packNpm（npm 单包布局：manifest 与 wasm 同目录的统一 base 契约）', () => {
  it('布局：outDir/grammars/manifest.json（包根无 manifest.json）+ grammars/*.wasm + queries/<dir>/*.scm + 包根许可/索引文件；wasm 字节原样拷贝；core 默认排除 gpl', () => {
    const f = fixture();
    packNpm(ARGS(f));
    // manifest 在 grammars/ 内、不在包根（布局契约：客户端 manifest URL 与 wasm URL 同 base）
    expect(existsSync(path.join(f.outDir, 'grammars', 'manifest.json'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'manifest.json'))).toBe(false);
    expect(readdirSync(path.join(f.outDir, 'grammars')).sort()).toEqual(['javascript.wasm', 'manifest.json', 'swift.wasm']);
    expect(readdirSync(f.outDir).sort()).toEqual([
      'GRAMMAR_LICENSES.md',
      'LICENSE-README.md',
      'LICENSES',
      'MPL-2.0.txt',
      'README.md',
      'THIRD_PARTY_NOTICES.md',
      'grammars',
      'package.json',
      'queries',
    ]);
    expect(existsSync(path.join(f.outDir, 'queries', 'javascript', 'highlights.scm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'queries', 'javascript', 'injections.scm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'queries', 'c', 'highlights.scm'))).toBe(true);
    // gpl 语言的 wasm/manifest/queries 不进 core 包
    expect(existsSync(path.join(f.outDir, 'grammars', 'jq.wasm'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'queries', 'jq'))).toBe(false);
    const m = JSON.parse(readFileSync(path.join(f.outDir, 'grammars', 'manifest.json'), 'utf8')) as PackedManifest;
    expect(Object.keys(m.grammars).sort()).toEqual(['javascript', 'swift']);
    // wasm 内容逐字节一致
    expect(readFileSync(path.join(f.outDir, 'grammars', 'javascript.wasm'))).toEqual(Buffer.from([1, 2, 3, 4]));
  });

  it('返回值：files/bytes 覆盖包内全部文件（package.json + 许可/通知 + README + manifest + wasm + queries）', () => {
    const f = fixture();
    const r = packNpm(ARGS(f)) as { files: number; bytes: number };
    const walked = walkOut(f.outDir);
    expect(r.files).toBe(walked.length);
    // package.json + README + GRAMMAR_LICENSES.md + LICENSES/README + 2 LICENSES/<lang>/LICENSE +
    // THIRD_PARTY_NOTICES + LICENSE-README + MPL-2.0 + manifest + 2 wasm + 3 scm = 15
    expect(r.files).toBe(15);
    expect(r.bytes).toBe(walked.reduce((s, x) => s + x.bytes, 0));
  });

  it('package.json：name/version/files(core 固定白名单)/private false/license/description/repository（从根 package.json 读出）', () => {
    const f = fixture();
    packNpm(ARGS(f));
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson;
    expect(pkg.name).toBe('@scope/vviewer-grammars-full');
    expect(pkg.version).toBe('1.2.3');
    expect(pkg.files).toEqual(CORE_FILES);
    expect(NPM_FILES_FIELD).toEqual(CORE_FILES);
    expect(NPM_GPL_FILES_FIELD).toEqual(GPL_FILES);
    expect(NPM_PACKAGE_CLASSES).toEqual(['core', 'gpl']);
    expect(pkg.private).toBe(false);
    expect(pkg.license).toBe('SEE LICENSE IN GRAMMAR_LICENSES.md');
    expect(pkg.description).toContain('grammar wasm');
    expect(pkg.repository).toBe('https://github.com/x/vviewer');
  });

  it('许可文件随包：包根 GRAMMAR_LICENSES.md 为指向 LICENSES/ 的过滤索引（不含 gpl）；LICENSES/<lang>/LICENSE 逐字节复制；固定 notices 随包', () => {
    const f = fixture();
    packNpm(ARGS(f));
    const indexMd = readFileSync(path.join(f.outDir, 'GRAMMAR_LICENSES.md'), 'utf8');
    expect(indexMd).toContain('javascript');
    expect(indexMd).toContain('swift');
    expect(indexMd).toContain('LICENSES/javascript/LICENSE');
    expect(indexMd).not.toContain('jq');
    expect(readFileSync(path.join(f.outDir, 'LICENSES', 'javascript', 'LICENSE'))).toEqual(
      readFileSync(path.join(f.licensesDir, 'javascript', 'LICENSE')),
    );
    expect(readFileSync(path.join(f.outDir, 'THIRD_PARTY_NOTICES.md'))).toEqual(readFileSync(f.thirdPartyNotices));
    expect(readFileSync(path.join(f.outDir, 'LICENSE-README.md'))).toEqual(readFileSync(f.licenseReadme));
    expect(readFileSync(path.join(f.outDir, 'MPL-2.0.txt'))).toEqual(readFileSync(f.mplFile));
    expect(existsSync(path.join(f.outDir, 'LICENSES', 'README.md'))).toBe(true);
  });

  it('manifest 每条 entry 注 base "./"（同目录相对；layer.base 消费时覆写，仅独立消费可读）且其余字段保留', () => {
    const f = fixture();
    packNpm(ARGS(f));
    expect(MANIFEST_ENTRY_BASE).toBe('./');
    const m = JSON.parse(readFileSync(path.join(f.outDir, 'grammars', 'manifest.json'), 'utf8')) as PackedManifest;
    expect(m.note).toBe('fixture manifest');
    for (const [lang, g] of Object.entries(m.grammars)) {
      expect(g.base, `${lang}.base`).toBe('./');
    }
    expect(m.grammars.javascript!.file).toBe('javascript.wasm');
    expect(m.grammars.javascript!.aliases).toEqual(['js']);
    expect(m.grammars.javascript!.sha256).toBe('a'.repeat(64));
    expect(m.grammars.swift!.base).toBe('./');
  });

  it('根 package.json 无 repository 字段时优雅省略（不写 undefined/null）', () => {
    const f = fixture();
    const noRepoPkg = path.join(f.dir, 'no-repo.json');
    writeFileSync(noRepoPkg, JSON.stringify({ name: 'vviewer' }));
    packNpm({ ...ARGS(f), repoPkgJson: noRepoPkg });
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson;
    expect('repository' in pkg).toBe(false);
  });
});

describe('packNpm 异常路径（publish 前即失败，不产出残包）', () => {
  it('空 grammarsDir：目录不存在 / 目录存在但无 *.wasm / 有 wasm 无 manifest，均抛错', () => {
    const f = fixture();
    expect(() => packNpm({ ...ARGS(f), grammarsDir: path.join(f.dir, 'nope') })).toThrow(/grammarsDir/);
    const empty = path.join(f.dir, 'empty-grammars');
    mkdirSync(empty);
    expect(() => packNpm({ ...ARGS(f), grammarsDir: empty })).toThrow(/wasm/);
    const noManifest = path.join(f.dir, 'no-manifest');
    mkdirSync(noManifest);
    writeFileSync(path.join(noManifest, 'a.wasm'), Buffer.from([1]));
    expect(() => packNpm({ ...ARGS(f), grammarsDir: noManifest })).toThrow(/manifest/);
  });

  it('manifest 引用的 wasm 缺失抛错（条目与文件不一致 = 残包，打包期拦截）', async () => {
    const f = fixture();
    const broken = path.join(f.dir, 'broken-grammars');
    mkdirSync(broken);
    writeFileSync(path.join(broken, 'javascript.wasm'), Buffer.from([1]));
    writeFileSync(
      path.join(broken, 'manifest.json'),
      JSON.stringify({ grammars: { javascript: { file: 'javascript.wasm' }, swift: { file: 'swift.wasm' } } }),
    );
    expect(() => packNpm({ ...ARGS(f), grammarsDir: broken })).toThrow(/swift\.wasm/);
  });

  it('queriesDir 不存在 / name 或 version 缺失，抛错；旧 licenseFile 输入已不再消费', () => {
    const f = fixture();
    expect(() => packNpm({ ...ARGS(f), queriesDir: path.join(f.dir, 'nope') })).toThrow(/queriesDir/);
    expect(() => packNpm({ ...ARGS(f), licenseFile: path.join(f.dir, 'nope.md') } as never)).not.toThrow();
    expect(() => packNpm({ ...ARGS(f), name: '' })).toThrow(/name/);
    expect(() => packNpm({ ...ARGS(f), version: '' })).toThrow(/version/);
    expect(() => packNpm({ ...ARGS(f), outDir: '' })).toThrow(/outDir/);
  });

  it('queries 拷贝过滤非 scm（ledger H8）：queries/ 混入的非 .scm 资产不进包、目录层级保持；core 包过滤 gpl/exclude 查询目录', () => {
    const f = fixture({ exclude: true });
    writeFileSync(path.join(f.queries, 'javascript', 'README.md'), 'not a scm asset');
    packNpm(ARGS(f));
    expect(existsSync(path.join(f.outDir, 'queries', 'javascript', 'README.md'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'queries', 'javascript', 'highlights.scm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'queries', 'c', 'highlights.scm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'queries', 'jq'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'queries', 'groovy'))).toBe(false);
  });

  it('outDir 已含打包产物 fail-fast（ledger H8）：package.json 在场即拒跑（脚本不清理，防陈旧混包）', () => {
    const f = fixture();
    mkdirSync(f.outDir, { recursive: true });
    writeFileSync(path.join(f.outDir, 'package.json'), '{"stale":true}');
    expect(() => packNpm(ARGS(f))).toThrow(/outDir 非空/);
  });
});

describe('main()（CLI 入口：Task 5 publish job 经 env 驱动）', () => {
  it('env 三件套（VV_NPM_PACKAGE_NAME/VERSION/OUT）+ 输入路径 env 覆盖 → 打包成功；缺 env 报错指名缺失项', async () => {
    const f = fixture();
    const r = (await main({
      VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-full',
      VV_NPM_PACKAGE_VERSION: '1.2.3',
      VV_NPM_OUT: f.outDir,
      VV_GRAMMARS_OUT: f.grammars,
      VV_QUERIES_DIR: f.queries,
      VV_NPM_LICENSES_DIR: f.licensesDir,
      VV_NPM_CORE_MANIFEST: f.coreManifest,
      VV_THIRD_PARTY_NOTICES: f.thirdPartyNotices,
      VV_LICENSE_README: f.licenseReadme,
      VV_MPL_FILE: f.mplFile,
    })) as { files: number; bytes: number };
    expect(r.files).toBe(15);
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson;
    expect(pkg.name).toBe('@scope/vviewer-grammars-full');
    expect(pkg.version).toBe('1.2.3');
    expect(existsSync(path.join(f.outDir, 'GRAMMAR_LICENSES.md'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'LICENSES', 'README.md'))).toBe(true);
    await expect(main({})).rejects.toThrow(/VV_NPM_PACKAGE_NAME/);
  });

  it('默认输入路径指向仓库现势资产（apps/web/static/grammars 与 packages/vviewer-highlight/assets/queries）', async () => {
    const { resolvePathsFrom } = await import('../pack-npm.mjs');
    const p = resolvePathsFrom({}) as Record<string, string>;
    expect(p.grammarsDir).toBe(path.join(repoRoot, 'apps/web/static/grammars'));
    expect(p.queriesDir).toBe(path.join(repoRoot, 'packages/vviewer-highlight/assets/queries'));
    expect(p.repoPkgJson).toBe(path.join(repoRoot, 'package.json'));
    expect(p.packageClass).toBe('core');
    expect(p.licensesDir).toBe(path.join(repoRoot, 'server/grammar-licenses'));
    expect(p.coreManifest).toBe(path.join(repoRoot, 'server/grammars-core-manifest.json'));
    expect(p.grammarSourcesDir).toBe(path.join(repoRoot, 'tools/grammar-builder/out/grammars'));
    expect(p.languagesToml).toBe(path.join(repoRoot, 'tools/grammar-builder/languages.toml'));
    expect(p.thirdPartyNotices).toBe(path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'));
    expect(p.licenseReadme).toBe(path.join(repoRoot, 'packages/vviewer-highlight/assets/LICENSE-README.md'));
    expect(p.mplFile).toBe(path.join(repoRoot, 'packages/vviewer-highlight/assets/MPL-2.0.txt'));
  });

  it('env 注入覆写（publish-npm artifact 解包路径：VV_GRAMMARS_OUT/VV_QUERIES_DIR 等）', async () => {
    const { resolvePathsFrom } = await import('../pack-npm.mjs');
    const p = resolvePathsFrom({
      VV_GRAMMARS_OUT: '/art/grammars',
      VV_QUERIES_DIR: '/art/queries',
      VV_NPM_PACKAGE_CLASS: 'gpl',
      VV_NPM_LICENSES_DIR: '/art/grammar-licenses',
      VV_NPM_CORE_MANIFEST: '/art/grammars-core-manifest.json',
      VV_GRAMMAR_SOURCES: '/art/sources',
      VV_LANGUAGES_TOML: '/art/languages.toml',
    }) as Record<string, string>;
    expect(p.grammarsDir).toBe('/art/grammars');
    expect(p.queriesDir).toBe('/art/queries');
    expect(p.packageClass).toBe('gpl');
    expect(p.licensesDir).toBe('/art/grammar-licenses');
    expect(p.coreManifest).toBe('/art/grammars-core-manifest.json');
    expect(p.grammarSourcesDir).toBe('/art/sources');
    expect(p.languagesToml).toBe('/art/languages.toml');
  });
});

describe('packNpm contentHash（发布去重门的内容寻址哈希）', () => {
  it('contentHash：16 hex 入 package.json', () => {
    const f = fixture();
    packNpm(ARGS(f));
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson & {
      contentHash: string;
    };
    expect(pkg.contentHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('确定性：generatedAt 差异不影响哈希（manifest 唯一非稳定字段被归一）', () => {
    const f1 = fixture();
    const r1 = packNpm(ARGS(f1));
    const f2 = fixture();
    const m2 = path.join(f2.grammars, 'manifest.json');
    const parsed = JSON.parse(readFileSync(m2, 'utf8')) as { generatedAt: string };
    parsed.generatedAt = '2099-01-01T00:00:00.000Z';
    writeFileSync(m2, JSON.stringify(parsed));
    const r2 = packNpm(ARGS(f2));
    expect(r2.contentHash).toBe(r1.contentHash);
  });

  it('敏感性：wasm 字节变化 → 哈希变化', () => {
    const f1 = fixture();
    const r1 = packNpm(ARGS(f1));
    const f2 = fixture();
    writeFileSync(path.join(f2.grammars, 'javascript.wasm'), Buffer.from([1, 2, 3, 4, 255]));
    const r2 = packNpm(ARGS(f2));
    expect(r2.contentHash).not.toBe(r1.contentHash);
  });

  it('敏感性：manifest 侧变化（条目 sha256/aliases）→ 哈希变化（评审 minor：数组 replacer 逐层过滤致条目未进哈希，manifest-only 变更被误判为零变化）', () => {
    const f1 = fixture();
    const r1 = packNpm(ARGS(f1));
    const f2 = fixture();
    const m2 = path.join(f2.grammars, 'manifest.json');
    const parsed = JSON.parse(readFileSync(m2, 'utf8')) as {
      grammars: Record<string, { sha256?: string; aliases?: string[] }>;
    };
    // 条目级变更（wasm 字节不变，仅 manifest 侧的 sha256 变化）
    const first = Object.keys(parsed.grammars)[0]!;
    parsed.grammars[first]!.sha256 = 'f'.repeat(64);
    writeFileSync(m2, JSON.stringify(parsed));
    const r2 = packNpm(ARGS(f2));
    expect(r2.contentHash).not.toBe(r1.contentHash);
  });

  it('同 outDir 先拆分子包再打全量包：全量 contentHash/files/bytes 不被 p1..pN 污染，与干净目录全量一致', () => {
    const f = fixture();
    const splitResults = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never);
    expect(splitResults.length).toBeGreaterThan(0);
    expect(existsSync(path.join(f.outDir, 'p1', 'package.json'))).toBe(true);
    const rMixed = packNpm(ARGS(f));
    const clean = fixture();
    const rClean = packNpm(ARGS(clean));
    expect(rMixed.contentHash).toBe(rClean.contentHash);
    expect(rMixed.files).toBe(rClean.files);
    expect(rMixed.bytes).toBe(rClean.bytes);
  });
});

/* ---------------------------------- 拆分模式 ---------------------------------- */

const MB = 1024 * 1024;

interface SplitResult {
  outDir: string;
  name: string;
  contentHash: string;
  bytes: number;
  langs: string[];
}

/**
 * 定长 wasm fixture（拆分用）：sizes lang→wasm 字节数（大件任意放大，单包 fixture() 先例），
 * 每语言 queries/<lang>/highlights.scm 一个小 .scm。同一临时目录，用例尾清理。
 */
function fixtureSized(sizes: Record<string, number>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-split-'));
  const grammars = path.join(dir, 'grammars-src');
  mkdirSync(grammars);
  const entries: Record<string, { file: string; abi: null; sha256: string; aliases: string[] }> = {};
  for (const [lang, size] of Object.entries(sizes)) {
    writeFileSync(path.join(grammars, `${lang}.wasm`), Buffer.alloc(size, 1));
    entries[lang] = { file: `${lang}.wasm`, abi: null, sha256: 'a'.repeat(64), aliases: [] };
  }
  writeFileSync(
    path.join(grammars, 'manifest.json'),
    JSON.stringify({
      note: 'fixture manifest',
      generatedAt: '2026-10-10T00:00:00.000Z',
      source: 'self-built',
      grammars: entries,
    }),
  );
  const queries = path.join(dir, 'queries-src');
  for (const lang of Object.keys(sizes)) {
    mkdirSync(path.join(queries, lang), { recursive: true });
    writeFileSync(path.join(queries, lang, 'highlights.scm'), '; q; q; q; q');
  }
  const repoPkgJson = path.join(dir, 'repo-pkg.json');
  writeFileSync(repoPkgJson, JSON.stringify({ name: 'vviewer', repository: 'https://github.com/x/vviewer' }));
  const meta = writeLicenseMetadata(dir, { core: Object.keys(sizes) });
  return { dir, grammars, queries, repoPkgJson, ...meta, outDir: path.join(dir, 'dist-npm') };
}

const SPLIT_ARGS = (f: ReturnType<typeof fixtureSized>, packLimitBytes?: number, minPacks?: number) => ({
  grammarsDir: f.grammars,
  queriesDir: f.queries,
  outDir: f.outDir,
  name: '@scope/vviewer-grammars-full',
  version: '1.2.3',
  repoPkgJson: f.repoPkgJson,
  licensesDir: f.licensesDir,
  coreManifest: f.coreManifest,
  grammarSourcesDir: f.sourcesDir,
  languagesToml: f.languagesToml,
  thirdPartyNotices: f.thirdPartyNotices,
  licenseReadme: f.licenseReadme,
  mplFile: f.mplFile,
  ...(packLimitBytes !== undefined ? { packLimitBytes } : {}),
  // 存量用例传 minPacks:1 = 纯 FFD 语义（永不触发保底细分）；保底语义由专测覆盖
  ...(minPacks !== undefined ? { minPacks } : {}),
});

/** main(env) 的公共 env 夹具（全部输入路径走临时 fixture，零依赖仓库生成物） */
function packEnv(f: {
  grammars: string;
  queries: string;
  outDir: string;
  licensesDir: string;
  coreManifest: string;
  sourcesDir: string;
  languagesToml: string;
  thirdPartyNotices: string;
  licenseReadme: string;
  mplFile: string;
}) {
  return {
    VV_GRAMMARS_OUT: f.grammars,
    VV_QUERIES_DIR: f.queries,
    VV_NPM_OUT: f.outDir,
    VV_NPM_LICENSES_DIR: f.licensesDir,
    VV_NPM_CORE_MANIFEST: f.coreManifest,
    VV_GRAMMAR_SOURCES: f.sourcesDir,
    VV_LANGUAGES_TOML: f.languagesToml,
    VV_THIRD_PARTY_NOTICES: f.thirdPartyNotices,
    VV_LICENSE_README: f.licenseReadme,
    VV_MPL_FILE: f.mplFile,
  };
}

describe('packNpmSplit（拆分模式：FFD 装箱 + 保底包数均衡细分，门禁两段语义）', () => {
  it('门禁第 1 段——单件前提：单语言载荷（wasm+queries）> packLimitBytes 整体抛错，不产任何包（{60,30,0.1}MB @40MB）', () => {
    const f = fixtureSized({ langA: 60 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      expect(() => packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never)).toThrow(/单语言载荷.*langA/);
      // fail-fast：装箱前预检，未触任何写盘
      expect(existsSync(f.outDir)).toBe(false);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('门禁第 2 段——装箱门禁 + FFD 均衡：{35,30,0.1}MB @40MB → N=2，每包总字节 ≤ 阈值，成员分布=FFD 真实产出', () => {
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      expect(results).toHaveLength(2);
      // 每包解包总字节 ≤ 阈值——门禁第 2 段全部包逐一断言，无例外（walkOut 实测含 package.json 的保守口径）
      for (const r of results) {
        const walked = walkOut(r.outDir);
        expect(walked.reduce((s, x) => s + x.bytes, 0)).toBeLessThanOrEqual(40 * MB);
      }
      // 成员分布按 FFD 确定性真实产出：35MB 开包 1，30MB 放不下开包 2，0.1MB 回填首个能容纳的包（35+0.1=35.1≤40）
      // ——勿写「大件独占」反期望（FFD 回填语义必然把后续小件塞进首个能容纳的包）
      expect(results[0].langs).toEqual(['langA', 'langC']);
      expect(results[1].langs).toEqual(['langB']);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('每包布局与单包契约同构：manifest 键集==包内 wasm 文件集 + 顶层元数据/base 同源 + 包根条目同单包 + queries 跟随语言所在子包', () => {
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      for (const r of results) {
        // manifest 在 grammars/ 内（与 wasm 同目录布局契约），键集与包内 wasm 文件集一致（dangling 断言，单包先例同源）
        expect(existsSync(path.join(r.outDir, 'grammars', 'manifest.json'))).toBe(true);
        expect(existsSync(path.join(r.outDir, 'manifest.json'))).toBe(false);
        const m = JSON.parse(readFileSync(path.join(r.outDir, 'grammars', 'manifest.json'), 'utf8')) as PackedManifest;
        const wasmFiles = readdirSync(path.join(r.outDir, 'grammars')).filter((x) => x.endsWith('.wasm')).sort();
        expect(Object.keys(m.grammars).sort()).toEqual(wasmFiles.map((x) => x.replace(/\.wasm$/, '')).sort());
        // 顶层元数据与单包同源同值；每条 entry 注 base "./"
        expect(m.note).toBe('fixture manifest');
        for (const g of Object.values(m.grammars)) expect(g.base, `${r.name} entry.base`).toBe('./');
        // 包根条目同单包布局
        expect(readdirSync(r.outDir).sort()).toEqual([
          'GRAMMAR_LICENSES.md',
          'LICENSE-README.md',
          'LICENSES',
          'MPL-2.0.txt',
          'README.md',
          'THIRD_PARTY_NOTICES.md',
          'grammars',
          'package.json',
          'queries',
        ]);
      }
      // queries/<lang>/ 跟随语言所在子包（包1={langA,langC} 包2={langB}；跨包无该语言目录）
      expect(readdirSync(path.join(results[0].outDir, 'queries')).sort()).toEqual(['langA', 'langC']);
      expect(readdirSync(path.join(results[1].outDir, 'queries')).sort()).toEqual(['langB']);
      expect(existsSync(path.join(results[0].outDir, 'queries', 'langB'))).toBe(false);
      expect(existsSync(path.join(results[1].outDir, 'queries', 'langA'))).toBe(false);
      // queries 内容逐字节一致
      expect(readFileSync(path.join(results[1].outDir, 'queries', 'langB', 'highlights.scm'))).toEqual(Buffer.from('; q; q; q; q'));
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('聚合 hash 稳定：同输入两次运行全包 contentHash 序列逐字节相等；单语言内容变化仅影响其所在包 hash', () => {
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      const r1 = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      rmSync(f.outDir, { recursive: true, force: true });
      const r2 = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      expect(r2.map((x) => x.contentHash)).toEqual(r1.map((x) => x.contentHash));
      // 单语言内容变化（langA=35MB 件 → 包1）：仅其所在包 hash 变
      writeFileSync(path.join(f.grammars, 'langA.wasm'), Buffer.alloc(35 * MB, 2));
      rmSync(f.outDir, { recursive: true, force: true });
      const r3 = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      expect(r3[0].contentHash).not.toBe(r1[0].contentHash);
      expect(r3[1].contentHash).toBe(r1[1].contentHash);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('包名 p1..pN 连续、版本同 tag；contentHash 落各包 package.json', () => {
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      expect(results.map((r) => r.name)).toEqual(['@scope/vviewer-grammars-full-p1', '@scope/vviewer-grammars-full-p2']);
      for (const r of results) {
        const pkg = JSON.parse(readFileSync(path.join(r.outDir, 'package.json'), 'utf8')) as PkgJson & { contentHash: string };
        expect(pkg.version).toBe('1.2.3');
        expect(pkg.private).toBe(false);
        expect(pkg.contentHash).toMatch(/^[0-9a-f]{16}$/);
        expect(pkg.contentHash).toBe(r.contentHash);
      }
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('outDir fail-fast（H8 拆分同口径）：根目录已含 p* 子目录或单包产物 package.json 时拒跑', () => {
    const f = fixtureSized({ langA: 1024, langB: 1024 });
    try {
      mkdirSync(path.join(f.outDir, 'p1'), { recursive: true });
      expect(() => packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never)).toThrow(/outDir 非空/);
      const f2 = fixtureSized({ langA: 1024, langB: 1024 });
      mkdirSync(f2.outDir, { recursive: true });
      writeFileSync(path.join(f2.outDir, 'package.json'), '{"stale":true}');
      expect(() => packNpmSplit(SPLIT_ARGS(f2, 40 * MB, 1) as never)).toThrow(/outDir 非空/);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('保底包数（DEFAULT_MIN_SPLIT_PACKS=6）：FFD 产出不足时清空重装为「最轻能容包」均衡细分——8×100KB@1MB → 6 包、分布 [2,2,1,1,1,1]、每包 ≤ 阈值', () => {
    expect(DEFAULT_MIN_SPLIT_PACKS).toBe(6);
    const f = fixtureSized(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`lang${i + 1}`, 100 * 1024])));
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 1 * MB) as never) as SplitResult[];
      expect(results).toHaveLength(6);
      // 8 语言均衡细分：载荷同量级时逐个落最轻包 → 前 6 包各 1 件、余 2 件回填最轻的包 1/2
      expect(results.map((r) => r.langs.length)).toEqual([2, 2, 1, 1, 1, 1]);
      // 无交叠并集=全集
      const all = results.flatMap((r) => r.langs).sort();
      expect(all).toEqual(Array.from({ length: 8 }, (_, i) => `lang${i + 1}`).sort());
      expect(new Set(all).size).toBe(8);
      // 每包 ≤ 阈值（与门禁第 2 段同口径实测）
      for (const r of results) {
        expect(walkOut(r.outDir).reduce((s, x) => s + x.bytes, 0)).toBeLessThanOrEqual(1 * MB);
      }
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('语言数少于保底包数时退化为逐语言成包（target=min(minPacks, items)），声明漂移由 CI 装箱 fail-fast 兜底', () => {
    const f = fixtureSized({ langA: 1024, langB: 1024 });
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 40 * MB) as never) as SplitResult[];
      expect(results).toHaveLength(2);
      expect(results.map((r) => r.langs.length)).toEqual([1, 1]);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('容量超限自然加包：FFD 产出 ≥ minPacks 时保持原装箱不动——7×3MB@4MB、minPacks=6 → 7 包', () => {
    const f = fixtureSized(Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`lang${i + 1}`, 3 * MB])));
    try {
      const results = packNpmSplit(SPLIT_ARGS(f, 4 * MB, 6) as never) as SplitResult[];
      expect(results).toHaveLength(7);
      for (const r of results) expect(r.langs).toHaveLength(1);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('保底均衡装箱放不下即抛错（fail-fast 不产任何包）：单语言 1MB-500B @1MB、minPacks=6 → /保底.*放不下/', () => {
    const f = fixtureSized({ langA: 1 * MB - 500 });
    try {
      expect(() => packNpmSplit(SPLIT_ARGS(f, 1 * MB, 6) as never)).toThrow(/保底.*放不下/);
      // fail-fast：装配前抛错，未触任何写盘
      expect(existsSync(f.outDir)).toBe(false);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('VV_NPM_SPLIT_MIN_PACKS env 覆写：main() 拆分走保底包数，非法值报错', async () => {
    const f = fixtureSized(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`lang${i + 1}`, 100 * 1024])));
    try {
      const results = (await main({
        VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-full',
        VV_NPM_PACKAGE_VERSION: '1.2.3',
        VV_NPM_SPLIT: '1',
        VV_NPM_SPLIT_LIMIT_MB: '1',
        VV_NPM_SPLIT_MIN_PACKS: '6',
        ...packEnv(f),
      })) as SplitResult[];
      expect(results).toHaveLength(6);
      // 非法值 fail-fast（env 校验先于装箱，outDir 内容不构成干扰）
      await expect(
        main({
          VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-full',
          VV_NPM_PACKAGE_VERSION: '1.2.3',
          VV_NPM_SPLIT: '1',
          VV_NPM_SPLIT_MIN_PACKS: '0',
          ...packEnv(f),
        }),
      ).rejects.toThrow(/VV_NPM_SPLIT_MIN_PACKS 非法/);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('生产缺省 packLimitBytes=50MB（DEFAULT_PACK_LIMIT_BYTES）；main() 经 VV_NPM_SPLIT=1 + VV_NPM_SPLIT_LIMIT_MB env 驱动拆分', async () => {
    expect(DEFAULT_PACK_LIMIT_BYTES).toBe(50 * 1024 * 1024);
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB, langC: 100 * 1024 });
    try {
      const results = (await main({
        VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-full',
        VV_NPM_PACKAGE_VERSION: '1.2.3',
        VV_NPM_SPLIT: '1',
        VV_NPM_SPLIT_LIMIT_MB: '40',
        // minPacks 覆写 1 = 纯 FFD 语义（本用例测拆分驱动面，保底细分由专测覆盖）
        VV_NPM_SPLIT_MIN_PACKS: '1',
        ...packEnv(f),
      })) as SplitResult[];
      expect(results).toHaveLength(2);
      expect(existsSync(path.join(f.outDir, 'p1', 'package.json'))).toBe(true);
      expect(existsSync(path.join(f.outDir, 'p2', 'package.json'))).toBe(true);
      expect(existsSync(path.join(f.outDir, 'package.json'))).toBe(false);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });
});

/* ----------------------- core / GPL 拆包与许可/源码随包 ----------------------- */

const GPL_ARGS = (f: ReturnType<typeof fixture>) => ({
  ...ARGS(f),
  packageClass: 'gpl',
  name: '@scope/vviewer-grammars-gpl',
});

describe('packNpm 按 class 拆包：core 过滤 gpl/exclude + 许可全文随包', () => {
  it('core 默认：产物不含 gpl/exclude（wasm/manifest/queries/LICENSES），含 LICENSES/ 与固定 notices；LICENSES/README.md 在场', () => {
    const f = fixture({ exclude: true });
    packNpm(ARGS(f));
    const m = JSON.parse(readFileSync(path.join(f.outDir, 'grammars', 'manifest.json'), 'utf8')) as PackedManifest;
    expect(Object.keys(m.grammars).sort()).toEqual(['javascript', 'swift']);
    expect(existsSync(path.join(f.outDir, 'grammars', 'jq.wasm'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'grammars', 'groovy.wasm'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'queries', 'jq'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'queries', 'groovy'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'LICENSES', 'jq'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'LICENSES', 'groovy'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'SOURCE'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'SOURCE-MANIFEST.json'))).toBe(false);
    expect(readdirSync(path.join(f.outDir, 'LICENSES')).sort()).toEqual(['README.md', 'javascript', 'swift']);
    expect(readFileSync(path.join(f.outDir, 'LICENSES', 'javascript', 'LICENSE'))).toEqual(
      readFileSync(path.join(f.licensesDir, 'javascript', 'LICENSE')),
    );
    const licensesReadme = readFileSync(path.join(f.outDir, 'LICENSES', 'README.md'), 'utf8');
    expect(licensesReadme).toContain('javascript');
    expect(licensesReadme).not.toContain('jq');
  });

  it('core licenseMismatch 语言伴生 canonical 全文随包，GRAMMAR_LICENSES.md 索引同时列出', () => {
    const f = fixture();
    const idxPath = path.join(f.licensesDir, 'index.json');
    const idx = JSON.parse(readFileSync(idxPath, 'utf8')) as { grammars: Record<string, unknown>[] };
    const swift = idx.grammars.find((g) => g.grammar === 'swift')!;
    swift.licenseMismatch = true;
    swift.canonicalCompanionFile = 'server/grammar-licenses/swift/LICENSE-canonical.txt';
    writeFileSync(idxPath, JSON.stringify(idx));
    writeFileSync(path.join(f.licensesDir, 'swift', 'LICENSE-canonical.txt'), 'swift canonical MIT text\n');
    packNpm(ARGS(f));
    expect(readFileSync(path.join(f.outDir, 'LICENSES', 'swift', 'LICENSE-canonical.txt'), 'utf8')).toBe(
      'swift canonical MIT text\n',
    );
    expect(readFileSync(path.join(f.outDir, 'GRAMMAR_LICENSES.md'), 'utf8')).toContain(
      'LICENSES/swift/LICENSE-canonical.txt',
    );
  });

  it('core manifest 与 index 不一致（core 语言未列入 core manifest / core manifest 含非 core）即抛错', () => {
    const f = fixture();
    writeFileSync(f.coreManifest, JSON.stringify({ grammars: [{ name: 'javascript' }] }));
    expect(() => packNpm(ARGS(f))).toThrow(/core manifest/);
    const f2 = fixture();
    writeFileSync(f2.coreManifest, JSON.stringify({ grammars: [{ name: 'javascript' }, { name: 'swift' }, { name: 'jq' }] }));
    expect(() => packNpm(ARGS(f2))).toThrow(/core manifest/);
  });
});

describe('packNpm gpl 模式：单包 + SOURCE 源码 + SOURCE-MANIFEST + 许可指针', () => {
  it('gpl 包布局：仅 gpl 语言（不含 core/exclude），含 LICENSES/<lang>/LICENSE(+canonical)、SOURCE/<lang>/ 整树、SOURCE/BUILDING.md、SOURCE-MANIFEST.json', () => {
    const f = fixture({ exclude: true });
    packNpm(GPL_ARGS(f));
    expect(readdirSync(f.outDir).sort()).toEqual([
      'GRAMMAR_LICENSES.md',
      'LICENSE-README.md',
      'LICENSES',
      'MPL-2.0.txt',
      'README.md',
      'SOURCE',
      'SOURCE-MANIFEST.json',
      'THIRD_PARTY_NOTICES.md',
      'grammars',
      'package.json',
      'queries',
    ]);
    // 仅 gpl 语言：wasm/manifest/queries 均无 core/exclude
    expect(readdirSync(path.join(f.outDir, 'grammars')).sort()).toEqual(['jq.wasm', 'manifest.json']);
    const m = JSON.parse(readFileSync(path.join(f.outDir, 'grammars', 'manifest.json'), 'utf8')) as PackedManifest;
    expect(Object.keys(m.grammars)).toEqual(['jq']);
    expect(existsSync(path.join(f.outDir, 'queries', 'jq', 'highlights.scm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'queries', 'javascript'))).toBe(false);
    expect(readdirSync(path.join(f.outDir, 'LICENSES')).sort()).toEqual(['README.md', 'jq']);
    // 上游 LICENSE + licenseMismatch canonical 伴生全文逐字节复制
    expect(readFileSync(path.join(f.outDir, 'LICENSES', 'jq', 'LICENSE'))).toEqual(
      readFileSync(path.join(f.licensesDir, 'jq', 'LICENSE')),
    );
    expect(readFileSync(path.join(f.outDir, 'LICENSES', 'jq', 'LICENSE-canonical.txt'))).toEqual(
      readFileSync(path.join(f.licensesDir, 'jq', 'LICENSE-canonical.txt')),
    );
    // SOURCE/<lang>/ 整树复制（源树根下全部文件）
    expect(readdirSync(path.join(f.outDir, 'SOURCE')).sort()).toEqual(['BUILDING.md', 'jq']);
    expect(readFileSync(path.join(f.outDir, 'SOURCE', 'jq', 'grammar.js'))).toEqual(
      readFileSync(path.join(f.sourcesDir, 'jq', 'grammar.js')),
    );
    expect(readFileSync(path.join(f.outDir, 'SOURCE', 'jq', 'src', 'parser.c'))).toEqual(
      readFileSync(path.join(f.sourcesDir, 'jq', 'src', 'parser.c')),
    );
    expect(existsSync(path.join(f.outDir, 'SOURCE', 'javascript'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'SOURCE', 'groovy'))).toBe(false);
    // 固定通知文件随包逐字节一致
    expect(readFileSync(path.join(f.outDir, 'THIRD_PARTY_NOTICES.md'))).toEqual(readFileSync(f.thirdPartyNotices));
    expect(readFileSync(path.join(f.outDir, 'LICENSE-README.md'))).toEqual(readFileSync(f.licenseReadme));
    expect(readFileSync(path.join(f.outDir, 'MPL-2.0.txt'))).toEqual(readFileSync(f.mplFile));
    // GRAMMAR_LICENSES.md / LICENSES/README.md 仅列 gpl 语言并说明源码获取与 AGPL/LGPL/EUPL
    const indexMd = readFileSync(path.join(f.outDir, 'GRAMMAR_LICENSES.md'), 'utf8');
    expect(indexMd).toContain('jq');
    expect(indexMd).not.toContain('javascript');
    const licensesReadme = readFileSync(path.join(f.outDir, 'LICENSES', 'README.md'), 'utf8');
    expect(licensesReadme).toContain('jq');
    expect(licensesReadme).toContain('SOURCE/');
    expect(licensesReadme).toContain('AGPL');
    expect(licensesReadme).toContain('LGPL');
    expect(licensesReadme).toContain('EUPL');
  });

  it('SOURCE/BUILDING.md 指明构建脚本/版本来源；SOURCE-MANIFEST.json 串起 wasm sha256 ↔ 源码 ↔ 上游 URL/commit ↔ license', () => {
    const f = fixture();
    packNpm(GPL_ARGS(f));
    const building = readFileSync(path.join(f.outDir, 'SOURCE', 'BUILDING.md'), 'utf8');
    for (const token of [
      'build.mjs',
      'gen-sources.mjs',
      'gen-licenses.mjs',
      'cxx-runtime-shim.cc',
      'tree-sitter-cli',
      'wasi-sdk',
      'binaryen',
      'jq',
      '-Wl,--export=<c_symbol>',
      'clang --target=wasm32-wasip1 -c -o <out>.shim.o',
      'wasm-opt -Os <out>.tmp.wasm -o <out>.tmp.wasm',
    ]) {
      expect(building, `BUILDING.md 缺 ${token}`).toContain(token);
    }
    const sm = JSON.parse(readFileSync(path.join(f.outDir, 'SOURCE-MANIFEST.json'), 'utf8')) as {
      schemaVersion: number;
      grammars: Array<{
        grammar: string;
        wasm: { file: string; sha256: string };
        source: { dir: string; upstream: { url: string; commit: string; subpath?: string } };
        license: { spdx: string; declared: string | null; mismatch: boolean; files: string[] };
      }>;
    };
    expect(sm.schemaVersion).toBe(1);
    expect(sm.grammars).toHaveLength(1);
    const entry = sm.grammars[0]!;
    expect(entry.grammar).toBe('jq');
    expect(entry.wasm.file).toBe('grammars/jq.wasm');
    expect(entry.wasm.sha256).toBe(sha256Of(Buffer.from([6, 6, 6])));
    expect(entry.source.dir).toBe('SOURCE/jq');
    expect(entry.source.upstream).toMatchObject({
      url: 'https://github.com/example/tree-sitter-jq',
      commit: '3'.repeat(40),
    });
    expect(entry.license.spdx).toBe('GPL-3.0-or-later');
    expect(entry.license.declared).toBe('GPL-3.0-or-later');
    expect(entry.license.mismatch).toBe(true);
    expect(entry.license.files).toEqual(['LICENSES/jq/LICENSE', 'LICENSES/jq/LICENSE-canonical.txt']);
  });

  it('package.json（gpl）：files 含 SOURCE + SOURCE-MANIFEST.json，license 指向 LICENSES/README.md，name 由 VV_NPM_PACKAGE_NAME 传入', () => {
    const f = fixture();
    packNpm(GPL_ARGS(f));
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson;
    expect(pkg.name).toBe('@scope/vviewer-grammars-gpl');
    expect(pkg.version).toBe('1.2.3');
    expect(pkg.files).toEqual(GPL_FILES);
    expect(pkg.license).toBe('SEE LICENSE IN LICENSES/README.md');
    expect(pkg.description).toContain('grammar wasm');
    expect(existsSync(path.join(f.outDir, 'LICENSES', 'README.md'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'GRAMMAR_LICENSES.md'))).toBe(true);
  });

  it('main() 经 VV_NPM_PACKAGE_CLASS=gpl 驱动单包产出', async () => {
    const f = fixture();
    const r = (await main({
      VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-gpl',
      VV_NPM_PACKAGE_VERSION: '1.2.3',
      VV_NPM_PACKAGE_CLASS: 'gpl',
      ...packEnv(f),
    })) as { files: number; bytes: number };
    expect(r.files).toBe(walkOut(f.outDir).length);
    const pkg = JSON.parse(readFileSync(path.join(f.outDir, 'package.json'), 'utf8')) as PkgJson;
    expect(pkg.name).toBe('@scope/vviewer-grammars-gpl');
    expect(pkg.license).toBe('SEE LICENSE IN LICENSES/README.md');
    expect(pkg.files).toEqual(GPL_FILES);
    expect(existsSync(path.join(f.outDir, 'SOURCE-MANIFEST.json'))).toBe(true);
  });

  it('gpl + VV_NPM_SPLIT=1 拒绝：main() 抛错、packNpmSplit 拒绝 gpl class', async () => {
    const f = fixture();
    await expect(
      main({
        VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-gpl',
        VV_NPM_PACKAGE_VERSION: '1.2.3',
        VV_NPM_PACKAGE_CLASS: 'gpl',
        VV_NPM_SPLIT: '1',
        ...packEnv(f),
      }),
    ).rejects.toThrow(/gpl.*(?:拆分|VV_NPM_SPLIT)|VV_NPM_SPLIT.*gpl/i);
    expect(existsSync(f.outDir)).toBe(false);
    expect(() => packNpmSplit({ ...SPLIT_ARGS(f as never), packageClass: 'gpl' } as never)).toThrow(/gpl/i);
  });
});

describe('packNpm class 模式异常路径（publish 前即失败）', () => {
  it('非法 packageClass、缺 index.json、缺 core manifest、缺固定通知文件均抛错', () => {
    const f = fixture();
    expect(() => packNpm({ ...ARGS(f), packageClass: 'weird' })).toThrow(/packageClass|class/);
    expect(() => packNpm({ ...ARGS(f), licensesDir: path.join(f.dir, 'no-licenses') })).toThrow(/index\.json|许可证索引/);
    expect(() => packNpm({ ...ARGS(f), coreManifest: path.join(f.dir, 'no-core.json') })).toThrow(/core manifest/);
    expect(() => packNpm({ ...ARGS(f), mplFile: path.join(f.dir, 'no-mpl.txt') })).toThrow(/MPL-2\.0\.txt/);
    expect(() => packNpm({ ...ARGS(f), thirdPartyNotices: path.join(f.dir, 'no-notices.md') })).toThrow(
      /THIRD_PARTY_NOTICES\.md/,
    );
    expect(() => packNpm({ ...ARGS(f), licenseReadme: path.join(f.dir, 'no-readme.md') })).toThrow(/LICENSE-README\.md/);
  });

  it('gpl 缺源树 / 缺 languages.toml / 缺上游条目 / 缺 license 或 canonical 伴生全文均抛错', () => {
    const f1 = fixture();
    rmSync(path.join(f1.sourcesDir, 'jq'), { recursive: true, force: true });
    expect(() => packNpm(GPL_ARGS(f1))).toThrow(/源码树/);

    const f2 = fixture();
    expect(() => packNpm({ ...GPL_ARGS(f2), languagesToml: path.join(f2.dir, 'no-languages.toml') })).toThrow(
      /languages\.toml/,
    );

    const f3 = fixture();
    writeFileSync(f3.languagesToml, '# empty\n');
    expect(() => packNpm(GPL_ARGS(f3))).toThrow(/上游|upstream|SOURCE-MANIFEST/);

    const f4 = fixture();
    rmSync(path.join(f4.licensesDir, 'jq', 'LICENSE-canonical.txt'), { force: true });
    expect(() => packNpm(GPL_ARGS(f4))).toThrow(/canonical/);

    const f5 = fixture();
    rmSync(path.join(f5.licensesDir, 'jq', 'LICENSE'), { force: true });
    expect(() => packNpm(GPL_ARGS(f5))).toThrow(/许可全文缺失/);
  });
});

describe('packNpm 体积硬门（spec §8：GPL 包 ≤50MiB / 许可目录 ≤10MiB）', () => {
  it('常量与 spec §8 一致', () => {
    expect(DEFAULT_GPL_LIMIT_BYTES).toBe(50 * 1024 * 1024);
    expect(LICENSE_DIR_LIMIT_BYTES).toBe(10 * 1024 * 1024);
  });

  it('GPL 单包超限 fail-fast 且清理 outDir；许可目录超限 fail-fast', () => {
    const f = fixture();
    expect(() => packNpm({ ...GPL_ARGS(f), gplLimitBytes: 10 })).toThrow(/GPL.*50|超限/);
    expect(existsSync(f.outDir)).toBe(false);

    const f2 = fixture();
    expect(() => packNpm({ ...GPL_ARGS(f2), licenseDirLimitBytes: 10 })).toThrow(/许可.*10|LICENSES/);
    expect(existsSync(f2.outDir)).toBe(false);

    // main() 支持 VV_NPM_GPL_LIMIT_MB 覆写（供测试/演练；缺省 50）
    const f3 = fixture();
    return expect(
      main({
        VV_NPM_PACKAGE_NAME: '@scope/vviewer-grammars-gpl',
        VV_NPM_PACKAGE_VERSION: '1.2.3',
        VV_NPM_PACKAGE_CLASS: 'gpl',
        VV_NPM_GPL_LIMIT_MB: '0.00001',
        ...packEnv(f3),
      }),
    ).rejects.toThrow(/GPL.*超限/);
  });
});

describe('packNpm contentHash 覆盖新增许可/源码文件', () => {
  it('notice 文件或 SOURCE 源树变化 → 哈希变化；同输入 gpl 包确定性哈希稳定', () => {
    const f = fixture();
    const r1 = packNpm(GPL_ARGS(f));
    rmSync(f.outDir, { recursive: true, force: true });
    const r2 = packNpm(GPL_ARGS(f));
    expect(r2.contentHash).toBe(r1.contentHash);

    rmSync(f.outDir, { recursive: true, force: true });
    writeFileSync(f.thirdPartyNotices, '# Third-Party Notices\n\nchanged notices\n');
    const r3 = packNpm(GPL_ARGS(f));
    expect(r3.contentHash).not.toBe(r1.contentHash);

    rmSync(f.outDir, { recursive: true, force: true });
    writeFileSync(path.join(f.sourcesDir, 'jq', 'grammar.js'), '// changed jq grammar.js\n');
    const r4 = packNpm(GPL_ARGS(f));
    expect(r4.contentHash).not.toBe(r3.contentHash);

    // 独立同构 fixture（不同临时路径）产出同一哈希（无路径/时间戳泄漏进哈希）
    const f2 = fixture();
    const rFresh = packNpm(GPL_ARGS(f2));
    expect(rFresh.contentHash).toBe(r1.contentHash);
  });
});

describe('packNpmSplit · inherits 闭包父查询（Task 12 评审修复）', () => {
  it('拆分模式：父子查询闭包随语言装入同一子包（递归 + 多父；另一子包不混入）', () => {
    const f = fixtureSized({ langA: 35 * MB, langB: 30 * MB });
    try {
      const writeQuery = (dir: string, text: string): void => {
        mkdirSync(path.join(f.queries, dir), { recursive: true });
        writeFileSync(path.join(f.queries, dir, 'highlights.scm'), text);
      };
      writeQuery('langA', '; inherits: parentA, _shared\n(a) @x\n');
      writeQuery('parentA', '; inherits: grandA\n(p) @y\n');
      writeQuery('grandA', '(g) @z\n');
      writeQuery('_shared', '(s) @w\n');
      writeQuery('langB', '; plain\n(b) @q\n');
      const results = packNpmSplit(SPLIT_ARGS(f, 40 * MB, 1) as never) as SplitResult[];
      expect(results).toHaveLength(2);
      const packA = results.find((r) => r.langs.includes('langA'))!;
      const packB = results.find((r) => r.langs.includes('langB'))!;
      expect(readdirSync(path.join(packA.outDir, 'queries')).sort()).toEqual([
        '_shared',
        'grandA',
        'langA',
        'parentA',
      ]);
      expect(readdirSync(path.join(packB.outDir, 'queries')).sort()).toEqual(['langB']);
      expect(readFileSync(path.join(packA.outDir, 'queries', 'grandA', 'highlights.scm'), 'utf8')).toBe(
        '(g) @z\n',
      );
      expect(existsSync(path.join(packB.outDir, 'queries', 'parentA'))).toBe(false);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });

  it('拆分预算计入 inherits 闭包父查询字节：单语言闭包超门禁 → fail-fast 不产包', () => {
    const f = fixtureSized({ langA: 100 * 1024 });
    try {
      for (const parent of ['bigParent1', 'bigParent2']) {
        mkdirSync(path.join(f.queries, parent), { recursive: true });
        writeFileSync(path.join(f.queries, parent, 'highlights.scm'), 'x'.repeat(600 * 1024));
      }
      writeFileSync(
        path.join(f.queries, 'langA', 'highlights.scm'),
        '; inherits: bigParent1, bigParent2\n',
      );
      expect(() => packNpmSplit(SPLIT_ARGS(f, 1 * MB, 1) as never)).toThrow(/单语言载荷.*langA/);
      expect(existsSync(f.outDir)).toBe(false);
    } finally {
      rmSync(f.dir, { recursive: true, force: true });
    }
  });
});


describe('Task 3 minor 收口：LICENSES/README 动态分组、index 漂移、COPYRIGHT、README 多许可说明', () => {
  it('LICENSES/README 按实际许可族动态分组语言名并说明 canonical 占位符/伴生全文', () => {
    const entries = [
      { lang: 'alpha', idx: { class: 'gpl', license: 'GPL-3.0-only', declaredLicense: 'GPL-3.0-only', licenseMismatch: false, canonicalCopyrightPlaceholder: false, upstreamSource: null } },
      { lang: 'beta', idx: { class: 'gpl', license: 'AGPL-3.0-only', declaredLicense: 'AGPL-3.0-only', licenseMismatch: false, canonicalCopyrightPlaceholder: false, upstreamSource: null } },
      { lang: 'gamma', idx: { class: 'gpl', license: 'LGPL-2.1-only', declaredLicense: 'LGPL-2.1-only', licenseMismatch: true, canonicalCopyrightPlaceholder: true, upstreamSource: null } },
      { lang: 'delta', idx: { class: 'gpl', license: 'EUPL-1.2', declaredLicense: 'EUPL-1.2', licenseMismatch: false, canonicalCopyrightPlaceholder: false, upstreamSource: null } },
    ].map((e) => ({
      ...e,
      licenseSrc: 'x',
      canonicalSrc: e.idx.licenseMismatch ? 'y' : null,
      copyrightSrc: null,
    }));
    const md = renderLicensesReadme(entries as never, 'gpl', null);
    expect(md).toContain('GPL-3.0（alpha）');
    expect(md).toContain('AGPL-3.0（beta）');
    expect(md).toContain('LGPL-2.1（gamma）');
    expect(md).toContain('EUPL-1.2（delta）');
    expect(md).toContain('LICENSE-canonical.txt');
    expect(md).toContain('<year> <copyright holders>');
    expect(md).not.toContain('drools');
    expect(md).not.toContain('spade');
  });

  it('core manifest 含 index 缺失语言即抛错；COPYRIGHT 随语言复制；core 上游列取自 languages.toml', () => {
    const f = fixture();
    const idxPath = path.join(f.licensesDir, 'index.json');
    const idx = JSON.parse(readFileSync(idxPath, 'utf8')) as { grammars: Array<Record<string, unknown>> };
    const withoutAlpha = idx.grammars.filter((g) => g.grammar !== 'javascript');
    writeFileSync(idxPath, JSON.stringify({ ...idx, grammars: withoutAlpha }));
    expect(() => packNpm(ARGS(f))).toThrow(/core manifest.*index|index 条目/);

    const f2 = fixture();
    writeFileSync(path.join(f2.licensesDir, 'javascript', 'COPYRIGHT'), 'Copyright (c) 2024 Fixture\n');
    packNpm(ARGS(f2));
    expect(readFileSync(path.join(f2.outDir, 'LICENSES', 'javascript', 'COPYRIGHT'), 'utf8')).toBe(
      'Copyright (c) 2024 Fixture\n',
    );
    expect(readFileSync(path.join(f2.outDir, 'GRAMMAR_LICENSES.md'), 'utf8')).toContain(
      'LICENSES/javascript/COPYRIGHT',
    );
    const readme = readFileSync(path.join(f2.outDir, 'LICENSES', 'README.md'), 'utf8');
    expect(readme).toContain('https://github.com/example/tree-sitter-javascript@');
  });

  it('顶层 GRAMMARS-NPM-README.md 的 GPL 段含多许可/AGPL/LGPL/EUPL 说明', () => {
    const readme = readFileSync(path.join(repoRoot, 'tools/grammar-builder/GRAMMARS-NPM-README.md'), 'utf8');
    expect(readme).toContain('按语言分别许可的多许可说明');
    expect(readme).toContain('AGPL-3.0');
    expect(readme).toContain('LGPL-2.1');
    expect(readme).toContain('EUPL-1.2');
  });
});


function aliasFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-alias-'));
  const grammars = path.join(dir, 'grammars-src');
  mkdirSync(grammars);
  writeFileSync(path.join(grammars, 'javascript.wasm'), Buffer.from([1, 2]));
  writeFileSync(path.join(grammars, 'jinja2.wasm'), Buffer.from([3, 4]));
  writeFileSync(
    path.join(grammars, 'manifest.json'),
    JSON.stringify({
      note: 'alias fixture',
      generatedAt: '2026-10-10T00:00:00.000Z',
      grammars: {
        javascript: { file: 'javascript.wasm', abi: null, sha256: 'a'.repeat(64), aliases: [] },
        jinja2: { file: 'jinja2.wasm', abi: null, sha256: 'b'.repeat(64), aliases: [] }
      }
    })
  );
  const queries = path.join(dir, 'queries-src');
  for (const d of ['javascript', 'js-alias', 'jinja', 'nunjucks']) {
    mkdirSync(path.join(queries, d), { recursive: true });
    writeFileSync(path.join(queries, d, 'highlights.scm'), `; ${d} highlights\n`);
  }
  const repoPkgJson = path.join(dir, 'repo-pkg.json');
  writeFileSync(repoPkgJson, JSON.stringify({ name: 'vviewer' }));
  const meta = writeLicenseMetadata(dir, { core: ['javascript'], gpl: ['jinja2'] });
  appendFileSync(
    meta.languagesToml,
    [
      '',
      '[[language]]',
      'name = "js-alias"',
      'grammar = "javascript"',
      '',
      '[[language]]',
      'name = "jinja"',
      'grammar = "jinja2"',
      '',
      '[[language]]',
      'name = "nunjucks"',
      'grammar = "jinja2"',
      ''
    ].join('\n')
  );
  return { dir, grammars, queries, repoPkgJson, ...meta };
}

function aliasArgs(f: ReturnType<typeof aliasFixture>, outDir: string) {
  return {
    grammarsDir: f.grammars,
    queriesDir: f.queries,
    outDir,
    name: '@scope/vviewer-grammars-full',
    version: '1.2.3',
    repoPkgJson: f.repoPkgJson,
    licensesDir: f.licensesDir,
    coreManifest: f.coreManifest,
    grammarSourcesDir: f.sourcesDir,
    languagesToml: f.languagesToml,
    thirdPartyNotices: f.thirdPartyNotices,
    licenseReadme: f.licenseReadme,
    mplFile: f.mplFile
  };
}

describe('packNpm 查询目录别名映射（languages.toml grammar ↔ language 名）', () => {
  it('core 单包排除 gpl 别名查询目录（jinja2→jinja/nunjucks）；gpl 包与拆分子包包含映射目录', () => {
    const f = aliasFixture();
    // core 单包：只含 core 查询（javascript/js-alias），gpl 的 jinja/nunjucks 不得泄漏
    const coreOut = path.join(f.dir, 'core-out');
    packNpm({ ...aliasArgs(f, coreOut) });
    const coreQueries = readdirSync(path.join(coreOut, 'queries'));
    expect(coreQueries).toContain('javascript');
    expect(coreQueries).not.toContain('jinja');
    expect(coreQueries).not.toContain('nunjucks');
    expect(coreQueries).not.toContain('jinja2');

    // GPL 包：按 languages.toml 映射收 jinja/nunjucks（grammar 名 jinja2 目录不存在）
    const gplOut = path.join(f.dir, 'gpl-out');
    packNpm({
      ...aliasArgs(f, gplOut),
      packageClass: 'gpl',
      name: '@scope/vviewer-grammars-gpl'
    });
    const gplQueries = readdirSync(path.join(gplOut, 'queries'));
    expect(gplQueries).toEqual(expect.arrayContaining(['jinja', 'nunjucks']));
    expect(gplQueries).not.toContain('javascript');
    expect(gplQueries).not.toContain('jinja2');

    // 拆分子包：javascript 的别名查询目录 js-alias 随语言装入同一子包
    const splitOut = path.join(f.dir, 'split-out');
    const results = packNpmSplit({
      ...aliasArgs(f, splitOut),
      packLimitBytes: 40 * MB,
      minPacks: 1
    });
    expect(results.length).toBeGreaterThan(0);
    const jsPkg = results.find((r) => r.langs.includes('javascript'));
    expect(jsPkg).toBeTruthy();
    const splitQueries = readdirSync(path.join(jsPkg!.outDir, 'queries'));
    expect(splitQueries).toEqual(expect.arrayContaining(['javascript', 'js-alias']));
  });

  it('core 快照缺 policy class=core 语言 wasm（构建失败漏发）→ fail-fast 点名缺语言', () => {
    const f = fixture();
    const manifestPath = path.join(f.grammars, 'manifest.json');
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      grammars: Record<string, unknown>;
    };
    delete parsed.grammars.swift;
    writeFileSync(manifestPath, JSON.stringify(parsed));
    expect(() => packNpm(ARGS(f))).toThrow(/core 快照缺.*swift/);
  });

  it('gpl 包缺 policy class=gpl 语言 wasm（构建失败漏发）→ fail-fast 点名缺语言', () => {
    const f = fixture();
    const idxPath = path.join(f.licensesDir, 'index.json');
    const idx = JSON.parse(readFileSync(idxPath, 'utf8')) as {
      grammars: Array<Record<string, unknown>>;
    };
    const jq = idx.grammars.find((e) => e.grammar === 'jq')!;
    idx.grammars.push({ ...jq, grammar: 'gas' });
    writeFileSync(idxPath, JSON.stringify(idx, null, 2));
    expect(() => packNpm(GPL_ARGS(f))).toThrow(/GPL 包缺.*gas/);
  });
});

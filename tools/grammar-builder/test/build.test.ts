import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveTargets,
  selfBuild,
  writeManifest,
  detectTreeSitter,
  resolveTreeSitterBin,
  parseGrammarSources,
  planFetch,
  fetchGrammarSources,
  ensureGenProducts,
  hasCxxScanner,
  resolveWasiToolchain,
  extractRuntimeWhitelist,
  verifyCxxImports,
  buildCxxWasm,
  PATHS,
} from '../build.mjs';

const exec = promisify(execFileCb);

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const grammarsDir = path.join(repoRoot, 'apps/web/static/grammars');
const manifestPath = path.join(grammarsDir, 'manifest.json');

type AliasEntry = { wasm: string; aliases: string[] };
type Aliases = Record<string, AliasEntry>;
interface Manifest {
  generatedAt: string;
  source: string;
  grammars: Record<string, { file: string; abi: number | null; sha256: string; aliases: string[] }>;
}

/** CI 用显式最小语言集自建（manifest 仅数条）：≥34 覆盖断言仅在 lite 全集产物上有效 */
const liteManifestReady = (() => {
  if (!existsSync(manifestPath)) return false;
  try {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    return Object.keys(m.grammars).length >= 34;
  } catch {
    return false;
  }
})();
interface BuildListEntry {
  name: string;
  subpath: string;
  parserCExists: boolean;
  helixLang: string | null;
}

const aliases = JSON.parse(readFileSync(path.join(repoRoot, 'tools/grammar-builder/aliases.json'), 'utf8')) as Aliases;
const languages = JSON.parse(
  readFileSync(path.join(repoRoot, 'packages/vviewer-highlight/assets/languages.json'), 'utf8'),
) as Record<string, unknown>;

describe('aliases.json（lite 集键表：helix 语言名 → grammar 名/别名）', () => {
  it('覆盖 36 个原 tree-sitter-wasms 预编译语言（键表保留完整映射语义）', () => {
    expect(Object.keys(aliases).length).toBe(36);
  });

  it('helix 键对 languages.json 对齐；其余 4 键（objc/ql/systemrdl/embedded-template）为 wasm 语言标识', () => {
    for (const lang of Object.keys(aliases)) {
      if (!languages[lang]) {
        expect(['objc', 'ql', 'systemrdl', 'embedded-template']).toContain(lang);
      }
    }
  });

  it('别名表可查：别名总数 ≥30（js/ts/py/rs/sh/c++/golang 等常见缩写）', () => {
    const all = Object.values(aliases).flatMap((e) => e.aliases);
    expect(all.length).toBeGreaterThanOrEqual(30);
    const flat = new Set(all);
    for (const a of ['js', 'ts', 'py', 'rs', 'sh', 'c++', 'golang', 'yml', 'rb']) {
      expect(flat.has(a), `常见别名 ${a} 应收录`).toBe(true);
    }
  });

  it('键序 = 高频优先：javascript 居首', () => {
    expect(Object.keys(aliases)[0]).toBe('javascript');
  });
});

describe('resolveTargets（选择面：lite / all / 显式点名，自建主路径的输入）', () => {
  // 真实 vendored 数据上的契约：objc/systemrdl 无查询资产且 helix 未收录（无源可取），
  // lite 集不产出；swift 不在 build-list 快照内，靠 languages.toml [[grammar]] 兜底解析。
  it('lite：真实 build-list + languages.toml 下解析出 ≥34 语言；仅 objc/systemrdl 未解析', () => {
    const buildListOnDisk = JSON.parse(
      readFileSync(PATHS.buildListJson, 'utf8'),
    ) as BuildListEntry[];
    const sources = parseGrammarSources(readFileSync(PATHS.languagesToml, 'utf8'));
    const { targets, unresolved } = resolveTargets(buildListOnDisk, 'lite', aliases, sources);
    const names = new Set(targets.map((t) => t.name));
    expect(unresolved.sort()).toEqual(['objc', 'systemrdl']);
    expect(targets.length).toBeGreaterThanOrEqual(34);
    expect(names.has('javascript')).toBe(true);
    expect(names.has('swift')).toBe(true); // build-list 快照缺失，toml 兜底
    const swift = targets.find((t) => t.name === 'swift');
    expect(swift?.subpath ?? '').toBe('');
  });

  it('_/- 命名变体归一：c-sharp 经 build-list 命中', () => {
    const buildList = [
      { name: 'c-sharp', subpath: '', parserCExists: true, helixLang: 'c-sharp' },
    ] as BuildListEntry[];
    const { targets, unresolved } = resolveTargets(buildList, ['c_sharp'], {}, new Map());
    expect(targets).toEqual([{ name: 'c-sharp', subpath: '' }]);
    expect(unresolved).toEqual([]);
  });

  it('aliases wasm 字段兜底：build-list 与 toml 均无同名列时按 tree-sitter-<repo> 推导', () => {
    const sources = new Map([['objc', { git: 'https://x/objc', rev: 'a', subpath: 'sub' }]]);
    const { targets, unresolved } = resolveTargets([], ['objc'], { objc: { wasm: 'tree-sitter-objc', aliases: [] } }, sources);
    expect(targets).toEqual([{ name: 'objc', subpath: 'sub' }]);
    expect(unresolved).toEqual([]);
  });

  it('all：build-list 全部可建项 + aliases 可解析补充；不可解析键进 unresolved 不致命', () => {
    const buildList = [
      { name: 'a', subpath: '', parserCExists: true, helixLang: 'a' },
      { name: 'b', subpath: 'x', parserCExists: true, helixLang: null },
      { name: 'dead', subpath: '', parserCExists: false, helixLang: null },
    ] as BuildListEntry[];
    const sources = new Map([['swift', { git: 'https://x/s', rev: 'a', subpath: '' }]]);
    const { targets, unresolved } = resolveTargets(
      buildList,
      'all',
      { swift: { wasm: 'tree-sitter-swift', aliases: [] } },
      sources,
    );
    expect(targets.map((t) => t.name).sort()).toEqual(['a', 'b', 'swift']); // dead 不可建不进；swift 补充
    expect(unresolved).toEqual([]);
  });
});

describe('selfBuild（--self-build 主路径：stub tree-sitter CLI 全链路）', () => {
  const FIX_ALIAS: Aliases = {
    javascript: { wasm: 'tree-sitter-javascript', aliases: ['js'] },
    swift: { wasm: 'tree-sitter-swift', aliases: [] },
    bad: { wasm: 'tree-sitter-bad', aliases: [] },
    objc: { wasm: 'tree-sitter-objc', aliases: ['objective-c'] },
  };
  const FIX_LIST: BuildListEntry[] = [
    { name: 'javascript', subpath: '', parserCExists: true, helixLang: 'javascript' },
    { name: 'bad', subpath: '', parserCExists: true, helixLang: null },
  ];
  const FIX_TOML = '[[grammar]]\nname = "swift"\nsource = { git = "https://x/swift", rev = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }\n';

  function fixture() {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-sb-'));
    const srcDir = path.join(dir, 'grammars');
    for (const name of ['javascript', 'swift', 'bad']) {
      mkdirSync(path.join(srcDir, name, 'src'), { recursive: true });
      writeFileSync(path.join(srcDir, name, 'src', 'parser.c'), 'int main(void){return 0;}');
    }
    const buildListJson = path.join(dir, 'build-list.json');
    writeFileSync(buildListJson, JSON.stringify(FIX_LIST));
    const languagesTomlPath = path.join(dir, 'languages.toml');
    writeFileSync(languagesTomlPath, FIX_TOML);
    // stub tree-sitter：写 4 字节产物；cwd 含 bad 段时失败（模拟单 grammar 编译失败）
    const binDir = path.join(dir, 'bin');
    mkdirSync(binDir);
    const stub = path.join(binDir, 'tree-sitter');
    writeFileSync(
      stub,
      [
        '#!/usr/bin/env node',
        "if (process.argv.includes('--version')) { console.log('tree-sitter 0.0.0-stub'); process.exit(0); }",
        'const i = process.argv.indexOf("--output");',
        'if (i === -1) process.exit(2);',
        'const out = process.argv[i + 1];',
        'if (process.cwd().split(require("path").sep).includes("bad")) { console.error("stub boom"); process.exit(1); }',
        'require("node:fs").writeFileSync(out, Buffer.from([1, 2, 3, 4]));',
        '',
      ].join('\n'),
    );
    chmodSync(stub, 0o755);
    const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };
    const common = {
      buildListJson,
      grammarsDir: srcDir,
      languagesTomlPath,
      aliases: FIX_ALIAS,
      env,
      treeSitterBin: stub,
    };
    return { dir, common, outDir: path.join(dir, 'static') };
  }

  it('lite：build-list + toml 兜底解析并构建，manifest 整表重写（source self-built、aliases、sha256）', async () => {
    const { dir, common, outDir } = fixture();
    const r = await selfBuild({ ...common, selection: 'lite', failureOut: path.join(dir, 'f.json'), manifestOut: path.join(outDir, 'manifest.json'), outDir });
    expect(r.mode).toBe('built');
    expect(r.built).toBe(2); // javascript + swift；objc 无源未解析、bad stub 构建失败
    expect(r.failures.map((f) => f.name)).toEqual(['bad']);
    const manifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) as Manifest;
    expect(manifest.source).toBe('self-built');
    expect(Object.keys(manifest.grammars).sort()).toEqual(['javascript', 'swift']);
    expect(manifest.grammars.javascript!.aliases).toEqual(['js']);
    expect(manifest.grammars.javascript!.file).toBe('javascript.wasm');
    expect(manifest.grammars.javascript!.abi).toBeNull();
    expect(manifest.grammars.javascript!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(path.join(outDir, 'swift.wasm'))).toBe(true);
  });

  it('vendored 命中短路：不可再生语言直接拷贝 fixtures 产物并标 source vendored', async () => {
    const { dir, common, outDir } = fixture();
    const vendoredDir = path.join(dir, 'vendored');
    mkdirSync(vendoredDir);
    writeFileSync(path.join(vendoredDir, 'swift.wasm'), Buffer.from([9, 9, 9, 9]));
    const r = await selfBuild({
      ...common,
      selection: ['javascript', 'swift'],
      vendoredDir,
      failureOut: path.join(dir, 'f.json'),
      manifestOut: path.join(outDir, 'manifest.json'),
      outDir,
    });
    expect(r.vendored).toBe(1); // swift 走 vendored
    expect(r.built).toBe(1); // javascript 走 stub 构建
    expect(readFileSync(path.join(outDir, 'swift.wasm')).toString()).toBe(Buffer.from([9, 9, 9, 9]).toString());
    const manifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) as Manifest;
    expect(manifest.grammars.swift!.source).toBe('vendored');
    expect(manifest.grammars.javascript!.source).toBeUndefined();
  });

  it('幂等：已存在 wasm 跳过；--force 重建', async () => {
    const { dir, common, outDir } = fixture();
    const args = { selection: ['javascript'] as string[], failureOut: path.join(dir, 'f.json'), manifestOut: path.join(outDir, 'manifest.json'), outDir };
    const first = await selfBuild({ ...common, ...args });
    expect(first.built).toBe(1);
    const second = await selfBuild({ ...common, ...args });
    expect(second.built).toBe(0);
    expect(second.skipped).toBe(1);
    const forced = await selfBuild({ ...common, ...args, force: true });
    expect(forced.built).toBe(1);
  });

  it('CLI 缺失：整批不执行（failure 模式，清单 reason: tree-sitter CLI not available）且不抛错', async () => {
    const { dir, common, outDir } = fixture();
    const failureOut = path.join(dir, 'failure-list.json');
    const r = await selfBuild({
      ...common,
      treeSitterBin: path.join(dir, 'no-such-bin'),
      selection: 'lite',
      failureOut,
      manifestOut: path.join(outDir, 'manifest.json'),
      outDir,
    });
    expect(r.mode).toBe('failure');
    const failures = JSON.parse(readFileSync(failureOut, 'utf8')) as { name: string; reason: string }[];
    expect(failures.length).toBeGreaterThanOrEqual(2);
    expect(failures.every((f) => f.reason === 'tree-sitter CLI not available')).toBe(true);
  });

  it('detectTreeSitter 返回布尔（不抛错）；resolveTreeSitterBin 优先仓库内 .bin', () => {
    expect(typeof detectTreeSitter()).toBe('boolean');
    expect(resolveTreeSitterBin('/nonexistent-root')).toBe('tree-sitter');
    expect(resolveTreeSitterBin(repoRoot)).toContain('node_modules/.bin/tree-sitter');
  });
});

describe('writeManifest（目录即事实源：按现存 *.wasm 全量重写）', () => {
  it('排序稳定、aliases 从 aliases.json 兜底、sha256 与文件一致', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-wm-'));
    writeFileSync(path.join(dir, 'b.wasm'), Buffer.from([1]));
    writeFileSync(path.join(dir, 'a.wasm'), Buffer.from([2]));
    writeFileSync(path.join(dir, 'ignore.txt'), Buffer.from([3]));
    const manifestPath2 = path.join(dir, 'manifest.json');
    const m = writeManifest(dir, manifestPath2, { a: { wasm: 'tree-sitter-a', aliases: ['aa'] } }) as Manifest;
    expect(Object.keys(m.grammars)).toEqual(['a', 'b']);
    expect(m.source).toBe('self-built');
    expect(m.grammars.a!.aliases).toEqual(['aa']);
    expect(m.grammars.b!.aliases).toEqual([]);
    expect(new Date(m.generatedAt).toISOString()).toBe(m.generatedAt);
    const onDisk = JSON.parse(readFileSync(manifestPath2, 'utf8')) as Manifest;
    expect(onDisk.grammars.a!.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('manifest.json（--self-build 构建产物；本机生成后校验结构与一致性，fresh clone 跳过）', () => {
  it.skipIf(!existsSync(manifestPath))('结构：source self-built、generatedAt 为 ISO 时间', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    expect(manifest.source).toBe('self-built');
    expect(new Date(manifest.generatedAt).toISOString()).toBe(manifest.generatedAt);
  });

  it.skipIf(!liteManifestReady)('每个 wasm 实际存在且 sha256 一致、文件名与键对齐、覆盖 ≥34 语言', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    expect(Object.keys(manifest.grammars).length).toBeGreaterThanOrEqual(34);
    for (const [lang, g] of Object.entries(manifest.grammars)) {
      const file = path.join(grammarsDir, g.file);
      expect(existsSync(file), `${g.file} 应存在`).toBe(true);
      expect(g.file).toBe(`${lang}.wasm`);
      const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
      expect(digest).toBe(g.sha256);
    }
  });

  it.skipIf(!existsSync(manifestPath))('vendored 条目标 source vendored（BUG-37 起 yaml 自建，仅 vue）', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    if (manifest.grammars.vue) expect(manifest.grammars.vue!.source).toBe('vendored');
    // yaml 源已换 tree-sitter-grammars（C scanner）自建：条目不得再标 vendored
    if (manifest.grammars.yaml) expect(manifest.grammars.yaml!.source).toBeUndefined();
  });
});

// ---------- --fetch（CI 源获取：vendored languages.toml 与选择面的 join） ----------

describe('parseGrammarSources / planFetch（vendored languages.toml 与目标的 join）', () => {
  it('vendored languages.toml：[[grammar]] 解析出 git/rev/subpath', () => {
    const sources = parseGrammarSources(readFileSync(PATHS.languagesToml, 'utf8'));
    const ts = sources.get('typescript');
    expect(ts?.git).toBe('https://github.com/tree-sitter/tree-sitter-typescript');
    expect(ts?.rev).toMatch(/^[0-9a-f]{40}$/);
    expect(ts?.subpath).toBe('typescript');
    const rust = sources.get('rust');
    expect(rust?.subpath ?? '').toBe('');
  });

  it('planFetch：build-list 全部可建条目都能在 vendored toml 找到源（CI fetch 输入完整性契约）', () => {
    const sources = parseGrammarSources(readFileSync(PATHS.languagesToml, 'utf8'));
    const onDisk = JSON.parse(
      readFileSync(path.join(repoRoot, 'tools/grammar-builder/build-list.json'), 'utf8'),
    ) as { name: string; subpath: string; parserCExists: boolean }[];
    const { plan, missing } = planFetch(onDisk.filter((e) => e.parserCExists), sources);
    expect(missing).toEqual([]);
    expect(plan.length).toBeGreaterThanOrEqual(250);
    for (const p of plan) {
      expect(p.git).toMatch(/^https:\/\//);
      expect(p.rev).toMatch(/^[0-9a-f]{40}$/);
      expect(typeof p.subpath).toBe('string');
    }
  });

  it('planFetch：缺源的条目记入 missing（fetch 前即知）', () => {
    const { plan, missing } = planFetch(
      [{ name: 'known', subpath: '' }],
      new Map([['known', { git: 'https://x/y', rev: 'a'.repeat(40), subpath: '' }]]),
    );
    expect(plan).toHaveLength(1);
    expect(missing).toEqual([]);
    const { missing: missing2 } = planFetch([{ name: 'unknown', subpath: '' }], new Map());
    expect(missing2[0]?.name).toBe('unknown');
  });
});

describe('fetchGrammarSources（本地 git fixture 验证 clone/copy 逻辑，不依赖网络）', () => {
  it('浅取源仓并按 subpath 同构落盘：顶层与子目录两形态 + parser.c 判据 + cSymbol 交叉验证 + 失败清单继续', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-fetch-'));
    // fixture 仓库：顶层 src/parser.c 的 top 与子目录 tsx/src/parser.c 的 tsx 同仓两形态；
    // parser.c 含 cSymbolOf(name) 符号（通过缝②交叉验证）；repoC 无符号（触发 cSymbol mismatch）
    const repoA = path.join(dir, 'repoA');
    const repoB = path.join(dir, 'repoB');
    const repoC = path.join(dir, 'repoC');
    for (const [repo, layout] of [
      [repoA, 'top'],
      [repoB, 'tsx'],
      [repoC, 'badsym'],
    ] as const) {
      const base = layout === 'badsym' ? path.join(repo, 'src') : layout === 'top' ? path.join(repo, 'src') : path.join(repo, 'tsx', 'src');
      mkdirSync(base, { recursive: true });
      // badsym 仓 parser.c 不含 tree_sitter_badsym → 缝②记入失败清单
      const body = layout === 'badsym' ? 'int main(void){return 0;}' : `int tree_sitter_${layout}(void) { return 0; }\n`;
      writeFileSync(path.join(base, 'parser.c'), body);
      writeFileSync(path.join(repo, '.gitignore'), '');
      await exec('git', ['init', '-q', repo]);
      await exec('git', ['-C', repo, 'add', '-A']);
      await exec('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
    }
    const revA = (await exec('git', ['-C', repoA, 'rev-parse', 'HEAD'])).stdout.trim();
    const plan = [
      { name: 'top', subpath: '', git: repoA, rev: revA },
      { name: 'tsx', subpath: 'tsx', git: repoB, rev: (await exec('git', ['-C', repoB, 'rev-parse', 'HEAD'])).stdout.trim() },
      { name: 'badsym', subpath: '', git: repoC, rev: (await exec('git', ['-C', repoC, 'rev-parse', 'HEAD'])).stdout.trim() },
      { name: 'nope', subpath: '', git: repoA, rev: 'f'.repeat(40) }, // 仓库无此 rev → 失败继续
    ];
    const outDir = path.join(dir, 'grammars');
    const { fetched, failures } = await fetchGrammarSources({
      plan,
      outDir,
      failuresOut: path.join(dir, 'fetch-failures.json'),
      concurrency: 2,
    });
    expect(fetched).toBe(3); // badsym 源树已落盘（cSymbol mismatch 不删源树，供人工复核）
    expect(failures.map((f) => f.name).sort()).toEqual(['badsym', 'nope']);
    expect(failures.find((f) => f.name === 'badsym')?.reason).toContain('cSymbol mismatch');
    // 同构源树：outDir/<name>/<subpath>/src/parser.c（--self-build 的探测路径）
    expect(existsSync(path.join(outDir, 'top', 'src', 'parser.c'))).toBe(true);
    expect(existsSync(path.join(outDir, 'tsx', 'tsx', 'src', 'parser.c'))).toBe(true);
    // .git 不随拷贝
    expect(existsSync(path.join(outDir, 'top', '.git'))).toBe(false);
    // 失败清单落盘
    const recorded = JSON.parse(readFileSync(path.join(dir, 'fetch-failures.json'), 'utf8')) as { name: string }[];
    expect(recorded.map((f) => f.name).sort()).toEqual(['badsym', 'nope']);
    // 幂等重跑：已就位的源树跳过
    const second = await fetchGrammarSources({
      plan,
      outDir,
      failuresOut: path.join(dir, 'fetch-failures.json'),
      concurrency: 2,
    });
    expect(second.fetched).toBe(0);
    expect(second.skipped).toBe(3);
  }, 30_000);
});

describe('ensureGenProducts（spec F 缝①：gen 产物前置检查）', () => {
  it('build-list.json / languages.toml 缺失 → 显式报错指向 pnpm gen:sources', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-gen-'));
    mkdirSync(path.join(dir, 'tools/grammar-builder'), { recursive: true });
    const paths = {
      buildListJson: path.join(dir, 'tools/grammar-builder/build-list.json'),
      languagesToml: path.join(dir, 'tools/grammar-builder/languages.toml'),
    };
    const err = (() => {
      try {
        ensureGenProducts(paths);
        return null;
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err?.message).toContain('pnpm gen:sources');
    expect(err?.message).toContain('build-list.json');
    // 两产物齐备 → 通过
    writeFileSync(paths.buildListJson, '[]');
    writeFileSync(paths.languagesToml, '');
    expect(ensureGenProducts(paths)).toBeUndefined();
  });
});

describe('cxx 分支自建通道（两步构建 + import 门禁 + 冷启动重排）', () => {
  const MINIMAL_WASM = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const staticRuntimeWasm = path.join(repoRoot, 'apps/web/static/tree-sitter.wasm');

  type ToolLogEntry = { tool: string; cwd?: string; argv: string[] };

  function writeStubClang(filePath: string, logPath: string) {
    writeFileSync(
      filePath,
      [
        '#!/usr/bin/env node',
        'const fs = require("node:fs");',
        `const logPath = ${JSON.stringify(logPath)};`,
        'const argv = process.argv.slice(2);',
        'fs.appendFileSync(logPath, JSON.stringify({ tool: "clang", cwd: process.cwd(), argv }) + "\\n");',
        'const outIdx = argv.indexOf("-o");',
        'if (outIdx === -1 || !argv[outIdx + 1]) { console.error("missing -o"); process.exit(2); }',
        'const out = argv[outIdx + 1];',
        'if (argv.includes("-c")) {',
        '  fs.writeFileSync(out, Buffer.from("OBJ"));',
        '} else {',
        '  fs.writeFileSync(out, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));',
        '}',
        '',
      ].join('\n'),
    );
    chmodSync(filePath, 0o755);
  }

  function writeStubWasmOpt(filePath: string, logPath: string) {
    writeFileSync(
      filePath,
      [
        '#!/usr/bin/env node',
        'const fs = require("node:fs");',
        `const logPath = ${JSON.stringify(logPath)};`,
        'const argv = process.argv.slice(2);',
        'fs.appendFileSync(logPath, JSON.stringify({ tool: "wasm-opt", cwd: process.cwd(), argv }) + "\\n");',
        'const outIdx = argv.indexOf("-o");',
        'if (outIdx === -1 || !argv[outIdx + 1]) { console.error("missing -o"); process.exit(2); }',
        'const src = argv[0];',
        'const dst = argv[outIdx + 1];',
        'if (!fs.existsSync(src)) { console.error("missing input wasm"); process.exit(3); }',
        'fs.writeFileSync(dst, fs.readFileSync(src));',
        '',
      ].join('\n'),
    );
    chmodSync(filePath, 0o755);
  }

  function cxxFixture() {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-cxx-'));
    const grammarsRoot = path.join(dir, 'grammars');
    for (const [name, scanner] of [
      ['lean', 'scanner.cc'],
      ['astro', 'scanner.cc'],
      ['haskell-persistent', 'scanner.cc'],
      ['javascript', 'scanner.c'],
    ] as const) {
      const s = path.join(grammarsRoot, name, 'src');
      mkdirSync(s, { recursive: true });
      writeFileSync(path.join(s, 'parser.c'), `int tree_sitter_${name.replace(/-/g, '_')}(void){return 0;}\n`);
      writeFileSync(path.join(s, scanner), '// stub scanner\n');
    }
    const buildList: BuildListEntry[] = [
      { name: 'lean', subpath: '', parserCExists: true, helixLang: 'lean' },
      { name: 'astro', subpath: '', parserCExists: true, helixLang: 'astro' },
      { name: 'haskell-persistent', subpath: '', parserCExists: true, helixLang: 'haskell-persistent' },
      { name: 'javascript', subpath: '', parserCExists: true, helixLang: 'javascript' },
    ];
    const buildListJson = path.join(dir, 'build-list.json');
    writeFileSync(buildListJson, JSON.stringify(buildList));
    const languagesTomlPath = path.join(dir, 'languages.toml');
    writeFileSync(languagesTomlPath, '');
    const shimSrc = path.join(dir, 'cxx-runtime-shim.cc');
    writeFileSync(shimSrc, '// stub shim\n');
    const runtimeWasm = path.join(dir, 'runtime.wasm');
    writeFileSync(runtimeWasm, MINIMAL_WASM);
    const logPath = path.join(dir, 'invocations.log');
    const binDir = path.join(dir, 'bin');
    mkdirSync(binDir, { recursive: true });
    const stubClang = path.join(binDir, 'clang');
    const stubWasmOpt = path.join(binDir, 'wasm-opt');
    writeStubClang(stubClang, logPath);
    writeStubWasmOpt(stubWasmOpt, logPath);
    const stubCli = path.join(binDir, 'tree-sitter');
    writeFileSync(
      stubCli,
      [
        '#!/usr/bin/env node',
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        `const logPath = ${JSON.stringify(logPath)};`,
        `const stubClang = ${JSON.stringify(stubClang)};`,
        `const stubWasmOpt = ${JSON.stringify(stubWasmOpt)};`,
        'if (process.argv.includes("--version")) { console.log("tree-sitter 0.27.1-stub"); process.exit(0); }',
        'const argv = process.argv.slice(2);',
        'fs.appendFileSync(logPath, JSON.stringify({ tool: "cli", cwd: process.cwd(), argv }) + "\\n");',
        'const i = argv.indexOf("--output");',
        'if (i === -1) process.exit(2);',
        'fs.writeFileSync(argv[i + 1], Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));',
        '// 模拟 CLI 首建下载 wasi-sdk/binaryen 到 XDG_CACHE_HOME/tree-sitter',
        'if (process.env.VV_TEST_WARM_ON_CLI === "1" && process.env.XDG_CACHE_HOME) {',
        '  const clangDst = path.join(process.env.XDG_CACHE_HOME, "tree-sitter", "wasi-sdk", "bin", "clang");',
        '  const optDst = path.join(process.env.XDG_CACHE_HOME, "tree-sitter", "binaryen", "bin", "wasm-opt");',
        '  fs.mkdirSync(path.dirname(clangDst), { recursive: true });',
        '  fs.mkdirSync(path.dirname(optDst), { recursive: true });',
        '  fs.copyFileSync(stubClang, clangDst);',
        '  fs.chmodSync(clangDst, 0o755);',
        '  fs.copyFileSync(stubWasmOpt, optDst);',
        '  fs.chmodSync(optDst, 0o755);',
        '}',
        '',
      ].join('\n'),
    );
    chmodSync(stubCli, 0o755);
    const outDir = path.join(dir, 'static', 'grammars');
    const readLog = (): ToolLogEntry[] =>
      existsSync(logPath)
        ? readFileSync(logPath, 'utf8')
            .trim()
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as ToolLogEntry)
        : [];
    const baseEnv = { ...process.env };
    delete baseEnv.TREE_SITTER_WASI_SDK_PATH;
    delete baseEnv.TREE_SITTER_BINARYEN_PATH;
    return {
      dir,
      grammarsRoot,
      buildListJson,
      languagesTomlPath,
      shimSrc,
      runtimeWasm,
      stubCli,
      stubClang,
      stubWasmOpt,
      outDir,
      failureOut: path.join(dir, 'failure-list.json'),
      manifestOut: path.join(outDir, 'manifest.json'),
      vendoredDir: path.join(dir, 'empty-vendored'),
      baseEnv,
      readLog,
    };
  }

  it('cxx 目标走两步构建：shim 先编、链接命令逐字含契约 flags 与双 export', async () => {
    const f = cxxFixture();
    const r = await selfBuild({
      selection: ['lean'],
      force: true,
      env: f.baseEnv,
      treeSitterBin: f.stubCli,
      toolchain: { clang: f.stubClang, wasmOpt: f.stubWasmOpt },
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      buildListJson: f.buildListJson,
      grammarsDir: f.grammarsRoot,
      languagesTomlPath: f.languagesTomlPath,
      aliases: {},
      vendoredDir: f.vendoredDir,
      outDir: f.outDir,
      manifestOut: f.manifestOut,
      failureOut: f.failureOut,
    });
    expect(r.mode).toBe('built');
    expect(r.built).toBe(1);
    expect(r.failures).toEqual([]);
    const outFile = path.join(f.outDir, 'lean.wasm');
    expect(existsSync(outFile)).toBe(true);
    expect(existsSync(`${outFile}.shim.o`)).toBe(false);
    expect(existsSync(`${outFile}.tmp`)).toBe(false);
    // cxx 路径跳过 ensureTreeSitterConfig
    expect(existsSync(path.join(f.grammarsRoot, 'lean', 'tree-sitter.json'))).toBe(false);

    const log = f.readLog();
    expect(log.map((e) => e.tool)).toEqual(['clang', 'clang', 'wasm-opt']);
    const [shimStep, linkStep, optStep] = log;
    // ① shim 独立编译：先 -c，不带 -fvisibility=hidden
    expect(shimStep!.argv).toContain('-c');
    expect(shimStep!.argv).toContain('--target=wasm32-wasip1');
    expect(shimStep!.argv).toContain('-fPIC');
    expect(shimStep!.argv).toContain('-fno-exceptions');
    expect(shimStep!.argv).toContain('-Os');
    expect(shimStep!.argv).not.toContain('-fvisibility=hidden');
    expect(shimStep!.argv).toContain(`${outFile}.shim.o`);
    expect(shimStep!.argv).toContain(f.shimSrc);
    // ② 链接：逐字含 §2.1 契约 flags 与双 export，且 shim.o 在源序末位
    expect(linkStep!.argv).not.toContain('-c');
    for (const flag of [
      '--target=wasm32-wasip1',
      '-fPIC',
      '-shared',
      '--no-wasm-opt',
      '-Os',
      '-Wl,--export=tree_sitter_lean',
      '-Wl,--export=__wasm_call_ctors',
      '-Wl,--allow-undefined',
      '-Wl,--no-entry',
      '-nostdlib',
      '-fno-exceptions',
      '-fvisibility=hidden',
      '-I',
      '.',
    ]) {
      expect(linkStep!.argv).toContain(flag);
    }
    expect(linkStep!.argv.slice(-3)).toEqual(['parser.c', 'scanner.cc', `${outFile}.shim.o`]);
    // ③ wasm-opt 原地优化
    expect(optStep!.argv[1]).toBe('-Os');
    expect(optStep!.argv[2]).toBe('-o');
    expect(optStep!.argv[0]).toBe(optStep!.argv[3]);

    // 连字符语言名导出名 -→_ 规范（haskell-persistent → tree_sitter_haskell_persistent）
    const hpOut = path.join(f.outDir, 'haskell-persistent.wasm');
    await buildCxxWasm({
      name: 'haskell-persistent',
      srcDir: path.join(f.grammarsRoot, 'haskell-persistent'),
      outFile: hpOut,
      toolchain: { clang: f.stubClang, wasmOpt: f.stubWasmOpt },
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      env: f.baseEnv,
    });
    const hpLink = f.readLog().filter((e) => e.tool === 'clang' && !e.argv.includes('-c')).at(-1);
    expect(hpLink?.argv).toContain('-Wl,--export=tree_sitter_haskell_persistent');
  });

  it('门禁违例：注入 verify 返回违例名 → 产物删除 + failure 记录含违例名', async () => {
    const f = cxxFixture();
    mkdirSync(f.outDir, { recursive: true });
    const outFile = path.join(f.outDir, 'lean.wasm');
    writeFileSync(outFile, MINIMAL_WASM); // 预置旧产物，验证失败后一并清理
    const r = await selfBuild({
      selection: ['lean'],
      force: true,
      env: f.baseEnv,
      treeSitterBin: f.stubCli,
      toolchain: { clang: f.stubClang, wasmOpt: f.stubWasmOpt },
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      verify: () => ['__cxa_throw', 'unexpected_sym'],
      buildListJson: f.buildListJson,
      grammarsDir: f.grammarsRoot,
      languagesTomlPath: f.languagesTomlPath,
      aliases: {},
      vendoredDir: f.vendoredDir,
      outDir: f.outDir,
      manifestOut: f.manifestOut,
      failureOut: f.failureOut,
    });
    expect(r.built).toBe(0);
    expect(existsSync(outFile)).toBe(false);
    expect(existsSync(`${outFile}.shim.o`)).toBe(false);
    expect(existsSync(`${outFile}.tmp`)).toBe(false);
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]?.name).toBe('lean');
    expect(r.failures[0]?.reason).toContain('__cxa_throw');
    expect(r.failures[0]?.reason).toContain('unexpected_sym');
    const diskFailures = JSON.parse(readFileSync(f.failureOut, 'utf8')) as { name: string; reason: string }[];
    expect(diskFailures[0]?.reason).toContain('__cxa_throw');
  });

  it('门禁通过：verify 空 → 产物在位', async () => {
    const f = cxxFixture();
    let verifyCalls = 0;
    const r = await selfBuild({
      selection: ['lean'],
      force: true,
      env: f.baseEnv,
      treeSitterBin: f.stubCli,
      toolchain: { clang: f.stubClang, wasmOpt: f.stubWasmOpt },
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      verify: () => {
        verifyCalls++;
        return [];
      },
      buildListJson: f.buildListJson,
      grammarsDir: f.grammarsRoot,
      languagesTomlPath: f.languagesTomlPath,
      aliases: {},
      vendoredDir: f.vendoredDir,
      outDir: f.outDir,
      manifestOut: f.manifestOut,
      failureOut: f.failureOut,
    });
    expect(verifyCalls).toBe(1);
    expect(r.built).toBe(1);
    expect(r.failures).toEqual([]);
    const outFile = path.join(f.outDir, 'lean.wasm');
    expect(existsSync(outFile)).toBe(true);
    expect(existsSync(`${outFile}.shim.o`)).toBe(false);
    expect(existsSync(`${outFile}.tmp`)).toBe(false);
  });

  it('纯 cxx 冷缓存：targets 全 cxx + XDG_CACHE_HOME 指空目录 → 全部 failure 且 reason 含「冷工具链缓存」', async () => {
    const f = cxxFixture();
    const emptyCache = mkdtempSync(path.join(tmpdir(), 'vv-gb-cold-'));
    const env = { ...f.baseEnv, XDG_CACHE_HOME: emptyCache };
    const r = await selfBuild({
      selection: ['lean', 'astro'],
      force: true,
      env,
      treeSitterBin: f.stubCli,
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      buildListJson: f.buildListJson,
      grammarsDir: f.grammarsRoot,
      languagesTomlPath: f.languagesTomlPath,
      aliases: {},
      vendoredDir: f.vendoredDir,
      outDir: f.outDir,
      manifestOut: f.manifestOut,
      failureOut: f.failureOut,
    });
    expect(r.built).toBe(0);
    expect(r.failures.map((e) => e.name)).toEqual(['lean', 'astro']);
    for (const fail of r.failures) {
      expect(fail.reason).toContain('冷工具链缓存');
      expect(fail.reason).toContain('TREE_SITTER_WASI_SDK_PATH');
    }
    expect(existsSync(path.join(f.outDir, 'lean.wasm'))).toBe(false);
    expect(existsSync(path.join(f.outDir, 'astro.wasm'))).toBe(false);
    expect(f.readLog()).toEqual([]);
  });

  it('预热重排：冷缓存混合面 → stub 日志序 C 目标先于 cxx 目标', async () => {
    const f = cxxFixture();
    const emptyCache = mkdtempSync(path.join(tmpdir(), 'vv-gb-warm-'));
    const env = { ...f.baseEnv, XDG_CACHE_HOME: emptyCache, VV_TEST_WARM_ON_CLI: '1' };
    // 故意把 cxx 目标 lean 排在 C 目标 javascript 之前
    const r = await selfBuild({
      selection: ['lean', 'javascript'],
      force: true,
      env,
      treeSitterBin: f.stubCli,
      shimSrc: f.shimSrc,
      runtimeWasm: f.runtimeWasm,
      buildListJson: f.buildListJson,
      grammarsDir: f.grammarsRoot,
      languagesTomlPath: f.languagesTomlPath,
      aliases: {},
      vendoredDir: f.vendoredDir,
      outDir: f.outDir,
      manifestOut: f.manifestOut,
      failureOut: f.failureOut,
    });
    expect(r.built).toBe(2);
    expect(r.failures).toEqual([]);
    expect(existsSync(path.join(f.outDir, 'javascript.wasm'))).toBe(true);
    expect(existsSync(path.join(f.outDir, 'lean.wasm'))).toBe(true);
    const log = f.readLog();
    const cliIdx = log.findIndex((e) => e.tool === 'cli');
    const clangIdx = log.findIndex((e) => e.tool === 'clang');
    expect(cliIdx).toBeGreaterThanOrEqual(0);
    expect(clangIdx).toBeGreaterThan(cliIdx);
  });

  it.skipIf(!existsSync(staticRuntimeWasm))(
    'extractRuntimeWhitelist：对真实 runtime wasm 提取的集合包含 malloc/free/iswspace 与 abort',
    () => {
      const wl = extractRuntimeWhitelist(staticRuntimeWasm);
      for (const sym of [
        'malloc',
        'free',
        'iswspace',
        'abort',
        '__assert_fail',
        'memory',
        '__indirect_function_table',
        'tree_sitter_query_progress_callback',
      ]) {
        expect(wl.has(sym), `白名单应包含 ${sym}`).toBe(true);
      }
    },
  );

  it('hasCxxScanner / resolveWasiToolchain / verifyCxxImports 基础契约', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vv-gb-cxx-unit-'));
    const cDir = path.join(dir, 'c-lang');
    const ccDir = path.join(dir, 'cc-lang');
    const cppDir = path.join(dir, 'cpp-lang');
    mkdirSync(path.join(cDir, 'src'), { recursive: true });
    mkdirSync(path.join(ccDir, 'src'), { recursive: true });
    mkdirSync(path.join(cppDir, 'src'), { recursive: true });
    writeFileSync(path.join(cDir, 'src', 'scanner.c'), '');
    writeFileSync(path.join(ccDir, 'src', 'scanner.cc'), '');
    writeFileSync(path.join(cppDir, 'src', 'scanner.cpp'), '');
    expect(hasCxxScanner(cDir)).toBe(false);
    expect(hasCxxScanner(ccDir)).toBe(true);
    expect(hasCxxScanner(cppDir)).toBe(true);

    const fromCache = resolveWasiToolchain({ XDG_CACHE_HOME: '/tmp/custom-cache' });
    expect(fromCache.clang).toBe('/tmp/custom-cache/tree-sitter/wasi-sdk/bin/clang');
    expect(fromCache.wasmOpt).toBe('/tmp/custom-cache/tree-sitter/binaryen/bin/wasm-opt');
    const fromEnv = resolveWasiToolchain({
      XDG_CACHE_HOME: '/tmp/custom-cache',
      TREE_SITTER_WASI_SDK_PATH: '/opt/wasi',
      TREE_SITTER_BINARYEN_PATH: '/opt/binaryen',
    });
    expect(fromEnv.clang).toBe('/opt/wasi/bin/clang');
    expect(fromEnv.wasmOpt).toBe('/opt/binaryen/bin/wasm-opt');

    // 构造合法最小 wasm：import env.malloc 与 env.bad_sym
    const enc = (s: string) => [s.length, ...Buffer.from(s)];
    const typeSec = [1, 4, 1, 0x60, 0, 0];
    const impBody = [2, ...enc('env'), ...enc('malloc'), 0x00, 0, ...enc('env'), ...enc('bad_sym'), 0x00, 0];
    const impSec = [2, impBody.length, ...impBody];
    const wasmFile = path.join(dir, 'imports.wasm');
    writeFileSync(wasmFile, Uint8Array.from([...MINIMAL_WASM, ...typeSec, ...impSec]));
    expect(verifyCxxImports(wasmFile, new Set(['malloc']))).toEqual(['bad_sym']);
    expect(verifyCxxImports(wasmFile, new Set(['malloc', 'bad_sym']))).toEqual([]);
  });
});

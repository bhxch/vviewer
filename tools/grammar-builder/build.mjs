#!/usr/bin/env node
// grammar wasm 资产构建器（自建主路径，tree-sitter-cli ≥0.26 免 emcc——首次构建自动下载
// wasi-sdk/binaryen 到 ~/.cache/tree-sitter）。两种模式：
//   --fetch        源获取：目标语言集合 join gen-sources 产物 languages.toml@helix-pin
//                  （[[grammar]] git+rev+subpath）
//                  逐个浅取源仓（git init+fetch --depth 1 <rev>，服务端需支持按 SHA 取；并发 8，
//                  单仓失败记 fetch-failures.json 继续）→ 拷贝 <subpath>/ 树（判据 src/parser.c）
//                  到 out/grammars/<name>/<subpath>/（与 markpad 目录同构，作 --self-build 输入）。
//                  默认全量（build-list）；--lite / --languages a,b 收窄。
//   --self-build   对目标语言逐个 `tree-sitter build --wasm`，wasm 直写 apps/web/static/grammars/
//                  并整表重写 manifest.json（source: 'self-built'）。语言选择面：默认 lite
//                  （aliases.json 键，可解析且可建者）；--all = 全部 build-list 可建项 + aliases
//                  可解析补充；--languages a,b 显式点名。已存在的 wasm 跳过（--force 重建）。
// 语言解析顺序（aliases 键 → grammar）：build-list 的 helixLang/name（含 _- 变体）→
// languages.toml 同名条目 → aliases.json wasm 字段去掉 tree-sitter- 前缀后的条目。
// swift/objc/systemrdl 等 build-list 快照缺失的语言靠后两级兜底；objc/systemrdl
// 无查询资产（assets/queries 无目录）且 helix 未收录，lite 集不产出（差异记录在 README）。
// 用法：node build.mjs --fetch [--lite|--languages x,y]
//       node build.mjs --self-build [--all|--languages x,y] [--force]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync, execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parse as parseToml } from 'smol-toml';

const execFile = promisify(execFileCb);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

function resolvePackageRuntimeWasm() {
  try {
    // web-tree-sitter 的 exports 不含 ./package.json，从主入口（包根下的 .cjs）反推包目录
    const require = createRequire(path.join(repoRoot, 'packages/vviewer-highlight/package.json'));
    return path.join(path.dirname(require.resolve('web-tree-sitter')), 'tree-sitter.wasm');
  } catch {
    return path.join(repoRoot, 'apps/web/static/tree-sitter.wasm');
  }
}

export const PATHS = {
  aliasesJson: path.join(here, 'aliases.json'),
  buildListJson: path.join(here, 'build-list.json'),
  // gen-sources 产物 languages.toml@helix-pin（spec F 构建源头化，不入库）；
  // 缺失时报错指向 pnpm gen:sources（见 ensureGenProducts）
  languagesToml: process.env.VV_LANGUAGES_TOML ?? path.join(here, 'languages.toml'),
  outDir: process.env.VV_GRAMMARS_OUT ?? path.join(repoRoot, 'apps/web/static/grammars'),
  failureOut: process.env.VV_FAILURE_OUT ?? path.join(here, 'out/failure-list.json'),
  manifestOut: process.env.VV_MANIFEST_OUT ?? path.join(repoRoot, 'apps/web/static/grammars/manifest.json'),
  // --fetch 产出的源树（与 markpad grammars 目录同构），--self-build 的输入
  grammarsDir: process.env.VV_GRAMMARS_DIR ?? path.join(here, 'out/grammars'),
  fetchFailuresOut: process.env.VV_FETCH_FAILURES_OUT ?? path.join(here, 'out/fetch-failures.json'),
  // 不可再生产物的 vendored 存放处（见 ensureVendoredPrebuilts 注释）
  vendoredDir: process.env.VV_VENDORED_DIR ?? path.join(here, 'fixtures'),
  // cxx scanner 自建分支的 C++ 运行时微量 shim（源码入库，产物 .o 不入库）
  shimSrc: path.join(here, 'shim', 'cxx-runtime-shim.cc'),
  // 建后 import 白名单门禁的主模块输入（默认直接取 web-tree-sitter 包内 tree-sitter.wasm，CI 冷目录亦可用）
  runtimeWasm: process.env.VV_RUNTIME_WASM ?? resolvePackageRuntimeWasm(),
};

// 单文件告警阈值：产物不再入库（体积不构成仓库约束），超限仅提示。历史 8MB 上限为
// tree-sitter-wasms 入库时代（M2）的裁定，随产物出库一并废除。
export const WARN_FILE_BYTES = 8 * 1024 * 1024;

/**
 * gen 产物前置检查（spec F §5 缝①）：--fetch 与 --self-build 两分支入口各一次，
 * gen-sources 产物缺失显式报错指向 gen（本地首跑/CI 冷缓存漏 gen 即确定性报错，不静默 ENOENT）。
 * paths 可注入供单测（缺省 PATHS 两产物）。
 */
export function ensureGenProducts(paths = { buildListJson: PATHS.buildListJson, languagesToml: PATHS.languagesToml }) {
  for (const p of [paths.buildListJson, paths.languagesToml]) {
    if (!fs.existsSync(p)) {
      throw new Error(`gen 产物缺失: ${p}——先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）`);
    }
  }
}

/** cSymbol 派生规约（spec F §8）：tree_sitter_<name，-→_>（与 gen-sources.deriveServerManifest 单源同式）。 */
export function cSymbolOf(name) {
  return `tree_sitter_${name.replace(/-/g, '_')}`;
}

export function loadAliases() {
  return JSON.parse(fs.readFileSync(PATHS.aliasesJson, 'utf8'));
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * 解析构建用 tree-sitter CLI：优先仓库 devDep（node_modules/.bin，版本随 lockfile 锁定），
 * 回退 PATH。裸 PATH 查找会命中系统全局安装（如本机的 0.26.11，其 wasm 构建与 0.27 的
 * wasi-sdk 缓存不兼容，实测全部 stdlib.h not found），故必须显式钉定。
 */
export function resolveTreeSitterBin(root = repoRoot) {
  const local = path.join(root, 'node_modules/.bin/tree-sitter');
  return fs.existsSync(local) ? local : 'tree-sitter';
}

/** 探测 tree-sitter CLI（build --wasm 依赖）；返回布尔。 */
export function detectTreeSitter(bin = resolveTreeSitterBin(), env = process.env) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', env });
  return r.status === 0;
}

/**
 * CLI 工具链缓存目录（tree-sitter CLI 经 dirs::cache_dir() 解析，与平台相关）。
 */
export function toolchainCacheDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'darwin') return path.join(home, 'Library/Caches');
  if (platform === 'win32') return path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData/Local'), 'cache');
  return env.XDG_CACHE_HOME ?? path.join(home, '.cache');
}

/**
 * 工具链是否已就位（wasi-sdk clang + binaryen wasm-opt）。冷缓存时 CLI 首个构建
 * 会下载并解压工具链——多 worker 并发首建会各自触发下载/解压到同一路径，后启动的
 * 编译撞上半解压产物（CI 实测 8 路并发 6 败：clang Bus error / Extracting 中被读），
 * 见 selfBuild 的单飞预热。
 */
export function isToolchainWarm(
  cacheDir = toolchainCacheDir(),
  fsMod = fs,
) {
  const base = path.join(cacheDir, 'tree-sitter');
  return (
    fsMod.existsSync(path.join(base, 'wasi-sdk', 'bin', 'clang')) &&
    fsMod.existsSync(path.join(base, 'binaryen', 'bin', 'wasm-opt'))
  );
}

// ---------- cxx scanner 自建分支（spec §2.1 / §2.3 / §3.1） ----------

const COLD_TOOLCHAIN_CXX_REASON =
  '冷工具链缓存且选择面纯 cxx：先自建任一 C 语法暖缓存，或设 TREE_SITTER_WASI_SDK_PATH/TREE_SITTER_BINARYEN_PATH';

// 钉定 web-tree-sitter 0.25.10（tree-sitter.cjs 的 `wasmImports` 字面表 + 闭包兜底符号）。
// 重提取条件：升级 web-tree-sitter 版本时，须核对新版 tree-sitter.cjs 的 `wasmImports`
// 键表与 `resolveSymbol` 兜底符号并同步更新此常量（否则 import 门禁可能误拒或漏放）。
const RUNTIME_WASM_IMPORT_LITERALS = [
  'memory',
  '__indirect_function_table',
  '__stack_pointer',
  '__memory_base',
  '__table_base',
  '_abort_js',
  'clock_time_get',
  'emscripten_resize_heap',
  'fd_close',
  'fd_seek',
  'fd_write',
  '__heap_base',
  'tree_sitter_log_callback',
  'tree_sitter_parse_callback',
  'tree_sitter_progress_callback',
  'tree_sitter_query_progress_callback',
];
const RUNTIME_CLOSURE_FALLBACKS = ['abort', '__assert_fail'];

function findCxxScannerFile(srcDir) {
  for (const file of ['scanner.cc', 'scanner.cpp']) {
    if (fs.existsSync(path.join(srcDir, 'src', file))) return file;
  }
  return null;
}

/** 语法源码树是否带 C++ 外置 scanner（src/scanner.cc|cpp）。 */
export function hasCxxScanner(srcDir) {
  return findCxxScannerFile(srcDir) !== null;
}

/**
 * 解析 wasi-sdk clang 与 binaryen wasm-opt 路径：env 覆写优先
 * （TREE_SITTER_WASI_SDK_PATH / TREE_SITTER_BINARYEN_PATH），回退到 CLI 工具链缓存目录。
 */
export function resolveWasiToolchain(env = process.env) {
  const base = path.join(toolchainCacheDir(env), 'tree-sitter');
  const wasiRoot = env.TREE_SITTER_WASI_SDK_PATH || path.join(base, 'wasi-sdk');
  const binaryenRoot = env.TREE_SITTER_BINARYEN_PATH || path.join(base, 'binaryen');
  return {
    clang: path.join(wasiRoot, 'bin', 'clang'),
    wasmOpt: path.join(binaryenRoot, 'bin', 'wasm-opt'),
  };
}

/**
 * 提取建后 import 门禁权威白名单（三分量：runtime wasm 全部导出 ∪ wasmImports 字面键 ∪
 * 闭包兜底 `{abort, __assert_fail}`）。
 */
export function extractRuntimeWhitelist(runtimeWasmPath) {
  const bytes = fs.readFileSync(runtimeWasmPath);
  const mod = new WebAssembly.Module(bytes);
  const whitelist = new Set([
    ...RUNTIME_WASM_IMPORT_LITERALS,
    ...RUNTIME_CLOSURE_FALLBACKS,
  ]);
  for (const exp of WebAssembly.Module.exports(mod)) {
    whitelist.add(exp.name);
  }
  return whitelist;
}

/** 校验 wasm 模块的全部 import 名是否均在白名单内；返回违例名数组（空即通过）。 */
export function verifyCxxImports(wasmPath, whitelist) {
  const bytes = fs.readFileSync(wasmPath);
  const mod = new WebAssembly.Module(bytes);
  const violations = new Set();
  for (const imp of WebAssembly.Module.imports(mod)) {
    if (!whitelist.has(imp.name)) {
      violations.add(imp.name);
    }
  }
  return [...violations];
}

/**
 * C++ scanner 语法的两步自建通道：
 * ① shim.cc 独立编译到 `${outFile}.shim.o`（不带 -fvisibility=hidden，保证强符号捕获 preemptible 引用）
 * ② 复刻 cli 0.27.1 链接契约 + 受控偏差 `-Wl,--export=__wasm_call_ctors` 链接到临时文件
 * ③ `wasm-opt -Os` 原地优化
 * ④ 建后 import 白名单门禁（违例删产物并 throw 含违例名）
 * ⑤ 原子 rename 落位；无论成功失败均清理临时物。
 */
export async function buildCxxWasm({
  name,
  srcDir,
  outFile,
  toolchain,
  shimSrc = PATHS.shimSrc,
  runtimeWasm = PATHS.runtimeWasm,
  env = process.env,
  verify = verifyCxxImports,
}) {
  const scannerFile = findCxxScannerFile(srcDir);
  if (!scannerFile) {
    throw new Error(`C++ scanner (scanner.cc|cpp) not found under ${path.join(srcDir, 'src')}`);
  }
  const { clang, wasmOpt } = toolchain ?? resolveWasiToolchain(env);
  const absOutFile = path.resolve(outFile);
  const absShimSrc = path.resolve(shimSrc);
  const absRuntimeWasm = path.resolve(runtimeWasm);
  const shimObj = `${absOutFile}.shim.o`;
  const tmpWasm = `${absOutFile}.tmp`;
  fs.mkdirSync(path.dirname(absOutFile), { recursive: true });
  const execOpts = {
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 4 * 1024 * 1024,
    env,
  };
  try {
    await execFile(
      clang,
      [
        '--target=wasm32-wasip1',
        '-c',
        '-o',
        shimObj,
        '-fPIC',
        '-fno-exceptions',
        '-Os',
        absShimSrc,
      ],
      execOpts,
    );
    await execFile(
      clang,
      [
        '--target=wasm32-wasip1',
        '-o',
        tmpWasm,
        '-fPIC',
        '-shared',
        '--no-wasm-opt',
        '-Os',
        `-Wl,--export=${cSymbolOf(name)}`,
        '-Wl,--export=__wasm_call_ctors',
        '-Wl,--allow-undefined',
        '-Wl,--no-entry',
        '-nostdlib',
        '-fno-exceptions',
        '-fvisibility=hidden',
        '-I',
        '.',
        'parser.c',
        scannerFile,
        shimObj,
      ],
      { ...execOpts, cwd: path.join(srcDir, 'src') },
    );
    await execFile(wasmOpt, [tmpWasm, '-Os', '-o', tmpWasm], execOpts);
    const whitelist = extractRuntimeWhitelist(absRuntimeWasm);
    const violations = await verify(tmpWasm, whitelist);
    if (violations.length > 0) {
      throw new Error(`import 门禁违例（${name}）：未授权 import ${violations.join(', ')}`);
    }
    fs.renameSync(tmpWasm, absOutFile);
  } catch (err) {
    fs.rmSync(absOutFile, { force: true });
    const detail = String((err && (err.stderr || err.stdout)) || err?.message || err)
      .trim()
      .slice(-500);
    throw new Error(detail || 'cxx build failed', { cause: err });
  } finally {
    fs.rmSync(shimObj, { force: true });
    fs.rmSync(tmpWasm, { force: true });
  }
}

/**
 * 语言选择面解析。selection：
 * - 'lite'：aliases.json 全部键
 * - 'all'：build-list 全部可建项 + aliases 键可解析补充（如 swift）
 * - 数组：显式语言名（aliases 键 / helix 语言名 / grammar 名）
 * 返回 { targets: [{name, subpath}], unresolved: string[] }（unresolved 仅告警不致命）。
 */
export function resolveTargets(buildList, selection, aliases = loadAliases(), grammarSources = new Map()) {
  const buildable = buildList.filter((e) => e.parserCExists);
  const findEntry = (key) => {
    const variants = [key, key.replace(/_/g, '-'), key.replace(/-/g, '_')];
    for (const v of variants) {
      const hit = buildable.find((e) => e.helixLang === v || e.name === v);
      if (hit) return { name: hit.name, subpath: hit.subpath };
    }
    const derived = (aliases[key]?.wasm ?? '').replace(/^tree-sitter-/, '');
    for (const v of [...variants, derived]) {
      const src = grammarSources.get(v);
      if (src) return { name: v, subpath: src.subpath };
    }
    return null;
  };

  if (selection === 'all') {
    const map = new Map(buildable.map((e) => [e.name, { name: e.name, subpath: e.subpath }]));
    const unresolved = [];
    for (const key of Object.keys(aliases)) {
      const t = findEntry(key);
      if (t) {
        if (!map.has(t.name)) map.set(t.name, t);
      } else {
        unresolved.push(key);
      }
    }
    return { targets: [...map.values()], unresolved };
  }

  const names = selection === 'lite' ? Object.keys(aliases) : selection;
  const targets = [];
  const unresolved = [];
  for (const key of names) {
    const t = findEntry(key);
    if (t) targets.push(t);
    else unresolved.push(key);
  }
  return { targets, unresolved };
}

/**
 * vendored 预编译 wasm（fixtures/）：cli ≥0.26 的 wasi-sdk wasm 工具链不支持 C++ 外置
 * scanner（loader 的 get_scanner_path 只认 scanner.c，实测 0.27.0），yaml/vue（scanner.cc）
 * 无法再生——以 tree-sitter-wasms 0.1.13 时代的预编译产物作为不可再生的遗留输入 vendor
 * 入库。命中选择面时短路拷贝（不走 cli 构建）；上游工具链支持 .cc 后删除对应 fixture
 * 即恢复自建。返回 Map<vendoredName, srcPath>。
 */
export function listVendoredPrebuilts(vendoredDir = PATHS.vendoredDir) {
  const map = new Map();
  if (!fs.existsSync(vendoredDir)) return map;
  for (const f of fs.readdirSync(vendoredDir).sort()) {
    if (f.endsWith('.wasm')) map.set(f.slice(0, -'.wasm'.length), path.join(vendoredDir, f));
  }
  return map;
}

/**
 * --self-build：目标语言逐个构建。CLI 缺失时整批不执行，写 failure-list.json 并 exit 0
 * （保留旧 emcc 时代的优雅降级语义）。产物直写 outDir，完成后按目录全量重写 manifest
 * （目录即事实源，重复/跨选择面运行收敛）。vendored 命中项短路拷贝。
 * 返回 { mode, built, vendored, skipped, failures, manifest }。
 */
export async function selfBuild({
  selection = 'lite',
  force = false,
  env = process.env,
  concurrency = 8,
  treeSitterBin = resolveTreeSitterBin(),
  buildListJson = PATHS.buildListJson,
  grammarsDir = PATHS.grammarsDir,
  outDir = PATHS.outDir,
  manifestOut = PATHS.manifestOut,
  failureOut = PATHS.failureOut,
  aliases = loadAliases(),
  languagesTomlPath = PATHS.languagesToml,
  vendoredDir = PATHS.vendoredDir,
  toolchain,
  shimSrc = PATHS.shimSrc,
  runtimeWasm = PATHS.runtimeWasm,
  verify = verifyCxxImports,
} = {}) {
  const buildList = JSON.parse(fs.readFileSync(buildListJson, 'utf8'));
  let grammarSources = new Map();
  try {
    grammarSources = parseGrammarSources(fs.readFileSync(languagesTomlPath, 'utf8'));
  } catch {
    // languages.toml 只影响 aliases 键兜底解析，缺失时按 build-list 解析即可
  }
  const { targets, unresolved } = resolveTargets(buildList, selection, aliases, grammarSources);
  if (unresolved.length) {
    console.warn(`[self-build] unresolved selection keys (skipped): ${JSON.stringify(unresolved)}`);
  }

  if (!detectTreeSitter(treeSitterBin, env)) {
    const failures = targets.map((e) => ({
      name: e.name,
      subpath: e.subpath,
      reason: 'tree-sitter CLI not available',
    }));
    fs.mkdirSync(path.dirname(failureOut), { recursive: true });
    fs.writeFileSync(failureOut, JSON.stringify(failures, null, 2) + '\n');
    console.warn(
      `[self-build] tree-sitter CLI not available: ${failures.length} grammars recorded to ${failureOut}, nothing built`,
    );
    return { mode: 'failure', failures };
  }

  fs.mkdirSync(outDir, { recursive: true });
  const failures = [];
  const vendoredFiles = listVendoredPrebuilts(vendoredDir);
  const vendoredNames = new Set([...vendoredFiles.keys()].filter((n) => targets.some((t) => t.name === n)));
  const effectiveToolchain = toolchain ?? resolveWasiToolchain(env);
  const isWarm = () =>
    fs.existsSync(effectiveToolchain.clang) && fs.existsSync(effectiveToolchain.wasmOpt);
  let orderedTargets = targets;
  let built = 0;
  let vendored = 0;
  let skipped = 0;
  let cursor = 0;
  async function buildTarget(entry) {
    const outFile = path.join(outDir, `${entry.name}.wasm`);
    if (!force && fs.existsSync(outFile)) {
      skipped++;
      return;
    }
    // vendored 短路：不可再生语言直接拷贝遗留产物
    const vendoredSrc = vendoredFiles.get(entry.name);
    if (vendoredSrc) {
      fs.copyFileSync(vendoredSrc, outFile);
      vendored++;
      return;
    }
    const srcDir = path.join(grammarsDir, entry.name, entry.subpath);
    if (!fs.existsSync(path.join(srcDir, 'src', 'parser.c'))) {
      failures.push({
        name: entry.name,
        subpath: entry.subpath,
        reason: `parser.c not found under ${srcDir}/src（先跑 --fetch？）`,
      });
      return;
    }
    const isCxx = hasCxxScanner(srcDir);
    if (isCxx && !isWarm()) {
      failures.push({
        name: entry.name,
        subpath: entry.subpath,
        reason: COLD_TOOLCHAIN_CXX_REASON,
      });
      return;
    }
    if (!isCxx) {
      ensureTreeSitterConfig(srcDir, entry.name);
    }
    try {
      if (isCxx) {
        await buildCxxWasm({
          name: entry.name,
          srcDir,
          outFile,
          toolchain: effectiveToolchain,
          shimSrc,
          runtimeWasm,
          env,
          verify,
        });
      } else {
        await execFile(treeSitterBin, ['build', '--wasm', '--output', outFile, '.'], {
          cwd: srcDir,
          encoding: 'utf8',
          timeout: 600_000,
          maxBuffer: 4 * 1024 * 1024,
          env,
        });
      }
      built++;
      const bytes = fs.statSync(outFile).size;
      if (bytes > WARN_FILE_BYTES) {
        console.warn(`[self-build] ${entry.name}.wasm ${(bytes / 1024 / 1024).toFixed(1)}MB > 8MB（仅告警）`);
      }
    } catch (err) {
      // cli 的符号检查在写产物之后才做，失败会留下坏产物——删除避免污染 skip-if-exists 缓存
      fs.rmSync(outFile, { force: true });
      const detail = String((err && (err.stderr || err.stdout)) || err?.message || err).trim().slice(-500);
      failures.push({ name: entry.name, subpath: entry.subpath, reason: detail || 'build failed' });
    }
  }
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= orderedTargets.length) return;
      await buildTarget(orderedTargets[i]);
    }
  }
  // 冷工具链预热单飞：CLI 首建会下载+解压 wasi-sdk/binaryen 到共享缓存路径，多 worker
  // 并发首建互相踩半解压产物（CI 实测 8 路并发 6 败）。冷缓存时重排为 C 路径在前、cxx
  // 在后，先行单飞 C 目标直至工具链就位再放并行；选择面纯 cxx 且缓存冷则不构建并直接记
  // failure（spec §3.1）。缓存暖（本地常态）零重排/串行开销。
  if (targets.length > 0 && !isWarm()) {
    const cTargets = [];
    const cxxTargets = [];
    for (const entry of targets) {
      if (hasCxxScanner(path.join(grammarsDir, entry.name, entry.subpath))) cxxTargets.push(entry);
      else cTargets.push(entry);
    }
    orderedTargets = [...cTargets, ...cxxTargets];
    while (cursor < cTargets.length && !isWarm()) {
      await buildTarget(orderedTargets[cursor++]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, orderedTargets.length)) }, worker));

  const manifest = writeManifest(outDir, manifestOut, aliases, vendoredNames);
  ensureRuntimeWasm(outDir);
  fs.mkdirSync(path.dirname(failureOut), { recursive: true });
  fs.writeFileSync(failureOut, JSON.stringify(failures, null, 2) + '\n');
  console.log(
    `[self-build] built ${built}, vendored ${vendored}, skipped(cached) ${skipped}, failed ${failures.length}; manifest ${Object.keys(manifest.grammars).length} entries -> ${manifestOut}`,
  );
  return { mode: 'built', built, vendored, skipped, failures, manifest };
}

/** 按 outDir 现存 *.wasm 全量重写 manifest（目录即事实源；aliases 从 aliases.json 兜底；
 *  vendoredNames 中的条目标 source: 'vendored'）。 */
export function writeManifest(outDir, manifestOut, aliases = loadAliases(), vendoredNames = new Set()) {
  const grammars = {};
  for (const f of fs.readdirSync(outDir).sort()) {
    if (!f.endsWith('.wasm')) continue;
    const lang = f.slice(0, -'.wasm'.length);
    grammars[lang] = {
      file: f,
      abi: null, // cli 构建产物按 grammar 自身 LANGUAGE_VERSION 定 ABI，运行时由 web-tree-sitter 加载校验兜底
      sha256: sha256File(path.join(outDir, f)),
      aliases: aliases[lang]?.aliases ?? [],
      ...(vendoredNames.has(lang) ? { source: 'vendored' } : {}),
    };
  }
  const manifest = {
    // abi 字段语义注记（e2e 误读消除，2026-10-09）：null 不代表「ABI 未知故禁用」——
    // 加载侧从不按 abi 门控；cli 0.27 自建产物按各 grammar 自身 LANGUAGE_VERSION 定
    // ABI，web-tree-sitter 运行时加载时自行校验兜底。本字段仅为构建元数据占位。
    note: 'abi 字段为构建元数据占位（恒 null）；加载侧无 ABI 门控，兼容性由 web-tree-sitter 运行时加载校验兜底',
    generatedAt: new Date().toISOString(),
    source: 'self-built',
    grammars,
  };
  fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

/**
 * web-tree-sitter 运行时 wasm（tree-sitter.wasm）就位到 static/ 根：runtime.test 与 dev
 * 服务器直接读文件系统，不经 vite（依赖版本由 packages/vviewer-highlight 的 pnpm-lock 锁定）。
 */
export function ensureRuntimeWasm(outDir = PATHS.outDir) {
  // web-tree-sitter 的 exports 不含 ./package.json，从主入口（包根下的 .cjs）反推包目录
  const require = createRequire(path.join(repoRoot, 'packages/vviewer-highlight/package.json'));
  const wtsDir = path.dirname(require.resolve('web-tree-sitter'));
  const dest = path.join(path.dirname(outDir), 'tree-sitter.wasm');
  fs.copyFileSync(path.join(wtsDir, 'tree-sitter.wasm'), dest);
  return dest;
}

// ---------- --fetch：grammar 源获取 ----------

/**
 * 解析 vendored languages.toml 的 [[grammar]] 段：
 * Map<name, { git, rev, subpath }>（subpath 缺省 ''）。缺 git/rev 的条目跳过（无源可取）。
 */
export function parseGrammarSources(tomlText) {
  const doc = parseToml(tomlText);
  const out = new Map();
  for (const g of doc.grammar ?? []) {
    if (!g || typeof g.name !== 'string') continue;
    const src = g.source ?? {};
    if (typeof src.git !== 'string' || typeof src.rev !== 'string') continue;
    out.set(g.name, { git: src.git, rev: src.rev, subpath: typeof src.subpath === 'string' ? src.subpath : '' });
  }
  return out;
}

/**
 * 取数计划：解析后的目标（build-list 与/或 languages.toml 兜底条目）逐条 join sources。
 * 缺 git/rev 的记入 missing（fetch 前即知，CI 直接可见）。
 */
export function planFetch(targets, grammarSources) {
  const plan = [];
  const missing = [];
  for (const t of targets) {
    const src = grammarSources.get(t.name);
    if (!src) {
      missing.push({ name: t.name, reason: 'no [[grammar]] source (git/rev) in languages.toml' });
      continue;
    }
    plan.push({ name: t.name, subpath: t.subpath, git: src.git, rev: src.rev });
  }
  return { plan, missing };
}

/**
 * 构建前确保 tree-sitter.json 存在：cli 0.27 只在有该配置时编译并链接外置 scanner
 * （src/scanner.c|cc），缺失则产物缺 scanner 符号导致链接失败（yaml/vue/php 实测）。
 * 对没有配置的老 grammar 写最小 shim；符号名先按 name 的 -→_ 变换推导，并在 parser.c
 * 中校验（c-sharp → tree_sitter_c_sharp），推导失败退化为 parser.c 内首个符号匹配。
 */
export function ensureTreeSitterConfig(srcDir, name) {
  const configFile = path.join(srcDir, 'tree-sitter.json');
  if (fs.existsSync(configFile)) return 'existing';
  const srcDirPath = path.join(srcDir, 'src');
  const scanner = ['scanner.c', 'scanner.cc', 'scanner.cpp'].map((f) => path.join(srcDirPath, f)).find((f) => fs.existsSync(f));
  if (!scanner) return 'not-needed'; // 纯 parser.c 无需配置
  const parserC = fs.readFileSync(path.join(srcDirPath, 'parser.c'), 'utf8');
  let symbol = name.replace(/-/g, '_');
  if (!parserC.includes(`tree_sitter_${symbol}`)) {
    const m = /tree_sitter_[a-z0-9_]+\s*\(/.exec(parserC);
    if (!m) return 'symbol-not-found';
    symbol = m[0].replace(/\s*\($/, '');
  }
  const config = { grammars: [{ name: symbol, path: '.' }] };
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
  return 'shimmed';
}

/** 单仓浅取：init → remote add → fetch --depth 1 <rev>（服务端按 SHA 取，GitHub/Codeberg 支持）
 *  → checkout FETCH_HEAD → 拷贝整仓树（滤 .git，判据 <subpath>/src/parser.c）到 outDir/<name>/。
 *  整仓拷贝保留仓库内布局（typescript/tsx/ocaml 的 scanner include 仓库根 common/scanner.h）。
 *  已存在同构源树（幂等重跑）返回 'skipped'。 */
export async function fetchOneGrammar(entry, { tmpRoot, outDir }) {
  const target = path.join(outDir, entry.name, entry.subpath);
  if (fs.existsSync(path.join(target, 'src', 'parser.c'))) return 'skipped';
  const dst = path.join(tmpRoot, entry.name);
  await fs.promises.rm(dst, { recursive: true, force: true });
  const git = (args) => execFile('git', args, { encoding: 'utf8', timeout: 300_000 });
  await fs.promises.mkdir(tmpRoot, { recursive: true });
  await git(['init', '-q', dst]);
  await git(['-C', dst, 'remote', 'add', 'origin', entry.git]);
  await git(['-C', dst, 'fetch', '-q', '--depth', '1', 'origin', entry.rev]);
  await git(['-C', dst, 'checkout', '-q', '--detach', 'FETCH_HEAD']);
  const srcRoot = entry.subpath ? path.join(dst, entry.subpath) : dst;
  if (!fs.existsSync(path.join(srcRoot, 'src', 'parser.c'))) {
    throw new Error(`parser.c not found under ${entry.subpath || '<root>'}/src`);
  }
  await fs.promises.rm(path.join(outDir, entry.name), { recursive: true, force: true });
  await fs.promises.mkdir(outDir, { recursive: true });
  await fs.promises.cp(dst, path.join(outDir, entry.name), {
    recursive: true,
    filter: (p) => !p.split(path.sep).includes('.git')
  });
  await fs.promises.rm(dst, { recursive: true, force: true });
  return 'fetched';
}

/**
 * 并发抓取整份计划（默认 8）：单仓失败记清单继续；结果写 fetchFailuresOut。
 * 返回 { fetched, skipped, failures }（failures 同时落盘，CI 以失败清单长度设门禁阈值）。
 */
export async function fetchGrammarSources({
  plan,
  outDir = PATHS.grammarsDir,
  failuresOut = PATHS.fetchFailuresOut,
  concurrency = 8,
} = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const failures = [];
  let fetched = 0;
  let skipped = 0;
  let cursor = 0;
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= plan.length) return;
      const entry = plan[i];
      try {
        const r = await fetchOneGrammar(entry, { tmpRoot: path.join(outDir, '.tmp'), outDir });
        if (r === 'fetched') {
          fetched++;
          // spec F §8 缝② cSymbol 交叉验证：gen-sources 的 manifest cSymbol 按
          // tree_sitter_<name，-→_> 规约派生，此处对成功落盘的源树反向验证 parser.c 实际
          // 符号，不符进 fetch-failures 失败清单（显式可见不静默；源树保留供人工复核，
          // self-build 侧符号检查的构建失败清单二次承接）。
          const parserC = path.join(outDir, entry.name, entry.subpath, 'src', 'parser.c');
          const sym = cSymbolOf(entry.name);
          if (!fs.readFileSync(parserC, 'utf8').includes(sym)) {
            failures.push({
              name: entry.name,
              subpath: entry.subpath,
              reason: `cSymbol mismatch: 期望 ${sym} 未见于 parser.c（spec F §8 交叉验证）`,
            });
          }
        } else skipped++;
      } catch (err) {
        failures.push({
          name: entry.name,
          git: entry.git,
          rev: entry.rev,
          reason: err instanceof Error ? (err.message || String(err)).split('\n').at(-1) : String(err)
        });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  fs.mkdirSync(path.dirname(failuresOut), { recursive: true });
  fs.writeFileSync(failuresOut, JSON.stringify(failures, null, 2) + '\n');
  return { fetched, skipped, failures };
}

export async function main(argv = process.argv.slice(2)) {
  const languagesFlag = (() => {
    const i = argv.indexOf('--languages');
    if (i === -1) return null;
    const v = argv[i + 1];
    if (!v) throw new Error('--languages 需要逗号分隔的语言名');
    return v.split(',').map((s) => s.trim()).filter(Boolean);
  })();
  const selection = argv.includes('--all') ? 'all' : argv.includes('--lite') ? 'lite' : languagesFlag;
  if (argv.includes('--lite') && languagesFlag) throw new Error('--lite 与 --languages 互斥');

  if (argv.includes('--fetch')) {
    ensureGenProducts();
    const buildList = JSON.parse(fs.readFileSync(PATHS.buildListJson, 'utf8')).filter((e) => e.parserCExists);
    const grammarSources = parseGrammarSources(fs.readFileSync(PATHS.languagesToml, 'utf8'));
    const { targets, unresolved } = resolveTargets(buildList, selection ?? 'all', loadAliases(), grammarSources);
    if (unresolved.length) console.warn(`[fetch] unresolved selection keys (skipped): ${JSON.stringify(unresolved)}`);
    const { plan, missing } = planFetch(targets, grammarSources);
    const { fetched, skipped, failures } = await fetchGrammarSources({ plan });
    console.log(`[fetch] planned ${plan.length}, fetched ${fetched}, skipped(cached) ${skipped}, failed ${failures.length}`);
    if (missing.length) console.warn(`[fetch] missing source: ${JSON.stringify(missing)}`);
    if (failures.length) console.warn(`[fetch] failures -> ${PATHS.fetchFailuresOut}: ${JSON.stringify(failures.map((f) => f.name))}`);
    return { fetched, skipped, failures, missing };
  }
  if (argv.includes('--self-build')) {
    ensureGenProducts();
    return selfBuild({ selection: selection ?? 'lite', force: argv.includes('--force') });
  }
  console.error('usage: node build.mjs --fetch [--lite|--languages x,y] | --self-build [--all|--languages x,y] [--force]');
  return process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

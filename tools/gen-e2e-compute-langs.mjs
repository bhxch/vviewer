#!/usr/bin/env node
// tools/gen-e2e-compute-langs.mjs — 导出「本次构建实际生效的 compute 语言集」。
//
// 为什么需要（2026-11 CI 首跑取证；Task 7 起高亮计算迁入 grammar-lib 动态库）：
// 服务端 /api/health 的 computeLanguages 宣告集 = **grammar 动态库实际注册**的可
// 高亮语言集，两道收窄各有依据：
//   ① grammar-lib/build.rs：core manifest（server/grammars-core-manifest.json，仅
//      class=core 子集）条目中**源树缺失**者跳过（partial 构建，CI 只 fetch 17 语
//      源树 → 只编译 17 语；2026-11-27 起含 djot——BUG-33 e2e 回归守卫所需，见
//      ci.yml e2e-prep 补源树步注释）；
//   ② grammar-lib/src/queries.rs：**缺 highlights.scm 资产**者剔除（上游 helix 删了
//      部分语言的 queries 目录）。
// 而 e2e-server 侧的断言原本取 server/grammars-manifest.json 的「有查询资产」条目数
// （全量 301 语 → 284 条）——该口径只在**全量构建**下成立：CI 的服务端二进制是
// 17 语 partial 构建，manifest 又**刻意不下发**（e2e-prep 的 e2e-repo-tree 说明），
// 故 CI 侧该期望恒为 null、断言退化为「长度 > 0」（恒不执行真断言）。
//
// Task 12（spec 残余 ⑤）起新增**真值源**：grammar-lib 的 `effective-languages` bin
// 直接调用 `vviewer_grammars::supported_languages()`（实际注册表）输出
// `{"languages":[...]}`；e2e-prep 构建后运行该 bin 并把文件经 `--effective-langs`
// 喂给本脚本 → 导出集与被测二进制**同源真值**（不再依赖按 build.rs/queries.rs 重写的
// JS 判据）。未提供 `--effective-langs` 时回退到原启发式判据（本地跑 e2e-server 时
// 无该 bin 产物，构建输入口径与 CI 同源），payload 用 `source` 区分
// （'grammar-lib' | 'heuristic'）。
//
// 用法：
//   node tools/gen-e2e-compute-langs.mjs                 # JSON 打到 stdout（启发式）
//   node tools/gen-e2e-compute-langs.mjs --effective-langs <file>  # grammar-lib 真值模式
//   node tools/gen-e2e-compute-langs.mjs --out <file>     # 同时写文件
//   node tools/gen-e2e-compute-langs.mjs --check <file>   # 校验文件内容与现算一致（只比 languages）
//   env VV_GRAMMAR_EFFECTIVE_LANGS=<file> 等价于 --effective-langs（CLI 参数优先）
// 退出码：0 成功；1 effective-langs 非法/缺参数/未知参数/--check 目标非法 JSON（含读失败）/
// core manifest 非法 JSON；2 输入缺失（core manifest 不在位——本地降级面，CI 侧应视为构建
// 面破损）；3 校验目标缺失；4 语言集漂移。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/**
 * manifest：grammar-lib build.rs 的编译期输入（gen-licenses 产出的 core 子集，
 * 构建源头化后不入库；缺失须先跑 gen-licenses——其前置是全量 manifest）
 */
export const DEFAULT_MANIFEST_PATH = path.join(repoRoot, 'server', 'grammars-core-manifest.json');
/** grammar 源树根：与 grammar-lib/build.rs 的 sources_root 构造逐字一致（server 锚点） */
export const DEFAULT_SOURCES_ROOT = path.resolve(
  path.join(repoRoot, 'server', 'grammar-lib'),
  '..',
  process.env.VV_GRAMMAR_SOURCES ?? '../tools/grammar-builder/out/grammars'
);
/** 查询三件套资产根：grammar-lib/build.rs 的 copy_queries 输入（queries/<dir>/highlights.scm） */
export const DEFAULT_QUERIES_ROOT = path.join(
  repoRoot,
  'packages',
  'vviewer-highlight',
  'assets',
  'queries'
);

/**
 * 判据（与 grammar-lib build.rs / queries.rs 同款，启发式回退面）：
 * - 已编译：`<sources>/<dir>[/<subpath>]/src/parser.c` 存在；
 * - 已注册：`<queries>/<dir>/highlights.scm` 存在且 trim 后非空。
 * @param {{ manifestPath?: string, sourcesRoot?: string, queriesRoot?: string }} [paths]
 * @returns {{ counts?: { manifest: number, built: number, registered: number }, languages?: string[], sources?: { manifest: string, sourcesRoot: string, queriesRoot: string }, error?: string }}
 * @throws {Error} core manifest 存在但非合法 JSON（输入非法；CLI 侧对应退出码 1）
 */
export function computeEffectiveLanguages({
  manifestPath = DEFAULT_MANIFEST_PATH,
  sourcesRoot = DEFAULT_SOURCES_ROOT,
  queriesRoot = DEFAULT_QUERIES_ROOT
} = {}) {
  if (!existsSync(manifestPath)) {
    return {
      error:
        `core manifest 不存在：${manifestPath}\n` +
        '先跑 node tools/grammar-builder/gen-licenses.mjs（需先 pnpm gen:sources 生成全量 manifest）'
    };
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`core manifest 非法 JSON（${manifestPath}）：${reason}`, { cause: err });
  }
  const entries = Array.isArray(manifest?.grammars) ? manifest.grammars : [];
  const built = [];
  const registered = [];
  for (const e of entries) {
    const rel = e.subpath ? `${e.dir}/${e.subpath}` : e.dir;
    const parser = path.join(sourcesRoot, rel, 'src', 'parser.c');
    if (!existsSync(parser)) continue;
    built.push(e.name);
    const highlights = path.join(queriesRoot, e.dir, 'highlights.scm');
    if (!existsSync(highlights)) continue;
    if (readFileSync(highlights, 'utf8').trim().length === 0) continue;
    registered.push(e.name);
  }
  return {
    counts: { manifest: entries.length, built: built.length, registered: registered.length },
    languages: registered.sort(),
    sources: {
      manifest: path.relative(repoRoot, manifestPath),
      sourcesRoot: path.relative(repoRoot, sourcesRoot),
      queriesRoot: path.relative(repoRoot, queriesRoot)
    }
  };
}

/**
 * 校验并归一 effective-langs 输入：只接受 `{"languages":[...]}` 对象形态
 * （顶层裸字符串数组不在契约内，拒绝），要求非空字符串数组，返回排序副本
 * （不修改入参）。
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizeEffectiveLangs(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('effective-langs 须为 {"languages":[...]} 对象形态');
  }
  const raw = /** @type {{ languages?: unknown }} */ (value).languages;
  if (!Array.isArray(raw)) {
    throw new Error('effective-langs 须为 {"languages":[...]} 对象形态（languages 须为数组）');
  }
  if (raw.length === 0) {
    throw new Error('effective-langs 语言集为空（构建输入面破损）');
  }
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new Error('effective-langs 须为非空字符串数组（含非字符串项或空字符串）');
    }
  }
  return [...raw].sort();
}

/**
 * 解析并校验 effective-langs 文件文本（JSON.parse + 排序校验）。
 * @param {string} text
 * @returns {string[]}
 */
export function parseEffectiveLangsText(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`effective-langs 文件非合法 JSON：${reason}`, { cause: err });
  }
  return normalizeEffectiveLangs(parsed);
}

/**
 * 构造导出 payload（纯函数）。
 * - 传 `effectiveLangs`（`{"languages":[...]}` 解析结果对象，不接受顶层裸数组）→
 *   grammar-lib 真值模式：排序、校验非空字符串数组，`source: 'grammar-lib'`，`counts: { effective: n }`；
 * - 否则必须传 `heuristic`（`computeEffectiveLanguages` 的返回值）→ `source: 'heuristic'`，
 *   保留 counts / sources。
 * @param {{ effectiveLangs?: unknown, effectiveLangsPath?: string | null, heuristic?: { counts?: Record<string, number>, languages?: string[], sources?: Record<string, string>, error?: string } | null, generatedAt?: string }} [opts]
 * @returns {{ note: string, generatedAt: string, source: 'grammar-lib' | 'heuristic', sources: Record<string, string>, counts: Record<string, number>, languages: string[] }}
 */
export function buildEffectivePayload({
  effectiveLangs = null,
  effectiveLangsPath = null,
  heuristic = null,
  generatedAt = new Date().toISOString()
} = {}) {
  if (effectiveLangs !== null && effectiveLangs !== undefined) {
    const languages = normalizeEffectiveLangs(effectiveLangs);
    return {
      note: '本次构建实际生效的 compute 语言集（grammar-lib supported_languages() 注册真值导出）',
      generatedAt,
      source: 'grammar-lib',
      sources: {
        effectiveLangs: effectiveLangsPath ?? 'grammar-lib effective-languages bin'
      },
      counts: { effective: languages.length },
      languages
    };
  }
  if (heuristic !== null && heuristic.error) {
    throw new Error(heuristic.error);
  }
  if (heuristic === null || typeof heuristic !== 'object' || !Array.isArray(heuristic.languages)) {
    throw new Error('缺少 effectiveLangs 与启发式计算结果（二者须传其一）');
  }
  return {
    note: '本次构建实际生效的 compute 语言集（grammar-lib build.rs 已编译 ∩ queries.rs 已注册，core manifest 口径）',
    generatedAt,
    source: 'heuristic',
    sources: heuristic.sources ?? {
      manifest: path.relative(repoRoot, DEFAULT_MANIFEST_PATH),
      sourcesRoot: path.relative(repoRoot, DEFAULT_SOURCES_ROOT),
      queriesRoot: path.relative(repoRoot, DEFAULT_QUERIES_ROOT)
    },
    counts: heuristic.counts ?? {},
    languages: [...heuristic.languages].sort()
  };
}

/**
 * 解析 CLI 参数（纯函数）：`--effective-langs` / `--out` / `--check <path>`；
 * 未给 `--effective-langs` 时回退 env `VV_GRAMMAR_EFFECTIVE_LANGS`。
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ effectiveLangsPath: string | null, outPath: string | null, checkPath: string | null }}
 */
export function parseCliArgs(argv, env = process.env) {
  const out = { effectiveLangsPath: null, outPath: null, checkPath: null };
  /** @type {Record<string, 'effectiveLangsPath' | 'outPath' | 'checkPath'>} */
  const flags = {
    '--effective-langs': 'effectiveLangsPath',
    '--out': 'outPath',
    '--check': 'checkPath'
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const key = flags[arg];
    if (!key) {
      throw new Error(`未知参数：${arg}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${arg} 缺参数值`);
    }
    out[key] = value;
    i += 1;
  }
  if (out.effectiveLangsPath === null && env.VV_GRAMMAR_EFFECTIVE_LANGS) {
    out.effectiveLangsPath = env.VV_GRAMMAR_EFFECTIVE_LANGS;
  }
  return out;
}

/**
 * CLI 主流程（返回退出码；不直接 process.exit，供 isMain 守卫下发）。
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @returns {number}
 */
export function runCli(argv = process.argv.slice(2), env = process.env) {
  let cli;
  try {
    cli = parseCliArgs(argv, env);
  } catch (err) {
    console.error(`[gen-e2e-compute-langs] ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  let payload;
  if (cli.effectiveLangsPath !== null) {
    let effectiveLangs;
    try {
      effectiveLangs = parseEffectiveLangsText(readFileSync(cli.effectiveLangsPath, 'utf8'));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(
        `[gen-e2e-compute-langs] effective-langs 非法（${cli.effectiveLangsPath}）：${reason}`
      );
      return 1;
    }
    payload = buildEffectivePayload({
      effectiveLangs: { languages: effectiveLangs },
      effectiveLangsPath: cli.effectiveLangsPath
    });
  } else {
    let result;
    try {
      result = computeEffectiveLanguages();
    } catch (err) {
      console.error(`[gen-e2e-compute-langs] ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
    if (result.error) {
      console.error(`[gen-e2e-compute-langs] ${result.error}`);
      return 2;
    }
    payload = buildEffectivePayload({ heuristic: result });
  }

  if (cli.checkPath) {
    if (!existsSync(cli.checkPath)) {
      console.error(`[gen-e2e-compute-langs] 校验目标不存在：${cli.checkPath}`);
      return 3;
    }
    let prev;
    try {
      prev = JSON.parse(readFileSync(cli.checkPath, 'utf8'));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(
        `[gen-e2e-compute-langs] --check 目标非法（${cli.checkPath}）：${reason}`
      );
      return 1;
    }
    const prevLanguages =
      prev !== null && typeof prev === 'object' && Array.isArray(prev.languages)
        ? prev.languages
        : [];
    const same = JSON.stringify(prevLanguages) === JSON.stringify(payload.languages);
    console.log(
      `[gen-e2e-compute-langs] 校验 ${cli.checkPath}：${same ? '一致' : '不一致'}（现算 ${payload.languages.length} 条 / 文件 ${prevLanguages.length} 条）`
    );
    if (!same) {
      console.error('[gen-e2e-compute-langs] 语言集不一致——构建输入与下发清单已漂移');
      return 4;
    }
  } else {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  }

  if (cli.outPath) {
    mkdirSync(path.dirname(path.resolve(cli.outPath)), { recursive: true });
    writeFileSync(cli.outPath, `${JSON.stringify(payload, null, 2)}\n`);
    console.error(
      `[gen-e2e-compute-langs] 已写出 ${cli.outPath}（${payload.languages.length} 条语言）`
    );
  }
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.exitCode = runCli();
}

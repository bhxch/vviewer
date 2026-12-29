// @vitest-environment node
/**
 * pack-npm.real.test.ts — PKG-01 · 每包 ≤50MB **真实资产**实测（spec M11 修法①：本地条件跳过 +
 * 全量集实跑）。
 *
 * 为什么需要这个文件：tools/grammar-builder/test/pack-npm.test.ts 的 482 行全是**合成夹具**
 * （fixture() 造假 wasm 字节 + 假 manifest + 假 queries），零真实资产验证——产品门禁
 * 「每包 ≤50MB」（pack-npm.mjs:49 DEFAULT_PACK_LIMIT_BYTES / :301-308 门禁第 1 段 /
 * :378-390 门禁第 2 段）从未在真实 wasm 上跑过。
 *
 * 实跑条件（**按 manifest.grammars 子对象键数**判——顶层恒为 note/generatedAt/source/grammars
 * 四键，按顶层键数计数恒 <100 → 连 grammar.yml 的全量 job 也永远 skip，真实体积门禁静默失效）：
 *   - manifest.json 不存在 → 真实资产套件整体 skip（无资产环境）
 *   - manifest.grammars 缺失/非对象 → **判红**（清单形态异常，不得静默 skip）
 *   - 条目数 < 100 → skip（本地 lite 集 34 条；全量集 301 条在 grammar.yml 的 self-build job 实跑）
 *
 * `VV_PACK_REAL_REQUIRED=1`（CI 全量 job 设）：把「跳过」本身判红——全量 job 的清单里没有可测的
 * 真实资产即真实体积门禁静默失效（恒空断言），必须当场红，而不是 skip 后绿灯通过；同时把生效
 * 门槛放宽到「有清单条目即测」（实测对象是**在位的真实资产**；资产完整度由 grammar.yml 既有的
 * 动态等式门禁负责，本门不越界改它的语义——构建降级不因此被本门拦下）。
 *
 * 断言（对照设计稿 §10.4 四条；③ 的口径经实测订正，理由见下）：
 *   ① 每包解包字节 ≤ 50MB（门禁第 2 段口径：除 package.json 元数据）
 *   ② 包数 ≥ 载荷推导下界 ceil(Σ载荷/门禁)（全量集载荷 ~228MB → 下界 ≥5，严于设计稿「≥2」；
 *      lite 集载荷 46.6MB < 50MB → 下界 1，拆 1 包即正确，不假红）
 *   ③ 拆包守恒：拆包 wasm 载荷 == 单包 wasm 载荷；清单语言自有 queries 相同；拆分侧额外包含
 *      inherits 闭包父查询目录（每包自包含，共享父目录可跨包重复，按闭包并集核对）
 *   ④ 每包 manifest 条目的 file 集 == 包内 wasm 文件集（无悬空、无多余）；queries 目录 ==
 *      本包语言 inherits 闭包（自身 + 父查询目录）∩ 源侧存在目录
 *
 * ③ 的口径订正（实测证据，lite 集本地实跑）：设计稿原文「Σ 包字节 == 全量单包字节」**不成立**
 * （实测 Σ 拆包 46.65MB vs 单包 47.43MB）——单包把整棵 queries 树拷进包（含清单外的语言目录），
 * 拆包只拷清单语言、且每包各带一份 license/README/manifest 元数据 → 两口径本就不可比。
 * 守恒的可比口径是**载荷**（wasm + 清单语言的 queries），该口径实测逐字节相等。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PACK_LIMIT_BYTES,
  loadQueryDirAliases,
  main,
  queryClosureForLang,
  queryDirSeedsFor
} from '../pack-npm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const grammarsDir = path.join(repoRoot, 'apps/web/static/grammars');
const manifestPath = path.join(grammarsDir, 'manifest.json');
const queriesDir = path.join(repoRoot, 'packages/vviewer-highlight/assets/queries');
const licenseIndexPath = path.join(repoRoot, 'server/grammar-licenses/index.json');
const languagesTomlPath = path.join(repoRoot, 'tools/grammar-builder/languages.toml');
const queryAliases = loadQueryDirAliases(languagesTomlPath);
/** 语言查询闭包（含 languages.toml 别名语言目录 + inherits 闭包，与 pack-npm 打包口径一致） */
function closureForLang(lang: string): Set<string> {
  const out = new Set<string>();
  for (const seed of queryDirSeedsFor(lang, queryAliases)) {
    for (const dirName of queryClosureForLang(seed, queriesDir)) out.add(dirName);
  }
  return out;
}

/** 实跑门槛：manifest.grammars 条目数 ≥ 该值才实跑真实资产（本地 lite 集 34 / 全量集 301） */
const REAL_MIN_ENTRIES = 100;

/** 打包超时：真实全量集 ~230MB 拷贝 + 两次装箱，vitest 默认 5s 必爆 */
const PACK_TIMEOUT_MS = 900_000;

const PACKAGE_NAME = '@scope/vviewer-grammars-full';
const PACKAGE_VERSION = '0.0.0-pkg01-real';

interface ManifestState {
  exists: boolean;
  /** manifest.grammars 是普通对象（字段缺失/非对象即清单形态异常） */
  grammarsFieldOk: boolean;
  entryCount: number;
  anomaly?: string;
}

/** 读清单形态（不抛错——异常形态交由守卫用例判红，避免整文件崩在模块加载期） */
function readManifestState(): ManifestState {
  if (!existsSync(manifestPath)) return { exists: false, grammarsFieldOk: false, entryCount: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {
      exists: true,
      grammarsFieldOk: false,
      entryCount: 0,
      anomaly: `manifest.json 解析失败: ${(err as Error).message}`,
    };
  }
  const grammars = (parsed as { grammars?: unknown } | null)?.grammars;
  const ok = typeof grammars === 'object' && grammars !== null && !Array.isArray(grammars);
  return {
    exists: true,
    grammarsFieldOk: ok,
    entryCount: ok ? Object.keys(grammars as Record<string, unknown>).length : 0,
    anomaly: ok ? undefined : 'manifest.grammars 缺失或非对象（清单形态异常——不得静默跳过真实资产实测）',
  };
}

const manifestState = readManifestState();

/** CI 全量 job 设该变量：要求真实资产套件必须实跑，跳过即判红（防「恒空门禁」静默失效） */
const REQUIRE_REAL_RUN = process.env.VV_PACK_REAL_REQUIRED === '1';

/**
 * 实跑门槛（**只可下调，不可上调**）：下调让本地 lite 集也能实跑真路径（自验用）；
 * 上调 = 在 CI 逃逸真实体积门禁 → 一律夹回 REAL_MIN_ENTRIES 以内。
 */
const MIN_ENTRIES = (() => {
  const raw = Number(process.env.VV_PACK_REAL_MIN_ENTRIES ?? REAL_MIN_ENTRIES);
  if (!Number.isFinite(raw) || raw <= 0) return REAL_MIN_ENTRIES;
  return Math.min(REAL_MIN_ENTRIES, Math.floor(raw));
})();

/**
 * 生效门槛：CI 要求实跑（VV_PACK_REAL_REQUIRED=1）时放宽到「有清单条目即测」——实测对象是**在位的
 * 真实资产**，资产完整度由 grammar.yml 既有的动态等式门禁负责，本门不越界改它的语义；本地按
 * MIN_ENTRIES（100 条）判——本地 lite 集（34 条）不适用本用例。
 */
const EFFECTIVE_MIN_ENTRIES = REQUIRE_REAL_RUN ? 1 : MIN_ENTRIES;

/** 跳过原因（非空即跳过真实资产套件；清单形态异常时由守卫用例判红，不静默） */
const skipReason = !manifestState.exists
  ? `manifest.json 不存在（${manifestPath}）——无本地资产环境`
  : !manifestState.grammarsFieldOk
    ? (manifestState.anomaly ?? '清单形态异常')
    : manifestState.entryCount < EFFECTIVE_MIN_ENTRIES
      ? `清单条目数 ${manifestState.entryCount} < ${EFFECTIVE_MIN_ENTRIES}（本地 lite 集；全量集在 grammar.yml 的 self-build job 实跑）`
      : null;

interface PackStat {
  name: string;
  outDir: string;
  langs: string[];
  /** 门禁第 2 段口径的解包字节（除 package.json 元数据） */
  totalBytes: number;
  wasmBytes: number;
  queriesBytes: number;
  manifestBytes: number;
  /** 包内 grammars/*.wasm 文件名（排序） */
  wasmFiles: string[];
  /** 包内 manifest 条目（lang → { file }） */
  manifestEntries: Record<string, { file: string }>;
  /** 包内 queries/<lang>/ 归属语言（排序） */
  queryLangs: string[];
  /** 包内 queries 按语言分摊的字节（queries/<lang>/** 口径） */
  queriesBytesByLang: Record<string, number>;
}

/** 源侧单个查询目录的 .scm 字节数（闭包核对口径：pack 只拷 .scm） */
const sourceQueryBytesCache = new Map<string, number>();
function sourceQueryBytes(lang: string): number {
  const cached = sourceQueryBytesCache.get(lang);
  if (cached !== undefined) return cached;
  let bytes = 0;
  const dir = path.join(queriesDir, lang);
  if (existsSync(dir)) {
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.scm')) bytes += statSync(p).size;
      }
    };
    walk(dir);
  }
  sourceQueryBytesCache.set(lang, bytes);
  return bytes;
}

/** 递归列包内文件（rel 相对包根，正斜杠） */
function walkPack(dir: string, root = dir): { rel: string; bytes: number }[] {
  const out: { rel: string; bytes: number }[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkPack(p, root));
    else out.push({ rel: path.relative(root, p).split(path.sep).join('/'), bytes: statSync(p).size });
  }
  return out;
}

/** 量一个包（拆包子包与单包同口径量法） */
function statPack(outDir: string, name: string, langs: string[]): PackStat {
  const files = walkPack(outDir);
  const wasmFiles = files.filter((f) => f.rel.startsWith('grammars/') && f.rel.endsWith('.wasm'));
  const queryFiles = files.filter((f) => f.rel.startsWith('queries/'));
  const manifestBytes = files.find((f) => f.rel === 'grammars/manifest.json')?.bytes ?? 0;
  const manifest = JSON.parse(readFileSync(path.join(outDir, 'grammars', 'manifest.json'), 'utf8')) as {
    grammars: Record<string, { file: string }>;
  };
  const queriesBytesByLang: Record<string, number> = {};
  for (const f of queryFiles) {
    const segs = f.rel.split('/');
    if (segs.length < 3) continue; // queries/ 根级文件不归属语言（拆分只拷语言目录）
    const lang = segs[1]!;
    queriesBytesByLang[lang] = (queriesBytesByLang[lang] ?? 0) + f.bytes;
  }
  return {
    name,
    outDir,
    langs,
    totalBytes: files.filter((f) => f.rel !== 'package.json').reduce((s, f) => s + f.bytes, 0),
    wasmBytes: wasmFiles.reduce((s, f) => s + f.bytes, 0),
    queriesBytes: queryFiles.reduce((s, f) => s + f.bytes, 0),
    manifestBytes,
    wasmFiles: wasmFiles.map((f) => f.rel.slice('grammars/'.length)).sort(),
    manifestEntries: manifest.grammars,
    queryLangs: Object.keys(queriesBytesByLang).sort(),
    queriesBytesByLang,
  };
}

describe('PKG-01 真实资产实测 · 清单形态守卫（恒跑，不随真实资产套件跳过）', () => {
  it('manifest.json 存在时必须有 grammars 子对象（缺失/非对象即红——不得静默 skip）；要求实跑时条目数须达标', () => {
    if (!manifestState.exists) {
      // 无资产环境：真实资产套件按设计整体 skip，此处只断言「跳过是显式的」而非清单异常
      expect(manifestState.entryCount).toBe(0);
      if (REQUIRE_REAL_RUN) {
        throw new Error(`要求实跑但无资产：${manifestPath} 不存在（清单未就位——真实体积门禁不得静默跳过）`);
      }
      return;
    }
    expect(manifestState.grammarsFieldOk, manifestState.anomaly).toBe(true);
    expect(manifestState.entryCount).toBeGreaterThan(0);
    if (REQUIRE_REAL_RUN) {
      expect(skipReason, `要求实跑但被跳过：${skipReason}`).toBeNull();
    }
  });
});

describe.skipIf(skipReason !== null)('PKG-01 真实资产实测（全量集：每包 ≤50MB + 拆包守恒 + manifest/wasm 键集一致）', () => {
  let splitOut = '';
  let singleOut = '';
  let packs: PackStat[] = [];
  let singlePack: PackStat | null = null;
  let srcEntries: Record<string, { file: string }> = {};
  let srcLangs: string[] = [];

  beforeAll(async () => {
    const allEntries = (JSON.parse(readFileSync(manifestPath, 'utf8')) as { grammars: Record<string, { file: string }> })
      .grammars;
    // spec §5.2：core 包仅含 class=core 语言（gpl 11 + exclude 1 不入主包）；期望语言集以
    // gen-licenses 产物 index.json 的 class 过滤（CI grammar job 在 PKG-01 前跑 gen-licenses）
    const classByLang = new Map<string, string>();
    if (existsSync(licenseIndexPath)) {
      const index = JSON.parse(readFileSync(licenseIndexPath, 'utf8')) as {
        grammars: Array<{ grammar: string; class: string }>;
      };
      for (const g of index.grammars) classByLang.set(g.grammar, g.class);
    }
    srcEntries = Object.fromEntries(Object.entries(allEntries).filter(([lang]) => classByLang.get(lang) === 'core'));
    srcLangs = Object.keys(srcEntries);
    splitOut = mkdtempSync(path.join(tmpdir(), 'vv-pkg-real-split-'));
    singleOut = mkdtempSync(path.join(tmpdir(), 'vv-pkg-real-single-'));
    // 拆包：走产品 CLI 等价入口（main + env），门禁用生产缺省 50MB（不设 VV_NPM_SPLIT_LIMIT_MB）
    const results = (await main({
      VV_NPM_PACKAGE_NAME: PACKAGE_NAME,
      VV_NPM_PACKAGE_VERSION: PACKAGE_VERSION,
      VV_NPM_OUT: splitOut,
      VV_NPM_SPLIT: '1',
    })) as { outDir: string; name: string; langs: string[] }[];
    packs = results.map((r) => statPack(r.outDir, r.name, r.langs));
    // 单包：同一资产的独立装箱（守恒对照侧）
    await main({
      VV_NPM_PACKAGE_NAME: PACKAGE_NAME,
      VV_NPM_PACKAGE_VERSION: PACKAGE_VERSION,
      VV_NPM_OUT: singleOut,
    });
    singlePack = statPack(singleOut, PACKAGE_NAME, srcLangs);
    console.log(
      `[PKG-01] 真实资产拆包：清单 core ${srcLangs.length} 条 → ${packs.length} 包；` +
        `逐包解包字节 ${packs.map((p) => `${p.name}=${(p.totalBytes / 1048576).toFixed(1)}MB`).join(' ')}`,
    );
  }, PACK_TIMEOUT_MS);

  afterAll(() => {
    if (splitOut) rmSync(splitOut, { recursive: true, force: true });
    if (singleOut) rmSync(singleOut, { recursive: true, force: true });
  });

  it('① 每包解包字节 ≤ 50MB（门禁第 2 段口径：除 package.json 元数据）', () => {
    expect(packs.length).toBeGreaterThan(0);
    for (const p of packs) {
      expect(p.totalBytes, `${p.name} 解包字节（除 package.json）`).toBeLessThanOrEqual(DEFAULT_PACK_LIMIT_BYTES);
    }
  });

  it('② 包数 ≥ 载荷推导下界 ceil(Σ载荷/门禁)（全量集下界 ≥5，严于设计稿「≥2」）+ 盘面与返回值一致', () => {
    const payloadBytes = packs.reduce((s, p) => s + p.wasmBytes + p.queriesBytes, 0);
    const minPacks = Math.max(1, Math.ceil(payloadBytes / DEFAULT_PACK_LIMIT_BYTES));
    expect(packs.length).toBeGreaterThanOrEqual(minPacks);
    // 拆包只落 p1..pN 子目录（根目录无单包产物）——盘面与产品返回值必须一致
    expect(readdirSync(splitOut).filter((n) => /^p\d+$/.test(n)).sort()).toEqual(packs.map((_, i) => `p${i + 1}`));
    // 包名 p1..pN 连续（pack-npm.mjs 的 `${name}-p${i}` 契约）
    expect(packs.map((p) => p.name)).toEqual(packs.map((_, i) => `${PACKAGE_NAME}-p${i + 1}`));
  });

  it('③ 拆包守恒：wasm 与清单语言自有 queries 守恒；父查询闭包按每包并集计入（两次独立装箱互为对照）', () => {
    const single = singlePack as PackStat;
    const splitWasm = packs.reduce((s, p) => s + p.wasmBytes, 0);
    const splitQueries = packs.reduce((s, p) => s + p.queriesBytes, 0);
    // 单包侧只计清单语言自有查询目录（单包把整棵 queries 树拷进包，含清单外语言目录 → 不可比口径）
    const singleOwnQueries = srcLangs.reduce((s, lang) => s + (single.queriesBytesByLang[lang] ?? 0), 0);
    const splitOwnQueries = srcLangs.reduce((s, lang) => {
      const pack = packs.find((p) => p.langs.includes(lang));
      return s + (pack?.queriesBytesByLang[lang] ?? 0);
    }, 0);
    expect(splitWasm, '拆包 wasm 载荷 == 单包 wasm 载荷').toBe(single.wasmBytes);
    expect(splitOwnQueries, '拆包自有 queries 载荷 == 单包同口径').toBe(singleOwnQueries);
    // inherits 闭包父目录随语言入包（共享父目录可跨包重复）：拆分 queries 总量 == 各包闭包并集字节
    const expectedSplitQueries = packs.reduce((sum, p) => {
      const dirs = new Set<string>();
      for (const lang of p.langs) for (const dirName of closureForLang(lang)) dirs.add(dirName);
      let bytes = 0;
      for (const dirName of dirs) bytes += sourceQueryBytes(dirName);
      return sum + bytes;
    }, 0);
    expect(splitQueries, '拆包 queries 载荷 == 各包 inherits 闭包并集').toBe(expectedSplitQueries);
    // 清单条目在拆包间**恰好一次**（不丢不重）
    const entrySeen = new Map<string, number>();
    for (const p of packs) for (const lang of Object.keys(p.manifestEntries)) entrySeen.set(lang, (entrySeen.get(lang) ?? 0) + 1);
    expect([...entrySeen.keys()].sort()).toEqual([...srcLangs].sort());
    expect([...entrySeen.values()].every((n) => n === 1)).toBe(true);
    // wasm 文件集同理（每份 wasm 恰好落一个包）
    const wasmSeen = new Map<string, number>();
    for (const p of packs) for (const f of p.wasmFiles) wasmSeen.set(f, (wasmSeen.get(f) ?? 0) + 1);
    expect([...wasmSeen.keys()].sort()).toEqual(Object.values(srcEntries).map((e) => e.file).sort());
    expect([...wasmSeen.values()].every((n) => n === 1)).toBe(true);
  });

  it('④ 每包 manifest 条目的 file 集 == 包内 wasm 文件集（无悬空、无多余）+ queries 跟随语言及其 inherits 闭包', () => {
    for (const p of packs) {
      const entryFiles = Object.values(p.manifestEntries).map((e) => e.file).sort();
      expect(entryFiles, `${p.name} manifest 条目 file 集 == 包内 wasm 文件集`).toEqual(p.wasmFiles);
      // queries 自包含：包内 queries 目录 == 本包语言 inherits 闭包（自身+父查询目录）∩ 源侧存在目录
      const expectedDirs = new Set<string>();
      for (const lang of p.langs) {
        for (const dirName of closureForLang(lang)) expectedDirs.add(dirName);
      }
      expect(p.queryLangs, `${p.name} queries 语言/闭包目录`).toEqual([...expectedDirs].sort());
      for (const lang of p.langs) {
        if (existsSync(path.join(queriesDir, lang))) {
          expect(p.queryLangs, `${p.name} 含语言 ${lang} 自身 queries`).toContain(lang);
        }
      }
    }
  });
});

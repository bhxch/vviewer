#!/usr/bin/env node
// check-notices.mjs — THIRD_PARTY_NOTICES 完整性检查（默认 warning-only；--strict 缺登记或许可不在允许清单 exit 1）。
// 汇总 pnpm-lock importers 的运行时直接依赖（dependencies 段；跳过 @bhxch/vviewer-* workspace
// 链接与 devDependencies；optionalDependencies 不纳入——可选平台包可能未安装，约定见
// license-bundle.mjs parseImportersSection），从 node_modules/<pkg>/package.json 读
// license 字段，与 NOTICES 表格登记名对比，并用 license-bundle 的共享允许清单校验声明许可。
// --emit-bundle <dir>：调 license-bundle 采集运行时 JS 依赖许可全文写入 <dir>（缺许可文件 fail-fast）。
// --check-bundle <dir>：只跑产物内许可检查（manifest 完整性/文本/版权行 + JS/Rust 闭包覆盖），
//   不混跑直接依赖登记/允许清单；有问题打印到 stderr 并 exit 1。
// 用法：node tools/check-notices/check-notices.mjs [--strict] [--emit-bundle <dir>]
//       或 node tools/check-notices/check-notices.mjs --check-bundle <dir> [--expect <js|rust|js,rust>]
//          [--lock <path>] [--rust-metadata <json>]... [--canonical-licenses <dir>]
// --check-bundle 与 --strict/--emit-bundle 互斥（同用报错 exit 1）；--lock 相对路径按
// 当前工作目录（process.cwd()）解析（CLI 解析为绝对路径后再传入 checkLicenseBundle，
// 不按 repoRoot 解析）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_RUNTIME_LICENSES,
  checkLicenseBundle,
  collectJsLicenseEntries,
  collectRuntimeDepNames,
  isAllowedRuntimeLicense,
  writeLicenseBundle
} from '../license-bundle/license-bundle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

export const PATHS = {
  lock: process.env.VV_PNPM_LOCK ?? path.join(repoRoot, 'pnpm-lock.yaml'),
  notices: process.env.VV_NOTICES ?? path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'),
  repoRoot
};

/**
 * pnpm-lock importers 段的运行时直接依赖去重清单——与 license-bundle 共用同一锁解析
 * （collectRuntimeDepNames），仅检索 dependencies（跳过 dev/optional 与 workspace link）。
 */
export function collectRuntimeDeps(lockText) {
  return collectRuntimeDepNames(lockText);
}

/** NOTICES 表格第一列组件名（跳过表头与分隔行） */
export function parseNoticesNames(mdText) {
  const names = [];
  for (const line of mdText.split('\n')) {
    const m = line.match(/^\| ([^|]+?) \|/);
    if (!m) continue;
    const name = m[1].trim();
    if (name === '' || name === '组件' || name.startsWith('-') || name.startsWith(':')) continue;
    names.push(name);
  }
  return names;
}

/** 依赖名是否已登记：全等，或登记项以 "<dep>（" 开头（带中文注记的登记名，如 xlsx（SheetJS community）） */
export function isRegistered(dep, registered) {
  return registered.some((n) => n === dep || n.startsWith(`${dep}（`));
}

/** 读 <dir>/node_modules/<name>/package.json 的 license 字段；未安装返回 null */
export function readLicense(dir, name) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', name, 'package.json'), 'utf8'));
    const lic = pkg.license;
    if (typeof lic === 'string') return lic;
    if (lic && typeof lic === 'object' && typeof lic.type === 'string') return lic.type;
    if (Array.isArray(pkg.licenses)) {
      return pkg.licenses.map((l) => (typeof l === 'string' ? l : l?.type)).filter(Boolean).join(',');
    }
    return 'UNKNOWN';
  } catch {
    return null;
  }
}

/** 依次在根与各 workspace 包的 node_modules 找依赖的 license（pnpm 符号链接按 importer 就近） */
export function findLicense(repoRoot, name) {
  const candidates = [repoRoot];
  for (const group of ['apps', 'packages']) {
    try {
      for (const p of fs.readdirSync(path.join(repoRoot, group))) {
        candidates.push(path.join(repoRoot, group, p));
      }
    } catch {
      // fixture repo 可能没有 apps/ 或 packages/ 目录
    }
  }
  for (const dir of candidates) {
    const lic = readLicense(dir, name);
    if (lic !== null) return lic;
  }
  return null;
}

/**
 * @param {{
 *   strict?: boolean,
 *   emitBundle?: string | null,
 *   lock?: string,
 *   notices?: string,
 *   repoRoot?: string,
 *   canonicalLicensesDir?: string,
 *   checkBundle?: string | null,
 *   expect?: Array<'js' | 'rust'>,
 *   rustMetadata?: string[]
 * }} [options]
 * @returns {{
 *   deps: string[],
 *   registered: string[],
 *   missing: Array<{ name: string, license: string }>,
 *   licenseViolations: Array<{ name: string, license: string }>,
 *   problems: string[],
 *   checked: number,
 *   exitCode: number
 * }}
 */
export function main(options = {}) {
  if (options.checkBundle !== undefined && options.checkBundle !== null) {
    if (options.strict === true || (options.emitBundle !== undefined && options.emitBundle !== null)) {
      const problem = '--check-bundle 不能与 --strict/--emit-bundle 同时使用';
      console.error(`[check-notices] ${problem}`);
      return {
        deps: [],
        registered: [],
        missing: [],
        licenseViolations: [],
        problems: [problem],
        checked: 0,
        exitCode: 1
      };
    }
    // --check-bundle：只跑产物内检查（不混跑直接依赖登记/允许清单；CI 分步调用）
    const root = options.repoRoot ?? PATHS.repoRoot;
    const result = checkLicenseBundle({
      bundleDir: options.checkBundle,
      expect: options.expect ?? ['js'],
      lockPath: options.lock ?? (process.env.VV_PNPM_LOCK || path.join(root, 'pnpm-lock.yaml')),
      repoRoot: root,
      rustMetadataPaths: options.rustMetadata ?? [],
      canonicalLicensesDir: options.canonicalLicensesDir ?? undefined
    });
    if (result.problems.length > 0) {
      for (const problem of result.problems) console.error(`[check-notices] ${problem}`);
      return {
        deps: [],
        registered: [],
        missing: [],
        licenseViolations: [],
        problems: result.problems,
        checked: result.checked,
        exitCode: 1
      };
    }
    console.log(`[check-notices] 产物内许可检查通过：${options.checkBundle}（${result.checked} 条目）`);
    return {
      deps: [],
      registered: [],
      missing: [],
      licenseViolations: [],
      problems: [],
      checked: result.checked,
      exitCode: 0
    };
  }

  const strict = options.strict === true;
  const lockPath = options.lock ?? PATHS.lock;
  const noticesPath = options.notices ?? PATHS.notices;
  const root = options.repoRoot ?? PATHS.repoRoot;

  const deps = collectRuntimeDeps(fs.readFileSync(lockPath, 'utf8'));
  const registered = parseNoticesNames(fs.readFileSync(noticesPath, 'utf8'));
  const missing = [];
  const licenseViolations = [];
  for (const dep of deps) {
    const license = findLicense(root, dep);
    const licenseText = license ?? 'unknown（node_modules 未安装）';
    if (!isRegistered(dep, registered)) {
      missing.push({ name: dep, license: licenseText });
    }
    // 与 license-bundle 共用同一允许清单判断（spec §5.5 C：许可是不在允许清单须 fail-fast）
    if (!isAllowedRuntimeLicense(license)) {
      licenseViolations.push({ name: dep, license: licenseText });
    }
  }
  const gate = (text) => (strict ? console.error : console.warn)(text);
  if (missing.length > 0) {
    gate(
      `[check-notices] ${missing.length} 个运行时直接依赖未在 THIRD_PARTY_NOTICES.md 登记${strict ? '（strict 硬门禁）' : '（warning-only）'}：`
    );
    for (const m of missing) gate(`  - ${m.name}（license: ${m.license}）`);
    gate('[check-notices] 请补登记或确认其为开发期依赖（devDependencies 不检查）。');
  }
  if (licenseViolations.length > 0) {
    gate(
      `[check-notices] ${licenseViolations.length} 个运行时直接依赖的许可不在允许清单（${ALLOWED_RUNTIME_LICENSES.join(', ')}）${strict ? '（strict 硬门禁）' : '（warning-only）'}：`
    );
    for (const v of licenseViolations) gate(`  - ${v.name}（license: ${v.license}）`);
    gate('[check-notices] 请人工裁定（替换依赖、取得许可例外或更新 THIRD_PARTY_NOTICES.md 政策允许清单）。');
  }
  if (missing.length === 0 && licenseViolations.length === 0) {
    console.log(`[check-notices] OK：${deps.length} 个运行时直接依赖均已登记且声明许可在允许清单内。`);
  }

  if (options.emitBundle) {
    // repoRoot 内 canonical 目录定位（隔离：fixture 仓无该目录时不回落到本仓真实目录）
    const emitCanonicalDir =
      options.canonicalLicensesDir ?? path.join(root, 'tools/grammar-builder/canonical-licenses');
    const js = collectJsLicenseEntries({
      lockPath,
      repoRoot: root,
      canonicalLicensesDir: emitCanonicalDir
    });
    const summary = writeLicenseBundle({
      outDir: options.emitBundle,
      js,
      rust: [],
      extras: [],
      canonicalLicensesDir: emitCanonicalDir
    });
    console.log(`[check-notices] 已写出 JS 许可 bundle：${options.emitBundle}（js=${summary.js}，canonical 回退=${summary.fallbacks.length}）`);
    if (summary.fallbacks.length > 0) {
      console.log(
        `[check-notices] canonical 回退：${summary.fallbacks
          .map((f) => `${f.kind}/${f.name}（${f.declaredLicense}）`)
          .join(', ')}`
      );
    }
  }

  const exitCode = strict && (missing.length > 0 || licenseViolations.length > 0) ? 1 : 0;
  return {
    deps,
    registered,
    missing,
    licenseViolations,
    problems: [],
    checked: 0,
    exitCode
  };
}

/**
 * CLI 参数解析：兼容既有 --strict / --emit-bundle，新增 --check-bundle / --expect / --lock /
 * --rust-metadata（可重复）/ --canonical-licenses；--check-bundle 分支只跑产物内检查，
 * 与 --strict/--emit-bundle 互斥。--lock 相对路径按 process.cwd() 解析为绝对路径。
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const opts = {
    strict: false,
    emitBundle: null,
    checkBundle: null,
    expect: /** @type {Array<'js' | 'rust'>} */ (['js']),
    lock: null,
    rustMetadata: /** @type {string[]} */ ([]),
    canonicalLicensesDir: null
  };
  const parseExpect = (value) => {
    const parts = String(value)
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) throw new Error(`无效的 --expect：${value}（仅支持 js 或 rust，可用逗号组合）`);
    for (const part of parts) {
      if (part !== 'js' && part !== 'rust') {
        throw new Error(`无效的 --expect：${value}（仅支持 js 或 rust，可用逗号组合）`);
      }
    }
    return /** @type {Array<'js' | 'rust'>} */ (parts);
  };
  const valueOf = (arg, i) => {
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`缺少 ${arg} 的参数值`);
    if (value.startsWith('--')) {
      throw new Error(`缺少 ${arg} 的参数值（下一个参数以 -- 开头：${value}）`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strict') {
      opts.strict = true;
      continue;
    }
    if (arg === '--emit-bundle') {
      opts.emitBundle = valueOf(arg, i);
      i += 1;
      continue;
    }
    if (arg.startsWith('--emit-bundle=')) {
      opts.emitBundle = arg.slice('--emit-bundle='.length);
      continue;
    }
    if (arg === '--check-bundle') {
      opts.checkBundle = valueOf(arg, i);
      i += 1;
      continue;
    }
    if (arg.startsWith('--check-bundle=')) {
      opts.checkBundle = arg.slice('--check-bundle='.length);
      continue;
    }
    if (arg === '--expect') {
      opts.expect = parseExpect(valueOf(arg, i));
      i += 1;
      continue;
    }
    if (arg.startsWith('--expect=')) {
      opts.expect = parseExpect(arg.slice('--expect='.length));
      continue;
    }
    if (arg === '--lock') {
      opts.lock = path.resolve(valueOf(arg, i));
      i += 1;
      continue;
    }
    if (arg.startsWith('--lock=')) {
      opts.lock = path.resolve(arg.slice('--lock='.length));
      continue;
    }
    if (arg === '--rust-metadata') {
      opts.rustMetadata.push(valueOf(arg, i));
      i += 1;
      continue;
    }
    if (arg.startsWith('--rust-metadata=')) {
      opts.rustMetadata.push(arg.slice('--rust-metadata='.length));
      continue;
    }
    if (arg === '--canonical-licenses') {
      opts.canonicalLicensesDir = valueOf(arg, i);
      i += 1;
      continue;
    }
    if (arg.startsWith('--canonical-licenses=')) {
      opts.canonicalLicensesDir = arg.slice('--canonical-licenses='.length);
      continue;
    }
    throw new Error(
      `未知参数：${arg}（用法：node tools/check-notices/check-notices.mjs [--strict] [--emit-bundle <dir>] | --check-bundle <dir> [--expect js|rust|js,rust] [--lock <path>] [--rust-metadata <json>]... [--canonical-licenses <dir>]）`
    );
  }
  if (opts.checkBundle !== null && (opts.strict || opts.emitBundle !== null)) {
    throw new Error('--check-bundle 不能与 --strict/--emit-bundle 同时使用');
  }
  return opts;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = main(parseCliArgs(process.argv.slice(2)));
    if (result.exitCode !== 0) process.exitCode = result.exitCode;
  } catch (err) {
    console.error(`[check-notices] ${err?.message ?? err}`);
    process.exitCode = 1;
  }
}

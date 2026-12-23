#!/usr/bin/env node
// check-notices.mjs — THIRD_PARTY_NOTICES 完整性检查（默认 warning-only；--strict 缺登记或许可不在允许清单 exit 1）。
// 汇总 pnpm-lock importers 的运行时直接依赖（dependencies 段；跳过 @bhxch/vviewer-* workspace
// 链接与 devDependencies——后者不随运行时分发），从 node_modules/<pkg>/package.json 读
// license 字段，与 NOTICES 表格登记名对比，并用 license-bundle 的共享允许清单校验声明许可。
// --emit-bundle <dir>：调 license-bundle 采集运行时 JS 依赖许可全文写入 <dir>（缺许可文件 fail-fast）。
// 用法：node tools/check-notices/check-notices.mjs [--strict] [--emit-bundle <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_RUNTIME_LICENSES,
  collectJsLicenseEntries,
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
 * pnpm-lock importers 段的运行时直接依赖去重清单。
 * 只认 `dependencies:` 段 6 空格缩进的条目（8 空格的 specifier/version 字段天然不匹配）；
 * @bhxch/vviewer-* workspace 链接不是第三方，跳过。
 */
export function collectRuntimeDeps(lockText) {
  const m = lockText.match(/\nimporters:\n(.*?)\n\npackages:/s);
  if (!m) return [];
  const out = [];
  let section = null;
  for (const line of m[1].split('\n')) {
    if (/^ {2}\S.*:\s*$/.test(line)) {
      section = null; // 下一个 importer
      continue;
    }
    if (/^ {4}dependencies:\s*$/.test(line)) {
      section = 'runtime';
      continue;
    }
    if (/^ {4}(devDependencies|optionalDependencies):\s*$/.test(line)) {
      section = null;
      continue;
    }
    // 字符类排除引号：scoped 名的闭引号不得吞进捕获组（否则 '@file-viewer/core'
    // 捕获成 "@file-viewer/core'"，与 NOTICES 登记名比对恒失配——T1 评审移交）。
    const d = line.match(/^ {6}'?([^\s:']+)'?:/);
    if (d && section === 'runtime') {
      const name = d[1];
      if (name.startsWith('@bhxch/vviewer-')) continue;
      if (!out.includes(name)) out.push(name);
    }
  }
  return out;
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
  const candidates = [repoRoot, path.join(repoRoot, 'apps/web')];
  try {
    for (const p of fs.readdirSync(path.join(repoRoot, 'packages'))) {
      candidates.push(path.join(repoRoot, 'packages', p));
    }
  } catch {
    // fixture repo 可能没有 packages/ 目录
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
 *   canonicalLicensesDir?: string
 * }} [options]
 * @returns {{
 *   deps: string[],
 *   registered: string[],
 *   missing: Array<{ name: string, license: string }>,
 *   licenseViolations: Array<{ name: string, license: string }>,
 *   exitCode: number
 * }}
 */
export function main(options = {}) {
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
    const js = collectJsLicenseEntries({
      lockPath,
      repoRoot: root,
      canonicalLicensesDir: options.canonicalLicensesDir
    });
    const summary = writeLicenseBundle({
      outDir: options.emitBundle,
      js,
      rust: [],
      extras: [],
      canonicalLicensesDir: options.canonicalLicensesDir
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
  return { deps, registered, missing, licenseViolations, exitCode };
}

function parseCliArgs(argv) {
  const opts = { strict: false, emitBundle: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strict') {
      opts.strict = true;
      continue;
    }
    if (arg === '--emit-bundle') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('缺少 --emit-bundle 的参数值');
      i += 1;
      opts.emitBundle = value;
      continue;
    }
    if (arg.startsWith('--emit-bundle=')) {
      opts.emitBundle = arg.slice('--emit-bundle='.length);
      continue;
    }
    throw new Error(`未知参数：${arg}（用法：node tools/check-notices/check-notices.mjs [--strict] [--emit-bundle <dir>]）`);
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

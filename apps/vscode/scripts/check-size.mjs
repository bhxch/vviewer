// check-size.mjs — 打包体积门（spec 2026-12-24 §5.2 / §5.5 / §8，Task 13 双变体）。
//
// 三条同门（统一 ≤ 语义：字节数恰等于上限通过，超过才超限——spec §8 硬门限均为「≤」）：
// - `dist/` 递归字节预检 —— online ≤ 100MiB / offline ≤ 1GiB（spec 口径只限 .vsix，dist 展开态
//   另设宽松预检，可用 `VV_VSCODE_DIST_LIMIT_BYTES` 或 `--dist-limit-bytes` 覆写）
// - `.vsix` 实包字节 —— **准**：online ≤ 50MiB / offline ≤ 500MiB（spec §8 硬门限）
// - `licenses/` 递归字节 —— 单产物许可全文目录 ≤ 10MiB（§8）
//
// 旧口径（spec H T1）为单一 100MB；Task 13 起按 VV_VSCODE_VARIANT 取上限。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeVariant, resolveVariant, vsixFileName } from './variant.mjs';

/** 变体 .vsix 实包上限（§8 硬门限：online 50MiB / offline 500MiB） */
export const VARIANT_SIZE_LIMITS = Object.freeze({
  online: 50 * 1024 * 1024,
  offline: 500 * 1024 * 1024
});

/** 兼容单值导出：online（店铺默认包）上限 */
export const SIZE_LIMIT_BYTES = VARIANT_SIZE_LIMITS.online;

/** 变体 dist/ 展开态预检上限（非 spec 硬门限；可用 env/arg 覆写） */
export const VARIANT_DIST_LIMITS = Object.freeze({
  online: 100 * 1024 * 1024,
  offline: 1024 * 1024 * 1024
});

/** 单产物许可全文目录上限（§8：≤ 10MiB） */
export const LICENSE_DIR_LIMIT_BYTES = 10 * 1024 * 1024;

/** 按变体取 .vsix 上限 */
export function sizeLimitForVariant(variant) {
  return normalizeVariant(variant) === 'offline'
    ? VARIANT_SIZE_LIMITS.offline
    : VARIANT_SIZE_LIMITS.online;
}

/** 按变体取 dist/ 预检上限 */
export function distLimitForVariant(variant) {
  return normalizeVariant(variant) === 'offline'
    ? VARIANT_DIST_LIMITS.offline
    : VARIANT_DIST_LIMITS.online;
}

/**
 * 递归求目录内全部文件字节和（符号链接按其目标文件计）。
 * `visited` 以 realpath 记录已访问目录——symlink 指向祖先/自身（环路）时跳过，防无限递归
 * 与同一物理目录被重复计数。
 */
export function dirSize(dir, visited = new Set()) {
  if (!fs.existsSync(dir)) return 0;
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch {
    return 0;
  }
  if (visited.has(real)) return 0;
  visited.add(real);
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full, visited);
    else if (entry.isFile()) total += fs.statSync(full).size;
    else if (entry.isSymbolicLink()) {
      try {
        const target = fs.statSync(full);
        if (target.isFile()) total += target.size;
        else if (target.isDirectory()) total += dirSize(full, visited);
      } catch {
        /* 断链不计 */
      }
    }
  }
  return total;
}

/**
 * 断言字节数不超过上限（≤ 语义：等号通过，`> limit` 才超限并抛错——与 spec §8
 * 「≤ 50MiB / ≤ 500MiB / 许可目录 ≤ 10MiB」及 assertLicenseDirSize 同口径）。
 */
export function assertUnderLimit(bytes, limit = SIZE_LIMIT_BYTES, label = '体积') {
  if (bytes > limit) {
    throw new Error(
      `[vscode] ${label}超限：${(bytes / 1048576).toFixed(2)}MiB > ${(limit / 1048576).toFixed(0)}MiB`
    );
  }
  return bytes;
}

/**
 * 许可目录门（§8：单产物许可全文目录 ≤ 10MiB）：
 * - 目录缺失即 fail-fast（许可全文不得缺席）；
 * - 字节数 `> limit` 才超限（等号 = ≤ 语义通过）。
 */
export function assertLicenseDirSize(licensesDir, limit = LICENSE_DIR_LIMIT_BYTES) {
  if (!fs.existsSync(licensesDir) || !fs.statSync(licensesDir).isDirectory()) {
    throw new Error(`[vscode] 许可目录缺失：${licensesDir}`);
  }
  const bytes = dirSize(licensesDir);
  if (bytes > limit) {
    throw new Error(
      `[vscode] 许可目录超限：${(bytes / 1048576).toFixed(2)}MiB > ${(limit / 1048576).toFixed(0)}MiB（单产物许可全文目录 ≤ 10MiB）`
    );
  }
  return bytes;
}

/** 解析字节上限输入（空 → null；非正整数 → fail-fast） */
export function parseByteLimit(raw, label = '体积上限') {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  if (!/^\d+$/.test(text)) {
    throw new Error(`[vscode] ${label}非法（须正整数字节数）：${text}`);
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`[vscode] ${label}非法（须正整数字节数）：${text}`);
  }
  return value;
}

/** 读取 CLI 选项 `--flag <value>` / `--flag=<value>`；未给返回 null。 */
function readCliOption(argv, flag) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === flag) {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`[vscode] ${flag} 缺少参数值`);
      return value;
    }
    if (typeof arg === 'string' && arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return null;
}

/** dist/ 预检上限裁决：CLI `--dist-limit-bytes` > env `VV_VSCODE_DIST_LIMIT_BYTES` > variant 缺省 */
export function resolveDistLimit({
  variant = 'online',
  env = process.env,
  argv = process.argv.slice(2)
} = {}) {
  const raw = readCliOption(argv, '--dist-limit-bytes') ?? env.VV_VSCODE_DIST_LIMIT_BYTES;
  const parsed = parseByteLimit(raw, 'dist 体积上限');
  return parsed ?? distLimitForVariant(variant);
}

/** 体积门整体校验（dist/ 预检 + .vsix 实包 + licenses/ 目录） */
export function checkSize({
  distDir,
  vsixPath,
  variant = 'online',
  limit,
  distLimit,
  licensesDir
} = {}) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const appDir = path.resolve(here, '..');
  const resolvedVariant = normalizeVariant(variant);
  const dist = distDir ?? path.join(appDir, 'dist');
  const vsix = vsixPath ?? path.join(appDir, 'out', vsixFileName(resolvedVariant));
  const vsixLimit = limit ?? sizeLimitForVariant(resolvedVariant);
  const distLimitBytes = distLimit ?? distLimitForVariant(resolvedVariant);
  const distBytes = dirSize(dist);
  assertUnderLimit(distBytes, distLimitBytes, `dist/ 递归字节（${resolvedVariant}）`);
  const licenseBytes = assertLicenseDirSize(licensesDir ?? path.join(dist, 'licenses'));
  if (fs.existsSync(vsix)) {
    const vsixBytes = fs.statSync(vsix).size;
    assertUnderLimit(vsixBytes, vsixLimit, `.vsix 实包字节（${resolvedVariant}）`);
    return {
      variant: resolvedVariant,
      distBytes,
      vsixBytes,
      licenseBytes,
      distLimit: distLimitBytes,
      vsixLimit
    };
  }
  return {
    variant: resolvedVariant,
    distBytes,
    vsixBytes: null,
    licenseBytes,
    distLimit: distLimitBytes,
    vsixLimit
  };
}

// CLI：node scripts/check-size.mjs [--variant online|offline] [--dist-limit-bytes N]
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const variant = resolveVariant({ env: process.env, argv });
  const distLimit = resolveDistLimit({ variant, env: process.env, argv });
  const result = checkSize({ variant, distLimit });
  console.log(
    `[vscode] 体积门通过（${result.variant}）：dist ${(result.distBytes / 1048576).toFixed(2)}MiB / ${(result.distLimit / 1048576).toFixed(0)}MiB` +
      `｜licenses ${(result.licenseBytes / 1048576).toFixed(2)}MiB / 10MiB` +
      (result.vsixBytes === null
        ? '｜.vsix 未产出（跳过实包校验）'
        : `｜vsix ${(result.vsixBytes / 1048576).toFixed(2)}MiB / ${(result.vsixLimit / 1048576).toFixed(0)}MiB`)
  );
}

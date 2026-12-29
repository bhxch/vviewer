#!/usr/bin/env node
// web-release-gate.mjs — web 双变体构建产物发布门禁（Task 15 / spec §5.2/§5.4/§5.5/§8）。
//
// 用法：node tools/web-release-gate.mjs --variant <online|offline> --dir <build> [--policy <path>]
//         [--languages <path>] [--zip <file>]
// 体积口径（spec §8）：web-dist 按 Release 分发 zip 字节计（传 --zip 实测；未传用纯 Node
// deflateRaw 估算并计 local/central 头 + EOCD 22B 开销），目录展开字节同时记录；
// licenses/ 按目录字节计。上限 ≤/超限即红：
// - web-dist：online zip ≤ 40MiB / offline zip ≤ 500MiB
// - 许可目录 licenses/ ≤ 10MiB，且两版必含 LICENSE、THIRD_PARTY_NOTICES.md、helix MPL
//   全文/README、JS 运行时依赖许可闭包（licenses/js/）
// - online：不得含 grammars/ queries/ foreign-assets/ engines/；不得含非 core 许可
// - 两版：任何位置不得出现 policy class=gpl/exclude 的 wasm；queries/ 不得含非 core 语言目录
// - offline：grammars/manifest.json + 全部 policy core（减 5 无 wasm 缺口）wasm 在位；
//   queries/ 非空；foreign-assets/ 非空；engines/ 恰好 7 个允许引擎且不含 bytefield-svg；
//   licenses/grammars/core/<lang>/（每个随包 core 语言）、licenses/foreign/、
//   licenses/engines/<7 引擎>/ 非空
//
// 纯 Node 导出函数（checkWebRelease / parseWebReleaseArgs）供单测；CLI 直跑退出码 0/1。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { OFFLINE_CDN_ENGINE_IDS } from '../packages/vviewer-render-diagram/src/markdown/offlineEngines.ts';
import { OFFLINE_NO_WASM_CORE_GAPS } from './grammar-builder/offline-core-gaps.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');

/** §8 硬门限（字节）：online web-dist ≤ 40MiB / offline web-dist ≤ 500MiB / 许可目录 ≤ 10MiB */
export const WEB_RELEASE_LIMITS = Object.freeze({
  online: 40 * 1024 * 1024,
  offline: 500 * 1024 * 1024,
  licenseDir: 10 * 1024 * 1024
});

/** 离线允许本地化的 7 个 CDN 引擎（单源 render-diagram OFFLINE_CDN_ENGINE_IDS；
 * bytefield-svg EPL-2.0 排除；与 Task 13/14 同源） */
export const OFFLINE_ENGINE_IDS = Object.freeze([...OFFLINE_CDN_ENGINE_IDS]);

/** 文档化的 core 无 wasm 缺口（单源 tools/grammar-builder/offline-core-gaps.mjs） */
export { OFFLINE_NO_WASM_CORE_GAPS };

const DEFAULT_POLICY_PATH = path.join(REPO_ROOT, 'tools/grammar-builder/grammar-policy.json');
const DEFAULT_LANGUAGES_PATH = path.join(REPO_ROOT, 'packages/vviewer-highlight/assets/languages.json');
const USAGE =
  '用法：node tools/web-release-gate.mjs --variant <online|offline> --dir <build> [--policy <path>] [--languages <path>] [--zip <file>]';

function mib(bytes) {
  return (bytes / 1048576).toFixed(2);
}

/**
 * 纯 Node 估算 zip 归档体积（§8 的 web-dist 硬门限口径 = Release 分发的 zip 资产，
 * 非展开目录字节：online 展开 46MiB / zip 15MiB 级，spec §8 的 40MiB 显然指后者）。
 * 逐文件 deflateRaw + zip 本地头/中央目录开销近似（对不可压缩项按 store 计）；若调用方
 * 传 `--zip <file>` 则直接用实际 zip 字节（release 流水线可精确复核）。
 * @param {Array<{ rel: string, abs: string, bytes: number }>} files
 */
export function estimateZipBytes(files) {
  // 末段 EOCD（End of Central Directory）固定 22 字节（无 archive comment）
  let total = 22;
  for (const f of files) {
    const data = fs.readFileSync(f.abs);
    const deflated = zlib.deflateRawSync(data, { level: 6 }).length;
    const payload = deflated < data.length ? deflated : data.length;
    const nameBytes = Buffer.byteLength(f.rel, 'utf8');
    // local header 30 + name + payload；central directory 46 + name（精简近似，无 zip64）
    total += 30 + nameBytes + payload + 46 + nameBytes;
  }
  return total;
}

/** 递归列出目录内普通文件（相对路径 posix，字典序；符号链接按目标文件计） */
export function listFiles(rootDir) {
  const out = [];
  // 祖先 realpath 栈：跟随符号链接目录时拒绝环路（同名目录累加会无界递归/爆栈）
  const ancestors = new Set();
  const walk = (dir, relParts) => {
    const real = fs.realpathSync(dir);
    if (ancestors.has(real)) {
      throw new Error(`[web-release-gate] 目录遍历检测到符号链接环路：${dir}（realpath ${real}）`);
    }
    ancestors.add(real);
    try {
      const entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        const rel = [...relParts, entry.name].join('/');
        if (entry.isDirectory()) {
          walk(abs, [...relParts, entry.name]);
          continue;
        }
        let stat;
        if (entry.isSymbolicLink()) {
          stat = fs.statSync(abs);
          if (stat.isDirectory()) {
            walk(abs, [...relParts, entry.name]);
            continue;
          }
        } else if (entry.isFile()) {
          stat = fs.statSync(abs);
        } else {
          throw new Error(`不支持的目录项类型：${abs}`);
        }
        out.push({ rel, abs, bytes: stat.size });
      }
    } finally {
      ancestors.delete(real);
    }
  };
  walk(rootDir, []);
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

/**
 * 解析策略 JSON（仅取 core/gpl/exclude 集）。
 * @param {string} policyPath
 */
export function readPolicy(policyPath) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  } catch (err) {
    throw new Error(`[web-release-gate] grammar-policy 不可读/非法 JSON（${policyPath}）：${err?.message ?? err}`, {
      cause: err
    });
  }
  if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.policies)) {
    throw new Error(`[web-release-gate] grammar-policy 结构非法：${policyPath}`);
  }
  const core = new Set();
  const nonCore = new Set();
  for (const entry of parsed.policies) {
    if (!entry || typeof entry.grammar !== 'string' || entry.grammar.trim() === '') {
      throw new Error(`[web-release-gate] grammar-policy 条目缺 grammar：${policyPath}`);
    }
    if (entry.class === 'core') core.add(entry.grammar);
    else if (entry.class === 'gpl' || entry.class === 'exclude') nonCore.add(entry.grammar);
    else throw new Error(`[web-release-gate] grammar-policy 未知 class=${JSON.stringify(entry.class)}（${entry.grammar}）`);
  }
  return { core, nonCore };
}

/**
 * CLI 参数解析。
 * @param {string[]} argv
 */
export function parseWebReleaseArgs(argv) {
  const opts = { variant: '', dir: '', policyPath: null, languagesPath: null, zipPath: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--variant' || arg === '--dir' || arg === '--policy' || arg === '--languages' || arg === '--zip') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`[web-release-gate] 缺少参数值：${arg}\n${USAGE}`);
      i += 1;
      if (arg === '--variant') opts.variant = value;
      else if (arg === '--dir') opts.dir = value;
      else if (arg === '--zip') opts.zipPath = value;
      else if (arg === '--languages') opts.languagesPath = value;
      else opts.policyPath = value;
      continue;
    }
    if (arg.startsWith('--variant=')) {
      opts.variant = arg.slice('--variant='.length);
      continue;
    }
    if (arg.startsWith('--dir=')) {
      opts.dir = arg.slice('--dir='.length);
      continue;
    }
    if (arg.startsWith('--policy=')) {
      opts.policyPath = arg.slice('--policy='.length);
      continue;
    }
    if (arg.startsWith('--languages=')) {
      opts.languagesPath = arg.slice('--languages='.length);
      continue;
    }
    if (arg.startsWith('--zip=')) {
      opts.zipPath = arg.slice('--zip='.length);
      continue;
    }
    throw new Error(`[web-release-gate] 未知参数：${arg}\n${USAGE}`);
  }
  if (opts.help) return opts;
  if (opts.variant !== 'online' && opts.variant !== 'offline') {
    throw new Error(`[web-release-gate] --variant 须为 online|offline（实际：${JSON.stringify(opts.variant)}）\n${USAGE}`);
  }
  if (opts.dir.trim() === '') throw new Error(`[web-release-gate] 缺少 --dir <build>\n${USAGE}`);
  return opts;
}

/**
 * 校验构建目录（不抛断言错，全部收集到 errors）。
 * @param {{
 *   variant: 'online' | 'offline',
 *   dir: string,
 *   zipPath?: string | null,
 *   policyPath?: string | null,
 *   languagesPath?: string | null,
 *   limits?: typeof WEB_RELEASE_LIMITS,
 *   gaps?: readonly string[],
 *   engineIds?: readonly string[]
 * }} options
 */
export function checkWebRelease({
  variant,
  dir,
  zipPath = null,
  policyPath = DEFAULT_POLICY_PATH,
  languagesPath = DEFAULT_LANGUAGES_PATH,
  limits = WEB_RELEASE_LIMITS,
  gaps = OFFLINE_NO_WASM_CORE_GAPS,
  engineIds = OFFLINE_ENGINE_IDS
}) {
  if (variant !== 'online' && variant !== 'offline') {
    throw new Error(`[web-release-gate] 未知 variant：${String(variant)}`);
  }
  /** @type {string[]} */
  const errors = [];
  const result = (measured) => ({
    ok: errors.length === 0,
    variant,
    dir,
    errors,
    measured
  });

  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    errors.push(`[web-release-gate] 构建目录不存在或不是目录：${dir}`);
    return result({
      totalBytes: 0,
      totalMiB: 0,
      zipBytes: 0,
      zipMiB: 0,
      sizeMeasuredBy: 'zip-estimate',
      licenseBytes: 0,
      licenseMiB: 0,
      fileCount: 0,
      languages: 0,
      queriesFiles: 0,
      foreignFiles: 0,
      foreignBytes: 0,
      engineFiles: 0,
      engineBytes: 0
    });
  }

  let files = [];
  try {
    files = listFiles(dir);
  } catch (err) {
    errors.push(`[web-release-gate] 扫描构建目录失败：${err?.message ?? err}`);
    return result({
      totalBytes: 0,
      totalMiB: 0,
      zipBytes: 0,
      zipMiB: 0,
      sizeMeasuredBy: 'zip-estimate',
      licenseBytes: 0,
      licenseMiB: 0,
      fileCount: 0,
      languages: 0,
      queriesFiles: 0,
      foreignFiles: 0,
      foreignBytes: 0,
      engineFiles: 0,
      engineBytes: 0
    });
  }
  const fileByRel = new Map(files.map((f) => [f.rel, f]));
  const hasFile = (rel) => fileByRel.has(rel) && fileByRel.get(rel).bytes > 0;
  const filesUnder = (prefix) => files.filter((f) => f.rel.startsWith(prefix));
  const hasFilesUnder = (prefix) => filesUnder(prefix).length > 0;
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const licenseBytes = filesUnder('licenses/').reduce((sum, f) => sum + f.bytes, 0);

  // ── 体积门（§8 web-dist 口径 = Release zip 资产；--zip 实测或纯 Node deflate 估算）──
  const sizeLimit = limits[variant];
  let zipBytes;
  let sizeMeasuredBy;
  if (zipPath !== null && zipPath !== '') {
    if (!fs.existsSync(zipPath) || !fs.statSync(zipPath).isFile()) {
      errors.push(`[web-release-gate] --zip 文件不存在：${zipPath}`);
      zipBytes = 0;
      sizeMeasuredBy = 'zip';
    } else {
      zipBytes = fs.statSync(zipPath).size;
      sizeMeasuredBy = 'zip';
    }
  } else {
    try {
      zipBytes = estimateZipBytes(files);
      sizeMeasuredBy = 'zip-estimate';
    } catch (err) {
      errors.push(`[web-release-gate] zip 体积估算失败：${err instanceof Error ? err.message : String(err)}`);
      zipBytes = 0;
      sizeMeasuredBy = 'zip-estimate';
    }
  }
  if (zipBytes > sizeLimit) {
    errors.push(
      `[web-release-gate] 总体积超限（${sizeMeasuredBy === 'zip' ? 'zip 实测' : 'zip 估算'}）：${mib(zipBytes)}MiB > ${mib(sizeLimit)}MiB（${variant} web-dist 上限；目录展开 ${mib(totalBytes)}MiB）`
    );
  }
  if (licenseBytes > limits.licenseDir) {
    errors.push(
      `[web-release-gate] 许可目录超限：${mib(licenseBytes)}MiB > ${mib(limits.licenseDir)}MiB（licenses/ ≤10MiB）`
    );
  }

  // ── policy / 非 core 内容扫描（两版） ──
  let policy = null;
  try {
    policy = readPolicy(policyPath);
  } catch (err) {
    errors.push(err?.message ?? String(err));
  }
  let languagesTable = /** @type {Record<string, { grammar?: string }>} */ ({});
  try {
    const parsed = JSON.parse(fs.readFileSync(languagesPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('期望 JSON 对象（目录名 → { grammar } 映射）');
    }
    languagesTable = parsed;
  } catch (err) {
    errors.push(
      `[web-release-gate] languages.json 不可读/非法（${languagesPath}）：${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (policy !== null) {
    for (const f of files) {
      const base = path.posix.basename(f.rel);
      const wasm = /^(.+)\.wasm$/.exec(base);
      if (wasm && policy.nonCore.has(wasm[1])) {
        errors.push(`[web-release-gate] 不得分发 non-core/gpl grammar wasm：${f.rel}`);
      }
      if (f.rel.startsWith('queries/')) {
        const seg = f.rel.split('/')[1];
        if (seg) {
          const mapped = languagesTable?.[seg]?.grammar;
          const direct = policy.nonCore.has(seg);
          const alias = typeof mapped === 'string' && policy.nonCore.has(mapped);
          if (direct || alias) {
            errors.push(
              `[web-release-gate] queries/ 不得包含非 core 语言目录：${seg}${alias ? ` → ${mapped}` : ''}（${f.rel}）`
            );
          }
        }
      }
    }
  }

  // ── GPL 可选渲染器产物隔离（两版）：主构建不得含可选包路径/资产/许可 ──
  for (const f of files) {
    const base = path.posix.basename(f.rel);
    if (
      /gpl-renderers/i.test(f.rel) ||
      f.rel.includes('assets/viewer/wasm/cad/') ||
      base === 'occt-import-js.wasm' ||
      /^licenses\/gpl-renderers\//.test(f.rel)
    ) {
      errors.push(`[web-release-gate] 主构建不得包含 GPL 可选渲染器产物：${f.rel}`);
    }
  }

  // ── 许可目录基础项（两版） ──
  if (!fs.existsSync(path.join(dir, 'licenses')) || !fs.statSync(path.join(dir, 'licenses')).isDirectory()) {
    errors.push('[web-release-gate] 缺少 licenses/ 目录');
  } else {
    for (const rel of [
      'licenses/LICENSE',
      'licenses/THIRD_PARTY_NOTICES.md',
      'licenses/helix/MPL-2.0.txt',
      'licenses/helix/LICENSE-README.md'
    ]) {
      if (!hasFile(rel)) {
        errors.push(`[web-release-gate] 许可文件缺失或为空：${rel}`);
      }
    }
    if (!hasFilesUnder('licenses/js/')) {
      errors.push('[web-release-gate] 缺少 JS 运行时依赖许可全文：licenses/js/ 为空');
    }
  }

  let languages = 0;
  let foreignFiles = 0;
  let foreignBytes = 0;
  let engineFiles = 0;
  let engineBytes = 0;
  const queriesFiles = filesUnder('queries/').length;

  if (variant === 'online') {
    for (const forbidden of ['grammars', 'queries', 'foreign-assets', 'engines']) {
      const found = filesUnder(`${forbidden}/`);
      if (found.length > 0) {
        errors.push(
          `[web-release-gate] online 构建不得包含 ${forbidden}/ 资产（发现 ${found.length} 文件，如 ${found[0].rel}）`
        );
      }
    }
    for (const forbidden of ['licenses/grammars', 'licenses/foreign', 'licenses/engines']) {
      const found = filesUnder(`${forbidden}/`);
      if (found.length > 0) {
        errors.push(`[web-release-gate] online 构建不得包含 ${forbidden}/ 许可（发现 ${found.length} 文件）`);
      }
    }
  } else {
    // offline: grammars/manifest + core wasm 完整性 + queries + foreign + engines + 扩展许可
    const manifestRel = 'grammars/manifest.json';
    if (!hasFile(manifestRel)) {
      errors.push(`[web-release-gate] offline 构建缺少 ${manifestRel}`);
    } else {
      let manifest = null;
      try {
        manifest = JSON.parse(fs.readFileSync(path.join(dir, manifestRel), 'utf8'));
      } catch (err) {
        errors.push(`[web-release-gate] ${manifestRel} 非法 JSON：${err?.message ?? err}`);
      }
      if (
        manifest === null ||
        typeof manifest !== 'object' ||
        typeof manifest.grammars !== 'object' ||
        manifest.grammars === null ||
        Array.isArray(manifest.grammars)
      ) {
        errors.push(`[web-release-gate] ${manifestRel} 缺少 grammars 对象`);
      } else {
        const manifestLangs = Object.keys(manifest.grammars);
        languages = manifestLangs.length;
        if (manifestLangs.length === 0) {
          errors.push(`[web-release-gate] ${manifestRel} grammars 为空`);
        }
        if (policy !== null) {
          const gapSet = new Set(gaps);
          const expectedCore = new Set([...policy.core].filter((lang) => !gapSet.has(lang)));
          const actualCore = new Set(manifestLangs);
          for (const lang of manifestLangs) {
            if (policy.nonCore.has(lang)) {
              errors.push(`[web-release-gate] offline manifest 含 non-core 语言：${lang}`);
            }
          }
          const missing = [...expectedCore].filter((lang) => !actualCore.has(lang)).sort();
          const unexpected = [...actualCore].filter((lang) => !expectedCore.has(lang)).sort();
          if (missing.length > 0) {
            errors.push(
              `[web-release-gate] offline core grammar 缺 ${missing.length} 个语言（${missing.join(', ')}；期望 policy core − ${gapSet.size} 缺口 = ${expectedCore.size}）`
            );
          }
          if (unexpected.length > 0) {
            errors.push(
              `[web-release-gate] offline manifest 含预期外语言（${unexpected.join(', ')}；期望 policy core − ${gapSet.size} 缺口 = ${expectedCore.size}）`
            );
          }
        }
        for (const lang of manifestLangs) {
          const entry = manifest.grammars[lang];
          const file =
            typeof entry?.file === 'string' && entry.file.trim() !== '' ? entry.file : `${lang}.wasm`;
          const rel = `grammars/${file}`;
          if (file.includes('/') || file.includes('\\') || file.includes('..')) {
            errors.push(`[web-release-gate] manifest 条目文件名非法：${lang} → ${file}`);
            continue;
          }
          if (!hasFile(rel)) {
            errors.push(`[web-release-gate] offline core grammar wasm 缺失或为空：${rel}（${lang}）`);
          }
        }
        // core grammar 许可（按随包 core 语言逐个要求）
        for (const lang of manifestLangs) {
          if (!hasFilesUnder(`licenses/grammars/core/${lang}/`)) {
            errors.push(`[web-release-gate] grammar 许可缺失或为空：licenses/grammars/core/${lang}/`);
          }
        }
      }
    }

    if (queriesFiles === 0) {
      errors.push('[web-release-gate] offline 构建缺少 queries/ 查询资产');
    }
    const foreign = filesUnder('foreign-assets/');
    if (foreign.length === 0) {
      errors.push('[web-release-gate] offline 构建缺少 foreign-assets/ 合并树');
    } else {
      foreignFiles = foreign.length;
      foreignBytes = foreign.reduce((sum, f) => sum + f.bytes, 0);
    }
    if (!hasFilesUnder('licenses/foreign/')) {
      errors.push('[web-release-gate] foreign 许可缺失或为空：licenses/foreign/');
    }

    // engines：恰好允许 7 个，不含 bytefield，引擎许可齐备
    const engineDirFiles = filesUnder('engines/');
    const bytefield = engineDirFiles.filter((f) => /bytefield/i.test(f.rel));
    if (bytefield.length > 0) {
      errors.push(
        `[web-release-gate] offline 构建不得内置 bytefield-svg（EPL-2.0）：${bytefield.map((f) => f.rel).join(', ')}`
      );
    }
    const allowed = new Set(engineIds);
    for (const id of engineIds) {
      const rel = `engines/${id}.mjs`;
      if (!hasFile(rel)) {
        errors.push(`[web-release-gate] offline 缺少本地引擎文件或为空：${rel}`);
        continue;
      }
      engineFiles += 1;
      engineBytes += fileByRel.get(rel).bytes;
    }
    for (const f of engineDirFiles) {
      const match = /^engines\/([^/]+)\.mjs$/.exec(f.rel);
      if (!match) {
        errors.push(`[web-release-gate] engines/ 含非预期文件：${f.rel}`);
        continue;
      }
      if (!allowed.has(match[1])) {
        errors.push(`[web-release-gate] engines/ 含非允许引擎：${f.rel}`);
      }
    }
    for (const id of engineIds) {
      if (!hasFilesUnder(`licenses/engines/${id}/`)) {
        errors.push(`[web-release-gate] engine 许可缺失或为空：licenses/engines/${id}/`);
      }
    }
  }

  return result({
    totalBytes,
    totalMiB: Number(mib(totalBytes)),
    zipBytes,
    zipMiB: Number(mib(zipBytes)),
    sizeMeasuredBy,
    licenseBytes,
    licenseMiB: Number(mib(licenseBytes)),
    fileCount: files.length,
    languages,
    queriesFiles,
    foreignFiles,
    foreignBytes,
    engineFiles,
    engineBytes
  });
}

/**
 * CLI 入口。
 * @param {string[]} [argv]
 */
export function main(argv = process.argv.slice(2)) {
  const opts = parseWebReleaseArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return null;
  }
  const dir = path.resolve(opts.dir);
  const result = checkWebRelease({
    variant: opts.variant,
    dir,
    zipPath: opts.zipPath ? path.resolve(opts.zipPath) : null,
    policyPath: opts.policyPath ? path.resolve(opts.policyPath) : DEFAULT_POLICY_PATH,
    languagesPath: opts.languagesPath ? path.resolve(opts.languagesPath) : DEFAULT_LANGUAGES_PATH
  });
  if (result.ok) {
    const m = result.measured;
    const sizeLabel = m.sizeMeasuredBy === 'zip' ? 'zip' : 'zip 估算';
    const extra =
      opts.variant === 'offline'
        ? `，languages ${m.languages}，queries ${m.queriesFiles} 文件，foreign ${m.foreignFiles} 文件/${mib(m.foreignBytes)}MiB，engines ${m.engineFiles} 个/${mib(m.engineBytes)}MiB`
        : '';
    console.log(
      `[web-release-gate] ✓ ${opts.variant} 构建通过：${sizeLabel} ${m.zipMiB.toFixed(2)}MiB / ${mib(WEB_RELEASE_LIMITS[opts.variant])}MiB（目录展开 ${m.totalMiB.toFixed(2)}MiB），licenses ${m.licenseMiB.toFixed(2)}MiB / ${mib(WEB_RELEASE_LIMITS.licenseDir)}MiB${extra}`
    );
  } else {
    console.error(
      `[web-release-gate] ✗ ${opts.variant} 构建未通过（${result.errors.length} 项，测得 zip ${result.measured.zipMiB.toFixed(2)}MiB / 目录 ${result.measured.totalMiB.toFixed(2)}MiB / licenses ${result.measured.licenseMiB.toFixed(2)}MiB）：`
    );
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exitCode = 1;
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (err) {
    console.error(err?.message ?? String(err));
    process.exitCode = 1;
  }
}

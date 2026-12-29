#!/usr/bin/env node
// check-gpl-isolation.mjs — 主安装面 GPL 可选渲染器依赖隔离门（spec 2026-12-29 §5.5 / Task 8）。
//
// pnpm-lock.yaml 与根 / apps/web package.json 不得解析出 GPL 可选 CAD/3D 渲染器依赖
// （它们只允许存在于 tools/gpl-renderers-builder/ 的独立 pins 下载与打包流程，不得进入
// 主 workspace 安装面）。禁词以包名/引号/路径/版本后缀形态出现即报违规；命中 exit 1。
//
// 用法：node tools/check-notices/check-gpl-isolation.mjs [--lock <path>] [--package-json <path>]...
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../..');

export const FORBIDDEN_GPL_RENDERER_DEPS = Object.freeze([
  '@file-viewer/renderer-cad',
  '@file-viewer/renderer-3d',
  '@flyfish-dev/cad-viewer',
  'dwf-viewer',
  '@mlightcad/libredwg-web',
  'occt-import-js'
]);

export const DEFAULT_LOCK_PATH = path.join(REPO_ROOT, 'pnpm-lock.yaml');
export const DEFAULT_PACKAGE_JSON_PATHS = Object.freeze([
  path.join(REPO_ROOT, 'apps/web/package.json'),
  path.join(REPO_ROOT, 'package.json')
]);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 包名边界：前后不得紧邻包名字符（字母/数字/._-）。`@`（版本后缀 `@3.4.2`）、`/`（路径
// 形态 `node_modules/<pkg>` 或 `node_modules/<pkg>/...`）、引号、冒号、空白等均允许命中；
// `renderer-cads` / `renderer-3d-utils` / `my-occt-import-js` 等近似名不误报。
const HIT_RES = FORBIDDEN_GPL_RENDERER_DEPS.map((dep) => [
  dep,
  new RegExp(`(?<![A-Za-z0-9._-])${escapeRe(dep)}(?![A-Za-z0-9._-])`)
]);

/** 返回文本中命中的禁词包名（去重保序） */
export function findForbiddenDeps(text) {
  const hits = [];
  for (const [dep, re] of HIT_RES) {
    if (re.test(text)) hits.push(dep);
  }
  return hits;
}

/**
 * 检查主安装面文件是否含 GPL 渲染器依赖（纯函数 + 文件系统读取）。
 * @param {{ lockPath?: string, packageJsonPaths?: readonly string[] }} [options]
 * @returns {string[]} 违规清单（空 = 通过）
 */
export function checkGplIsolation({
  lockPath = DEFAULT_LOCK_PATH,
  packageJsonPaths = DEFAULT_PACKAGE_JSON_PATHS
} = {}) {
  const problems = [];
  const seen = new Set();
  const files = [lockPath, ...packageJsonPaths];
  for (const file of files) {
    if (!file || seen.has(file)) continue;
    seen.add(file);
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      problems.push(
        `[gpl-isolation] 待检文件不可读：${file}（${err instanceof Error ? err.message : String(err)}）`
      );
      continue;
    }
    for (const dep of findForbiddenDeps(text)) {
      problems.push(
        `[gpl-isolation] ${file}: 主安装面禁止出现 GPL 可选渲染器依赖 ${dep}（只能存在于独立可选包构建链）`
      );
    }
  }
  return problems;
}

function parseCliArgs(argv) {
  const opts = {
    lock: DEFAULT_LOCK_PATH,
    packageJsonPaths: [...DEFAULT_PACKAGE_JSON_PATHS],
    help: false
  };
  let packageJsonProvided = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--lock' || arg === '--package-json') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`check-gpl-isolation: 缺少参数值：${arg}`);
      i += 1;
      if (arg === '--lock') opts.lock = value;
      else {
        if (!packageJsonProvided) {
          opts.packageJsonPaths = [];
          packageJsonProvided = true;
        }
        opts.packageJsonPaths.push(value);
      }
      continue;
    }
    if (arg.startsWith('--lock=')) {
      opts.lock = arg.slice('--lock='.length);
      continue;
    }
    if (arg.startsWith('--package-json=')) {
      if (!packageJsonProvided) {
        opts.packageJsonPaths = [];
        packageJsonProvided = true;
      }
      opts.packageJsonPaths.push(arg.slice('--package-json='.length));
      continue;
    }
    throw new Error(`check-gpl-isolation: 未知参数：${arg}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(
        '用法：node tools/check-notices/check-gpl-isolation.mjs [--lock <path>] [--package-json <path>]...'
      );
    } else {
      const problems = checkGplIsolation({
        lockPath: opts.lock,
        packageJsonPaths: opts.packageJsonPaths
      });
      if (problems.length > 0) {
        console.error('[gpl-isolation] 主安装面 GPL 渲染器隔离门不通过：');
        for (const p of problems) console.error(`  - ${p}`);
        process.exitCode = 1;
      } else {
        console.log(
          `[gpl-isolation] OK：${1 + opts.packageJsonPaths.length} 个文件无 GPL 可选渲染器依赖（${FORBIDDEN_GPL_RENDERER_DEPS.length} 项禁词）`
        );
      }
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
